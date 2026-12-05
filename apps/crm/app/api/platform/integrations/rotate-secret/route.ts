/**
 * SuperAdmin no longer rotates webhook secrets.
 * A rotation with no one-time reveal would break the live website webhook.
 * The company owner reissues the secret from the integrations catalog and sees it once.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/middleware/superadmin-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    await requireSuperAdmin(request)
    return NextResponse.json(
      { error: 'Reissue the secret from the company integrations page' },
      { status: 400 },
    )
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error)
    if (msg.includes('Unauthorized') || msg.includes('Forbidden')) {
      return NextResponse.json({ error: msg }, { status: msg.includes('Unauthorized') ? 401 : 403 })
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
