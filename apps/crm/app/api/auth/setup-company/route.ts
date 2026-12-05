import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendEmail } from '@/lib/email'
import {
  generateWelcomeEmailHTML,
  generateWelcomeEmailSubject,
} from '@/lib/email/templates/early-bird'
import { seedCompanyStages, stagesFromRegistration } from '@/lib/deals/stage-store'
import { stagesForNewFirm, templateIdForIndustry } from '@/lib/deals/stages'
import { pickProfileUpdate } from '@/lib/company/profile-update'

const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

const supabase = SUPABASE_URL && SERVICE_KEY
  ? createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: 'public' } })
  : undefined

function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 50)
}

/**
 * POST /api/auth/setup-company
 * Create company and link to Supabase Auth user
 */
export async function POST(req: NextRequest) {
  if (!supabase || !SUPABASE_URL) {
    return NextResponse.json(
      { error: 'Server configuration error' },
      { status: 500 }
    )
  }

  try {
    const body = await req.json()
    const {
      user_id,
      email,
      full_name,
      company_name,
      industry,
      registration_source,
      utm_source,
      utm_medium,
      utm_campaign,
      referrer_url,
      deal_stages,
      whatsapp_number,
      whatsapp_template,
    } = body

    // Optional WhatsApp contact. Checked up front so a typo cannot leave a half-created firm.
    const contact = pickProfileUpdate({ whatsapp_number, whatsapp_template })
    if (contact.errors.length > 0) {
      return NextResponse.json({ error: 'Invalid WhatsApp data', codes: contact.errors }, { status: 400 })
    }

    // The kanban stages the firm chose at registration. Checked before anything is created.
    let chosenStages = null
    if (deal_stages !== undefined) {
      const parsed = stagesFromRegistration(deal_stages)
      if (!parsed.ok) {
        return NextResponse.json({ error: 'Invalid deal stages', errors: parsed.errors }, { status: 400 })
      }
      chosenStages = parsed.stages
    }

    // Validate required fields
    if (!user_id || !email || !company_name) {
      return NextResponse.json(
        { error: 'Missing required fields: user_id, email, company_name' },
        { status: 400 }
      )
    }

    // Derive canonical source if not provided
    function deriveSource(medium?: string, provided?: string): string {
      if (provided) return provided
      if (!medium) return 'direct'
      if (medium === 'cpc' || medium === 'paid') return 'google_ads'
      if (medium === 'organic') return 'organic'
      if (medium === 'referral') return 'referral'
      return 'direct'
    }

    const resolvedSource = deriveSource(utm_medium, registration_source)


    // Step 1: Check if user already has a company
    const { data: existingMember } = await supabase
      .from('company_members')
      .select('company_id')
      .eq('user_id', user_id)
      .single()

    if (existingMember) {
      return NextResponse.json({ 
        success: true,
        message: 'User already has a company',
        company_id: existingMember.company_id
      })
    }

    // Step 2: Create company (placeholder trial dates — set definitively after Early Bird claim)
    const slug = generateSlug(company_name)
    const { data: company, error: companyError } = await supabase
      .from('companies')
      .insert({
        name:                company_name,
        slug,
        status:              'trial',
        plan:                'trial',
        industry:            industry || 'general',
        primary_email:       email,
        registration_source: resolvedSource,
        utm_source:          utm_source   || null,
        utm_medium:          utm_medium   || null,
        utm_campaign:        utm_campaign || null,
        referrer_url:        referrer_url || null,
      })
      .select()
      .single()

    if (companyError || !company) {
      console.error('[Setup Company] Company creation error:', companyError)
      return NextResponse.json(
        { error: 'Failed to create company' },
        { status: 500 }
      )
    }


    // Step 3: Add user as owner of the company
    const { error: memberError } = await supabase
      .from('company_members')
      .insert({
        company_id: company.id,
        user_id: user_id,
        role: 'owner',
        permissions: { all: true },
        joined_at: new Date().toISOString(),
      })

    if (memberError) {
      console.error('[Setup Company] Membership error:', memberError)
      // Rollback
      await supabase.from('companies').delete().eq('id', company.id)
      return NextResponse.json(
        { error: 'Failed to create membership' },
        { status: 500 }
      )
    }

    // Step 3.2: The firm's kanban columns: exactly the chosen ones, or its industry template.
    // Best effort like the steps below: a missing deal_stages table (migration 063 not
    // applied) must not stop a registration; the firm then sees the default columns.
    try {
      await seedCompanyStages(
        supabase,
        company.id,
        chosenStages ?? stagesForNewFirm(templateIdForIndustry(industry)),
      )
    } catch (stagesError) {
      console.error('[Setup Company] Could not create deal stages for', company.id, stagesError)
    }

    // WhatsApp number and greeting are optional; with no number the firm simply has no WhatsApp
    // buttons. Best effort: columns from migration 064 may not exist yet.
    if (Object.keys(contact.update).length > 0) {
      const { error: contactError } = await supabase.from('companies').update(contact.update).eq('id', company.id)
      if (contactError) {
        console.error('[Setup Company] Could not save WhatsApp settings for', company.id, contactError.message)
      }
    }

    // Step 3.5: Atomically claim an Early Bird position. NULL = cohort full.
    // Early birds get 14-day full-access trial; everyone else gets 3 days at default tier.
    let earlyBirdPosition: number | null = null
    {
      const { data: claimed, error: claimError } = await supabase.rpc(
        'claim_early_bird_spot',
        { p_company_id: company.id }
      )
      if (claimError) {
        console.error('[Setup Company] Early Bird claim error:', claimError)
      } else if (typeof claimed === 'number') {
        earlyBirdPosition = claimed
      }
    }

    const isEarlyBird = earlyBirdPosition !== null
    const trialDays = isEarlyBird ? 14 : 3
    const trialEndsAt = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000).toISOString()

    // Persist trial deadline on the company row
    const { error: trialUpdateError } = await supabase
      .from('companies')
      .update({ trial_ends_at: trialEndsAt })
      .eq('id', company.id)

    if (trialUpdateError) {
      console.error('[Setup Company] Trial deadline update error:', trialUpdateError)
    }

    // Early birds: enterprise company plan. Mirror legacy users.plan for read-compat only.
    const catalogPlanKey = isEarlyBird ? 'enterprise' : 'trial'
    if (isEarlyBird) {
      const { error: planError } = await supabase
        .from('users')
        .update({ plan: 'growth' })
        .eq('id', user_id)
      if (planError) {
        console.error('[Setup Company] User plan update error:', planError)
      }
    }

    // Step 4: Ensure company_subscriptions (atomic upsert). Failure rolls back the company.
    const { data: subscriptionId, error: subscriptionError } = await supabase.rpc(
      'ensure_company_subscription',
      {
        p_company_id: company.id,
        p_plan_key: catalogPlanKey,
        p_trial_ends_at: trialEndsAt,
        p_status: isEarlyBird ? 'active' : 'trialing',
      },
    )

    if (subscriptionError || !subscriptionId) {
      console.error('[Setup Company] Subscription error:', subscriptionError?.message)
      await supabase.from('companies').delete().eq('id', company.id)
      return NextResponse.json(
        { error: 'Failed to create company subscription', code: 'SUBSCRIPTION_CREATE_FAILED' },
        { status: 500 },
      )
    }

    // Step 5: Create default settings
    const { error: settingsError } = await supabase
      .from('company_settings')
      .insert({
        company_id: company.id,
        settings: {
          currency: 'ILS',
          timezone: 'Asia/Jerusalem',
          language: 'he',
        },
      })

    if (settingsError) {
      console.error('[Setup Company] Settings error:', settingsError)
      // Continue anyway, settings are not critical
    }


    // Fire-and-forget welcome email (don't block registration on SMTP latency/failure)
    void (async () => {
      try {
        const opts = {
          fullName: full_name || email.split('@')[0],
          companyName: company.name,
          isEarlyBird,
          earlyBirdPosition,
          trialDays,
        }
        await sendEmail({
          to: email,
          subject: generateWelcomeEmailSubject(opts),
          html: generateWelcomeEmailHTML(opts),
        })
      } catch (err) {
        console.error('[Setup Company] Welcome email failed:', err)
      }
    })()

    return NextResponse.json({
      success: true,
      company_id: company.id,
      company_name: company.name,
      trial_ends_at: trialEndsAt,
      is_early_bird: isEarlyBird,
      early_bird_position: earlyBirdPosition,
      trial_days: trialDays,
    })
  } catch (error) {
    console.error('[Setup Company] Error:', error)
    return NextResponse.json(
      { error: 'Failed to setup company' },
      { status: 500 }
    )
  }
}

