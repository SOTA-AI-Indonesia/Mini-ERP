import { createMiddleware } from 'hono/factory'
import { getCookie } from 'hono/cookie'
import { verify } from 'hono/jwt'
import { ACCESS_COOKIE, ONBOARDING_COOKIE } from '../lib/session.ts'
import type { AppEnv, UserRole, UserRow } from '../types.ts'

/**
 * Restricts access strictly to users holding a valid Onboarding Cookie
 * (only permitted on /api/auth/webauthn/register/* endpoints).
 */
export const requireOnboarding = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, ONBOARDING_COOKIE)
  if (!token) {
    return c.json({ error: 'onboarding_required', message: 'Onboarding cookie missing' }, 401)
  }

  let payload: Record<string, unknown>
  try {
    payload = (await verify(token, c.env.JWT_SECRET, 'HS256')) as Record<string, unknown>
  } catch {
    return c.json({ error: 'invalid_onboarding_token', message: 'Invalid or expired onboarding token' }, 401)
  }

  if (payload.purpose !== 'onboarding' || typeof payload.sub !== 'string') {
    return c.json({ error: 'invalid_onboarding_token', message: 'Token is not an onboarding token' }, 401)
  }

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(payload.sub)
    .first<UserRow>()

  if (!user || user.status !== 'onboarding') {
    return c.json({ error: 'onboarding_invalid_state', message: 'User is not in onboarding state' }, 403)
  }

  c.set('onboardingUser', user)
  await next()
})

/**
 * Validates the HttpOnly JWT Access Token cookie for authenticated ERP routes.
 * Returns 401 Unauthorized on expiry/invalidity so the FE Fetch Wrapper can call /api/auth/refresh.
 */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, ACCESS_COOKIE)
  if (!token) {
    return c.json({ error: 'unauthorized', message: 'Session cookie missing' }, 401)
  }

  let payload: Record<string, unknown>
  try {
    payload = (await verify(token, c.env.JWT_SECRET, 'HS256')) as Record<string, unknown>
  } catch {
    return c.json({ error: 'token_expired_or_invalid', message: 'Access token expired or invalid' }, 401)
  }

  if (
    payload.purpose !== 'access' ||
    typeof payload.sub !== 'string' ||
    (payload.role !== 'owner' && payload.role !== 'operator') ||
    typeof payload.email !== 'string' ||
    typeof payload.name !== 'string'
  ) {
    return c.json({ error: 'invalid_token', message: 'Malformed session token' }, 401)
  }

  c.set('authUser', {
    userId: payload.sub,
    role: payload.role,
    email: payload.email,
    name: payload.name,
  })

  await next()
})

/**
 * Role-Based Access Control (RBAC) middleware.
 * Used to block `operator` from all Google Drive (`appDataFolder`) endpoints.
 */
export function requireRole(...allowedRoles: UserRole[]) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const authUser = c.get('authUser')
    if (!authUser) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401)
    }
    if (!allowedRoles.includes(authUser.role)) {
      return c.json(
        {
          error: 'forbidden',
          message: `Role '${authUser.role}' is not permitted to access this resource`,
        },
        403
      )
    }
    await next()
  })
}
