import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'backend',
    compatibilityDate: '2026-12-13',
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
      },
      traces: {
        enabled: true,
        headSamplingRate: 0.1,
      },
    },
    entrypoint,
    env: {
      DB: bindings.d1(),
      RP_NAME: bindings.text('WaskitAdolan Mini-ERP'),
      RP_ID: bindings.text(''),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      JWT_SECRET: bindings.secret(),
      COOKIE_SECRET: bindings.secret(),
      ENCRYPTION_KEY: bindings.secret(),
    },
  },
})
