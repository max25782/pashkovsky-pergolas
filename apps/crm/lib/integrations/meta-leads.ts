import { createHmac, timingSafeEqual } from 'node:crypto'
import { normalizePhoneIL } from '@/lib/middleware/integration-access'

export interface PageConnection {
  company_id: string
  page_id: string
  status: string
}

export interface MetaLeadInput {
  pageId: string
  leadgenId: string
  name: string
  phone: string
  email: string | null
  source: 'facebook' | 'instagram'
}

/** The company is the one that owns this page. An unknown page matches nobody. */
export function companyIdForPage(connections: PageConnection[], pageId: string): string | null {
  const match = connections.find((row) => row.page_id === pageId && row.status === 'active')
  return match?.company_id ?? null
}

export function metaSignatureMatches(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !header.startsWith('sha256=')) return false
  const provided = header.slice('sha256='.length).trim().toLowerCase()
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex')
  if (expected.length !== provided.length) return false
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(provided, 'hex'))
}

export function readMetaLead(body: unknown): MetaLeadInput | null {
  if (!body || typeof body !== 'object') return null
  const record = body as Record<string, unknown>
  const entries = Array.isArray(record.entry) ? record.entry : []
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue
    const pageId = typeof (entry as { id?: unknown }).id === 'string' ? (entry as { id: string }).id : ''
    const changes = Array.isArray((entry as { changes?: unknown }).changes) ? (entry as { changes: unknown[] }).changes : []
    for (const change of changes) {
      if (!change || typeof change !== 'object') continue
      const value = (change as { field?: unknown; value?: unknown }).field === 'leadgen'
        ? (change as { value?: Record<string, unknown> }).value
        : null
      if (!value || typeof value.leadgen_id !== 'string') continue
      const source = value.platform === 'instagram' ? 'instagram' : 'facebook'
      return {
        pageId: typeof value.page_id === 'string' ? value.page_id : pageId,
        leadgenId: value.leadgen_id,
        name: typeof value.name === 'string' && value.name.trim() ? value.name.trim() : 'Unknown',
        phone: typeof value.phone === 'string' ? value.phone : '',
        email: typeof value.email === 'string' ? value.email : null,
        source,
      }
    }
  }
  return null
}

export function leadRowForCompany(companyId: string, lead: MetaLeadInput): Record<string, unknown> | null {
  const phone = normalizePhoneIL(lead.phone)
  if (phone.length < 9) return null
  return {
    company_id: companyId,
    name: lead.name,
    phone,
    email: lead.email,
    source: lead.source,
    status: 'waiting',
    metadata: { meta_lead_id: lead.leadgenId, page_id: lead.pageId },
  }
}
