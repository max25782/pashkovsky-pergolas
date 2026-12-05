import { createHmac, timingSafeEqual } from 'node:crypto'

const STATE_TTL_MS = 15 * 60 * 1000

export function metaConfigured(): boolean {
  return Boolean(process.env.FB_APP_ID && process.env.FB_APP_SECRET)
}

export function signOAuthState(input: { userId: string; companyId: string; now: number }): string {
  const secret = process.env.FB_APP_SECRET
  if (!secret) throw new Error('Meta app is not configured')
  const payload = `${input.userId}.${input.companyId}.${input.now}`
  const mac = createHmac('sha256', secret).update(payload).digest('hex')
  return Buffer.from(`${payload}.${mac}`).toString('base64url')
}

export function readOAuthState(state: string, now: number): { userId: string; companyId: string } | null {
  const secret = process.env.FB_APP_SECRET
  if (!secret) return null
  const decoded = Buffer.from(state, 'base64url').toString('utf8')
  const parts = decoded.split('.')
  if (parts.length !== 4) return null
  const [userId, companyId, issued, mac] = parts
  const issuedAt = Number(issued)
  if (!userId || !companyId || !Number.isFinite(issuedAt) || now - issuedAt > STATE_TTL_MS) return null
  const expected = createHmac('sha256', secret).update(`${userId}.${companyId}.${issued}`).digest('hex')
  if (expected.length !== mac.length) return null
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return null
  return { userId, companyId }
}

/** Names and ids only. Access tokens from the Graph payload are dropped. */
export function publicPages(payload: unknown): Array<{ id: string; name: string }> {
  const data = payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
    ? (payload as { data: unknown[] }).data
    : []
  const pages: Array<{ id: string; name: string }> = []
  for (const item of data) {
    if (!item || typeof item !== 'object') continue
    const id = (item as { id?: unknown }).id
    const name = (item as { name?: unknown }).name
    if (typeof id !== 'string' || typeof name !== 'string') continue
    pages.push({ id, name })
  }
  return pages
}
