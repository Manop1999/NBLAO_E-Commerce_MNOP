/**
 * Fastify application factory. It has no database client of its own: readiness is checked through the
 * injected `checkDatabase`, so tests can run without PostgreSQL and the health route never touches it.
 *
 * Routes: GET /api/health and GET /api/ready (Phase 1B A5); with a `catalog` reader, the public read-only
 * GET /api/products and GET /api/brands (Phase 1D); with `auth`, the authentication and admin API under
 * /api/auth and /api/admin (Phase 1E); with master, the public read-only master data under /api/master (P1-05); with shipping, the public
 * read-only shipping options under /api/shipping (P1-06).
 * No CORS: the browser reaches the API same-origin through the Vite proxy.
 */
import Fastify, { type FastifyInstance } from 'fastify'
import { authPlugin, type AuthPluginOptions } from './auth/plugin.ts'
import { registerCatalogRoutes } from './catalog/routes.ts'
import type { CatalogReader } from './catalog/reader.ts'
import type { AppConfig } from './config.ts'
import { installErrorHandlers } from './errors.ts'
import { registerMasterRoutes, type MasterReader } from './master/routes.ts'
import { registerShippingPublicRoutes, type ShippingReader } from './shipping/publicRoutes.ts'

export interface AppOptions {
  logLevel?: AppConfig['logLevel']
  /** Where log lines go (tests capture them to prove that secrets are never logged). */
  logStream?: NodeJS.WritableStream
  /** Resolves when the database is usable; rejects (or times out) when it is not. */
  checkDatabase: () => Promise<void>
  /** How long /api/ready waits for the database before answering 503. */
  readyTimeoutMs?: number
  /** Public catalog reads. Omitted in tests that only cover health/readiness. */
  catalog?: CatalogReader
  /** Public master data reads (provinces, districts, villages, units). */
  master?: MasterReader
  /** Public shipping reads (options, pickup points, carriers; P1-06). */
  shipping?: ShippingReader
  /** Clock for time-dependent public reads (shipping rates). Default: the system clock. */
  now?: () => Date
  /** Authentication and admin API. Omitted in tests that do not need it. */
  auth?: AuthPluginOptions
}

export const DEFAULT_READY_TIMEOUT_MS = 2_000

/**
 * Never logged, even if a future serializer starts logging headers or bodies. The default Fastify request
 * serializer logs only method, URL, host and remote address; tokens are never part of a URL.
 */
export const LOG_REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  'headers.cookie',
  'headers.authorization',
  'headers["x-csrf-token"]',
  'body.password',
  'body.currentPassword',
  'body.newPassword',
  'body.token',
  'body.code',
]

function withTimeout(task: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms)
  })
  return Promise.race([task, timeout]).finally(() => clearTimeout(timer))
}

export function buildApp(options: AppOptions): FastifyInstance {
  const app = Fastify({
    logger: {
      level: options.logLevel ?? 'info',
      redact: { paths: LOG_REDACT_PATHS, censor: '[redacted]' },
      ...(options.logStream ? { stream: options.logStream } : {}),
    },
  })
  const readyTimeoutMs = options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS

  installErrorHandlers(app)

  // Nothing is cached unless a route says so explicitly (only public master data does).
  app.addHook('onSend', async (_request, reply) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store')
  })

  // Liveness: the process is up and serving requests. Never depends on the database.
  app.get('/api/health', async () => ({ status: 'ok' }))

  // Readiness: the database answers. Details of a failure go to the log, not to the client.
  app.get('/api/ready', async (request, reply) => {
    try {
      await withTimeout(options.checkDatabase(), readyTimeoutMs)
      return { status: 'ready', checks: { database: 'ok' } }
    } catch (error) {
      request.log.warn({ reason: error instanceof Error ? error.message : String(error) }, 'database not ready')
      return reply.code(503).send({ status: 'unavailable', checks: { database: 'unavailable' } })
    }
  })

  if (options.catalog) registerCatalogRoutes(app, options.catalog)
  if (options.master) registerMasterRoutes(app, options.master)
  if (options.shipping) registerShippingPublicRoutes(app, options.shipping, options.now)
  if (options.auth) app.register(authPlugin, options.auth)

  return app
}
