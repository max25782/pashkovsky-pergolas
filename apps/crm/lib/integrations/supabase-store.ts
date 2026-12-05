import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { newLeadDefaults } from '@/lib/leads/new-lead-defaults'
import { getSupabaseUrlForServiceRole } from '@/lib/supabase-admin-url'
import type { IntegrationRecord, IntegrationStore } from '@/lib/integrations/store'

function client(): SupabaseClient {
  const url = getSupabaseUrlForServiceRole()
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Server not configured')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

const OPTIONAL_SECRET_COLUMNS = ['webhook_secret_hash', 'webhook_secret_encrypted', 'secret_key_version']

function databasePayload(row: Record<string, unknown>, dropped: string[]): Record<string, unknown> {
  const payload: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    if (key === 'plaintextFallback' || key === 'company_name' || dropped.includes(key)) continue
    payload[key] = value
  }
  const sealedColumnsDropped = dropped.some((column) => OPTIONAL_SECRET_COLUMNS.includes(column))
  if (sealedColumnsDropped && payload.webhook_secret == null && typeof row.plaintextFallback === 'string') {
    payload.webhook_secret = row.plaintextFallback
  }
  return payload
}

async function writeRow(
  db: SupabaseClient,
  action: 'insert' | 'update',
  row: Record<string, unknown>,
  target?: { id: string; companyId: string },
): Promise<Record<string, unknown> | null> {
  const dropped: string[] = []
  for (;;) {
    const payload = databasePayload(row, dropped)
    const query = action === 'insert'
      ? db.from('company_integrations').insert(payload).select('*').maybeSingle()
      : db.from('company_integrations').update(payload).eq('id', target!.id).eq('company_id', target!.companyId).select('*').maybeSingle()
    const { data, error } = await query
    if (!error) return data ? data as Record<string, unknown> : null
    const missing = OPTIONAL_SECRET_COLUMNS.find((column) => error.message.includes(column) && !dropped.includes(column))
    if (!missing) throw error
    dropped.push(missing)
  }
}

function asRecord(row: Record<string, unknown>): IntegrationRecord {
  const company = row.companies
  const companyName = company && typeof company === 'object' && 'name' in company
    ? String((company as { name?: unknown }).name ?? '')
    : null
  return {
    id: String(row.id),
    company_id: String(row.company_id),
    integration_key: typeof row.integration_key === 'string' ? row.integration_key : null,
    type: typeof row.type === 'string' ? row.type : 'webhook',
    status: typeof row.status === 'string' ? row.status : 'not_connected',
    website_url: typeof row.website_url === 'string' ? row.website_url : null,
    webhook_secret: typeof row.webhook_secret === 'string' ? row.webhook_secret : null,
    webhook_secret_hash: typeof row.webhook_secret_hash === 'string' ? row.webhook_secret_hash : null,
    webhook_secret_encrypted: typeof row.webhook_secret_encrypted === 'string' ? row.webhook_secret_encrypted : null,
    secret_key_version: typeof row.secret_key_version === 'number' ? row.secret_key_version : null,
    error_message: typeof row.error_message === 'string' ? row.error_message : null,
    last_event_at: typeof row.last_event_at === 'string' ? row.last_event_at : null,
    config_encrypted: typeof row.config_encrypted === 'string' ? row.config_encrypted : null,
    key_version: typeof row.key_version === 'number' ? row.key_version : null,
    created_by: typeof row.created_by === 'string' ? row.created_by : null,
    company_name: companyName,
    failure_count: typeof row.failure_count === 'number' ? row.failure_count : 0,
    token_expires_at: typeof row.token_expires_at === 'string' ? row.token_expires_at : null,
    created_at: typeof row.created_at === 'string' ? row.created_at : null,
  }
}

export function supabaseIntegrationStore(): IntegrationStore {
  const db = client()
  return {
    async role(userId, companyId) {
      const { data, error } = await db
        .from('company_members')
        .select('role')
        .eq('user_id', userId)
        .eq('company_id', companyId)
        .maybeSingle()
      if (error) throw error
      return typeof data?.role === 'string' ? data.role : null
    },
    async featureFlags(companyId) {
      const { data, error } = await db
        .from('company_settings')
        .select('features')
        .eq('company_id', companyId)
        .maybeSingle()
      if (error) throw error
      const features = data?.features
      if (!features || typeof features !== 'object' || Array.isArray(features)) return {}
      const integrations = (features as { integrations?: unknown }).integrations
      if (!integrations || typeof integrations !== 'object' || Array.isArray(integrations)) return {}
      const flags: Record<string, boolean> = {}
      for (const [key, value] of Object.entries(integrations)) {
        if (value === true) flags[key] = true
      }
      return flags
    },
    async planKey(companyId) {
      const { data, error } = await db
        .from('company_subscriptions')
        .select('created_at, subscription_plans(plan_key)')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) return null
      const plan = data?.subscription_plans
      if (plan && typeof plan === 'object' && 'plan_key' in plan) {
        const key = (plan as { plan_key?: unknown }).plan_key
        return typeof key === 'string' ? key : null
      }
      return null
    },
    async listForCompany(companyId) {
      const { data, error } = await db.from('company_integrations').select('*').eq('company_id', companyId)
      if (error) throw error
      return (data ?? []).map((row) => asRecord(row as Record<string, unknown>))
    },
    async listAll() {
      const { data, error } = await db
        .from('company_integrations')
        .select('*, companies(name)')
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []).map((row) => asRecord(row as Record<string, unknown>))
    },
    async latestEvents(companyId, limit) {
      let query = db
        .from('integration_events')
        .select('integration_id, company_id, event_type, created_at')
        .order('created_at', { ascending: false })
        .limit(limit)
      if (companyId) query = query.eq('company_id', companyId)
      const { data, error } = await query
      if (error) throw error
      return (data ?? []).map((row) => ({
        integration_id: typeof row.integration_id === 'string' ? row.integration_id : null,
        company_id: String(row.company_id),
        event_type: String(row.event_type),
        created_at: String(row.created_at),
      }))
    },
    async insert(row) {
      const data = await writeRow(db, 'insert', row as unknown as Record<string, unknown>)
      if (!data) throw new Error('Integration was not saved')
      return asRecord(data)
    },
    async update(id, companyId, patch) {
      const data = await writeRow(db, 'update', { ...patch, updated_at: new Date().toISOString() } as Record<string, unknown>, {
        id,
        companyId,
      })
      return data ? asRecord(data) : null
    },
    async addEvent(event) {
      const { error } = await db.from('integration_events').insert(event)
      if (error) throw error
    },
    async addRequest(input) {
      const { data: existing, error: readError } = await db
        .from('integration_requests')
        .select('id')
        .eq('company_id', input.company_id)
        .eq('integration_key', input.integration_key)
        .maybeSingle()
      if (readError) throw readError
      if (existing) return 'exists'
      const { error } = await db.from('integration_requests').insert(input)
      if (error && (error.code === '23505' || /duplicate|unique/i.test(error.message))) return 'exists'
      if (error) throw error
      return 'created'
    },
    async requestCounts() {
      const { data, error } = await db.from('integration_requests').select('integration_key')
      if (error) return []
      const counts = new Map<string, number>()
      for (const row of data ?? []) {
        const key = String(row.integration_key)
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
      return [...counts.entries()]
        .map(([integration_key, count]) => ({ integration_key, count }))
        .sort((a, b) => b.count - a.count)
    },
    async findLeadByPhone(companyId, phone) {
      const { data, error } = await db
        .from('leads')
        .select('id')
        .eq('company_id', companyId)
        .eq('phone', phone)
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return data?.id ? { id: String(data.id) } : null
    },
    async insertLead(row) {
      const companyId = String(row.company_id)
      const {
        peekInboundLeadLimit,
        mergeOverLimitMetadata,
        recordInboundLeadOverLimit,
      } = await import('@/lib/subscription/inbound-lead-over-limit')
      const inboundLimit = await peekInboundLeadLimit(companyId, db)
      const existingMeta =
        row.metadata && typeof row.metadata === 'object'
          ? (row.metadata as Record<string, unknown>)
          : {}
      const metadata = mergeOverLimitMetadata(
        existingMeta,
        inboundLimit.overLimit,
        inboundLimit.check,
      )
      const defaults = await newLeadDefaults(db, companyId)
      const { data, error } = await db
        .from('leads')
        .insert({ ...defaults, ...row, metadata })
        .select('id')
        .single()
      if (error) throw error
      if (inboundLimit.overLimit) {
        void recordInboundLeadOverLimit({
          supabase: db,
          companyId,
          leadId: data?.id ? String(data.id) : null,
          source: String(row.source ?? 'integration'),
          check: inboundLimit.check,
        })
      }
      return { id: String(data.id) }
    },
    async getById(id) {
      const { data, error } = await db.from('company_integrations').select('*').eq('id', id).maybeSingle()
      if (error) throw error
      return data ? asRecord(data as Record<string, unknown>) : null
    },
    async staleDays(companyId) {
      const { data, error } = await db.from('company_settings').select('features').eq('company_id', companyId).maybeSingle()
      if (error || !data?.features || typeof data.features !== 'object') return 7
      const raw = (data.features as { integration_stale_days?: unknown }).integration_stale_days
      const days = typeof raw === 'number' ? raw : Number(raw)
      return Number.isFinite(days) && days > 0 ? days : 7
    },
    async listAlerts(companyId) {
      const { data, error } = await db
        .from('integration_alerts')
        .select('company_id, integration_id, kind, last_sent_at, resolved_at')
        .eq('company_id', companyId)
      if (error) throw new Error('integration_alerts unavailable')
      return (data ?? []).map((row) => ({
        company_id: String(row.company_id),
        integration_id: String(row.integration_id),
        kind: String(row.kind),
        last_sent_at: typeof row.last_sent_at === 'string' ? row.last_sent_at : null,
        resolved_at: typeof row.resolved_at === 'string' ? row.resolved_at : null,
      }))
    },
    async markAlertSent(input) {
      const { error } = await db.from('integration_alerts').upsert(
        {
          company_id: input.company_id,
          integration_id: input.integration_id,
          kind: input.kind,
          last_sent_at: input.sentAt,
          resolved_at: null,
        },
        { onConflict: 'company_id,integration_id,kind' },
      )
      if (error) throw error
    },
    async resolveAlert(input) {
      const { error } = await db
        .from('integration_alerts')
        .update({ resolved_at: input.resolvedAt })
        .eq('company_id', input.company_id)
        .eq('integration_id', input.integration_id)
        .eq('kind', input.kind)
        .is('resolved_at', null)
      if (error && !/integration_alerts|schema cache/i.test(error.message)) throw error
    },
    async adminEmails(companyId) {
      const { data, error } = await db
        .from('company_members')
        .select('user_id, role')
        .eq('company_id', companyId)
        .in('role', ['owner', 'admin'])
      if (error || !data?.length) return []
      const ids = data.map((row) => String(row.user_id))
      const { data: users, error: userError } = await db.from('users').select('id, email').in('id', ids)
      if (userError || !users) return []
      return users.map((user) => user.email).filter((email): email is string => typeof email === 'string' && email.includes('@'))
    },
    async addAudit(input) {
      const { error } = await db.from('audit_logs').insert({
        company_id: input.companyId,
        user_id: input.userId,
        action: input.action,
        resource_type: 'company_integration',
        resource_id: input.integrationId,
        status: 'success',
        metadata: { integration_key: input.integrationKey },
      })
      if (error) throw error
    },
    async recordFailure(id, companyId) {
      const current = await this.getById(id)
      if (!current || current.company_id !== companyId) return 0
      const count = (current.failure_count ?? 0) + 1
      const patch: Record<string, unknown> = { failure_count: count }
      if (count >= 3) patch.error_message = 'invalid_signature'
      await this.update(id, companyId, patch)
      return count
    },
    async clearFailure(id, companyId) {
      await this.update(id, companyId, { failure_count: 0, error_message: null })
    },
  }
}
