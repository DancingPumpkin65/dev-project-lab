export async function verifySnapshot(bytes, header) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  const expected = btoa(String.fromCharCode(...new Uint8Array(digest)))
  if (header !== `sha-256=:${expected}:`) throw new Error('Inventory snapshot failed its integrity check.')
}
