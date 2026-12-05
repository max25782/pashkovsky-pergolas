/**
 * @jest-environment node
 */
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key'

const rpcMock = jest.fn()

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({
    rpc: rpcMock,
  })),
}))

import { assertWithinLimit, releaseLimitUsage } from '../assert-within-limit'

describe('assertWithinLimit', () => {
  beforeEach(() => {
    rpcMock.mockReset()
  })

  it('blocks when RPC returns allowed false and does not claim success', async () => {
    rpcMock.mockResolvedValue({
      data: { allowed: false, code: 'LIMIT_DEALS', kind: 'deals', current: 200, limit: 200 },
      error: null,
    })
    const result = await assertWithinLimit('co-a', 'deals', 1)
    expect(result.allowed).toBe(false)
    expect(result.code).toBe('LIMIT_DEALS')
    expect(rpcMock).toHaveBeenCalledWith('assert_within_limit', {
      p_company_id: 'co-a',
      p_kind: 'deals',
      p_delta: 1,
    })
  })

  it('allows unlimited (-1)', async () => {
    rpcMock.mockResolvedValue({
      data: { allowed: true, code: 'OK', kind: 'users', current: 99, limit: -1, is_unlimited: true },
      error: null,
    })
    const result = await assertWithinLimit('co-a', 'users', 1)
    expect(result.allowed).toBe(true)
    expect(result.is_unlimited).toBe(true)
  })

  it('releaseLimitUsage calls release RPC', async () => {
    rpcMock.mockResolvedValue({ data: { ok: true }, error: null })
    await releaseLimitUsage('co-a', 'storage_mb', 1.5)
    expect(rpcMock).toHaveBeenCalledWith('release_limit_usage', {
      p_company_id: 'co-a',
      p_kind: 'storage_mb',
      p_delta: 1.5,
    })
  })

  /**
   * Mirrors assert_within_limit FOR UPDATE semantics for consumable kinds
   * (deals / storage / ai_requests): two concurrent claims at limit=1
   * must not both succeed.
   */
  it('parallel claims with limit 1 allow only one when serialized (FOR UPDATE contract)', async () => {
    let current = 0
    const limit = 1
    let chain: Promise<void> = Promise.resolve()

    function withRowLock<T>(fn: () => T): Promise<T> {
      const run = chain.then(() => fn())
      chain = run.then(
        () => undefined,
        () => undefined,
      )
      return run
    }

    async function claim(): Promise<{ allowed: boolean }> {
      return withRowLock(() => {
        if (current + 1 > limit) return { allowed: false }
        current += 1
        return { allowed: true }
      })
    }

    const [a, b] = await Promise.all([claim(), claim()])
    const allowedCount = [a, b].filter((r) => r.allowed).length
    expect(allowedCount).toBe(1)
    expect(current).toBe(1)
  })

  it('unsynchronized parallel claims can both pass (shows why RPC must lock)', async () => {
    let current = 0
    const limit = 1

    async function naiveClaim(): Promise<{ allowed: boolean }> {
      const snapshot = current
      await Promise.resolve()
      if (snapshot + 1 > limit) return { allowed: false }
      current = snapshot + 1
      return { allowed: true }
    }

    const [a, b] = await Promise.all([naiveClaim(), naiveClaim()])
    const allowedCount = [a, b].filter((r) => r.allowed).length
    expect(allowedCount).toBe(2)
  })
})
