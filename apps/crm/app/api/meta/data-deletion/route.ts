import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Meta app-review data deletion callback.
 * Records the request and returns the confirmation Meta requires.
 * It does not delete leads from the existing Facebook webhook company.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.FB_APP_SECRET
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret || !url || !key) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 })

  const form = await request.formData().catch(() => null)
  const signed = form?.get('signed_request')
  const userId = typeof signed === 'string' ? readSignedUser(signed, secret) : null
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const confirmation = randomBytes(8).toString('hex')
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await supabase.from('meta_deletion_requests').insert({
    confirmation_code: confirmation,
    meta_user_id: userId,
  })
  if (error) return NextResponse.json({ error: 'Could not record the request' }, { status: 500 })

  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
  return NextResponse.json({
    url: `${origin}/legal/meta-deletion?code=${confirmation}`,
    confirmation_code: confirmation,
  })
}

function readSignedUser(signedRequest: string, appSecret: string): string | null {
  const [encodedSig, encodedPayload] = signedRequest.split('.')
  if (!encodedSig || !encodedPayload) return null
  const expected = createHmac('sha256', appSecret).update(encodedPayload).digest()
  const provided = Buffer.from(encodedSig, 'base64url')
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null
  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as { user_id?: unknown }
    return typeof payload.user_id === 'string' ? payload.user_id : null
  } catch {
    return null
  }
}
