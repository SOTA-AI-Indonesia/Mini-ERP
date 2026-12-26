import { verifyWithJwks } from 'hono/jwt'
import type { UserRole } from '../types.ts'
import { decryptAesGcm } from './crypto.ts'

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const GOOGLE_JWKS_URI = 'https://www.googleapis.com/oauth2/v3/certs'
const GOOGLE_DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata'

export class GoogleOAuthError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'GoogleOAuthError'
    this.code = code
  }
}

export class GoogleInvalidGrantError extends GoogleOAuthError {
  constructor(message = 'Google Drive access was revoked or expired (invalid_grant)') {
    super('GOOGLE_INVALID_GRANT', message)
    this.name = 'GoogleInvalidGrantError'
  }
}

export function buildGoogleAuthUrl(params: {
  clientId: string
  redirectUri: string
  state: string
  codeChallenge: string
  loginHint: string
  role: UserRole
}): string {
  const scope =
    params.role === 'owner'
      ? `openid email profile ${GOOGLE_DRIVE_APPDATA_SCOPE}`
      : 'openid email profile'

  const query = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    response_type: 'code',
    scope,
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: 'S256',
    login_hint: params.loginHint,
  })

  if (params.role === 'owner') {
    query.set('access_type', 'offline')
    query.set('prompt', 'consent')
  }

  return `${GOOGLE_AUTH_ENDPOINT}?${query.toString()}`
}

export interface GoogleTokenResponse {
  access_token: string
  expires_in: number
  id_token?: string
  refresh_token?: string
  scope?: string
  token_type: string
}

export async function exchangeGoogleCode(params: {
  code: string
  codeVerifier: string
  clientId: string
  clientSecret: string
  redirectUri: string
}): Promise<GoogleTokenResponse> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    code_verifier: params.codeVerifier,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    redirect_uri: params.redirectUri,
  })

  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })

  const data = (await response.json()) as Partial<GoogleTokenResponse> & {
    error?: string
    error_description?: string
  }

  if (!response.ok || !data.access_token) {
    throw new GoogleOAuthError(
      data.error ?? 'GOOGLE_TOKEN_EXCHANGE_FAILED',
      data.error_description ?? 'Failed to exchange Google authorization code'
    )
  }

  return data as GoogleTokenResponse
}

export interface VerifiedGoogleIdToken {
  sub: string
  email: string
  email_verified: boolean
  name?: string
}

const CLOCK_SKEW_SECONDS = 60

export async function verifyGoogleIdToken(
  idToken: string,
  clientId: string
): Promise<VerifiedGoogleIdToken> {
  const payload = await verifyWithJwks(idToken, {
    jwks_uri: GOOGLE_JWKS_URI,
    allowedAlgorithms: ['RS256'],
    verification: {
      iss: /^(https:\/\/)?accounts\.google\.com$/,
      aud: clientId,
      exp: true,
      iat: false,
    },
  })

  const nowSec = Math.floor(Date.now() / 1000)
  if (typeof payload.iat === 'number' && payload.iat > nowSec + CLOCK_SKEW_SECONDS) {
    throw new GoogleOAuthError('INVALID_ID_TOKEN', 'Google id_token iat is too far in the future')
  }

  if (typeof payload.sub !== 'string' || typeof payload.email !== 'string') {
    throw new GoogleOAuthError('INVALID_ID_TOKEN', 'Google id_token missing sub or email claim')
  }

  return {
    sub: payload.sub,
    email: payload.email.toLowerCase(),
    email_verified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : undefined,
  }
}

/**
 * Refreshes an owner's Google Access Token for Drive AppData backup.
 * Explicitly separates `invalid_grant` so the caller can flag backup re-auth
 * without invalidating the user's Mini-ERP session.
 */
export async function refreshGoogleAccessToken(params: {
  encryptedRefreshToken: string
  encryptionKey: string
  clientId: string
  clientSecret: string
}): Promise<{ accessToken: string; expiresIn: number }> {
  const refreshToken = await decryptAesGcm(params.encryptedRefreshToken, params.encryptionKey)

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: params.clientId,
    client_secret: params.clientSecret,
  })

  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })

  const data = (await response.json()) as {
    access_token?: string
    expires_in?: number
    error?: string
    error_description?: string
  }

  if (!response.ok || !data.access_token) {
    if (data.error === 'invalid_grant') {
      throw new GoogleInvalidGrantError(data.error_description)
    }
    throw new GoogleOAuthError(
      data.error ?? 'GOOGLE_REFRESH_FAILED',
      data.error_description ?? 'Failed to refresh Google access token'
    )
  }

  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in ?? 3600,
  }
}
