import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, posix, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const digestLengths = new Map([['sha256', 64], ['sha512', 128]])

function digestLength(algorithm) {
  const length = digestLengths.get(algorithm)
  if (!length) throw new Error('Algorithm must be sha256 or sha512')
  return length
}

async function hashStream(stream, algorithm = 'sha256') {
  const hash = createHash(algorithm)
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest('hex')
}

export function checksum(file, algorithm = 'sha256') {
  digestLength(algorithm)
  return hashStream(createReadStream(file), algorithm)
}

function manifestPath(name) {
  const parts = typeof name === 'string' ? name.split('/') : []
  if (!parts.length || parts.some(part =>
    !part || part === '.' || part === '..' || /[\\:\u0000-\u001f]/.test(part))) {
    throw new Error(`Expected a relative file path using "/": ${JSON.stringify(name)}`)
  }
  return parts.join('/')
}

async function resolveManifestFile(root, name) {
  const file = await realpath(resolve(root, manifestPath(name)))
  const location = relative(root, file)
  if (!location || isAbsolute(location) || location === '..' || location.startsWith('..' + sep)) {
    throw new Error(`File is outside the manifest root: ${JSON.stringify(name)}`)
  }
  if (!(await stat(file)).isFile()) throw new Error(`Expected a regular file: ${JSON.stringify(name)}`)
  return file
}

export async function createManifest(directory, names) {
  const root = await realpath(directory)
  const files = []
  for (const path of [...new Set(names.map(manifestPath))].sort()) {
    files.push({ path, sha256: await checksum(await resolveManifestFile(root, path)) })
  }
  return { version: 1, algorithm: 'sha256', files }
}

async function discoverFiles(root, excluded) {
  const files = []
  const pending = ['']
  while (pending.length) {
    const folder = pending.pop()
    for (const entry of await readdir(resolve(root, folder), { withFileTypes: true })) {
      const path = folder ? folder + '/' + entry.name : entry.name
      if (excluded.has(path)) continue
      if (entry.isDirectory()) pending.push(manifestPath(path))
      if (entry.isFile()) files.push(manifestPath(path))
    }
  }
  return files
}

export async function snapshot(directory, exclude = []) {
  const root = await realpath(directory)
  const excluded = new Set(exclude.map(manifestPath))
  const manifest = await createManifest(root, await discoverFiles(root, excluded))
  return excluded.size ? { ...manifest, exclude: [...excluded].sort() } : manifest
}

function isDigest(value, algorithm = 'sha256') {
  return typeof value === 'string' && value.length === digestLength(algorithm) && /^[0-9a-f]+$/i.test(value)
}

function validateManifest(manifest) {
  if (manifest?.version !== 1 || manifest.algorithm !== 'sha256' || !Array.isArray(manifest.files)) {
    throw new Error('Expected a version 1 SHA-256 manifest')
  }
  const seen = new Set()
  return manifest.files.map(entry => {
    const path = manifestPath(entry?.path)
    if (seen.has(path) || !isDigest(entry.sha256)) {
      throw new Error(`Invalid or duplicate manifest entry: ${JSON.stringify(path)}`)
    }
    seen.add(path)
    return { path, sha256: entry.sha256.toLowerCase() }
  })
}

export function formatChecksumList(manifest) {
  return validateManifest(manifest).map(({ path, sha256 }) =>
    `${sha256} *${path === '-' ? './-' : path}\n`).join('')
}

export function parseChecksumList(text) {
  const files = []
  for (const [index, line] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    if (!line) continue
    const match = /^([a-f0-9]{64}) [ *](.+)$/i.exec(line)
    if (!match) throw new Error(`Invalid checksum list record on line ${index + 1}`)
    const [, sha256, name] = match
    files.push({ path: name.replace(/^\.\//, ''), sha256 })
  }
  const manifest = { version: 1, algorithm: 'sha256', files }
  return { ...manifest, files: validateManifest(manifest) }
}

export async function verifyManifest(directory, manifest, exact = false, options = {}) {
  const files = validateManifest(manifest)
  const exclusions = manifest.exclude === undefined ? [] : manifest.exclude
  if (exact && !Array.isArray(exclusions)) throw new Error('Manifest exclusions must be an array of relative paths')
  const root = await realpath(directory)
  let unexpected
  if (exact) {
    const listed = new Set(files.map(entry => entry.path))
    const present = await discoverFiles(root, new Set(exclusions.map(manifestPath)))
    unexpected = present.filter(path => !listed.has(path)).sort()
  }
  const results = []
  for (const { path, sha256 } of files) {
    try {
      const actual = await checksum(await resolveManifestFile(root, path))
      results.push(actual === sha256 ? { path, status: 'match' } : { path, status: 'mismatch', actual })
    } catch (error) {
      results.push({ path, status: 'unreadable', error: error.code ?? error.message })
    }
    if (options.failFast && results.at(-1).status !== 'match') break
  }
  return {
    ok: !unexpected?.length && results.every(result => result.status === 'match'),
    files: options.changesOnly ? results.filter(result => result.status !== 'match') : results,
    ...(exact && { unexpected }),
    ...(options.summary && { summary: verificationCounts(results, unexpected) }),
    ...(options.failFast && { unchecked: files.length - results.length })
  }
}

function verificationCounts(results, unexpected) {
  const counts = { matched: 0, mismatched: 0, missing: 0, unreadable: 0, unexpected: unexpected?.length ?? 0 }
  for (const result of results) {
    if (result.status === 'match') counts.matched++
    else if (result.status === 'mismatch') counts.mismatched++
    else if (result.error === 'ENOENT') counts.missing++
    else counts.unreadable++
  }
  return counts
}

export function manifestStats(manifest) {
  const files = validateManifest(manifest)
  const digests = new Set()
  const extensions = new Map()
  for (const { path, sha256 } of files) {
    const extension = posix.extname(path).toLowerCase()
    digests.add(sha256)
    extensions.set(extension, (extensions.get(extension) ?? 0) + 1)
  }
  return {
    files: files.length,
    uniqueContents: digests.size,
    duplicateCopies: files.length - digests.size,
    extensions: [...extensions.keys()].sort().map(extension => ({ extension, count: extensions.get(extension) }))
  }
}

export function duplicateGroups(manifest) {
  const groups = new Map()
  for (const { path, sha256 } of validateManifest(manifest)) {
    if (!groups.has(sha256)) groups.set(sha256, [])
    groups.get(sha256).push(path)
  }
  return [...groups.keys()].sort().filter(sha256 => groups.get(sha256).length > 1)
    .map(sha256 => ({ sha256, files: groups.get(sha256).sort() }))
}

function groupPaths(paths, index) {
  const groups = new Map()
  for (const path of paths) {
    const digest = index.get(path)
    if (!groups.has(digest)) groups.set(digest, [])
    groups.get(digest).push(path)
  }
  return groups
}

export function compareManifests(before, after, detectMoves = false) {
  const index = manifest => new Map(validateManifest(manifest).map(entry => [entry.path, entry.sha256]))
  const previous = index(before)
  const next = index(after)
  const added = []
  const removed = []
  const changed = []
  for (const path of [...new Set([...previous.keys(), ...next.keys()])].sort()) {
    if (!previous.has(path)) added.push(path)
    else if (!next.has(path)) removed.push(path)
    else if (previous.get(path) !== next.get(path)) changed.push(path)
  }
  const report = { equal: !added.length && !removed.length && !changed.length, added, removed, changed }
  if (detectMoves) {
    const oldGroups = groupPaths(removed, previous)
    const newGroups = groupPaths(added, next)
    report.possibleMoves = []
    for (const [sha256, from] of oldGroups) {
      const to = newGroups.get(sha256)
      if (from.length === 1 && to?.length === 1) report.possibleMoves.push({ from: from[0], to: to[0], sha256 })
    }
  }
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, file, expected, ...extra] = process.argv.slice(2)
    if (command === 'manifest' && file && expected !== undefined) {
      console.log(JSON.stringify(await createManifest(file, [expected, ...extra]), null, 2))
    } else if (command === 'snapshot' && file) {
      const exclusions = (expected === undefined ? [] : [expected, ...extra]).map(option => {
        if (!option.startsWith('--exclude=')) throw new Error('Use --exclude=PATH to omit a file or directory')
        return option.slice('--exclude='.length)
      })
      console.log(JSON.stringify(await snapshot(file, exclusions), null, 2))
    } else if (['verify-manifest', 'verify-tree', 'verify-list'].includes(command) && file && expected &&
        extra.every(option => ['--summary', '--changes-only', '--fail-fast'].includes(option)) &&
        new Set(extra).size === extra.length) {
      const contents = await readFile(expected, 'utf8')
      const manifest = command === 'verify-list' ? parseChecksumList(contents) : JSON.parse(contents)
      const report = await verifyManifest(file, manifest, command === 'verify-tree', {
        summary: extra.includes('--summary'),
        changesOnly: extra.includes('--changes-only'),
        failFast: extra.includes('--fail-fast')
      })
      console.log(JSON.stringify(report, null, 2))
      if (!report.ok) process.exitCode = 1
    } else if (command === 'export-list' && file && expected === undefined) {
      const manifest = JSON.parse(await readFile(file, 'utf8'))
      process.stdout.write(formatChecksumList(manifest))
    } else if (command === 'import-list' && file && expected === undefined) {
      const manifest = parseChecksumList(await readFile(file, 'utf8'))
      console.log(JSON.stringify(manifest, null, 2))
    } else if (command === 'manifest-stats' && file && expected === undefined) {
      const manifest = JSON.parse(await readFile(file, 'utf8'))
      console.log(JSON.stringify(manifestStats(manifest), null, 2))
    } else if (command === 'duplicates' && file && expected === undefined) {
      const manifest = JSON.parse(await readFile(file, 'utf8'))
      console.log(JSON.stringify({ groups: duplicateGroups(manifest) }, null, 2))
    } else if (command === 'compare' && file && expected &&
        (!extra.length || (extra.length === 1 && extra[0] === '--moves'))) {
      const before = JSON.parse(await readFile(file, 'utf8'))
      const after = JSON.parse(await readFile(expected, 'utf8'))
      const report = compareManifests(before, after, extra.includes('--moves'))
      console.log(JSON.stringify(report, null, 2))
      if (!report.equal) process.exitCode = 1
    } else {
      await checkSingle(command, file, expected, extra)
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}

async function checkSingle(command, file, expected, extra) {
  const args = [file, expected, ...extra].filter(value => value !== undefined)
  let algorithm = 'sha256'
  if (args.at(-1)?.startsWith('--algorithm=')) {
    algorithm = args.pop().slice('--algorithm='.length)
    digestLength(algorithm)
  }
  ;[file, expected, ...extra] = args
  if (extra.length || !file || !(
    command === 'hash' && expected === undefined ||
    command === 'verify' && isDigest(expected, algorithm)
  )) {
    throw new Error('Usage: node checksum.mjs (hash FILE | verify FILE SHA256 | manifest ROOT FILE... | snapshot ROOT [--exclude=PATH]... | verify-manifest ROOT MANIFEST.json | verify-tree ROOT MANIFEST.json | verify-list ROOT CHECKSUMS | compare BEFORE.json AFTER.json [--moves] | export-list MANIFEST.json | import-list CHECKSUMS | duplicates MANIFEST.json | manifest-stats MANIFEST.json)')
  }
  const actual = file === '-' ? await hashStream(process.stdin, algorithm) : await checksum(file, algorithm)
  const label = algorithm === 'sha512' ? 'SHA-512' : 'SHA-256'
  if (command === 'hash') {
    console.log(actual)
  } else if (actual === expected.toLowerCase()) {
    console.log(`${label} matches`)
  } else {
    console.error(`${label} mismatch. Actual: ${actual}`)
    process.exitCode = 1
  }
}
