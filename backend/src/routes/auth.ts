import { Hono } from 'hono'
import { deleteCookie, getCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import {
  encryptAesGcm,
  randomBase64Url,
  sha256Base64Url,
  timingSafeEqualStrings,
  toBase64Url,
  utf8ToBytes,
} from '../lib/crypto.ts'
import {
  buildGoogleAuthUrl,
  exchangeGoogleCode,
  GoogleOAuthError,
  verifyGoogleIdToken,
} from '../lib/google.ts'
import {
  clearOnboardingCookie,
  clearSessionCookies,
  getRpConfig,
  isSecureRequest,
  issueOnboardingCookie,
  issueSessionCookies,
  REFRESH_COOKIE,
  REG_INIT_COOKIE,
  REG_INIT_TTL_SECONDS,
} from '../lib/session.ts'
import {
  COSE_ALG_ES256,
  COSE_ALG_RS256,
  parseClientDataJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationAssertionJSON,
  type RegistrationCredentialJSON,
} from '../lib/webauthn.ts'
import { requireOnboarding, requireSession } from '../middleware/auth.ts'
import type {
  AppEnv,
  RefreshTokenRow,
  UserRole,
  UserRow,
  WebAuthnChallengeRow,
  WebAuthnCredentialRow,
} from '../types.ts'

const CHALLENGE_TTL_MS = 5 * 60 * 1000 // 5 minutes
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const WHATSAPP_REGEX = /^\+?[0-9]{8,16}$/

interface RegInitPayload {
  name: string
  whatsapp: string
  gmail: string
  role: UserRole
  state: string
  code_verifier: string
}

function serializePublicUser(user: UserRow) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    whatsapp: user.whatsapp,
    role: user.role,
    drive_backup_status: user.drive_backup_status,
  }
}

export const authRoutes = new Hono<AppEnv>()
  /**
   * 1. Inisiasi Registrasi (POST /api/auth/register/init)
   * Validates form input, stores PKCE + state + payload in a 10-minute signed HttpOnly cookie,
   * and returns the Google OAuth URL with conditional scopes based on role.
   */
  .post('/register/init', async (c) => {
    const body = await c.req.json<Record<string, unknown>>().catch(() => null)
    if (!body || typeof body !== 'object') {
      return c.json({ error: 'invalid_json', message: 'Request body must be JSON' }, 400)
    }

    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const whatsapp =
      typeof body.whatsapp === 'string' ? body.whatsapp.replace(/[\s-]/g, '').trim() : ''
    const gmail = typeof body.gmail === 'string' ? body.gmail.trim().toLowerCase() : ''
    const role = body.role

    if (name.length < 2 || name.length > 100) {
      return c.json({ error: 'invalid_name', message: 'Nama harus antara 2 hingga 100 karakter' }, 400)
    }
    if (!WHATSAPP_REGEX.test(whatsapp)) {
      return c.json({ error: 'invalid_whatsapp', message: 'Format nomor WhatsApp tidak valid' }, 400)
    }
    if (!EMAIL_REGEX.test(gmail)) {
      return c.json({ error: 'invalid_gmail', message: 'Format alamat email/Gmail tidak valid' }, 400)
    }
    if (role !== 'owner' && role !== 'operator') {
      return c.json({ error: 'invalid_role', message: "Role harus 'owner' atau 'operator'" }, 400)
    }

    const state = randomBase64Url(32)
    const codeVerifier = randomBase64Url(32)
    const codeChallenge = await sha256Base64Url(codeVerifier)

    const payload: RegInitPayload = {
      name,
      whatsapp,
      gmail,
      role,
      state,
      code_verifier: codeVerifier,
    }

    await setSignedCookie(c, REG_INIT_COOKIE, JSON.stringify(payload), c.env.COOKIE_SECRET, {
      httpOnly: true,
      secure: isSecureRequest(c),
      sameSite: 'Lax',
      path: '/api/auth/google/callback',
      maxAge: REG_INIT_TTL_SECONDS,
    })

    const { origin } = getRpConfig(c)
    const redirectUri = `${origin}/api/auth/google/callback`

    const authUrl = buildGoogleAuthUrl({
      clientId: c.env.GOOGLE_CLIENT_ID,
      redirectUri,
      state,
      codeChallenge,
      loginHint: gmail,
      role,
    })

    return c.json({ auth_url: authUrl })
  })

  /**
   * 2. Callback Google OAuth (GET /api/auth/google/callback)
   * Verifies state, exchanges code + PKCE verifier, validates id_token & email match,
   * encrypts owner's google_refresh_token with AES-GCM, saves onboarding user in D1,
   * issues Onboarding Cookie, and redirects to /register/passkey.
   */
  .get('/google/callback', async (c) => {
    const oauthError = c.req.query('error')
    if (oauthError) {
      return c.redirect(`/daftar?error=${encodeURIComponent(oauthError)}`, 302)
    }

    const code = c.req.query('code')
    const state = c.req.query('state')
    if (!code || !state) {
      return c.json({ error: 'missing_oauth_params', message: 'Missing code or state parameter' }, 400)
    }

    const signedPayload = await getSignedCookie(c, c.env.COOKIE_SECRET, REG_INIT_COOKIE)
    deleteCookie(c, REG_INIT_COOKIE, {
      path: '/api/auth/google/callback',
      secure: isSecureRequest(c),
      sameSite: 'Lax',
    })

    if (!signedPayload) {
      return c.json(
        { error: 'registration_expired', message: 'Sesi pendaftaran tidak ditemukan atau kedaluwarsa' },
        400
      )
    }

    let regData: RegInitPayload
    try {
      regData = JSON.parse(signedPayload) as RegInitPayload
    } catch {
      return c.json({ error: 'invalid_registration_state', message: 'Payload pendaftaran rusak' }, 400)
    }

    if (!(await timingSafeEqualStrings(state, regData.state))) {
      return c.json({ error: 'state_mismatch', message: 'OAuth state mismatch' }, 400)
    }

    const { origin } = getRpConfig(c)
    const redirectUri = `${origin}/api/auth/google/callback`

    let tokenResponse
    try {
      tokenResponse = await exchangeGoogleCode({
        code,
        codeVerifier: regData.code_verifier,
        clientId: c.env.GOOGLE_CLIENT_ID,
        clientSecret: c.env.GOOGLE_CLIENT_SECRET,
        redirectUri,
      })
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'google_code_exchange_failed',
          error: err instanceof Error ? err.message : String(err),
        })
      )
      return c.redirect('/daftar?error=google_token_exchange_failed', 302)
    }

    if (!tokenResponse.id_token) {
      return c.redirect('/daftar?error=missing_id_token', 302)
    }

    let googleUser
    try {
      googleUser = await verifyGoogleIdToken(tokenResponse.id_token, c.env.GOOGLE_CLIENT_ID)
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'google_id_token_invalid',
          error: err instanceof GoogleOAuthError ? err.code : String(err),
        })
      )
      return c.redirect('/daftar?error=invalid_id_token', 302)
    }

    if (!googleUser.email_verified || googleUser.email !== regData.gmail) {
      return c.redirect('/daftar?error=email_mismatch', 302)
    }

    let encGoogleRefreshToken: string | null = null
    let driveBackupStatus: UserRow['drive_backup_status'] = 'not_applicable'

    if (regData.role === 'owner') {
      if (tokenResponse.refresh_token) {
        encGoogleRefreshToken = await encryptAesGcm(
          tokenResponse.refresh_token,
          c.env.ENCRYPTION_KEY
        )
        driveBackupStatus = 'connected'
      } else {
        driveBackupStatus = 'reauth_required'
      }
    }

    // Use google_sub as permanent identity (never email)
    const existing = await c.env.DB.prepare('SELECT id, status FROM users WHERE google_sub = ?')
      .bind(googleUser.sub)
      .first<Pick<UserRow, 'id' | 'status'>>()

    let userId: string

    if (existing) {
      if (existing.status === 'active') {
        return c.redirect('/masuk?info=already_registered', 302)
      }
      if (existing.status === 'suspended') {
        return c.redirect('/daftar?error=account_suspended', 302)
      }
      userId = existing.id
      await c.env.DB.prepare(
        `UPDATE users
         SET name = ?, whatsapp = ?, email = ?, role = ?,
             enc_google_refresh_token = COALESCE(?, enc_google_refresh_token),
             drive_backup_status = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
        .bind(
          regData.name,
          regData.whatsapp,
          googleUser.email,
          regData.role,
          encGoogleRefreshToken,
          driveBackupStatus,
          userId
        )
        .run()
    } else {
      userId = crypto.randomUUID()
      await c.env.DB.prepare(
        `INSERT INTO users (
           id, google_sub, name, whatsapp, email, role, status,
           enc_google_refresh_token, drive_backup_status
         )
         VALUES (?, ?, ?, ?, ?, ?, 'onboarding', ?, ?)`
      )
        .bind(
          userId,
          googleUser.sub,
          regData.name,
          regData.whatsapp,
          googleUser.email,
          regData.role,
          encGoogleRefreshToken,
          driveBackupStatus
        )
        .run()
    }

    await issueOnboardingCookie(c, userId)
    return c.redirect('/daftar-perangkat', 302)
  })

  /**
   * 3a. WebAuthn Registration Options (POST /api/auth/webauthn/register/options)
   * Protected by Onboarding Cookie. Returns PublicKeyCredentialCreationOptionsJSON.
   */
  .post('/webauthn/register/options', requireOnboarding, async (c) => {
    const user = c.get('onboardingUser')!
    const { rpId, rpName } = getRpConfig(c)

    const challenge = randomBase64Url(32)
    const nowMs = Date.now()
    const expiresAt = nowMs + CHALLENGE_TTL_MS

    await c.env.DB.prepare(
      `INSERT INTO webauthn_challenges (challenge, user_id, purpose, expires_at)
       VALUES (?, ?, 'register', ?)`
    )
      .bind(challenge, user.id, expiresAt)
      .run()

    c.executionCtx.waitUntil(
      c.env.DB.prepare('DELETE FROM webauthn_challenges WHERE expires_at < ?').bind(nowMs).run()
    )

    const existingCreds = await c.env.DB.prepare(
      'SELECT credential_id, transports FROM webauthn_credentials WHERE user_id = ?'
    )
      .bind(user.id)
      .all<Pick<WebAuthnCredentialRow, 'credential_id' | 'transports'>>()

    const excludeCredentials = existingCreds.results.map((cred) => ({
      id: cred.credential_id,
      type: 'public-key' as const,
      transports: cred.transports
        ? (JSON.parse(cred.transports) as ('ble' | 'hybrid' | 'internal' | 'nfc' | 'usb')[])
        : undefined,
    }))

    return c.json({
      challenge,
      rp: {
        name: rpName,
        id: rpId,
      },
      user: {
        id: toBase64Url(utf8ToBytes(user.id)),
        name: user.email,
        displayName: user.name,
      },
      pubKeyCredParams: [
        { type: 'public-key' as const, alg: COSE_ALG_ES256 },
        { type: 'public-key' as const, alg: COSE_ALG_RS256 },
      ],
      timeout: CHALLENGE_TTL_MS,
      attestation: 'none' as const,
      excludeCredentials,
      authenticatorSelection: {
        residentKey: 'required' as const,
        requireResidentKey: true,
        userVerification: 'required' as const,
      },
    })
  })

  /**
   * 3b. WebAuthn Registration Verify (POST /api/auth/webauthn/register/verify)
   * Protected by Onboarding Cookie. Verifies attestation, persists credential,
   * activates user, clears Onboarding Cookie, and issues full Session Cookies.
   */
  .post('/webauthn/register/verify', requireOnboarding, async (c) => {
    const user = c.get('onboardingUser')!
    const body = await c.req
      .json<{ credential?: RegistrationCredentialJSON; device_name?: string }>()
      .catch(() => null)

    if (!body?.credential?.response?.clientDataJSON || !body.credential.response.attestationObject) {
      return c.json({ error: 'invalid_payload', message: 'Missing WebAuthn credential payload' }, 400)
    }

    const { parsed: clientData } = parseClientDataJSON(body.credential.response.clientDataJSON)
    const nowMs = Date.now()

    const storedChallenge = await c.env.DB.prepare(
      `SELECT challenge, user_id, purpose, expires_at
       FROM webauthn_challenges
       WHERE challenge = ? AND user_id = ? AND purpose = 'register'`
    )
      .bind(clientData.challenge, user.id)
      .first<WebAuthnChallengeRow>()

    if (!storedChallenge || storedChallenge.expires_at < nowMs) {
      return c.json(
        { error: 'challenge_invalid_or_expired', message: 'Challenge tidak valid atau kedaluwarsa' },
        400
      )
    }

    // Consume challenge immediately to prevent replay attacks
    await c.env.DB.prepare('DELETE FROM webauthn_challenges WHERE challenge = ?')
      .bind(storedChallenge.challenge)
      .run()

    const { origin, rpId } = getRpConfig(c)
    const verified = await verifyRegistrationResponse({
      credential: body.credential,
      expectedChallenge: storedChallenge.challenge,
      expectedOrigin: origin,
      expectedRpId: rpId,
    })

    const deviceName =
      typeof body.device_name === 'string' && body.device_name.trim().length > 0
        ? body.device_name.trim().slice(0, 100)
        : null

    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO webauthn_credentials (
           credential_id, user_id, public_key, algorithm, counter, transports, device_name
         )
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        verified.credentialId,
        user.id,
        verified.publicKeyJwk,
        verified.algorithm,
        verified.counter,
        JSON.stringify(verified.transports),
        deviceName
      ),
      c.env.DB.prepare(
        `UPDATE users SET status = 'active', updated_at = datetime('now') WHERE id = ?`
      ).bind(user.id),
    ])

    clearOnboardingCookie(c)
    await issueSessionCookies(c, user, verified.credentialId)

    return c.json({
      ok: true,
      user: serializePublicUser({ ...user, status: 'active' }),
    })
  })

  /**
   * 4a. Login Passkey Options (POST /api/auth/webauthn/login/options)
   * Discoverable credential (1-tap biometric login without typing email).
   */
  .post('/webauthn/login/options', async (c) => {
    const { rpId } = getRpConfig(c)
    const challenge = randomBase64Url(32)
    const nowMs = Date.now()
    const expiresAt = nowMs + CHALLENGE_TTL_MS

    await c.env.DB.prepare(
      `INSERT INTO webauthn_challenges (challenge, user_id, purpose, expires_at)
       VALUES (?, NULL, 'login', ?)`
    )
      .bind(challenge, expiresAt)
      .run()

    c.executionCtx.waitUntil(
      c.env.DB.prepare('DELETE FROM webauthn_challenges WHERE expires_at < ?').bind(nowMs).run()
    )

    return c.json({
      challenge,
      rpId,
      timeout: CHALLENGE_TTL_MS,
      userVerification: 'required' as const,
    })
  })

  /**
   * 4b. Login Passkey Verify (POST /api/auth/webauthn/login/verify)
   * Verifies assertion, enforces counter progression (clone detection),
   * and issues fresh Session Cookies.
   */
  .post('/webauthn/login/verify', async (c) => {
    const body = await c.req
      .json<{ assertion?: AuthenticationAssertionJSON; device_id?: string }>()
      .catch(() => null)

    if (
      !body?.assertion?.id ||
      !body.assertion.response?.clientDataJSON ||
      !body.assertion.response?.authenticatorData ||
      !body.assertion.response?.signature
    ) {
      return c.json({ error: 'invalid_payload', message: 'Missing WebAuthn assertion payload' }, 400)
    }

    const { parsed: clientData } = parseClientDataJSON(body.assertion.response.clientDataJSON)
    const nowMs = Date.now()

    const storedChallenge = await c.env.DB.prepare(
      `SELECT challenge, user_id, purpose, expires_at
       FROM webauthn_challenges
       WHERE challenge = ? AND purpose = 'login'`
    )
      .bind(clientData.challenge)
      .first<WebAuthnChallengeRow>()

    if (!storedChallenge || storedChallenge.expires_at < nowMs) {
      return c.json(
        { error: 'challenge_invalid_or_expired', message: 'Challenge login tidak valid atau kedaluwarsa' },
        401
      )
    }

    // Consume single-use challenge
    await c.env.DB.prepare('DELETE FROM webauthn_challenges WHERE challenge = ?')
      .bind(storedChallenge.challenge)
      .run()

    const cred = await c.env.DB.prepare(
      'SELECT * FROM webauthn_credentials WHERE credential_id = ?'
    )
      .bind(body.assertion.id)
      .first<WebAuthnCredentialRow>()

    if (!cred) {
      return c.json({ error: 'credential_not_found', message: 'Passkey tidak terdaftar' }, 401)
    }

    const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(cred.user_id)
      .first<UserRow>()

    if (!user || user.status !== 'active') {
      return c.json({ error: 'account_inactive', message: 'Akun tidak aktif' }, 403)
    }

    const { origin, rpId } = getRpConfig(c)
    const { newCounter } = await verifyAuthenticationResponse({
      assertion: body.assertion,
      expectedChallenge: storedChallenge.challenge,
      expectedOrigin: origin,
      expectedRpId: rpId,
      storedPublicKeyJwk: cred.public_key,
      storedAlgorithm: cred.algorithm,
      storedCounter: cred.counter,
    })

    await c.env.DB.prepare(
      'UPDATE webauthn_credentials SET counter = ? WHERE credential_id = ?'
    )
      .bind(newCounter, cred.credential_id)
      .run()

    const deviceId =
      typeof body.device_id === 'string' && body.device_id.trim().length > 0
        ? body.device_id.trim().slice(0, 100)
        : cred.credential_id

    await issueSessionCookies(c, user, deviceId)

    return c.json({
      ok: true,
      user: serializePublicUser(user),
    })
  })

  /**
   * 5. Session Refresh (POST /api/auth/refresh)
   * Rotates the 30-day Refresh Token and issues a new 15-minute Access Token JWT.
   * Explicitly returns 401 Unauthorized on invalid/revoked/expired refresh token
   * so the Offline-First PWA knows when to force logout.
   */
  .post('/refresh', async (c) => {
    const rawRefreshToken = getCookie(c, REFRESH_COOKIE)
    if (!rawRefreshToken) {
      clearSessionCookies(c)
      return c.json({ error: 'refresh_token_missing', message: 'Refresh token tidak ditemukan' }, 401)
    }

    const tokenHash = await sha256Base64Url(rawRefreshToken)
    const nowMs = Date.now()

    const storedToken = await c.env.DB.prepare(
      `SELECT token_hash, user_id, device_id, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = ?`
    )
      .bind(tokenHash)
      .first<RefreshTokenRow>()

    if (!storedToken || storedToken.revoked_at !== null || storedToken.expires_at <= nowMs) {
      clearSessionCookies(c)
      return c.json(
        { error: 'refresh_token_invalid', message: 'Sesi telah berakhir atau dicabut' },
        401
      )
    }

    const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(storedToken.user_id)
      .first<UserRow>()

    if (!user || user.status !== 'active') {
      clearSessionCookies(c)
      return c.json({ error: 'account_inactive', message: 'Akun tidak aktif' }, 401)
    }

    // Revoke old refresh token before issuing a rotated pair
    await c.env.DB.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ?')
      .bind(nowMs, tokenHash)
      .run()

    await issueSessionCookies(c, user, storedToken.device_id)

    return c.json({
      ok: true,
      user: serializePublicUser(user),
    })
  })

  /**
   * 6. Logout (POST /api/auth/logout)
   * Revokes refresh token in D1 and clears all auth cookies.
   */
  .post('/logout', async (c) => {
    const rawRefreshToken = getCookie(c, REFRESH_COOKIE)
    if (rawRefreshToken) {
      const tokenHash = await sha256Base64Url(rawRefreshToken)
      await c.env.DB.prepare(
        'UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL'
      )
        .bind(Date.now(), tokenHash)
        .run()
    }

    clearSessionCookies(c)
    return c.json({ ok: true })
  })

  /**
   * 7. Current User Profile (GET /api/auth/me)
   */
  .get('/me', requireSession, async (c) => {
    const authUser = c.get('authUser')!
    const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(authUser.userId)
      .first<UserRow>()

    if (!user || user.status !== 'active') {
      clearSessionCookies(c)
      return c.json({ error: 'unauthorized', message: 'Akun tidak ditemukan atau tidak aktif' }, 401)
    }

    return c.json({ user: serializePublicUser(user) })
  })
