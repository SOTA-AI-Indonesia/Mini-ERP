import { Hono } from 'hono'
import { randomBase64Url } from '../lib/crypto.ts'
import { getRpConfig } from '../lib/session.ts'
import {
  parseClientDataJSON,
  verifyAuthenticationResponse,
  type AuthenticationAssertionJSON,
} from '../lib/webauthn.ts'
import { requireSession } from '../middleware/auth.ts'
import type {
  AppEnv,
  WebAuthnChallengeRow,
  WebAuthnCredentialRow,
} from '../types.ts'

const CLOSING_CHALLENGE_TTL_MS = 3 * 60 * 1000 // 3 minutes (strict Step-Up TTL)

interface ClosingBatchRow {
  closing_batch_id: string
  user_id: string
  log_count: number
  synced_at: string
}

export const closingRoutes = new Hono<AppEnv>()
  .use('*', requireSession)

  /**
   * Step-Up Challenge untuk "Tutup Buku" (POST /api/closing/challenge)
   * Issues a short-lived challenge bound to the authenticated user with purpose='tutup_buku'.
   */
  .post('/challenge', async (c) => {
    const authUser = c.get('authUser')!
    const { rpId } = getRpConfig(c)

    const creds = await c.env.DB.prepare(
      'SELECT credential_id, transports FROM webauthn_credentials WHERE user_id = ?'
    )
      .bind(authUser.userId)
      .all<Pick<WebAuthnCredentialRow, 'credential_id' | 'transports'>>()

    if (creds.results.length === 0) {
      return c.json(
        { error: 'no_passkey_registered', message: 'Tidak ada Passkey terdaftar untuk akun ini' },
        400
      )
    }

    const challenge = randomBase64Url(32)
    const nowMs = Date.now()
    const expiresAt = nowMs + CLOSING_CHALLENGE_TTL_MS

    await c.env.DB.prepare(
      `INSERT INTO webauthn_challenges (challenge, user_id, purpose, expires_at)
       VALUES (?, ?, 'tutup_buku', ?)`
    )
      .bind(challenge, authUser.userId, expiresAt)
      .run()

    c.executionCtx.waitUntil(
      c.env.DB.prepare('DELETE FROM webauthn_challenges WHERE expires_at < ?').bind(nowMs).run()
    )

    const allowCredentials = creds.results.map((cred) => ({
      id: cred.credential_id,
      type: 'public-key' as const,
      transports: cred.transports
        ? (JSON.parse(cred.transports) as ('ble' | 'hybrid' | 'internal' | 'nfc' | 'usb')[])
        : undefined,
    }))

    return c.json({
      challenge,
      rpId,
      timeout: CLOSING_CHALLENGE_TTL_MS,
      userVerification: 'required' as const,
      allowCredentials,
    })
  })

  /**
   * Step-Up Auth + Idempotent Closing Sync (POST /api/closing/sync)
   * 1. Checks Idempotency Key (closing_batch_id) first to prevent duplicate sales logs on network retry.
   * 2. Verifies fresh WebAuthn assertion with purpose='tutup_buku' and userVerification='required'.
   * 3. Atomically writes closing_batches + sales_logs + updated credential counter via D1 batch.
   */
  .post('/sync', async (c) => {
    const authUser = c.get('authUser')!
    const body = await c.req
      .json<{
        closing_batch_id?: string
        webauthn_assertion?: AuthenticationAssertionJSON
        sales_logs?: unknown[]
      }>()
      .catch(() => null)

    if (!body || typeof body.closing_batch_id !== 'string' || body.closing_batch_id.trim().length < 8) {
      return c.json(
        { error: 'invalid_closing_batch_id', message: 'closing_batch_id (UUID) wajib diisi' },
        400
      )
    }

    const closingBatchId = body.closing_batch_id.trim()

    // Idempotency check: if this batch was already committed by this user, return 200 OK immediately
    const existingBatch = await c.env.DB.prepare(
      'SELECT closing_batch_id, user_id, log_count, synced_at FROM closing_batches WHERE closing_batch_id = ?'
    )
      .bind(closingBatchId)
      .first<ClosingBatchRow>()

    if (existingBatch) {
      if (existingBatch.user_id !== authUser.userId) {
        return c.json(
          { error: 'batch_id_conflict', message: 'closing_batch_id sudah digunakan oleh user lain' },
          409
        )
      }
      return c.json({
        ok: true,
        idempotent: true,
        closing_batch_id: existingBatch.closing_batch_id,
        synced_count: existingBatch.log_count,
        synced_at: existingBatch.synced_at,
      })
    }

    if (!Array.isArray(body.sales_logs)) {
      return c.json({ error: 'invalid_sales_logs', message: 'sales_logs harus berupa array' }, 400)
    }

    const assertion = body.webauthn_assertion
    if (
      !assertion?.id ||
      !assertion.response?.clientDataJSON ||
      !assertion.response?.authenticatorData ||
      !assertion.response?.signature
    ) {
      return c.json(
        {
          error: 'step_up_required',
          message: 'Verifikasi biometrik (WebAuthn assertion) wajib disertakan untuk Tutup Buku',
        },
        403
      )
    }

    const { parsed: clientData } = parseClientDataJSON(assertion.response.clientDataJSON)
    const nowMs = Date.now()

    const storedChallenge = await c.env.DB.prepare(
      `SELECT challenge, user_id, purpose, expires_at
       FROM webauthn_challenges
       WHERE challenge = ? AND user_id = ? AND purpose = 'tutup_buku'`
    )
      .bind(clientData.challenge, authUser.userId)
      .first<WebAuthnChallengeRow>()

    if (!storedChallenge || storedChallenge.expires_at < nowMs) {
      return c.json(
        {
          error: 'step_up_challenge_invalid',
          message: 'Challenge Tutup Buku tidak valid atau kedaluwarsa',
        },
        403
      )
    }

    // Consume single-use Step-Up challenge
    await c.env.DB.prepare('DELETE FROM webauthn_challenges WHERE challenge = ?')
      .bind(storedChallenge.challenge)
      .run()

    const cred = await c.env.DB.prepare(
      'SELECT * FROM webauthn_credentials WHERE credential_id = ? AND user_id = ?'
    )
      .bind(assertion.id, authUser.userId)
      .first<WebAuthnCredentialRow>()

    if (!cred) {
      return c.json(
        { error: 'credential_not_found', message: 'Passkey tidak cocok dengan pengguna yang login' },
        403
      )
    }

    const { origin, rpId } = getRpConfig(c)
    const { newCounter } = await verifyAuthenticationResponse({
      assertion,
      expectedChallenge: storedChallenge.challenge,
      expectedOrigin: origin,
      expectedRpId: rpId,
      storedPublicKeyJwk: cred.public_key,
      storedAlgorithm: cred.algorithm,
      storedCounter: cred.counter,
    })

    // Atomic D1 batch transaction for counter update + closing_batch + sales_logs
    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare(
        'UPDATE webauthn_credentials SET counter = ? WHERE credential_id = ?'
      ).bind(newCounter, cred.credential_id),
      c.env.DB.prepare(
        `INSERT INTO closing_batches (closing_batch_id, user_id, log_count)
         VALUES (?, ?, ?)`
      ).bind(closingBatchId, authUser.userId, body.sales_logs.length),
    ]

    for (const log of body.sales_logs) {
      const logId =
        typeof log === 'object' &&
        log !== null &&
        typeof (log as Record<string, unknown>).id === 'string' &&
        (log as Record<string, string>).id.trim().length > 0
          ? (log as Record<string, string>).id.trim()
          : crypto.randomUUID()

      statements.push(
        c.env.DB.prepare(
          `INSERT INTO sales_logs (id, closing_batch_id, user_id, payload_json)
           VALUES (?, ?, ?, ?)`
        ).bind(logId, closingBatchId, authUser.userId, JSON.stringify(log))
      )
    }

    await c.env.DB.batch(statements)

    return c.json({
      ok: true,
      idempotent: false,
      closing_batch_id: closingBatchId,
      synced_count: body.sales_logs.length,
    })
  })
