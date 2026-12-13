import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import { WebAuthnError } from './lib/webauthn.ts'
import { authRoutes } from './routes/auth.ts'
import { closingRoutes } from './routes/closing.ts'
import { driveRoutes } from './routes/drive.ts'
import type { AppEnv } from './types.ts'

const app = new Hono<AppEnv>()
  .basePath('/api')
  // HTTP security headers protection (Hono built-in)
  .use('*', secureHeaders())
  // Same-Origin CSRF protection on all mutating endpoints (POST, PUT, DELETE, PATCH)
  .use(
    '*',
    csrf({
      origin: (origin, c) => origin === new URL(c.req.url).origin,
      secFetchSite: 'same-origin',
    })
  )
  .get('/hello', (c) => {
    return c.json({ message: 'Hello from Hono!' })
  })
  .route('/auth', authRoutes)
  .route('/closing', closingRoutes)
  .route('/drive', driveRoutes)

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return err.getResponse()
  }

  if (err instanceof WebAuthnError) {
    console.warn(
      JSON.stringify({
        message: 'webauthn_error',
        code: err.code,
        path: c.req.path,
      })
    )
    return c.json({ error: err.code.toLowerCase(), message: err.message }, err.status)
  }

  console.error(
    JSON.stringify({
      message: 'unhandled_worker_error',
      path: c.req.path,
      method: c.req.method,
      error: err instanceof Error ? err.message : String(err),
    })
  )

  return c.json({ error: 'internal_server_error', message: 'Terjadi kesalahan pada server' }, 500)
})

export type AppType = typeof app
const defaultExport: Hono<AppEnv> = app
export default defaultExport
