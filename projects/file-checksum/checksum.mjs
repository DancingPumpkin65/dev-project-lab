import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { pathToFileURL } from 'node:url'

export async function checksum(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, file, expected, ...extra] = process.argv.slice(2)
    if (extra.length || !file || !(
      command === 'hash' && expected === undefined ||
      command === 'verify' && expected?.length === 64 && /^[0-9a-f]+$/i.test(expected)
    )) {
      throw new Error('Usage: node checksum.mjs (hash FILE | verify FILE SHA256)')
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
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
