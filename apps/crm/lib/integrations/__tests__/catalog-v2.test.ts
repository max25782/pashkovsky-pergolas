import { createHmac } from 'node:crypto'
import { authorizeCron } from '../../cron/authorize'
import { scanIntegrationAlerts } from '../alerts'
import { catalogCard, resolveCardState } from '../catalog'
import { companyIdForPage, leadRowForCompany, metaSignatureMatches, readMetaLead } from '../meta-leads'
import { publicPages } from '../meta-oauth'
import { connectCard, listCards, type CardView } from '../service'
import type { IntegrationAlertRow, IntegrationRecord, IntegrationStore } from '../store'
import { canSendAlert, cardWarnings } from '../warnings'

const CO_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CO_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const NOW = new Date('2026-11-26T12:00:00.000Z')

function record(partial: Partial<IntegrationRecord> & Pick<IntegrationRecord, 'id' | 'company_id'>): IntegrationRecord {
  return {
    integration_key: 'website',
    type: 'webhook',
    status: 'active',
    website_url: null,
    webhook_secret: null,
    webhook_secret_hash: null,
    webhook_secret_encrypted: null,
    secret_key_version: null,
    error_message: null,
    last_event_at: null,
    config_encrypted: null,
    key_version: null,
    created_by: null,
    failure_count: 0,
    created_at: '2026-11-20T12:00:00.000Z',
    ...partial,
  }
}

function storeFor(rows: IntegrationRecord[], flags: Record<string, boolean> = {}): IntegrationStore & { alerts: IntegrationAlertRow[]; audits: Array<Record<string, unknown>> } {
  const alerts: IntegrationAlertRow[] = []
  const audits: Array<Record<string, unknown>> = []
  const store: IntegrationStore = {
    async role() { return 'owner' },
    async featureFlags() { return flags },
    async planKey() { return 'starter' },
    async listForCompany(companyId) { return rows.filter((row) => row.company_id === companyId) },
    async listAll() { return rows },
    async latestEvents() { return [] },
    async insert(input) { return record({ ...input, id: 'new' }) },
    async update() { return null },
    async addEvent() {},
    async addRequest() { return 'created' },
    async requestCounts() { return [] },
    async findLeadByPhone() { return null },
    async insertLead(input) { return { id: 'lead' } },
    async getById(id) { return rows.find((row) => row.id === id) ?? null },
    async staleDays() { return 7 },
    async listAlerts(companyId) { return alerts.filter((row) => row.company_id === companyId) },
    async markAlertSent(input) {
      const found = alerts.find((row) => row.company_id === input.company_id && row.integration_id === input.integration_id && row.kind === input.kind)
      if (found) found.last_sent_at = input.sentAt
      else alerts.push({ ...input, last_sent_at: input.sentAt, resolved_at: null })
    },
    async resolveAlert(input) {
      const found = alerts.find((row) => row.company_id === input.company_id && row.integration_id === input.integration_id && row.kind === input.kind)
      if (found) found.resolved_at = input.resolvedAt
    },
    async adminEmails() { return ['owner@example.com'] },
    async addAudit(input) { audits.push(input) },
    async recordFailure() { return 0 },
    async clearFailure() {},
  }
  return Object.assign(store, { alerts, audits })
}

describe('card warnings', () => {
  const website = catalogCard('website')!

  it('warns when a connected card has no events past the threshold and clears after a new event', () => {
    const stale = cardWarnings({
      card: website,
      state: 'connected',
      lastEventAt: '2026-11-01T12:00:00.000Z',
      connectedAt: '2026-11-01T12:00:00.000Z',
      failureCount: 0,
      errorMessage: null,
      tokenExpiresAt: null,
      now: NOW,
      staleDays: 7,
    })
    const fresh = cardWarnings({
      card: website,
      state: 'connected',
      lastEventAt: '2026-11-26T11:00:00.000Z',
      connectedAt: '2026-11-01T12:00:00.000Z',
      failureCount: 0,
      errorMessage: null,
      tokenExpiresAt: null,
      now: NOW,
      staleDays: 7,
    })
    expect(stale.map((item) => item.kind)).toContain('no_events')
    expect(fresh.map((item) => item.kind)).not.toContain('no_events')
  })

  it('keeps a platform card as coming soon and names the required plan', () => {
    const meta = catalogCard('meta')!
    expect(resolveCardState({ card: meta, planKey: 'starter', enabled: false, row: null })).toBe('coming_soon')
    const review = cardWarnings({
      card: meta,
      state: 'coming_soon',
      lastEventAt: null,
      connectedAt: null,
      failureCount: 0,
      errorMessage: null,
      tokenExpiresAt: null,
      now: NOW,
      staleDays: 7,
    })
    expect(review.map((item) => item.kind)).toContain('platform_review')
    const gated = { ...website, requiredPlan: 'enterprise' }
    expect(resolveCardState({ card: gated, planKey: 'starter', row: { status: 'active' } })).toBe('needs_plan')
  })
})

describe('alert mail', () => {
  it('sends from the scan without opening the catalog, and not again the same day', async () => {
    const store = storeFor([
      record({ id: 'site-a', company_id: CO_A, last_event_at: '2026-11-01T00:00:00.000Z' }),
      record({ id: 'paused', company_id: CO_A, status: 'suspended', last_event_at: '2026-01-01T00:00:00.000Z' }),
    ])
    const sent: string[] = []
    const first = await scanIntegrationAlerts({
      store,
      now: NOW,
      send: async () => { sent.push('first') },
    })
    const second = await scanIntegrationAlerts({
      store,
      now: new Date(NOW.getTime() + 60 * 60 * 1000),
      send: async () => { sent.push('second') },
    })
    expect(first.scanned).toBe(1)
    expect(first.sent).toBe(1)
    expect(second.sent).toBe(0)
    expect(sent).toEqual(['first'])
    expect(store.alerts).toHaveLength(1)
    expect(store.alerts[0]?.integration_id).toBe('site-a')
    expect(canSendAlert(store.alerts[0]?.last_sent_at ?? null, new Date(NOW.getTime() + 25 * 60 * 60 * 1000))).toBe(true)
  })

  it('continues the scan when one send fails and retries that integration later', async () => {
    const store = storeFor([
      record({ id: 'site-a', company_id: CO_A, last_event_at: '2026-11-01T00:00:00.000Z' }),
      record({ id: 'site-b', company_id: CO_B, error_message: 'invalid_signature', failure_count: 4 }),
    ])
    let calls = 0
    const failed = await scanIntegrationAlerts({
      store,
      now: NOW,
      send: async () => {
        calls += 1
        if (calls === 1) throw new Error('smtp down')
      },
    })
    expect(failed.failed).toBe(1)
    expect(failed.sent).toBe(1)
    expect(store.alerts.map((row) => row.integration_id)).toEqual(['site-b'])

    const retry = await scanIntegrationAlerts({
      store,
      now: new Date(NOW.getTime() + 60 * 60 * 1000),
      send: async () => {},
    })
    expect(retry.sent).toBe(1)
    expect(retry.failed).toBe(0)
    expect(store.alerts.map((row) => row.integration_id).sort()).toEqual(['site-a', 'site-b'])
  })
})

describe('cron authorization', () => {
  it('rejects a missing or wrong bearer and never needs the catalog', () => {
    expect(authorizeCron(null, [undefined])).toBe('unconfigured')
    expect(authorizeCron(null, ['configured-secret'])).toBe('denied')
    expect(authorizeCron('Bearer wrong', ['configured-secret'])).toBe('denied')
    expect(authorizeCron('Bearer configured-secret', ['configured-secret'])).toBe('ok')
  })
})

describe('company isolation', () => {
  it('does not show company B warnings to company A', async () => {
    const store = storeFor([
      record({ id: 'site-a', company_id: CO_A, last_event_at: NOW.toISOString(), created_at: NOW.toISOString() }),
      record({ id: 'site-b', company_id: CO_B, error_message: 'invalid_signature', failure_count: 4 }),
    ])
    const listed = await listCards(store, { userId: 'user-a', companyId: CO_A }, 'https://app.example')
    const body = JSON.stringify(listed.body)
    expect(body).not.toContain('site-b')
    expect(body).not.toContain(CO_B)
    const cards = listed.body.cards as CardView[]
    expect(cards.find((card) => card.key === 'website')?.warnings.map((item) => item.kind)).not.toContain('invalid_signature')
  })

  it('refuses Meta connect while the flag is off', async () => {
    const store = storeFor([])
    const result = await connectCard(store, { userId: 'user-a', companyId: CO_A }, { key: 'meta' }, 'https://app.example')
    expect(result.status).toBe(400)
    expect(result.body.error).toBe('coming_soon')
  })
})

describe('meta lead routing', () => {
  const connections = [
    { company_id: CO_A, page_id: 'page-a', status: 'active' },
    { company_id: CO_B, page_id: 'page-b', status: 'active' },
  ]

  it('assigns the lead to the page company and rejects a bad signature', () => {
    expect(companyIdForPage(connections, 'page-a')).toBe(CO_A)
    expect(companyIdForPage(connections, 'page-missing')).toBeNull()
    const lead = readMetaLead({
      entry: [{ id: 'page-a', changes: [{ field: 'leadgen', value: { leadgen_id: 'lead-1', page_id: 'page-a', phone: '0521111111', name: 'Ana' } }] }],
    })
    const row = lead ? leadRowForCompany(companyIdForPage(connections, lead.pageId)!, lead) : null
    expect(row?.company_id).toBe(CO_A)
    expect(row?.source).toBe('facebook')
    expect((row?.metadata as { meta_lead_id: string }).meta_lead_id).toBe('lead-1')
    expect(leadRowForCompany(CO_B, lead! )?.company_id).not.toBe(CO_A)

    const raw = '{"ok":true}'
    const good = `sha256=${createHmac('sha256', 'app-secret').update(raw).digest('hex')}`
    expect(metaSignatureMatches(raw, good, 'app-secret')).toBe(true)
    expect(metaSignatureMatches(raw, 'sha256=deadbeef', 'app-secret')).toBe(false)
    expect(metaSignatureMatches(raw, null, 'app-secret')).toBe(false)
  })

  it('does not return page tokens to the client', () => {
    const pages = publicPages({ data: [{ id: '1', name: 'Page', access_token: 'page-token-value' }] })
    expect(pages).toEqual([{ id: '1', name: 'Page' }])
    expect(JSON.stringify(pages)).not.toContain('page-token-value')
  })
})
