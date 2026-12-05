import crypto from 'crypto'
import { INTEGRATION_CATALOG, resolveCardState } from '../catalog'
import { encryptConfig, decryptConfig, hashWebhookSecret, hashesMatch, safeEventPayload, storeWebhookSecret } from '../secrets'
import { matchWebsiteIntegration, resolveSigningSecret } from '../webhook-auth'
import {
  acceptInbound,
  connectCard,
  disconnectCard,
  listCards,
  requestCard,
  type ActionResult,
} from '../service'
import type { IntegrationRecord, IntegrationStore } from '../store'

const CO_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CO_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const SECRET_B = 'company-b-webhook-secret-value'

function row(partial: Partial<IntegrationRecord> & Pick<IntegrationRecord, 'id' | 'company_id'>): IntegrationRecord {
  return {
    integration_key: 'website',
    type: 'webhook',
    status: 'active',
    website_url: null,
    webhook_secret: 'secret-a',
    webhook_secret_hash: null,
    webhook_secret_encrypted: null,
    secret_key_version: null,
    error_message: null,
    last_event_at: null,
    config_encrypted: null,
    key_version: null,
    created_by: null,
    ...partial,
  }
}

function memoryStore(initial: IntegrationRecord[]) {
  const rows = [...initial]
  const events: Array<Record<string, unknown>> = []
  const requests: Array<{ company_id: string; integration_key: string }> = []
  const leads: Array<Record<string, unknown>> = []
  let roleName = 'owner'
  let listCalls = 0
  const store: IntegrationStore = {
    async role() { return roleName },
    async featureFlags() { return {} },
    async planKey() { return 'starter' },
    async listForCompany(companyId) {
      listCalls += 1
      return rows.filter((item) => item.company_id === companyId)
    },
    async listAll() { return rows },
    async latestEvents(companyId) {
      return events
        .filter((event) => !companyId || event.company_id === companyId)
        .map((event) => ({
          integration_id: String(event.integration_id),
          company_id: String(event.company_id),
          event_type: String(event.event_type),
          created_at: '2026-11-26T00:00:00.000Z',
        }))
    },
    async insert(input) {
      const { plaintextFallback: _ignored, ...rest } = input
      const created = row({ ...rest, id: `new-${rows.length + 1}` })
      rows.push(created)
      return created
    },
    async update(id, companyId, patch) {
      const found = rows.find((item) => item.id === id && item.company_id === companyId)
      if (!found) return null
      const { plaintextFallback: _ignored, ...rest } = patch
      Object.assign(found, rest)
      return found
    },
    async addEvent(event) {
      events.push(event)
    },
    async addRequest(input) {
      const exists = requests.some((item) => item.company_id === input.company_id && item.integration_key === input.integration_key)
      if (exists) return 'exists'
      requests.push({ company_id: input.company_id, integration_key: input.integration_key })
      return 'created'
    },
    async requestCounts() {
      return []
    },
    async findLeadByPhone(companyId, phone) {
      const found = leads.find((lead) => lead.company_id === companyId && lead.phone === phone)
      return found ? { id: String(found.id) } : null
    },
    async insertLead(input) {
      const duplicate = leads.some((lead) => lead.company_id === input.company_id && lead.phone === input.phone)
      if (duplicate) throw new Error('duplicate key value violates unique constraint "leads_company_id_phone_key"')
      const created = { id: `lead-${leads.length + 1}`, ...input }
      leads.push(created)
      return { id: String(created.id) }
    },
    async getById(id) {
      return rows.find((item) => item.id === id) ?? null
    },
    async staleDays() { return 7 },
    async listAlerts() { return [] },
    async markAlertSent() {},
    async resolveAlert() {},
    async adminEmails() { return [] },
    async addAudit() {},
    async recordFailure(id, companyId) {
      const found = rows.find((item) => item.id === id && item.company_id === companyId)
      if (!found) return 0
      found.failure_count = (found.failure_count ?? 0) + 1
      if (found.failure_count >= 3) found.error_message = 'invalid_signature'
      return found.failure_count
    },
    async clearFailure(id, companyId) {
      const found = rows.find((item) => item.id === id && item.company_id === companyId)
      if (!found) return
      found.failure_count = 0
      found.error_message = null
    },
  }
  return { store, rows, events, requests, leads, setRole(next: string) { roleName = next }, listCalls: () => listCalls }
}

function dumped(result: ActionResult): string {
  return JSON.stringify(result.body)
}

describe('integration catalog', () => {
  it('marks the website, universal webhook, PayPal, and bank transfer as live', () => {
    const live = INTEGRATION_CATALOG.filter((card) => card.availability === 'live').map((card) => card.key)
    expect(live).toEqual(['website', 'universal_webhook', 'paypal', 'bank_transfer'])
    expect(INTEGRATION_CATALOG.find((card) => card.key === 'meta')?.metaAppApproval).toBe(true)
    expect(INTEGRATION_CATALOG.find((card) => card.key === 'whatsapp')?.availability).toBe('coming_soon')
    expect(INTEGRATION_CATALOG.find((card) => card.key === 'bit')?.availability).toBe('coming_soon')
    expect(INTEGRATION_CATALOG.find((card) => card.key === 'paybox')?.availability).toBe('coming_soon')
  })

  it('needs another plan before a card can look connected', () => {
    const card = { ...INTEGRATION_CATALOG[0], requiredPlan: 'enterprise' }
    expect(resolveCardState({ card, planKey: 'starter', row: { status: 'active' } })).toBe('needs_plan')
  })
})

describe('integration access', () => {
  const actorA = { userId: 'user-a', companyId: CO_A }

  it('does not return company B secrets to company A', async () => {
    const memory = memoryStore([
      row({ id: 'a1', company_id: CO_A, webhook_secret: 'secret-a' }),
      row({ id: 'b1', company_id: CO_B, webhook_secret: SECRET_B }),
    ])
    const listed = await listCards(memory.store, actorA, 'https://app.example')
    expect(listed.status).toBe(200)
    expect(dumped(listed)).not.toContain(SECRET_B)
    expect(dumped(listed)).not.toContain('secret-a')

    const removed = await disconnectCard(memory.store, actorA, 'website')
    expect(removed.status).toBe(200)
    expect(memory.rows.find((item) => item.id === 'b1')?.status).toBe('active')
    expect(memory.rows.find((item) => item.id === 'b1')?.webhook_secret).toBe(SECRET_B)
  })

  it('rejects a member who is not owner or admin', async () => {
    const memory = memoryStore([row({ id: 'a1', company_id: CO_A })])
    memory.setRole('salesperson')
    const listed = await listCards(memory.store, actorA, 'https://app.example')
    expect(listed.status).toBe(403)
    expect(memory.listCalls()).toBe(0)
  })

  it('stores PayPal and bank details encrypted and does not mint a webhook secret', async () => {
    const previous = process.env.INTEGRATIONS_ENCRYPTION_KEY
    process.env.INTEGRATIONS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
    const paypal = 'owner-a@paypal.example'
    const account = 'IL620108000000099999999'
    try {
      const missingKey = memoryStore([])
      delete process.env.INTEGRATIONS_ENCRYPTION_KEY
      const refused = await connectCard(missingKey.store, actorA, { key: 'paypal', paypal }, 'https://app.example')
      expect(refused.status).toBe(503)
      expect(missingKey.rows).toHaveLength(0)

      process.env.INTEGRATIONS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
      const memory = memoryStore([])
      const created = await connectCard(memory.store, actorA, { key: 'paypal', paypal }, 'https://app.example')
      expect(created.status).toBe(201)
      expect(created.body.secretOnce).toBeUndefined()
      expect(memory.rows[0]?.webhook_secret).toBeNull()
      expect(memory.rows[0]?.config_encrypted).toBeTruthy()
      expect(JSON.stringify(memory.events)).not.toContain(paypal)

      const own = await listCards(memory.store, actorA, 'https://app.example')
      expect(dumped(own)).toContain(paypal)
      const other = await listCards(memory.store, { userId: 'user-b', companyId: CO_B }, 'https://app.example')
      expect(dumped(other)).not.toContain(paypal)

      const bank = await connectCard(memory.store, actorA, {
        key: 'bank_transfer',
        bank_name: 'Leumi',
        account_holder: 'Alumin',
        account_number: account,
      }, 'https://app.example')
      expect(bank.status).toBe(201)
      expect(JSON.stringify(memory.events)).not.toContain(account)
      const soon = await connectCard(memory.store, actorA, { key: 'paybox' }, 'https://app.example')
      expect(soon.status).toBe(400)
    } finally {
      if (previous === undefined) delete process.env.INTEGRATIONS_ENCRYPTION_KEY
      else process.env.INTEGRATIONS_ENCRYPTION_KEY = previous
    }
  })

  it('shows a new webhook secret once and keeps it out of later responses and events', async () => {
    const memory = memoryStore([])
    const created = await connectCard(memory.store, actorA, { key: 'universal_webhook' }, 'https://app.example')
    const secret = created.body.secretOnce
    expect(typeof secret).toBe('string')
    expect(JSON.stringify(created.body.card)).not.toContain(String(secret))
    expect(JSON.stringify(memory.events)).not.toContain(String(secret))

    const listed = await listCards(memory.store, actorA, 'https://app.example')
    expect(dumped(listed)).not.toContain(String(secret))
  })

  it('rejects a webhook with the wrong secret and does not create a lead', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    const memory = memoryStore([
      row({ id: 'uni-1', company_id: CO_A, integration_key: 'universal_webhook', webhook_secret: 'right-secret' }),
    ])
    const rejected = await acceptInbound({
      store: memory.store,
      integrationId: 'uni-1',
      secret: 'wrong-secret',
      rawBody: JSON.stringify({ name: 'Ana', phone: '0521111111' }),
      rateAllowed: true,
    })
    expect(rejected.status).toBe(401)
    expect(memory.leads).toHaveLength(0)
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('right-secret')
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('wrong-secret')
    errorSpy.mockRestore()
  })

  it('does not create a second lead for the same phone', async () => {
    const memory = memoryStore([
      row({ id: 'uni-1', company_id: CO_A, integration_key: 'universal_webhook', webhook_secret: 'right-secret' }),
    ])
    const body = JSON.stringify({ name: 'Ana', phone: '+972521111111', utm_source: 'zapier' })
    const first = await acceptInbound({
      store: memory.store,
      integrationId: 'uni-1',
      secret: 'right-secret',
      rawBody: body,
      rateAllowed: true,
    })
    const second = await acceptInbound({
      store: memory.store,
      integrationId: 'uni-1',
      secret: 'right-secret',
      rawBody: body,
      rateAllowed: true,
    })
    expect(first.status).toBe(201)
    expect(second.status).toBe(200)
    expect(second.body.deduped).toBe(true)
    expect(memory.leads).toHaveLength(1)
    expect(memory.leads[0]?.source).toBe('zapier')
    expect(JSON.stringify(memory.events)).not.toContain('right-secret')
  })

  it('stores one connection request per company and card', async () => {
    const memory = memoryStore([])
    const first = await requestCard(memory.store, actorA, { key: 'meta', note: 'please' })
    const second = await requestCard(memory.store, actorA, { key: 'meta' })
    expect(first.status).toBe(201)
    expect(second.status).toBe(200)
    expect(second.body.alreadyRequested).toBe(true)
    expect(memory.requests).toEqual([{ company_id: CO_A, integration_key: 'meta' }])
  })

  it('keeps the same phone in two companies and rejects a second lead in one company', async () => {
    const memory = memoryStore([
      row({ id: 'uni-a', company_id: CO_A, integration_key: 'universal_webhook', webhook_secret: 'secret-a' }),
      row({ id: 'uni-b', company_id: CO_B, integration_key: 'universal_webhook', webhook_secret: 'secret-b' }),
    ])
    const body = JSON.stringify({ name: 'Ana', phone: '0521111111' })
    const first = await acceptInbound({
      store: memory.store,
      integrationId: 'uni-a',
      secret: 'secret-a',
      rawBody: body,
      rateAllowed: true,
    })
    const otherCompany = await acceptInbound({
      store: memory.store,
      integrationId: 'uni-b',
      secret: 'secret-b',
      rawBody: body,
      rateAllowed: true,
    })
    const duplicate = await acceptInbound({
      store: memory.store,
      integrationId: 'uni-a',
      secret: 'secret-a',
      rawBody: body,
      rateAllowed: true,
    })
    expect(first.status).toBe(201)
    expect(otherCompany.status).toBe(201)
    expect(duplicate.body.deduped).toBe(true)
    expect(memory.leads).toHaveLength(2)
    expect(new Set(memory.leads.map((lead) => lead.company_id))).toEqual(new Set([CO_A, CO_B]))
  })

  it('accepts the inbound secret from its hash and does not keep the secret', async () => {
    const secret = 'inbound-only-secret'
    const memory = memoryStore([
      row({
        id: 'uni-1',
        company_id: CO_A,
        integration_key: 'universal_webhook',
        webhook_secret: null,
        webhook_secret_hash: hashWebhookSecret(secret),
      }),
    ])
    const accepted = await acceptInbound({
      store: memory.store,
      integrationId: 'uni-1',
      secret,
      rawBody: JSON.stringify({ name: 'Ana', phone: '0522222222' }),
      rateAllowed: true,
    })
    const rejected = await acceptInbound({
      store: memory.store,
      integrationId: 'uni-1',
      secret: 'other-secret',
      rawBody: JSON.stringify({ name: 'Ana', phone: '0523333333' }),
      rateAllowed: true,
    })
    expect(accepted.status).toBe(201)
    expect(rejected.status).toBe(401)
    expect(memory.leads).toHaveLength(1)
    expect(JSON.stringify(memory.rows)).not.toContain(secret)
    expect(hashesMatch(hashWebhookSecret(secret), secret)).toBe(true)
  })
})

describe('integration encryption', () => {
  it('encrypts API config so the plaintext is not stored', () => {
    process.env.INTEGRATIONS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
    const plaintext = 'oauth-token-value'
    const encrypted = encryptConfig(plaintext)
    expect(encrypted.ciphertext).not.toContain(plaintext)
    expect(encrypted.keyVersion).toBe(1)
    expect(decryptConfig(encrypted.ciphertext)).toBe(plaintext)
    expect(safeEventPayload({ token: plaintext, lead_id: '1' })).toEqual({ lead_id: '1' })
    const sealed = storeWebhookSecret('hmac', plaintext)
    expect(sealed.webhook_secret).toBeNull()
    expect(sealed.webhook_secret_encrypted).not.toContain(plaintext)
    expect(resolveSigningSecret({ id: '1', company_id: CO_A, webhook_secret_encrypted: sealed.webhook_secret_encrypted })).toBe(plaintext)
    delete process.env.INTEGRATIONS_ENCRYPTION_KEY
  })
})

describe('website webhook matching', () => {
  const body = '{"name":"Ana","phone":"0521111111"}'

  it('checks only the named integration and still accepts the old url without one', () => {
    const candidates = [
      { id: 'site-a', company_id: CO_A, status: 'active', integration_key: 'website', webhook_secret: 'site-secret' },
      { id: 'site-b', company_id: CO_B, status: 'active', integration_key: 'website', webhook_secret: 'other-secret' },
      { id: 'uni-b', company_id: CO_B, status: 'active', integration_key: 'universal_webhook', webhook_secret: 'other-secret' },
    ]
    const signatureA = crypto.createHmac('sha256', 'site-secret').update(body).digest('hex')
    const signatureB = crypto.createHmac('sha256', 'other-secret').update(body).digest('hex')
    const named = matchWebsiteIntegration({ candidates, body, signature: signatureA, integrationId: 'site-b' })
    const legacy = matchWebsiteIntegration({ candidates, body, signature: signatureA, integrationId: null })
    const legacyOther = matchWebsiteIntegration({ candidates, body, signature: signatureB, integrationId: null })
    expect(named).toBeNull()
    expect(legacy?.id).toBe('site-a')
    expect(legacyOther?.id).toBe('site-b')
  })
})
