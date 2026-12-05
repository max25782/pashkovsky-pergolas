/**
 * Company storage quota via assert_within_limit (limits.storage_mb, -1 = unlimited).
 * Missing limit key = configuration error (not unlimited).
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  assertWithinLimit,
  releaseLimitUsage,
} from '@/lib/subscription/assert-within-limit'

export const STORAGE_QUOTA_EXCEEDED = 'Storage quota exceeded'

export interface StorageQuotaResult {
  ok: boolean
  error?: string
  usedMb: number | null
  limitMb: number | null
  /** True when the quota function is not installed yet. */
  unchecked: boolean
}

export function bytesToMb(bytes: number): number {
  return bytes / (1024 * 1024)
}

export async function consumeStorageBytes(
  db: SupabaseClient,
  companyId: string,
  deltaBytes: number,
): Promise<StorageQuotaResult> {
  if (!companyId || !Number.isFinite(deltaBytes) || deltaBytes === 0) {
    return { ok: true, usedMb: null, limitMb: null, unchecked: false }
  }

  const deltaMb = bytesToMb(deltaBytes)
  const result = await assertWithinLimit(companyId, 'storage_mb', deltaMb, db)

  if (result.code === 'LIMIT_CHECK_FAILED' || result.code === 'SERVER_NOT_CONFIGURED') {
    // Fallback to legacy RPC if 078 not applied yet
    const { data, error } = await db.rpc('try_consume_storage_mb', {
      p_company_id: companyId,
      p_delta_mb: deltaMb,
    })
    if (error) {
      const code = 'code' in error ? String(error.code) : ''
      const message = error.message ?? ''
      const missing =
        code === '42883' ||
        code === 'PGRST202' ||
        message.toLowerCase().includes('try_consume_storage_mb')
      if (missing) {
        console.warn('[storage-quota] no quota RPC installed; upload unchecked')
        return { ok: true, usedMb: null, limitMb: null, unchecked: true }
      }
      return { ok: false, error: 'Storage quota check failed', usedMb: null, limitMb: null, unchecked: false }
    }
    const row = data && typeof data === 'object' ? (data as Record<string, unknown>) : null
    const ok = row?.ok === true
    return {
      ok,
      error: ok ? undefined : STORAGE_QUOTA_EXCEEDED,
      usedMb: typeof row?.used_mb === 'number' ? row.used_mb : null,
      limitMb: typeof row?.limit_mb === 'number' ? row.limit_mb : null,
      unchecked: false,
    }
  }

  if (!result.allowed) {
    return {
      ok: false,
      error: STORAGE_QUOTA_EXCEEDED,
      usedMb: result.current ?? null,
      limitMb: result.limit ?? null,
      unchecked: false,
    }
  }

  return {
    ok: true,
    usedMb: result.current ?? null,
    limitMb: result.limit ?? null,
    unchecked: false,
  }
}

export async function releaseStorageBytes(
  db: SupabaseClient,
  companyId: string,
  deltaBytes: number,
): Promise<void> {
  if (!companyId || !Number.isFinite(deltaBytes) || deltaBytes === 0) return
  await releaseLimitUsage(companyId, 'storage_mb', bytesToMb(deltaBytes), db)
}
