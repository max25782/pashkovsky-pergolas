/** Not a database column. Used only when the encrypted columns are not migrated yet. */
export interface SecretWrite extends Omit<IntegrationRecord, 'id' | 'company_name'> {
  plaintextFallback?: string
}

export type SecretPatch = Partial<IntegrationRecord> & { plaintextFallback?: string }

export interface IntegrationRecord {
  id: string
  company_id: string
  integration_key: string | null
  type: string
  status: string
  website_url: string | null
  webhook_secret: string | null
  webhook_secret_hash: string | null
  webhook_secret_encrypted: string | null
  secret_key_version: number | null
  error_message: string | null
  last_event_at: string | null
  config_encrypted: string | null
  key_version: number | null
  created_by: string | null
  company_name?: string | null
  failure_count?: number
  token_expires_at?: string | null
  created_at?: string | null
}

export interface IntegrationAlertRow {
  company_id: string
  integration_id: string
  kind: string
  last_sent_at: string | null
  resolved_at: string | null
}

export interface IntegrationEventRow {
  integration_id: string | null
  company_id: string
  event_type: string
  created_at: string
}

export interface IntegrationStore {
  role(userId: string, companyId: string): Promise<string | null>
  featureFlags(companyId: string): Promise<Record<string, boolean>>
  planKey(companyId: string): Promise<string | null>
  listForCompany(companyId: string): Promise<IntegrationRecord[]>
  listAll(): Promise<IntegrationRecord[]>
  latestEvents(companyId: string | null, limit: number): Promise<IntegrationEventRow[]>
  insert(row: SecretWrite): Promise<IntegrationRecord>
  update(id: string, companyId: string, patch: SecretPatch): Promise<IntegrationRecord | null>
  addEvent(event: { company_id: string; integration_id: string; event_type: string; payload: Record<string, unknown> }): Promise<void>
  addRequest(input: { company_id: string; integration_key: string; user_id: string; note: string | null }): Promise<'created' | 'exists'>
  requestCounts(): Promise<Array<{ integration_key: string; count: number }>>
  findLeadByPhone(companyId: string, phone: string): Promise<{ id: string } | null>
  insertLead(row: Record<string, unknown>): Promise<{ id: string }>
  getById(id: string): Promise<IntegrationRecord | null>
  staleDays(companyId: string): Promise<number>
  listAlerts(companyId: string): Promise<IntegrationAlertRow[]>
  markAlertSent(input: { company_id: string; integration_id: string; kind: string; sentAt: string }): Promise<void>
  resolveAlert(input: { company_id: string; integration_id: string; kind: string; resolvedAt: string }): Promise<void>
  adminEmails(companyId: string): Promise<string[]>
  addAudit(input: { companyId: string; userId: string; action: string; integrationId: string; integrationKey: string }): Promise<void>
  recordFailure(id: string, companyId: string): Promise<number>
  clearFailure(id: string, companyId: string): Promise<void>
}
