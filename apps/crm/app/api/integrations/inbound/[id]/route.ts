import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit } from '@/lib/rate-limit'
import { acceptInbound } from '@/lib/integrations/service'
import { supabaseIntegrationStore } from '@/lib/integrations/supabase-store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 64 * 1024

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid secret' }, { status: 401 })
  }
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Body too large' }, { status: 413 })
  }
  const rawBody = await request.text()
  let rateAllowed = true
  try {
    // Counter lives in Upstash Redis (prefix rl:public), shared across instances.
    // The local Map in lib/rate-limit.ts only caches the Redis client.
    const limit = await checkRateLimit(`inbound:${id}`, { maxRequests: 30, windowMs: 60_000 })
    rateAllowed = limit.allowed
  } catch (error) {
    console.error('[integrations] rate limit failed:', error instanceof Error ? error.message : 'unknown')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
  try {
    const result = await acceptInbound({
      store: supabaseIntegrationStore(),
      integrationId: id,
      secret: request.headers.get('x-webhook-secret'),
      rawBody,
      rateAllowed,
    })
    return NextResponse.json(result.body, { status: result.status })
  } catch (error) {
    console.error('[integrations] inbound failed')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
