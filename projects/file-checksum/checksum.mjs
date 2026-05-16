import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function checksum(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, file, expected, ...extra] = process.argv.slice(2)
    if (command === 'manifest' && file && expected !== undefined) {
      console.log(JSON.stringify(await createManifest(file, [expected, ...extra]), null, 2))
    } else {
      await checkSingle(command, file, expected, extra)
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}

async function checkSingle(command, file, expected, extra) {
    if (extra.length || !file || !(
      command === 'hash' && expected === undefined ||
      command === 'verify' && expected?.length === 64 && /^[0-9a-f]+$/i.test(expected)
    )) {
      throw new Error('Usage: node checksum.mjs (hash FILE | verify FILE SHA256 | manifest ROOT FILE...)')
    }
    const actual = await checksum(file)
    if (command === 'hash') {
      console.log(actual)
    } else if (actual === expected.toLowerCase()) {
      console.log('SHA-256 matches')
    } else {
      console.error(`SHA-256 mismatch. Actual: ${actual}`)
      process.exitCode = 1
    }
}
