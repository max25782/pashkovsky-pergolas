/**
 * @jest-environment node
 */
process.env.SUPABASE_URL = 'https://test.supabase.co'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key'

const CO_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CO_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

type CategoryRow = {
  id: string
  company_id: string
  key: string
  name_he: string | null
  name_ru: string | null
  name_en: string | null
  name_sr?: string | null
}

const state = {
  companyId: CO_A,
  categories: [] as CategoryRow[],
  images: [] as Array<Record<string, unknown>>,
  quota: [] as Array<{ companyId: string; bytes: number }>,
  failOnce: new Set<string>(),
}

jest.mock('@/lib/middleware/auth-async', () => ({
  requireAuthAsync: jest.fn(async () => ({
    authorized: true,
    user: { id: 'user', email: 'a@example.com' },
    context: { userId: 'user', email: 'a@example.com', companyId: state.companyId },
  })),
}))

jest.mock('@/lib/supabase-admin-url', () => ({
  getSupabaseUrlForServiceRole: () => process.env.SUPABASE_URL,
}))

jest.mock('@/lib/s3-upload', () => ({
  isS3Configured: () => true,
  uploadToS3: jest.fn(async () => 'https://cdn.example/file.webp'),
  deleteFromS3: jest.fn(async () => undefined),
}))

jest.mock('@/lib/storage/quota', () => ({
  STORAGE_QUOTA_EXCEEDED: 'Storage quota exceeded',
  consumeStorageBytes: jest.fn(async (_db: unknown, companyId: string, bytes: number) => {
    state.quota.push({ companyId, bytes })
    return { ok: true, usedMb: 1, limitMb: 100, unchecked: false }
  }),
}))

jest.mock('sharp', () => {
  const pipeline = {
    rotate() { return pipeline },
    metadata: async () => ({ width: 8, height: 8 }),
    resize() { return pipeline },
    webp() { return pipeline },
    toBuffer: async () => Buffer.from('webp-bytes'),
  }
  return jest.fn(() => pipeline)
})

function categorySelect() {
  const filters: Record<string, string> = {}
  const chain = {
    select() { return chain },
    eq(col: string, val: string) {
      filters[col] = val
      return chain
    },
    like(col: string, val: string) {
      filters[col] = val
      return chain
    },
    order() { return chain },
    maybeSingle: async () => {
      const row = state.categories.find(
        (item) => item.company_id === filters.company_id && item.key === filters.key,
      ) ?? null
      return { data: row, error: null }
    },
    then(
      onfulfilled: (value: unknown) => unknown,
      onrejected?: (reason: unknown) => unknown,
    ) {
      const prefix = (filters.key ?? '').replace(/%$/, '')
      const data = state.categories.filter((item) => {
        if (item.company_id !== filters.company_id) return false
        return prefix === '' || item.key.startsWith(prefix)
      })
      return Promise.resolve({ data, error: null }).then(onfulfilled, onrejected)
    },
  }
  return chain
}

jest.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from(table: string) {
      if (table === 'gallery_categories') {
        return {
          select: () => categorySelect(),
          insert(payload: Omit<CategoryRow, 'id'>) {
            if (state.failOnce.has(payload.key)) {
              state.failOnce.delete(payload.key)
              return {
                select: () => ({
                  single: async () => ({
                    data: null,
                    error: { code: '23505', message: 'duplicate key value violates unique constraint' },
                  }),
                }),
              }
            }
            const row: CategoryRow = { id: `cat-${state.categories.length + 1}`, ...payload }
            state.categories.push(row)
            return {
              select: () => ({
                single: async () => ({ data: row, error: null }),
              }),
            }
          },
        }
      }
      if (table === 'gallery_images') {
        return {
          insert(payload: Record<string, unknown>) {
            state.images.push(payload)
            return {
              select: () => ({
                single: async () => ({ data: payload, error: null }),
              }),
            }
          },
        }
      }
      throw new Error(`unexpected table ${table}`)
    },
  }),
}))

import { NextRequest } from 'next/server'
import { uploadToS3 } from '@/lib/s3-upload'
import { GET as listCategories, POST as createCategory } from '../categories/route'
import { POST as uploadImage } from '../upload/route'

const uploadMock = uploadToS3 as jest.Mock

function createRequest(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/admin-api/gallery/categories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('gallery category create and upload', () => {
  beforeEach(() => {
    state.companyId = CO_A
    state.categories = []
    state.images = []
    state.quota = []
    state.failOnce = new Set()
    uploadMock.mockReset()
    uploadMock.mockResolvedValue('https://cdn.example/file.webp')
  })

  it('creates a category for a company that has none, then uploads into it', async () => {
    const created = await createCategory(createRequest({
      name_he: 'פרגולה',
      name_ru: 'Пергола',
      company_id: CO_B,
      key: 'stolen',
    }))
    expect(created.status).toBe(201)
    const category = await created.json()
    expect(category.company_id).toBe(CO_A)
    expect(category.key).toBe('prgvlh')
    expect(category.key).not.toBe('stolen')

    const form = new FormData()
    form.set('category_key', category.key)
    form.set('folder_name', 'ashdod')
    form.append('files', new File([Uint8Array.from([1, 2, 3])], 'photo.jpg', { type: 'image/jpeg' }))
    const uploaded = await uploadImage(new NextRequest('http://localhost/admin-api/gallery/upload', {
      method: 'POST',
      body: form,
    }))
    expect(uploaded.status).toBe(200)
    expect(state.images[0]?.company_id).toBe(CO_A)
    expect(state.images[0]?.category_key).toBe('prgvlh')
    expect(String(state.images[0]?.storage_path)).toContain(`images/${CO_A}/`)
    expect(state.quota).toEqual([{ companyId: CO_A, bytes: Buffer.from('webp-bytes').length }])
  })

  it('hides company A categories from company B', async () => {
    state.categories.push({
      id: 'cat-a',
      company_id: CO_A,
      key: 'prgvlh',
      name_he: 'פרגולה',
      name_ru: null,
      name_en: null,
    })
    state.companyId = CO_B
    const res = await listCategories(new NextRequest('http://localhost/admin-api/gallery/categories'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data).toEqual([])
  })

  it('lets two companies use the same Hebrew name', async () => {
    const first = await createCategory(createRequest({ name_he: 'פרגולה' }))
    expect((await first.json()).key).toBe('prgvlh')

    state.companyId = CO_B
    const second = await createCategory(createRequest({ name_he: 'פרגולה' }))
    const row = await second.json()
    expect(second.status).toBe(201)
    expect(row.key).toBe('prgvlh')
    expect(row.company_id).toBe(CO_B)
    expect(state.categories.map((item) => item.company_id).sort()).toEqual([CO_A, CO_B])
  })

  it('builds the key from the first filled language and accepts latin or cyrillic alone', async () => {
    const russian = await createCategory(createRequest({ name_ru: 'Пергола' }))
    expect(russian.status).toBe(201)
    expect((await russian.json()).key).toBe('pergola')

    const english = await createCategory(createRequest({ name_en: 'Garden Roof' }))
    expect((await english.json()).key).toBe('garden-roof')

    const serbian = await createCategory(createRequest({ name_sr: 'Šator Beograd' }))
    const serbianRow = await serbian.json()
    expect(serbian.status).toBe(201)
    expect(serbianRow.key).toBe('sator-beograd')
    expect(serbianRow.name_sr).toBe('Šator Beograd')

    const empty = await createCategory(createRequest({ name_he: '   ' }))
    expect(empty.status).toBe(400)
  })

  it('retries with a new suffix when the unique index rejects the first key', async () => {
    state.failOnce.add('prgvlh')
    const created = await createCategory(createRequest({ name_he: 'פרגולה' }))
    expect(created.status).toBe(201)
    expect((await created.json()).key).toBe('prgvlh-2')
    expect(state.categories.map((item) => item.key)).toEqual(['prgvlh-2'])
  })

  it('returns the reserved quota when S3 rejects the upload', async () => {
    state.categories.push({
      id: 'cat-a',
      company_id: CO_A,
      key: 'prgvlh',
      name_he: 'פרגולה',
      name_ru: null,
      name_en: null,
    })
    uploadMock.mockRejectedValue(new Error('S3 unavailable'))
    const uploaded = await uploadImage(uploadRequest())
    expect(uploaded.status).toBe(500)
    expect(state.images).toEqual([])
    expect(state.quota.map((item) => item.bytes)).toEqual([10, -10])
  })

  it('returns the reserved quota when the connection drops during upload', async () => {
    state.categories.push({
      id: 'cat-a',
      company_id: CO_A,
      key: 'prgvlh',
      name_he: 'פרגולה',
      name_ru: null,
      name_en: null,
    })
    const controller = new AbortController()
    uploadMock.mockImplementation(async () => {
      controller.abort()
      throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })
    })
    const uploaded = await uploadImage(uploadRequest(controller.signal))
    expect(uploaded.status).toBe(499)
    expect(state.images).toEqual([])
    expect(state.quota.map((item) => item.bytes)).toEqual([10, -10])
  })
})

function uploadRequest(signal?: AbortSignal) {
  const form = new FormData()
  form.set('category_key', 'prgvlh')
  form.append('files', new File([Uint8Array.from([1, 2, 3])], 'photo.jpg', { type: 'image/jpeg' }))
  return new NextRequest('http://localhost/admin-api/gallery/upload', {
    method: 'POST',
    body: form,
    signal,
  })
}
