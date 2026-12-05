/**
 * Inbound leads (site / Meta / public form / Zapier / integrations):
 * never reject with 402 on leads_total — accept, mark over_limit, audit, notify.
 * Manual create/import must still hard-block via assertWithinLimit + 402.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  assertWithinLimit,
  type LimitCheckResult,
} from '@/lib/subscription/assert-within-limit'
import {
  escapeHtml,
  notifyRecipients,
  resolveCompanyRecipients,
} from '@/lib/company-notify'

export interface InboundLeadLimitState {
  overLimit: boolean
  check: LimitCheckResult | null
}

/**
 * Soft peek: leads_total check does not consume quota.
 * If RPC missing (migration not applied), treat as within limit.
 */
export async function peekInboundLeadLimit(
  companyId: string,
  client: SupabaseClient,
): Promise<InboundLeadLimitState> {
  try {
    const check = await assertWithinLimit(companyId, 'leads', 1, client)
    if (check.allowed) return { overLimit: false, check }
    if (check.code === 'LIMIT_CHECK_FAILED' || check.code === 'SERVER_NOT_CONFIGURED') {
      return { overLimit: false, check }
    }
    return { overLimit: true, check }
  } catch (err) {
    console.error('[inbound-lead-over-limit] peek failed:', err)
    return { overLimit: false, check: null }
  }
}

export function mergeOverLimitMetadata(
  metadata: Record<string, unknown> | null | undefined,
  overLimit: boolean,
  check: LimitCheckResult | null,
): Record<string, unknown> {
  const base = metadata && typeof metadata === 'object' ? { ...metadata } : {}
  if (!overLimit) return base
  return {
    ...base,
    over_limit: true,
    over_limit_at: new Date().toISOString(),
    over_limit_kind: 'leads_total',
    over_limit_current: check?.current ?? null,
    over_limit_max: check?.limit ?? null,
  }
}

/** Fire-and-forget audit + owner email; never throws to caller. */
export async function recordInboundLeadOverLimit(opts: {
  supabase: SupabaseClient
  companyId: string
  leadId: string | null
  source: string
  check: LimitCheckResult | null
}): Promise<void> {
  const { supabase, companyId, leadId, source, check } = opts
  try {
    await supabase.from('audit_logs').insert({
      company_id: companyId,
      action: 'plan_limit_exceeded',
      resource_type: 'leads',
      resource_id: leadId,
      status: 'success',
      metadata: {
        kind: 'leads_total',
        source,
        inbound: true,
        soft_accepted: true,
        current: check?.current ?? null,
        limit: check?.limit ?? null,
      },
    })
  } catch (err) {
    console.error('[inbound-lead-over-limit] audit insert failed:', err)
  }

  try {
    const recipients = await resolveCompanyRecipients(supabase, companyId)
    const current = check?.current ?? '?'
    const limit = check?.limit ?? '?'
    await notifyRecipients(
      recipients,
      {
        subject: 'Lead accepted over plan limit',
        html: `<p>A new inbound lead was accepted while your plan is over the leads limit.</p>
<p>Source: <strong>${escapeHtml(source)}</strong></p>
<p>Usage: ${escapeHtml(String(current))} / ${escapeHtml(String(limit))}</p>
<p>Upgrade your plan or archive old leads to restore headroom. Manual lead creation remains blocked.</p>`,
      },
      '[inbound-lead-over-limit]',
    )
  } catch (err) {
    console.error('[inbound-lead-over-limit] notify failed:', err)
  }
}
