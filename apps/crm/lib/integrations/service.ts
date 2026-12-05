import { normalizePhoneIL } from '@/lib/middleware/integration-access'
import {
  catalogCard,
  cardEnabled,
  INTEGRATION_CATALOG,
  matchesCardKey,
  resolveCardState,
  type CardState,
  type CatalogCard,
} from '@/lib/integrations/catalog'
import { decryptConfig, encryptConfig, generateWebhookSecret, hashesMatch, safeEventPayload, secretsMatch, storeWebhookSecret } from '@/lib/integrations/secrets'
import { cardWarnings, type CardWarning } from '@/lib/integrations/warnings'
import type { IntegrationRecord, IntegrationStore } from '@/lib/integrations/store'

export interface Actor {
  userId: string
  companyId: string
}

export interface ActionResult {
  status: number
  body: Record<string, unknown>
}

export interface CardView {
  key: string
  category: CatalogCard['category']
  icon: string
  title: CatalogCard['title']
  description: CatalogCard['description']
  connectMethod: CatalogCard['connectMethod']
  availability: CatalogCard['availability']
  requiredPlan: string | null
  metaAppApproval: boolean
  enabled: boolean
  state: CardState
  status: string | null
  errorMessage: string | null
  lastEventAt: string | null
  webhookUrl: string | null
  integrationId: string | null
  warnings: CardWarning[]
  failureCount: number
  paymentDetails: Record<string, string> | null
}

const MAX_BODY_BYTES = 64 * 1024

export async function listCards(store: IntegrationStore, actor: Actor, origin: string): Promise<ActionResult> {
  const denied = await requireAdmin(store, actor)
  if (denied) return denied
  const [rows, flags, planKey, events, staleDays] = await Promise.all([
    store.listForCompany(actor.companyId),
    store.featureFlags(actor.companyId),
    store.planKey(actor.companyId),
    store.latestEvents(actor.companyId, 100),
    store.staleDays(actor.companyId),
  ])
  const cards = INTEGRATION_CATALOG.map((card) => toCardView(card, rows, flags, planKey, events, origin, staleDays))
  return { status: 200, body: { cards } }
}

export async function connectCard(
  store: IntegrationStore,
  actor: Actor,
  input: ConnectInput,
  origin: string,
): Promise<ActionResult> {
  const denied = await requireAdmin(store, actor)
  if (denied) return denied
  const card = typeof input.key === 'string' ? catalogCard(input.key) : null
  if (!card) return { status: 400, body: { error: 'Unknown integration' } }
  if (card.key === 'meta') {
    const flags = await store.featureFlags(actor.companyId)
    if (flags.meta !== true) return { status: 400, body: { error: 'coming_soon' } }
    return { status: 200, body: { oauth: true, start: '/api/integrations/meta/oauth/start' } }
  }
  if (card.availability !== 'live') return { status: 400, body: { error: 'coming_soon' } }
  if (card.connectMethod === 'manual') return connectManual(store, actor, card, input, origin)

  const rows = await store.listForCompany(actor.companyId)
  const existing = rows.find((row) => matchesCardKey(row, card.key))
  if (existing?.status === 'active' && hasStoredSecret(existing)) {
    return { status: 200, body: { card: publicRow(card, existing, origin), alreadyConnected: true } }
  }

  const websiteUrl = optionalUrl(input.websiteUrl)
  if (input.websiteUrl && !websiteUrl) return { status: 400, body: { error: 'Invalid website URL' } }

  const secret = generateWebhookSecret()
  const sealed = storeWebhookSecret(card.key === 'website' ? 'hmac' : 'inbound', secret)
  const now = new Date().toISOString()
  if (existing) {
    const updated = await store.update(existing.id, actor.companyId, {
      integration_key: card.key,
      status: 'active',
      website_url: websiteUrl ?? existing.website_url,
      ...sealed,
      error_message: null,
      created_by: existing.created_by ?? actor.userId,
      plaintextFallback: secret,
    })
    if (!updated) return { status: 404, body: { error: 'Integration not found' } }
    return { status: 200, body: { card: publicRow(card, updated, origin), secretOnce: secret } }
  }

  const created = await store.insert({
    company_id: actor.companyId,
    integration_key: card.key,
    type: 'webhook',
    status: 'active',
    website_url: websiteUrl,
    ...sealed,
    plaintextFallback: secret,
    error_message: null,
    last_event_at: null,
    config_encrypted: null,
    key_version: null,
    created_by: actor.userId,
  })
  await store.addEvent({
    company_id: actor.companyId,
    integration_id: created.id,
    event_type: 'activated',
    payload: safeEventPayload({ integration_key: card.key, at: now }),
  })
  await safeAudit(store, actor, 'integration_connected', created.id, card.key)
  return { status: 201, body: { card: publicRow(card, created, origin), secretOnce: secret } }
}

export async function disconnectCard(store: IntegrationStore, actor: Actor, key: unknown): Promise<ActionResult> {
  const denied = await requireAdmin(store, actor)
  if (denied) return denied
  const row = await rowForKey(store, actor.companyId, key)
  if (!row.ok) return row.result
  const updated = await store.update(row.record.id, actor.companyId, { status: 'suspended', error_message: null })
  if (!updated) return { status: 404, body: { error: 'Integration not found' } }
  await safeAudit(store, actor, 'integration_disconnected', row.record.id, row.card.key)
  return { status: 200, body: { ok: true, status: updated.status } }
}

export async function testCard(store: IntegrationStore, actor: Actor, key: unknown): Promise<ActionResult> {
  const denied = await requireAdmin(store, actor)
  if (denied) return denied
  const row = await rowForKey(store, actor.companyId, key)
  if (!row.ok) return row.result
  if (row.record.status !== 'active') return { status: 400, body: { error: 'Integration is not connected' } }
  const at = new Date().toISOString()
  await store.addEvent({
    company_id: actor.companyId,
    integration_id: row.record.id,
    event_type: 'test_ping',
    payload: safeEventPayload({ ok: true }),
  })
  await store.update(row.record.id, actor.companyId, { last_event_at: at, error_message: null })
  return { status: 200, body: { ok: true, lastEventAt: at } }
}

export async function rotateSecret(store: IntegrationStore, actor: Actor, key: unknown): Promise<ActionResult> {
  const denied = await requireAdmin(store, actor)
  if (denied) return denied
  const row = await rowForKey(store, actor.companyId, key)
  if (!row.ok) return row.result
  if (row.card.connectMethod !== 'webhook') return { status: 400, body: { error: 'This integration has no webhook secret' } }
  const secret = generateWebhookSecret()
  const sealed = storeWebhookSecret(row.card.key === 'website' ? 'hmac' : 'inbound', secret)
  const updated = await store.update(row.record.id, actor.companyId, { ...sealed, plaintextFallback: secret })
  if (!updated) return { status: 404, body: { error: 'Integration not found' } }
  await store.addEvent({
    company_id: actor.companyId,
    integration_id: row.record.id,
    event_type: 'secret_rotated',
    payload: safeEventPayload({ integration_key: row.card.key }),
  })
  await safeAudit(store, actor, 'integration_secret_rotated', row.record.id, row.card.key)
  return { status: 200, body: { ok: true, secretOnce: secret } }
}

export async function requestCard(
  store: IntegrationStore,
  actor: Actor,
  input: { key?: unknown; note?: unknown },
): Promise<ActionResult> {
  const denied = await requireAdmin(store, actor)
  if (denied) return denied
  const card = typeof input.key === 'string' ? catalogCard(input.key) : null
  if (!card) return { status: 400, body: { error: 'Unknown integration' } }
  if (card.availability === 'live') return { status: 400, body: { error: 'This integration can be connected directly' } }
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 1000) : null
  const outcome = await store.addRequest({
    company_id: actor.companyId,
    integration_key: card.key,
    user_id: actor.userId,
    note: note || null,
  })
  return {
    status: outcome === 'created' ? 201 : 200,
    body: { ok: true, alreadyRequested: outcome === 'exists' },
  }
}

export async function acceptInbound(input: {
  store: IntegrationStore
  integrationId: string
  secret: string | null
  rawBody: string
  rateAllowed: boolean
}): Promise<ActionResult> {
  if (!input.rateAllowed) return { status: 429, body: { error: 'Too many requests' } }
  if (Buffer.byteLength(input.rawBody) > MAX_BODY_BYTES) return { status: 413, body: { error: 'Body too large' } }

  const row = await input.store.getById(input.integrationId)
  if (!row || row.status !== 'active' || !input.secret || !inboundSecretMatches(row, input.secret)) {
    if (row && input.secret) await safeFailure(input.store, row.id, row.company_id)
    return { status: 401, body: { error: 'Invalid secret' } }
  }
  const card = catalogCard(row.integration_key ?? 'website')
  if (!card?.leadSource) return { status: 404, body: { error: 'Integration not found' } }

  let parsed: unknown
  try {
    parsed = JSON.parse(input.rawBody)
  } catch {
    return { status: 400, body: { error: 'Invalid JSON body' } }
  }
  const lead = readLead(parsed)
  if (!lead) return { status: 400, body: { error: 'Invalid payload' } }

  const phone = normalizePhoneIL(lead.phone)
  const existing = await input.store.findLeadByPhone(row.company_id, phone)
  if (existing) {
    await input.store.addEvent({
      company_id: row.company_id,
      integration_id: row.id,
      event_type: 'lead_received',
      payload: safeEventPayload({ lead_id: existing.id, deduped: true, source: card.leadSource }),
    })
    return { status: 200, body: { success: true, deduped: true, lead_id: existing.id } }
  }

  const created = await input.store.insertLead({
    company_id: row.company_id,
    name: lead.name,
    phone,
    email: lead.email,
    message: lead.message,
    source: card.leadSource,
    status: 'waiting',
    utm_source: lead.utmSource,
    utm_medium: lead.utmMedium,
    utm_campaign: lead.utmCampaign,
    gclid: lead.gclid,
    metadata: {
      integration_key: card.key,
      source_url: lead.sourceUrl,
      meta_lead_id: lead.metaLeadId,
    },
  })
  const at = new Date().toISOString()
  await input.store.addEvent({
    company_id: row.company_id,
    integration_id: row.id,
    event_type: 'lead_received',
    payload: safeEventPayload({ lead_id: created.id, source: card.leadSource, deduped: false }),
  })
  await input.store.update(row.id, row.company_id, { last_event_at: at })
  await safeClear(input.store, row.id, row.company_id)
  return { status: 201, body: { success: true, lead_id: created.id } }
}

export async function superadminOverview(store: IntegrationStore): Promise<ActionResult> {
  const [rows, events, requests] = await Promise.all([
    store.listAll(),
    store.latestEvents(null, 30),
    store.requestCounts(),
  ])
  return {
    status: 200,
    body: {
      integrations: rows.map(publicAdminRow),
      events,
      requests,
      problems: rows.flatMap((row) => problemRows(row)),
    },
  }
}

export async function noteSignatureFailure(store: IntegrationStore, integrationId: string): Promise<void> {
  const row = await store.getById(integrationId)
  if (!row) return
  await safeFailure(store, row.id, row.company_id)
}

function publicAdminRow(row: IntegrationRecord): Record<string, unknown> {
  return {
    id: row.id,
    company_id: row.company_id,
    company_name: row.company_name ?? null,
    integration_key: row.integration_key ?? 'website',
    type: row.type,
    status: row.status,
    website_url: row.website_url,
    error_message: row.error_message,
    last_event_at: row.last_event_at,
    has_secret: hasStoredSecret(row),
    created_at: null,
  }
}

async function requireAdmin(store: IntegrationStore, actor: Actor): Promise<ActionResult | null> {
  const role = await store.role(actor.userId, actor.companyId)
  if (role !== 'owner' && role !== 'admin') return { status: 403, body: { error: 'forbidden' } }
  return null
}

async function rowForKey(
  store: IntegrationStore,
  companyId: string,
  key: unknown,
): Promise<{ ok: true; card: CatalogCard; record: IntegrationRecord } | { ok: false; result: ActionResult }> {
  if (typeof key !== 'string') return { ok: false, result: { status: 400, body: { error: 'Unknown integration' } } }
  const card = catalogCard(key)
  if (!card) return { ok: false, result: { status: 400, body: { error: 'Unknown integration' } } }
  const rows = await store.listForCompany(companyId)
  const record = rows.find((row) => matchesCardKey(row, card.key))
  if (!record) return { ok: false, result: { status: 404, body: { error: 'Integration not found' } } }
  return { ok: true, card, record }
}

function toCardView(
  card: CatalogCard,
  rows: IntegrationRecord[],
  flags: Record<string, boolean>,
  planKey: string | null,
  events: Array<{ integration_id: string | null; created_at: string }>,
  origin: string,
  staleDays = 7,
  now = new Date(),
): CardView {
  const row = rows.find((item) => matchesCardKey(item, card.key)) ?? null
  const eventAt = row
    ? events.find((event) => event.integration_id === row.id)?.created_at ?? null
    : null
  const enabled = cardEnabled(card, flags)
  const state = resolveCardState({ card, planKey, enabled, row })
  const lastEventAt = eventAt ?? row?.last_event_at ?? null
  const warnings = cardWarnings({
    card,
    state,
    lastEventAt,
    connectedAt: row?.created_at ?? null,
    failureCount: row?.failure_count ?? 0,
    errorMessage: row?.error_message ?? null,
    tokenExpiresAt: row?.token_expires_at ?? null,
    now,
    staleDays,
  })
  return {
    key: card.key,
    category: card.category,
    icon: card.icon,
    title: card.title,
    description: card.description,
    connectMethod: card.connectMethod,
    availability: card.availability,
    requiredPlan: card.requiredPlan ?? null,
    metaAppApproval: card.metaAppApproval === true,
    enabled,
    state,
    status: row?.status ?? null,
    errorMessage: row?.error_message ?? null,
    lastEventAt,
    webhookUrl: row && state === 'connected' ? webhookUrl(card, row, origin) : null,
    integrationId: row?.id ?? null,
    warnings,
    failureCount: row?.failure_count ?? 0,
    paymentDetails: card.connectMethod === 'manual' ? paymentDetailsOf(row) : null,
  }
}

interface ConnectInput {
  key?: unknown
  websiteUrl?: unknown
  paypal?: unknown
  bank_name?: unknown
  account_holder?: unknown
  account_number?: unknown
}

async function connectManual(
  store: IntegrationStore,
  actor: Actor,
  card: CatalogCard,
  input: ConnectInput,
  origin: string,
): Promise<ActionResult> {
  const details = manualDetails(card.key, input)
  if (!details) return { status: 400, body: { error: 'Enter the payment details' } }
  let sealed: { ciphertext: string; keyVersion: number }
  try {
    sealed = encryptConfig(JSON.stringify(details))
  } catch {
    return { status: 503, body: { error: 'Encryption key is not configured' } }
  }
  const rows = await store.listForCompany(actor.companyId)
  const existing = rows.find((row) => matchesCardKey(row, card.key))
  const patch = {
    integration_key: card.key,
    type: 'manual',
    status: 'active',
    website_url: null,
    webhook_secret: null,
    webhook_secret_hash: null,
    webhook_secret_encrypted: null,
    secret_key_version: null,
    error_message: null,
    config_encrypted: sealed.ciphertext,
    key_version: sealed.keyVersion,
    created_by: existing?.created_by ?? actor.userId,
  }
  const saved = existing
    ? await store.update(existing.id, actor.companyId, patch)
    : await store.insert({
      company_id: actor.companyId,
      last_event_at: null,
      ...patch,
    })
  if (!saved) return { status: 404, body: { error: 'Integration not found' } }
  if (!existing) {
    await store.addEvent({
      company_id: actor.companyId,
      integration_id: saved.id,
      event_type: 'activated',
      payload: safeEventPayload({ integration_key: card.key }),
    })
  }
  await safeAudit(store, actor, 'integration_connected', saved.id, card.key)
  return { status: existing ? 200 : 201, body: { card: publicRow(card, saved, origin) } }
}

function manualDetails(key: string, input: ConnectInput): Record<string, string> | null {
  if (key === 'paypal') {
    const paypal = cleanText(input.paypal, 200)
    if (!paypal) return null
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(paypal)
    const isLink = /^https:\/\/(www\.)?paypal\.me\/[A-Za-z0-9._-]{2,100}$/i.test(paypal)
    if (!isEmail && !isLink) return null
    return { paypal }
  }
  if (key === 'bank_transfer') {
    const bankName = cleanText(input.bank_name, 80)
    const accountHolder = cleanText(input.account_holder, 80)
    const accountNumber = cleanText(input.account_number, 42)
    if (!bankName || !accountHolder || !accountNumber) return null
    if (!/^[A-Za-z0-9][A-Za-z0-9 -]{3,40}$/.test(accountNumber)) return null
    return { bank_name: bankName, account_holder: accountHolder, account_number: accountNumber }
  }
  return null
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim().replace(/\s+/g, ' ')
  if (!text || text.length > max || /[\u0000-\u001f]/.test(text)) return null
  return text
}

function paymentDetailsOf(row: IntegrationRecord | null): Record<string, string> | null {
  if (!row?.config_encrypted) return null
  try {
    const parsed: unknown = JSON.parse(decryptConfig(row.config_encrypted))
    if (!parsed || typeof parsed !== 'object') return null
    const allowed = new Set(['paypal', 'bank_name', 'account_holder', 'account_number'])
    const details: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (allowed.has(key) && typeof value === 'string') details[key] = value
    }
    return Object.keys(details).length > 0 ? details : null
  } catch {
    return null
  }
}

function publicRow(card: CatalogCard, row: IntegrationRecord, origin: string): CardView {
  return toCardView(card, [row], card.key === 'meta' ? { meta: true } : {}, null, [], origin)
}

function problemRows(row: IntegrationRecord): Array<Record<string, unknown>> {
  const card = catalogCard(row.integration_key ?? 'website')
  if (!card) return []
  const view = toCardView(card, [row], {}, null, [], '', 7)
  return view.warnings
    .filter((warning) => warning.tone === 'warning')
    .map((warning) => ({
      company_id: row.company_id,
      company_name: row.company_name ?? null,
      integration_key: card.key,
      kind: warning.kind,
    }))
}

async function safeAudit(store: IntegrationStore, actor: Actor, action: string, integrationId: string, integrationKey: string) {
  try {
    await store.addAudit({ companyId: actor.companyId, userId: actor.userId, action, integrationId, integrationKey })
  } catch {
    // The action already succeeded. A missing audit table must not roll it back.
  }
}

async function safeFailure(store: IntegrationStore, id: string, companyId: string) {
  try {
    await store.recordFailure(id, companyId)
  } catch {
    // Counting failures is optional until migration 079 is applied.
  }
}

async function safeClear(store: IntegrationStore, id: string, companyId: string) {
  try {
    await store.clearFailure(id, companyId)
    await store.resolveAlert({
      company_id: companyId,
      integration_id: id,
      kind: 'no_events',
      resolvedAt: new Date().toISOString(),
    })
  } catch {
    // A new lead is already saved.
  }
}

export function webhookUrl(card: CatalogCard, row: IntegrationRecord, origin: string): string | null {
  const base = origin.replace(/\/$/, '')
  if (card.key === 'website') return `${base}/api/integrations/webhook/leads?integration=${row.id}`
  if (card.key === 'universal_webhook') return `${base}/api/integrations/inbound/${row.id}`
  return null
}

function hasStoredSecret(row: IntegrationRecord): boolean {
  return Boolean(row.webhook_secret || row.webhook_secret_hash || row.webhook_secret_encrypted)
}

function inboundSecretMatches(row: IntegrationRecord, presented: string): boolean {
  if (row.webhook_secret_hash) return hashesMatch(row.webhook_secret_hash, presented)
  if (row.webhook_secret) return secretsMatch(row.webhook_secret, presented)
  return false
}

function optionalUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    return new URL(value.trim()).toString()
  } catch {
    return null
  }
}

interface InboundLead {
  name: string
  phone: string
  email: string | null
  message: string | null
  sourceUrl: string | null
  gclid: string | null
  metaLeadId: string | null
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
}

function readLead(value: unknown): InboundLead | null {
  if (!value || typeof value !== 'object') return null
  const body = value as Record<string, unknown>
  const utm = body.utm && typeof body.utm === 'object' ? body.utm as Record<string, unknown> : {}
  const name = text(body.name, 200)
  const phone = text(body.phone, 40)
  if (!name || !phone) return null
  return {
    name,
    phone,
    email: text(body.email, 200),
    message: text(body.message, 4000),
    sourceUrl: text(body.source_url, 500),
    gclid: text(body.gclid, 200),
    metaLeadId: text(body.meta_lead_id, 200),
    utmSource: text(body.utm_source, 200) ?? text(utm.utm_source, 200),
    utmMedium: text(body.utm_medium, 200) ?? text(utm.utm_medium, 200),
    utmCampaign: text(body.utm_campaign, 200) ?? text(utm.utm_campaign, 200),
  }
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.slice(0, max)
}
