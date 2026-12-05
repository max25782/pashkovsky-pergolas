/**
 * SuperAdmin API - List Integrations
 * GET /api/platform/integrations/list
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/middleware/superadmin-auth'
import { superadminOverview } from '@/lib/integrations/service'
import { supabaseIntegrationStore } from '@/lib/integrations/supabase-store'

export const dynamic = 'force-dynamic'

/**
 * GET - List all integrations
 */
export async function GET(request: NextRequest) {
  try {
    // Verify SuperAdmin
    await requireSuperAdmin(request)
    const result = await superadminOverview(supabaseIntegrationStore())
    return NextResponse.json(result.body)
  } catch (error: unknown) {
    console.error('[Platform API] List integrations error:', error instanceof Error ? error.message : 'unknown')
    const msg = error instanceof Error ? error.message : String(error)
    if (msg?.includes('Unauthorized') || msg?.includes('Forbidden')) {
      return NextResponse.json(
        { error: msg },
        { status: msg.includes('Unauthorized') ? 401 : 403 }
      )
    }

    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

