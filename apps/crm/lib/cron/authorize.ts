import { timingSafeEqual } from 'node:crypto'

export type CronAuth = 'ok' | 'unconfigured' | 'denied'

/** Accepts Vercel Cron's Authorization bearer. The secret value is never logged. */
export function authorizeCron(authorization: string | null, secrets: Array<string | undefined>): CronAuth {
  const configured = secrets.filter((secret): secret is string => typeof secret === 'string' && secret !== '')
  if (configured.length === 0) return 'unconfigured'
  const bearer = authorization?.replace(/^Bearer\s+/i, '') ?? ''
  if (bearer === '') return 'denied'
  return configured.some((secret) => safeEqual(bearer, secret)) ? 'ok' : 'denied'
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}
