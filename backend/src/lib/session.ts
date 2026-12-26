import type { Context } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'
import { sign } from 'hono/jwt'
import type { AppEnv, UserRole } from '../types.ts'
import { randomBase64Url, sha256Base64Url } from './crypto.ts'

export const REG_INIT_COOKIE = 'waskit_reg_init'
export const ONBOARDING_COOKIE = 'waskit_onboarding'
export const ACCESS_COOKIE = 'waskit_access'
export const REFRESH_COOKIE = 'waskit_refresh'

export const REG_INIT_TTL_SECONDS = 10 * 60 // 10 minutes
export const ONBOARDING_TTL_SECONDS = 15 * 60 // 15 minutes
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60 // 15 minutes
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60 // 30 days

export function isSecureRequest(c: Context): boolean {
  return new URL(c.req.url).protocol === 'https:'
}

export function getRpConfig(c: Context<AppEnv>): {
  origin: string
  rpId: string
  rpName: string
} {
  const url = new URL(c.req.url)
  const forwardedHost = c.req.header('x-forwarded-host')?.split(',')[0]?.trim()
  const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim()

  // Hanya pakai X-Forwarded-Host saat local dev (localhost/127.0.0.1) di belakang Vite proxy
  const isLocalProxy =
    (url.hostname === 'localhost' || url.hostname === '127.0.0.1') &&
    Boolean(forwardedHost) &&
    /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(forwardedHost!)

  const origin = isLocalProxy
    ? `${forwardedProto === 'https' ? 'https' : 'http'}://${forwardedHost}`
    : url.origin
  const hostname = isLocalProxy ? forwardedHost!.split(':')[0]! : url.hostname

  return {
    origin,
    rpId: c.env.RP_ID?.trim() || hostname,
    rpName: c.env.RP_NAME?.trim() || 'WaskitAdolan Mini-ERP',
  }
}

export async function issueOnboardingCookie(c: Context<AppEnv>, userId: string): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000)
  const token = await sign(
    {
      sub: userId,
      purpose: 'onboarding',
      iat: nowSec,
      exp: nowSec + ONBOARDING_TTL_SECONDS,
    },
    c.env.JWT_SECRET,
    'HS256'
  )

  setCookie(c, ONBOARDING_COOKIE, token, {
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: 'Lax',
    path: '/api/auth/webauthn/register',
    maxAge: ONBOARDING_TTL_SECONDS,
  })
}

export function clearOnboardingCookie(c: Context<AppEnv>): void {
  deleteCookie(c, ONBOARDING_COOKIE, {
    path: '/api/auth/webauthn/register',
    secure: isSecureRequest(c),
    sameSite: 'Lax',
  })
}

export async function issueSessionCookies(
  c: Context<AppEnv>,
  user: { id: string; role: UserRole; email: string; name: string },
  deviceId?: string | null
): Promise<void> {
  const nowMs = Date.now()
  const nowSec = Math.floor(nowMs / 1000)

  const accessToken = await sign(
    {
      sub: user.id,
      role: user.role,
      email: user.email,
      name: user.name,
      purpose: 'access',
      iat: nowSec,
      exp: nowSec + ACCESS_TOKEN_TTL_SECONDS,
    },
    c.env.JWT_SECRET,
    'HS256'
  )

  const rawRefreshToken = randomBase64Url(32)
  const tokenHash = await sha256Base64Url(rawRefreshToken)
  const expiresAtMs = nowMs + REFRESH_TOKEN_TTL_SECONDS * 1000

  await c.env.DB.prepare(
    `INSERT INTO refresh_tokens (token_hash, user_id, device_id, expires_at, revoked_at)
     VALUES (?, ?, ?, ?, NULL)`
  )
    .bind(tokenHash, user.id, deviceId ?? null, expiresAtMs)
    .run()

  const secure = isSecureRequest(c)

  setCookie(c, ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/',
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
  })

  setCookie(c, REFRESH_COOKIE, rawRefreshToken, {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/api/auth',
    maxAge: REFRESH_TOKEN_TTL_SECONDS,
  })
}

export function clearSessionCookies(c: Context<AppEnv>): void {
  const secure = isSecureRequest(c)
  deleteCookie(c, ACCESS_COOKIE, { path: '/', secure, sameSite: 'Lax' })
  deleteCookie(c, REFRESH_COOKIE, { path: '/api/auth', secure, sameSite: 'Lax' })
  clearOnboardingCookie(c)
}
