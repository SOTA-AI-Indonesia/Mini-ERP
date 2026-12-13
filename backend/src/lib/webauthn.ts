/**
 * WebAuthn (FIDO2 / Passkey) server-side verification using Web Crypto API
 * and minimal CBOR decoding (zero external dependencies).
 *
 * Supports:
 * - ES256 (COSE alg -7, ECDSA P-256 + SHA-256)
 * - RS256 (COSE alg -257, RSASSA-PKCS1-v1_5 + SHA-256)
 */

import { decodeCbor } from './cbor.ts'
import {
  bytesToUtf8,
  concatBytes,
  fromBase64Url,
  sha256,
  timingSafeEqualBytes,
  timingSafeEqualStrings,
  toBase64Url,
} from './crypto.ts'

export const COSE_ALG_ES256 = -7
export const COSE_ALG_RS256 = -257

export class WebAuthnError extends Error {
  readonly code: string
  readonly status: 400 | 401 | 403

  constructor(code: string, message: string, status: 400 | 401 | 403 = 400) {
    super(message)
    this.name = 'WebAuthnError'
    this.code = code
    this.status = status
  }
}

export interface RegistrationCredentialJSON {
  id: string
  rawId?: string
  type: 'public-key'
  response: {
    clientDataJSON: string
    attestationObject: string
    transports?: string[]
  }
}

export interface AuthenticationAssertionJSON {
  id: string
  rawId?: string
  type: 'public-key'
  response: {
    clientDataJSON: string
    authenticatorData: string
    signature: string
    userHandle?: string | null
  }
}

interface ParsedClientData {
  type: string
  challenge: string
  origin: string
  crossOrigin?: boolean
}

interface ParsedAuthData {
  rpIdHash: Uint8Array<ArrayBuffer>
  flags: {
    up: boolean
    uv: boolean
    be: boolean
    bs: boolean
    at: boolean
    ed: boolean
  }
  signCount: number
  credentialId?: Uint8Array<ArrayBuffer>
  cosePublicKeyBytes?: Uint8Array<ArrayBuffer>
}

export function parseClientDataJSON(clientDataBase64Url: string): {
  raw: Uint8Array<ArrayBuffer>
  parsed: ParsedClientData
} {
  const raw = fromBase64Url(clientDataBase64Url)
  let parsed: unknown
  try {
    parsed = JSON.parse(bytesToUtf8(raw))
  } catch {
    throw new WebAuthnError('INVALID_CLIENT_DATA', 'Malformed clientDataJSON')
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as ParsedClientData).type !== 'string' ||
    typeof (parsed as ParsedClientData).challenge !== 'string' ||
    typeof (parsed as ParsedClientData).origin !== 'string'
  ) {
    throw new WebAuthnError('INVALID_CLIENT_DATA', 'Missing required fields in clientDataJSON')
  }
  return { raw, parsed: parsed as ParsedClientData }
}

export function parseAuthenticatorData(authData: Uint8Array): ParsedAuthData {
  if (authData.byteLength < 37) {
    throw new WebAuthnError('INVALID_AUTH_DATA', 'authenticatorData is shorter than 37 bytes')
  }
  const view = new DataView(authData.buffer, authData.byteOffset, authData.byteLength)
  const rpIdHash = new Uint8Array(new ArrayBuffer(32))
  rpIdHash.set(authData.subarray(0, 32))

  const flagsByte = authData[32]!
  const flags = {
    up: Boolean(flagsByte & 0x01),
    uv: Boolean(flagsByte & 0x04),
    be: Boolean(flagsByte & 0x08),
    bs: Boolean(flagsByte & 0x10),
    at: Boolean(flagsByte & 0x40),
    ed: Boolean(flagsByte & 0x80),
  }

  const signCount = view.getUint32(33, false)

  if (!flags.at) {
    return { rpIdHash, flags, signCount }
  }

  // Attested Credential Data: AAGUID (16B) + credIdLen (2B) + credId + COSE Public Key
  if (authData.byteLength < 55) {
    throw new WebAuthnError('INVALID_AUTH_DATA', 'Missing attested credential data header')
  }
  const credIdLen = view.getUint16(53, false)
  const credIdEnd = 55 + credIdLen
  if (authData.byteLength <= credIdEnd) {
    throw new WebAuthnError('INVALID_AUTH_DATA', 'Truncated credential ID or public key')
  }

  const credentialId = new Uint8Array(new ArrayBuffer(credIdLen))
  credentialId.set(authData.subarray(55, credIdEnd))

  const keySlice = authData.subarray(credIdEnd)
  const cosePublicKeyBytes = new Uint8Array(new ArrayBuffer(keySlice.byteLength))
  cosePublicKeyBytes.set(keySlice)

  return { rpIdHash, flags, signCount, credentialId, cosePublicKeyBytes }
}

function coseKeyToJwk(coseBytes: Uint8Array): { jwk: JsonWebKey; algorithm: number } {
  const { value } = decodeCbor(coseBytes)
  if (!(value instanceof Map)) {
    throw new WebAuthnError('INVALID_COSE_KEY', 'COSE public key must be a CBOR map')
  }

  const kty = value.get(1)
  const alg = value.get(3)

  // EC2 (P-256 / ES256)
  if (kty === 2 && alg === COSE_ALG_ES256) {
    const crv = value.get(-1)
    const x = value.get(-2)
    const y = value.get(-3)
    if (crv !== 1 || !(x instanceof Uint8Array) || !(y instanceof Uint8Array)) {
      throw new WebAuthnError('UNSUPPORTED_KEY', 'Only P-256 EC2 keys are supported for ES256')
    }
    return {
      algorithm: COSE_ALG_ES256,
      jwk: {
        kty: 'EC',
        crv: 'P-256',
        x: toBase64Url(x),
        y: toBase64Url(y),
        ext: true,
      },
    }
  }

  // RSA (RS256)
  if (kty === 3 && alg === COSE_ALG_RS256) {
    const n = value.get(-1)
    const e = value.get(-2)
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array)) {
      throw new WebAuthnError('INVALID_COSE_KEY', 'Invalid RSA COSE key parameters')
    }
    return {
      algorithm: COSE_ALG_RS256,
      jwk: {
        kty: 'RSA',
        n: toBase64Url(n),
        e: toBase64Url(e),
        ext: true,
      },
    }
  }

  throw new WebAuthnError(
    'UNSUPPORTED_ALGORITHM',
    `Unsupported COSE key type (${String(kty)}) or algorithm (${String(alg)})`
  )
}

async function importWebAuthnPublicKey(jwk: JsonWebKey, algorithm: number): Promise<CryptoKey> {
  if (algorithm === COSE_ALG_ES256) {
    return crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    )
  }
  if (algorithm === COSE_ALG_RS256) {
    return crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    )
  }
  throw new WebAuthnError('UNSUPPORTED_ALGORITHM', `Unsupported WebAuthn algorithm: ${algorithm}`)
}

/**
 * Converts an ASN.1 DER-encoded ECDSA signature into raw 64-byte IEEE P1363 (r || s)
 * format required by Web Crypto API's crypto.subtle.verify for ECDSA P-256.
 */
function derToP1363(der: Uint8Array, coordinateLength = 32): Uint8Array<ArrayBuffer> {
  if (der.byteLength < 8 || der[0] !== 0x30) {
    throw new WebAuthnError('INVALID_SIGNATURE', 'Invalid ASN.1 DER ECDSA signature header')
  }

  let offset = 2
  // Handle long-form DER sequence length (>127 bytes)
  if (der[1]! & 0x80) {
    const lenBytes = der[1]! & 0x7f
    offset = 2 + lenBytes
  }

  const readInteger = (): Uint8Array => {
    if (offset + 2 > der.byteLength || der[offset] !== 0x02) {
      throw new WebAuthnError('INVALID_SIGNATURE', 'Expected ASN.1 INTEGER in ECDSA signature')
    }
    const len = der[offset + 1]!
    offset += 2
    if (offset + len > der.byteLength) {
      throw new WebAuthnError('INVALID_SIGNATURE', 'Truncated ASN.1 INTEGER in ECDSA signature')
    }
    let slice = der.subarray(offset, offset + len)
    offset += len
    // Strip leading zero padding byte used for positive sign in ASN.1
    while (slice.length > coordinateLength && slice[0] === 0x00) {
      slice = slice.subarray(1)
    }
    if (slice.length > coordinateLength) {
      throw new WebAuthnError('INVALID_SIGNATURE', 'ECDSA integer exceeds curve coordinate size')
    }
    return slice
  }

  const r = readInteger()
  const s = readInteger()

  const raw = new Uint8Array(new ArrayBuffer(coordinateLength * 2))
  raw.set(r, coordinateLength - r.length)
  raw.set(s, coordinateLength * 2 - s.length)
  return raw
}

export async function verifyRegistrationResponse(params: {
  credential: RegistrationCredentialJSON
  expectedChallenge: string
  expectedOrigin: string
  expectedRpId: string
}): Promise<{
  credentialId: string
  publicKeyJwk: string
  algorithm: number
  counter: number
  transports: string[]
}> {
  const { credential, expectedChallenge, expectedOrigin, expectedRpId } = params

  if (credential.type !== 'public-key') {
    throw new WebAuthnError('INVALID_CREDENTIAL_TYPE', 'Credential type must be public-key')
  }

  const { parsed: clientData } = parseClientDataJSON(credential.response.clientDataJSON)

  if (clientData.type !== 'webauthn.create') {
    throw new WebAuthnError('INVALID_TYPE', 'clientDataJSON.type must be webauthn.create')
  }
  if (!(await timingSafeEqualStrings(clientData.challenge, expectedChallenge))) {
    throw new WebAuthnError('CHALLENGE_MISMATCH', 'WebAuthn challenge mismatch')
  }
  if (clientData.origin !== expectedOrigin) {
    throw new WebAuthnError('ORIGIN_MISMATCH', 'WebAuthn origin mismatch')
  }

  const attestationBytes = fromBase64Url(credential.response.attestationObject)
  const { value: attObj } = decodeCbor(attestationBytes)
  if (!(attObj instanceof Map)) {
    throw new WebAuthnError('INVALID_ATTESTATION', 'attestationObject must be a CBOR map')
  }

  const authDataBytes = attObj.get('authData')
  if (!(authDataBytes instanceof Uint8Array)) {
    throw new WebAuthnError('INVALID_ATTESTATION', 'Missing authData in attestationObject')
  }

  const authData = parseAuthenticatorData(authDataBytes)
  const expectedRpIdHash = await sha256(expectedRpId)
  if (!timingSafeEqualBytes(authData.rpIdHash, expectedRpIdHash)) {
    throw new WebAuthnError('RP_ID_MISMATCH', 'WebAuthn rpIdHash mismatch')
  }
  if (!authData.flags.up) {
    throw new WebAuthnError('USER_NOT_PRESENT', 'User presence (UP) flag not set')
  }
  if (!authData.flags.uv) {
    throw new WebAuthnError('USER_NOT_VERIFIED', 'User verification (UV) flag is required')
  }
  if (!authData.flags.at || !authData.credentialId || !authData.cosePublicKeyBytes) {
    throw new WebAuthnError('MISSING_CREDENTIAL_DATA', 'Attested credential data missing')
  }

  const extractedCredentialId = toBase64Url(authData.credentialId)
  if (extractedCredentialId !== credential.id) {
    throw new WebAuthnError('CREDENTIAL_ID_MISMATCH', 'Credential ID does not match authData')
  }

  const { jwk, algorithm } = coseKeyToJwk(authData.cosePublicKeyBytes)
  // Validate the key can be imported into Web Crypto before persisting
  await importWebAuthnPublicKey(jwk, algorithm)

  const transports = Array.isArray(credential.response.transports)
    ? credential.response.transports.filter((t): t is string => typeof t === 'string')
    : []

  return {
    credentialId: extractedCredentialId,
    publicKeyJwk: JSON.stringify(jwk),
    algorithm,
    counter: authData.signCount,
    transports,
  }
}

export async function verifyAuthenticationResponse(params: {
  assertion: AuthenticationAssertionJSON
  expectedChallenge: string
  expectedOrigin: string
  expectedRpId: string
  storedPublicKeyJwk: string
  storedAlgorithm: number
  storedCounter: number
}): Promise<{ newCounter: number }> {
  const {
    assertion,
    expectedChallenge,
    expectedOrigin,
    expectedRpId,
    storedPublicKeyJwk,
    storedAlgorithm,
    storedCounter,
  } = params

  if (assertion.type !== 'public-key') {
    throw new WebAuthnError('INVALID_CREDENTIAL_TYPE', 'Assertion type must be public-key')
  }

  const { raw: clientDataRaw, parsed: clientData } = parseClientDataJSON(
    assertion.response.clientDataJSON
  )

  if (clientData.type !== 'webauthn.get') {
    throw new WebAuthnError('INVALID_TYPE', 'clientDataJSON.type must be webauthn.get')
  }
  if (!(await timingSafeEqualStrings(clientData.challenge, expectedChallenge))) {
    throw new WebAuthnError('CHALLENGE_MISMATCH', 'WebAuthn challenge mismatch', 401)
  }
  if (clientData.origin !== expectedOrigin) {
    throw new WebAuthnError('ORIGIN_MISMATCH', 'WebAuthn origin mismatch', 401)
  }

  const authDataRaw = fromBase64Url(assertion.response.authenticatorData)
  const authData = parseAuthenticatorData(authDataRaw)

  const expectedRpIdHash = await sha256(expectedRpId)
  if (!timingSafeEqualBytes(authData.rpIdHash, expectedRpIdHash)) {
    throw new WebAuthnError('RP_ID_MISMATCH', 'WebAuthn rpIdHash mismatch', 401)
  }
  if (!authData.flags.up) {
    throw new WebAuthnError('USER_NOT_PRESENT', 'User presence (UP) flag not set', 401)
  }
  if (!authData.flags.uv) {
    throw new WebAuthnError('USER_NOT_VERIFIED', 'User verification (UV) flag is required', 401)
  }

  // Verify cryptographic signature over authenticatorData || SHA-256(clientDataJSON)
  const clientDataHash = await sha256(clientDataRaw)
  const signedData = concatBytes(authDataRaw, clientDataHash)
  const signatureBytes = fromBase64Url(assertion.response.signature)

  const jwk = JSON.parse(storedPublicKeyJwk) as JsonWebKey
  const publicKey = await importWebAuthnPublicKey(jwk, storedAlgorithm)

  let isValid = false
  if (storedAlgorithm === COSE_ALG_ES256) {
    const rawSig = derToP1363(signatureBytes, 32)
    isValid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      rawSig,
      signedData
    )
  } else if (storedAlgorithm === COSE_ALG_RS256) {
    isValid = await crypto.subtle.verify(
      { name: 'RSASSA-PKCS1-v1_5' },
      publicKey,
      signatureBytes,
      signedData
    )
  } else {
    throw new WebAuthnError('UNSUPPORTED_ALGORITHM', `Unsupported algorithm: ${storedAlgorithm}`)
  }

  if (!isValid) {
    throw new WebAuthnError('INVALID_SIGNATURE', 'WebAuthn signature verification failed', 401)
  }

  // Clone detection: per WebAuthn spec, if either stored or new signCount > 0,
  // the new counter MUST strictly increase.
  const newCounter = authData.signCount
  if ((storedCounter > 0 || newCounter > 0) && newCounter <= storedCounter) {
    throw new WebAuthnError(
      'CREDENTIAL_CLONED',
      'Signature counter did not advance; possible cloned credential',
      403
    )
  }

  return { newCounter }
}
