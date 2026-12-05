import { catalogCard, resolveCardState } from '@/lib/integrations/catalog'
import type { IntegrationRecord, IntegrationStore } from '@/lib/integrations/store'
import { alertKindForWarning, canSendAlert, cardWarnings, WARNING_TEXT, type AlertKind } from '@/lib/integrations/warnings'

export interface AlertMail {
  to: string[]
  subject: string
  text: string
}

export interface AlertScanResult {
  scanned: number
  sent: number
  failed: number
  resolved: number
}

const ALERT_KINDS = ['invalid_signature', 'no_events', 'token_expiring'] as const

/** Walks active integrations, records alerts, and sends at most one email per kind per day. */
export async function scanIntegrationAlerts(input: {
  store: IntegrationStore
  now: Date
  send: (mail: AlertMail) => Promise<void>
}): Promise<AlertScanResult> {
  const rows = await input.store.listAll()
  const active = rows.filter((row) => row.status === 'active')
  const byCompany = new Map<string, IntegrationRecord[]>()
  for (const row of active) {
    const list = byCompany.get(row.company_id) ?? []
    list.push(row)
    byCompany.set(row.company_id, list)
  }

  const result: AlertScanResult = { scanned: active.length, sent: 0, failed: 0, resolved: 0 }
  for (const [companyId, companyRows] of byCompany) {
    try {
      const outcome = await scanCompany(input, companyId, companyRows)
      result.sent += outcome.sent
      result.failed += outcome.failed
      result.resolved += outcome.resolved
    } catch {
      result.failed += companyRows.length
    }
  }
  return result
}

async function scanCompany(
  input: { store: IntegrationStore; now: Date; send: (mail: AlertMail) => Promise<void> },
  companyId: string,
  rows: IntegrationRecord[],
): Promise<Pick<AlertScanResult, 'sent' | 'failed' | 'resolved'>> {
  const [staleDays, existing, emails] = await Promise.all([
    input.store.staleDays(companyId),
    input.store.listAlerts(companyId),
    input.store.adminEmails(companyId),
  ])
  const outcome = { sent: 0, failed: 0, resolved: 0 }
  for (const row of rows) {
    const card = catalogCard(row.integration_key ?? 'website')
    if (!card) continue
    const state = resolveCardState({ card, planKey: null, enabled: true, row })
    const warnings = cardWarnings({
      card,
      state,
      lastEventAt: row.last_event_at,
      connectedAt: row.created_at ?? null,
      failureCount: row.failure_count ?? 0,
      errorMessage: row.error_message,
      tokenExpiresAt: row.token_expires_at ?? null,
      now: input.now,
      staleDays,
    })
    const openKinds = new Set(
      warnings
        .map((warning) => alertKindForWarning(warning.kind))
        .filter((kind): kind is AlertKind => kind !== null),
    )
    for (const kind of ALERT_KINDS) {
      const previous = existing.find((item) => item.integration_id === row.id && item.kind === kind)
      if (!openKinds.has(kind)) {
        if (previous && !previous.resolved_at) {
          try {
            await input.store.resolveAlert({
              company_id: companyId,
              integration_id: row.id,
              kind,
              resolvedAt: input.now.toISOString(),
            })
            previous.resolved_at = input.now.toISOString()
            outcome.resolved += 1
          } catch {
            outcome.failed += 1
          }
        }
        continue
      }
      if (!canSendAlert(previous?.last_sent_at ?? null, input.now) || emails.length === 0) continue
      const copy = WARNING_TEXT[kind === 'token_expiring' ? 'token_expired' : kind]
      try {
        await input.send({
          to: emails,
          subject: `Integration ${card.key}: ${copy.en}`,
          text: `${copy.he}\n${copy.ru}\n${copy.en}\n${copy.sr}`,
        })
      } catch {
        outcome.failed += 1
        continue
      }
      try {
        const sentAt = input.now.toISOString()
        await input.store.markAlertSent({
          company_id: companyId,
          integration_id: row.id,
          kind,
          sentAt,
        })
        if (previous) {
          previous.last_sent_at = sentAt
          previous.resolved_at = null
        } else {
          existing.push({
            company_id: companyId,
            integration_id: row.id,
            kind,
            last_sent_at: sentAt,
            resolved_at: null,
          })
        }
        outcome.sent += 1
      } catch {
        outcome.failed += 1
      }
    }
  }
  return outcome
}
