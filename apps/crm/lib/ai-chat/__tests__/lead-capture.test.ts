import type { SupabaseClient } from '@supabase/supabase-js'

jest.mock('@/lib/leads/new-lead-defaults', () => ({
  newLeadDefaults: jest.fn(async () => ({ lead_owner_id: 'owner-1', next_action_at: '2026-01-01T00:00:00.000Z' })),
}))
jest.mock('@/lib/subscription/inbound-lead-over-limit', () => ({
  peekInboundLeadLimit: jest.fn(async () => ({ overLimit: false, check: null })),
  mergeOverLimitMetadata: jest.fn((metadata: Record<string, unknown>) => metadata),
  recordInboundLeadOverLimit: jest.fn(async () => undefined),
}))

import {
  AI_CHAT_LEAD_SOURCE,
  AI_CHAT_PLACEHOLDER_NAME,
  captureChatLead,
  normalizeChatPhone,
  parseChatContact,
  phonesFromCustomerMessages,
} from '../lead-capture'

const COMPANY = 'company-1'
const SESSION = 'session-1'

interface LeadRecord {
  id: string
  company_id: string
  name: string
  phone: string
  city: string | null
  message: string | null
  source: string
  metadata: Record<string, unknown>
}

/** Minimal in-memory stand-in for the slice of the Supabase query builder the module uses. */
function fakeSupabase(rows: LeadRecord[], options: { insertError?: { code: string } } = {}) {
  const inserted: LeadRecord[] = []
  const updates: Array<{ id: string; patch: Record<string, unknown> }> = []

  function select() {
    const filters: Array<(row: LeadRecord) => boolean> = []
    const builder = {
      eq(column: string, value: string) {
        filters.push((row) => {
          if (column === 'metadata->>ai_session_id') return row.metadata.ai_session_id === value
          return (row as unknown as Record<string, unknown>)[column] === value
        })
        return builder
      },
      limit: () => builder,
      maybeSingle: async () => ({ data: [...rows, ...inserted].find((r) => filters.every((f) => f(r))) ?? null }),
    }
    return builder
  }

  const client = {
    from: () => ({
      select,
      insert(values: Omit<LeadRecord, 'id'>) {
        return {
          select: () => ({
            single: async () => {
              if (options.insertError) return { data: null, error: options.insertError }
              const row = { id: `lead-${inserted.length + 1}`, ...values } as LeadRecord
              inserted.push(row)
              return { data: { id: row.id }, error: null }
            },
          }),
        }
      },
      update(patch: Record<string, unknown>) {
        return {
          eq: (_c: string, id: string) => ({
            eq: async () => {
              updates.push({ id, patch })
              return { error: null }
            },
          }),
        }
      },
    }),
  }
  return { client: client as unknown as SupabaseClient, inserted, updates }
}

function mockGeminiContact(contact: { name: string | null; city: string | null; notes: string | null } | 'fail') {
  global.fetch = jest.fn(async () =>
    contact === 'fail'
      ? ({ ok: false, status: 500 } as Response)
      : ({
          ok: true,
          json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(contact) }] } }] }),
        } as Response),
  ) as unknown as typeof fetch
}

describe('phone detection', () => {
  it('normalises Israeli numbers like the other lead intakes', () => {
    expect(normalizeChatPhone('052-449-4848')).toBe('0524494848')
    expect(normalizeChatPhone('+972 52 449 4848')).toBe('0524494848')
    expect(normalizeChatPhone('972524494848')).toBe('0524494848')
    expect(normalizeChatPhone('03-5551234')).toBe('035551234')
  })

  it('accepts an international number only with an explicit country code', () => {
    expect(normalizeChatPhone('+7 916 123 45 67')).toBe('+79161234567')
    expect(normalizeChatPhone('79161234567')).toBeNull()
  })

  it('does not mistake dimensions, years or short numbers for a phone', () => {
    const found = phonesFromCustomerMessages([
      { role: 'user', content: 'פרגולה 4 על 5, בערך 20 מטר רץ, מ-2019' },
    ])
    expect(found).toEqual([])
  })

  it('reads phones from customer messages only, newest last', () => {
    const found = phonesFromCustomerMessages([
      { role: 'assistant', content: 'התקשר 0501111111' },
      { role: 'user', content: 'דוד, 0524494848' },
      { role: 'user', content: 'סליחה, המספר הנכון 054-222-3333' },
    ])
    expect(found).toEqual(['0524494848', '0542223333'])
  })
})

describe('parseChatContact', () => {
  it('cleans fields and treats null-like values as missing', () => {
    expect(parseChatContact('```json\n{"name":"דוד כהן","city":"null","notes":"פרגולה 4x5"}\n```')).toEqual({
      name: 'דוד כהן',
      city: null,
      notes: 'פרגולה 4x5',
    })
  })

  it('returns null for text without JSON', () => {
    expect(parseChatContact('sorry')).toBeNull()
  })
})

describe('captureChatLead', () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'test-key'
    process.env.GEMINI_PROVIDER = 'ai_studio'
  })

  const conversation = [
    { role: 'user', content: 'אני מחפש פרגולה' },
    { role: 'assistant', content: 'מה השם ובאיזה מספר נוח לחזור אליך?' },
    { role: 'user', content: 'דוד, 052-449-4848' },
  ]

  it('does nothing until the customer types a phone number', async () => {
    const { client, inserted } = fakeSupabase([])
    const result = await captureChatLead({
      supabase: client,
      companyId: COMPANY,
      sessionId: SESSION,
      messages: [{ role: 'user', content: 'שלום' }],
    })
    expect(result).toEqual({ action: 'none' })
    expect(inserted).toHaveLength(0)
  })

  it('creates a lead marked as coming from the AI chat', async () => {
    mockGeminiContact({ name: 'דוד', city: 'ירושלים', notes: 'פרגולה קלאסית 4x5' })
    const { client, inserted } = fakeSupabase([])

    const result = await captureChatLead({ supabase: client, companyId: COMPANY, sessionId: SESSION, messages: conversation })

    expect(result).toEqual({ action: 'created', leadId: 'lead-1' })
    expect(inserted[0]).toMatchObject({
      company_id: COMPANY,
      name: 'דוד',
      phone: '0524494848',
      city: 'ירושלים',
      source: AI_CHAT_LEAD_SOURCE,
      status: 'waiting',
      lead_owner_id: 'owner-1',
      metadata: { channel: 'ai_chat', origin: 'website', ai_session_id: SESSION },
    })
    expect(inserted[0].message).toBe('AI Chat (website): פרגולה קלאסית 4x5')
  })

  it('still saves the lead with a placeholder name when extraction fails', async () => {
    mockGeminiContact('fail')
    const { client, inserted } = fakeSupabase([])

    const result = await captureChatLead({ supabase: client, companyId: COMPANY, sessionId: SESSION, messages: conversation })

    expect(result.action).toBe('created')
    expect(inserted[0].name).toBe(AI_CHAT_PLACEHOLDER_NAME)
    expect(inserted[0].phone).toBe('0524494848')
  })

  it('fills in the name that arrives after the phone, without creating a second lead', async () => {
    const existing: LeadRecord = {
      id: 'lead-9',
      company_id: COMPANY,
      name: AI_CHAT_PLACEHOLDER_NAME,
      phone: '0524494848',
      city: null,
      message: 'AI Chat (website)',
      source: AI_CHAT_LEAD_SOURCE,
      metadata: { ai_session_id: SESSION },
    }
    mockGeminiContact({ name: 'דוד', city: 'חיפה', notes: 'פרגולה' })
    const { client, inserted, updates } = fakeSupabase([existing])

    const result = await captureChatLead({
      supabase: client,
      companyId: COMPANY,
      sessionId: SESSION,
      messages: [...conversation, { role: 'user', content: 'קוראים לי דוד, מחיפה' }],
    })

    expect(result).toEqual({ action: 'updated', leadId: 'lead-9' })
    expect(inserted).toHaveLength(0)
    expect(updates[0].patch).toEqual({ name: 'דוד', city: 'חיפה', message: 'AI Chat (website): פרגולה' })
  })

  it('does not touch a lead that came from another channel', async () => {
    const siteLead: LeadRecord = {
      id: 'lead-site',
      company_id: COMPANY,
      name: 'דוד',
      phone: '0524494848',
      city: null,
      message: 'כתבתי בטופס',
      source: 'website',
      metadata: {},
    }
    const { client, inserted, updates } = fakeSupabase([siteLead])

    const result = await captureChatLead({ supabase: client, companyId: COMPANY, sessionId: SESSION, messages: conversation })

    expect(result).toEqual({ action: 'exists', leadId: 'lead-site' })
    expect(inserted).toHaveLength(0)
    expect(updates).toHaveLength(0)
  })

  it('skips the model call when the chat lead is already complete', async () => {
    const complete: LeadRecord = {
      id: 'lead-done',
      company_id: COMPANY,
      name: 'דוד',
      phone: '0524494848',
      city: 'חיפה',
      message: 'AI Chat (website): פרגולה',
      source: AI_CHAT_LEAD_SOURCE,
      metadata: { ai_session_id: SESSION },
    }
    const fetchSpy = jest.fn()
    global.fetch = fetchSpy as unknown as typeof fetch
    const { client } = fakeSupabase([complete])

    const result = await captureChatLead({ supabase: client, companyId: COMPANY, sessionId: SESSION, messages: conversation })

    expect(result).toEqual({ action: 'exists', leadId: 'lead-done' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('reports a database failure instead of swallowing it', async () => {
    mockGeminiContact({ name: 'דוד', city: null, notes: null })
    const { client } = fakeSupabase([], { insertError: { code: '42501' } })
    jest.spyOn(console, 'error').mockImplementation(() => undefined)

    await expect(
      captureChatLead({ supabase: client, companyId: COMPANY, sessionId: SESSION, messages: conversation }),
    ).rejects.toThrow('Chat lead insert failed')
  })
})
