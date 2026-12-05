import { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAuthAsync } from '@/lib/middleware/auth-async'
import { getSupabaseUrlForServiceRole } from '@/lib/supabase-admin-url'
import { allocateCategoryKey, categoryKeyFromName, firstCategoryName } from '@/lib/gallery/category-key'

const SUPABASE_URL = getSupabaseUrlForServiceRole()
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

const supabase = SUPABASE_URL && SERVICE_KEY
  ? createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: 'public' } })
  : undefined

function requireCompanyId(authCheck: { context?: { companyId?: string } }) {
  const companyId = authCheck.context?.companyId
  if (!companyId) {
    return { error: new Response(JSON.stringify({ error: 'Company ID not found' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    }) }
  }
  return { companyId }
}

// GET - List categories for the caller's company
export async function GET(req: NextRequest) {
  const authCheck = await requireAuthAsync(req)
  if (!authCheck.authorized) return authCheck.error
  if (!supabase) return new Response('Missing Supabase env', { status: 500 })

  const scoped = requireCompanyId(authCheck)
  if ('error' in scoped) return scoped.error

  const { data, error } = await supabase
    .from('gallery_categories')
    .select('*')
    .eq('company_id', scoped.companyId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('GET gallery categories error:', error)
    return new Response(JSON.stringify({ error: 'Failed to fetch categories' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  return new Response(JSON.stringify({ data: data ?? [] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

// POST - Create a new category for the caller's company
export async function POST(req: NextRequest) {
  const authCheck = await requireAuthAsync(req)
  if (!authCheck.authorized) return authCheck.error
  if (!supabase) return new Response('Missing Supabase env', { status: 500 })

  const scoped = requireCompanyId(authCheck)
  if ('error' in scoped) return scoped.error

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return new Response('Bad JSON', { status: 400 })
  }

  const optional = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
  const names = {
    name_he: optional(body.name_he),
    name_ru: optional(body.name_ru),
    name_en: optional(body.name_en),
    name_sr: optional(body.name_sr),
  }
  const sourceName = firstCategoryName(names)
  if (!sourceName) {
    return new Response(JSON.stringify({ error: 'A name in at least one language is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const baseKey = categoryKeyFromName(sourceName)

  async function takenKeys(): Promise<Set<string> | null> {
    const { data: existing, error: existingError } = await supabase!
      .from('gallery_categories')
      .select('key')
      .eq('company_id', scoped.companyId)
      .like('key', `${baseKey}%`)
    if (existingError) {
      console.error('POST gallery category lookup error:', existingError)
      return null
    }
    return new Set((existing ?? []).map((row: { key: string }) => row.key))
  }

  const initialTaken = await takenKeys()
  if (!initialTaken) {
    return new Response(JSON.stringify({ error: 'Failed to create category' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  let taken = initialTaken
  let key = allocateCategoryKey(baseKey, taken)
  let data = null
  let error: { code?: string; message?: string } | null = null

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const descriptionSr = optional(body.description_sr)
    const inserted = await supabase
      .from('gallery_categories')
      .insert({
        company_id: scoped.companyId,
        key,
        name_he: names.name_he,
        name_ru: names.name_ru,
        name_en: names.name_en,
        description_he: optional(body.description_he),
        description_ru: optional(body.description_ru),
        description_en: optional(body.description_en),
        ...(names.name_sr ? { name_sr: names.name_sr } : {}),
        ...(descriptionSr ? { description_sr: descriptionSr } : {}),
      })
      .select()
      .single()
    data = inserted.data
    error = inserted.error
    if (!error) break
    const duplicate = error.code === '23505' || /duplicate key|unique/i.test(error.message ?? '')
    if (!duplicate) break
    const refreshed = await takenKeys()
    taken = refreshed ?? taken
    taken.add(key)
    key = allocateCategoryKey(baseKey, taken)
  }

  if (error) {
    console.error('POST: Supabase error', error)
    return new Response(JSON.stringify({ error: 'Failed to create category' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  return new Response(JSON.stringify(data), {
    status: 201,
    headers: { 'Content-Type': 'application/json' },
  })
}

// PATCH - Update a category (company-scoped)
export async function PATCH(req: NextRequest) {
  const authCheck = await requireAuthAsync(req)
  if (!authCheck.authorized) return authCheck.error
  if (!supabase) return new Response('Missing Supabase env', { status: 500 })

  const scoped = requireCompanyId(authCheck)
  if ('error' in scoped) return scoped.error

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return new Response('Bad JSON', { status: 400 })
  }

  const { id, ...updates } = body || {}
  if (!id || typeof id !== 'string') {
    return new Response('Missing id', { status: 400 })
  }

  delete (updates as { company_id?: unknown }).company_id

  Object.keys(updates).forEach((key) => {
    if (updates[key] === '') updates[key] = null
  })

  const { data, error } = await supabase
    .from('gallery_categories')
    .update(updates)
    .eq('id', id)
    .eq('company_id', scoped.companyId)
    .select()
    .maybeSingle()

  if (error) {
    console.error('PATCH: Supabase error', error)
    return new Response(JSON.stringify({ error: 'Failed to update category' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  if (!data) {
    return new Response(JSON.stringify({ error: 'Category not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

// DELETE - Delete a category (company-scoped)
export async function DELETE(req: NextRequest) {
  const authCheck = await requireAuthAsync(req)
  if (!authCheck.authorized) return authCheck.error
  if (!supabase) return new Response('Missing Supabase env', { status: 500 })

  const scoped = requireCompanyId(authCheck)
  if ('error' in scoped) return scoped.error

  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')

  if (!id) {
    return new Response('Missing id', { status: 400 })
  }

  const { data, error } = await supabase
    .from('gallery_categories')
    .delete()
    .eq('id', id)
    .eq('company_id', scoped.companyId)
    .select('id')
    .maybeSingle()

  if (error) {
    console.error('DELETE: Supabase error', error)
    return new Response(JSON.stringify({ error: 'Failed to delete category' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  if (!data) {
    return new Response(JSON.stringify({ error: 'Category not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  return new Response('OK', { status: 200 })
}
