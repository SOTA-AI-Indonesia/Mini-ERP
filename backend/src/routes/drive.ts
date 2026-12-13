import { Hono } from 'hono'
import { GoogleInvalidGrantError, refreshGoogleAccessToken } from '../lib/google.ts'
import { requireRole, requireSession } from '../middleware/auth.ts'
import type { AppEnv, UserRow } from '../types.ts'

const GOOGLE_DRIVE_UPLOAD_ENDPOINT =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart'

export const driveRoutes = new Hono<AppEnv>()
  // RBAC: strictly owner-only; blocks operator from all Google Drive appDataFolder endpoints
  .use('*', requireSession, requireRole('owner'))

  /**
   * Check owner's Google Drive backup authorization status (GET /api/drive/status)
   */
  .get('/status', async (c) => {
    const authUser = c.get('authUser')!
    const user = await c.env.DB.prepare(
      'SELECT drive_backup_status, enc_google_refresh_token FROM users WHERE id = ?'
    )
      .bind(authUser.userId)
      .first<Pick<UserRow, 'drive_backup_status' | 'enc_google_refresh_token'>>()

    if (!user) {
      return c.json({ error: 'user_not_found', message: 'User tidak ditemukan' }, 404)
    }

    return c.json({
      drive_backup_status: user.drive_backup_status,
      has_refresh_token: Boolean(user.enc_google_refresh_token),
    })
  })

  /**
   * Backup business snapshot to owner's Google Drive Private AppData Folder (POST /api/drive/backup)
   * Handles Google `invalid_grant` separately by flagging `drive_backup_status = 'reauth_required'`
   * WITHOUT terminating the user's Mini-ERP session (never returns 401).
   */
  .post('/backup', async (c) => {
    const authUser = c.get('authUser')!
    const body = await c.req
      .json<{ filename?: string; snapshot?: unknown }>()
      .catch(() => null)

    if (!body || body.snapshot === undefined) {
      return c.json({ error: 'invalid_payload', message: 'Payload snapshot wajib diisi' }, 400)
    }

    const user = await c.env.DB.prepare(
      'SELECT enc_google_refresh_token, drive_backup_status FROM users WHERE id = ?'
    )
      .bind(authUser.userId)
      .first<Pick<UserRow, 'enc_google_refresh_token' | 'drive_backup_status'>>()

    if (!user?.enc_google_refresh_token) {
      return c.json(
        {
          error: 'drive_reauth_required',
          code: 'MISSING_DRIVE_TOKEN',
          message: 'Token Google Drive belum tersedia. Silakan otorisasi ulang Google Drive.',
        },
        409
      )
    }

    let accessToken: string
    try {
      const refreshed = await refreshGoogleAccessToken({
        encryptedRefreshToken: user.enc_google_refresh_token,
        encryptionKey: c.env.ENCRYPTION_KEY,
        clientId: c.env.GOOGLE_CLIENT_ID,
        clientSecret: c.env.GOOGLE_CLIENT_SECRET,
      })
      accessToken = refreshed.accessToken
    } catch (err) {
      if (err instanceof GoogleInvalidGrantError) {
        // Mark backup as needing re-authorization WITHOUT revoking ERP session
        await c.env.DB.prepare(
          `UPDATE users
           SET drive_backup_status = 'reauth_required', updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(authUser.userId)
          .run()

        console.warn(
          JSON.stringify({
            message: 'google_drive_invalid_grant',
            userId: authUser.userId,
          })
        )

        return c.json(
          {
            error: 'drive_reauth_required',
            code: 'GOOGLE_INVALID_GRANT',
            drive_backup_status: 'reauth_required',
            message:
              'Akses Google Drive dicabut oleh pengguna. Sesi ERP tetap aktif; silakan otorisasi ulang backup Google Drive.',
          },
          409
        )
      }
      throw err
    }

    const fileName =
      typeof body.filename === 'string' && body.filename.trim().length > 0
        ? body.filename.trim().slice(0, 120)
        : `waskitadolan-backup-${new Date().toISOString().slice(0, 10)}.json`

    const boundary = `waskit_${crypto.randomUUID().replace(/-/g, '')}`
    const metadata = JSON.stringify({
      name: fileName,
      parents: ['appDataFolder'],
      mimeType: 'application/json',
    })
    const content = JSON.stringify(body.snapshot)

    const multipartBody = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      metadata,
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      content,
      `--${boundary}--`,
    ].join('\r\n')

    const uploadRes = await fetch(GOOGLE_DRIVE_UPLOAD_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    })

    if (!uploadRes.ok) {
      const errorBody = await uploadRes.text().catch(() => '')
      console.error(
        JSON.stringify({
          message: 'google_drive_upload_failed',
          status: uploadRes.status,
          body: errorBody.slice(0, 500),
        })
      )
      return c.json(
        {
          error: 'drive_upload_failed',
          message: 'Gagal mengunggah backup ke Google Drive AppData Folder',
        },
        502
      )
    }

    const uploaded = (await uploadRes.json()) as { id?: string; name?: string }

    if (user.drive_backup_status !== 'connected') {
      await c.env.DB.prepare(
        `UPDATE users SET drive_backup_status = 'connected', updated_at = datetime('now') WHERE id = ?`
      )
        .bind(authUser.userId)
        .run()
    }

    return c.json({
      ok: true,
      file_id: uploaded.id ?? null,
      file_name: uploaded.name ?? fileName,
      drive_backup_status: 'connected',
    })
  })
