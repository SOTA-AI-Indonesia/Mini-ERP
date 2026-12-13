/**
 * Zero-bloat cryptography & Base64URL utilities built on Web Crypto API
 * and modern Uint8Array Base64 methods (ES2025 / Workers runtime).
 */

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

export function toBase64Url(bytes: Uint8Array): string {
  return bytes.toBase64({ alphabet: 'base64url', omitPadding: true })
}

export function fromBase64Url(input: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.fromBase64(input, { alphabet: 'base64url' })
}

export function fromBase64(input: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.fromBase64(input, { alphabet: 'base64' })
}

export function utf8ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const encoded = textEncoder.encode(value)
  const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength))
  copy.set(encoded)
  return copy
}

export function bytesToUtf8(bytes: BufferSource): string {
  return textDecoder.decode(bytes)
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(length))
  crypto.getRandomValues(bytes)
  return bytes
}

export function randomBase64Url(byteLength = 32): string {
  return toBase64Url(randomBytes(byteLength))
}

export async function sha256(data: BufferSource | string): Promise<Uint8Array<ArrayBuffer>> {
  const input = typeof data === 'string' ? utf8ToBytes(data) : data
  const digest = await crypto.subtle.digest('SHA-256', input)
  return new Uint8Array(digest)
}

export async function sha256Base64Url(data: BufferSource | string): Promise<string> {
  return toBase64Url(await sha256(data))
}

/**
 * Constant-time string comparison using fixed-length SHA-256 digests + timingSafeEqual.
 * Prevents timing side-channels and length leaks (Cloudflare Workers best practice).
 */
export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([sha256(a), sha256(b)])
  return crypto.subtle.timingSafeEqual(hashA, hashB)
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false
  return crypto.subtle.timingSafeEqual(a, b)
}

export function concatBytes(...arrays: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = arrays.reduce((sum, arr) => sum + arr.byteLength, 0)
  const out = new Uint8Array(new ArrayBuffer(total))
  let offset = 0
  for (const arr of arrays) {
    out.set(arr, offset)
    offset += arr.byteLength
  }
  return out
}

async function importAesGcmKey(
  base64Key: string,
  usages: ('encrypt' | 'decrypt')[]
): Promise<CryptoKey> {
  const rawKey = fromBase64(base64Key.trim())
  if (rawKey.byteLength !== 32) {
    throw new Error('ENCRYPTION_KEY must decode to exactly 32 bytes (256-bit AES-GCM key)')
  }
  return crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, usages)
}

/**
 * Encrypts sensitive strings (e.g. owner's google_refresh_token) with AES-256-GCM.
 * Format: v1.<iv_base64url>.<ciphertext_base64url>
 */
export async function encryptAesGcm(plaintext: string, base64Key: string): Promise<string> {
  const key = await importAesGcmKey(base64Key, ['encrypt'])
  const iv = randomBytes(12)
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    utf8ToBytes(plaintext)
  )
  return `v1.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(cipherBuffer))}`
}

export async function decryptAesGcm(encoded: string, base64Key: string): Promise<string> {
  const parts = encoded.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted payload format')
  }
  const key = await importAesGcmKey(base64Key, ['decrypt'])
  const iv = fromBase64Url(parts[1]!)
  const ciphertext = fromBase64Url(parts[2]!)
  const plainBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext)
  return bytesToUtf8(plainBuffer)
}
