'use client'

import { useState } from 'react'
import { authFetch } from '@/lib/api/auth-fetch'
import { useToast } from '@/components/ui/toast'
import type { GalleryCategory } from './gallery-types'

/** One file per request — avoids 413 from strict proxies (e.g. nginx 1m, Cloudflare). */
async function parseUploadResponse(res: Response): Promise<{
  ok: boolean
  status: number
  data: { uploaded?: number; images?: Array<{ url: string }>; error?: string }
}> {
  const text = await res.text()
  if (res.status === 413) {
    return {
      ok: false,
      status: 413,
      data: {
        error:
          'הקובץ גדול מדי לשרת (413). נסה תמונה קטנה יותר או בקש מהמנהל להגדיל client_max_body_size ב-Nginx.',
      },
    }
  }
  try {
    const data = JSON.parse(text) as { uploaded?: number; images?: Array<{ url: string }>; error?: string }
    return { ok: res.ok, status: res.status, data }
  } catch {
    const snippet = text.trim().slice(0, 80)
    return {
      ok: false,
      status: res.status,
      data: {
        error:
          res.status === 413 || /too large|413/i.test(text)
            ? 'העלאה נחסמה — הקובץ או הבקשה גדולים מדי לשרת.'
            : snippet || `שגיאת שרת (${res.status})`,
      },
    }
  }
}

interface Props {
  categories: GalleryCategory[]
  selectedCategory: string
  onCategoryChange: (key: string) => void
  onCategoryCreated: (category: GalleryCategory) => void
}

export function GalleryUploadTab({
  categories,
  selectedCategory,
  onCategoryChange,
  onCategoryCreated,
}: Props) {
  const toast = useToast()
  const [files, setFiles] = useState<File[]>([])
  const [folderName, setFolderName] = useState('')
  const [uploading, setUploading] = useState(false)
  const [createOpen, setCreateOpen] = useState(categories.length === 0)
  const [creating, setCreating] = useState(false)
  const [nameHe, setNameHe] = useState('')
  const [nameRu, setNameRu] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [nameSr, setNameSr] = useState('')

  async function handleCreateCategory() {
    if (!nameHe.trim() && !nameRu.trim() && !nameEn.trim() && !nameSr.trim()) {
      toast.error('יש למלא שם לפחות בשפה אחת')
      return
    }
    setCreating(true)
    try {
      const res = await authFetch('/admin-api/gallery/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name_he: nameHe.trim() || null,
          name_ru: nameRu.trim() || null,
          name_en: nameEn.trim() || null,
          name_sr: nameSr.trim() || null,
        }),
      })
      const data = await res.json().catch(() => ({})) as GalleryCategory & { error?: string }
      if (!res.ok || !data.key) {
        throw new Error(data.error || 'יצירת הקטגוריה נכשלה')
      }
      onCategoryCreated(data)
      setNameHe('')
      setNameRu('')
      setNameEn('')
      setNameSr('')
      setCreateOpen(false)
      toast.success('הקטגוריה נוצרה')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'יצירת הקטגוריה נכשלה'
      toast.error(message)
    } finally {
      setCreating(false)
    }
  }

  async function handleUpload() {
    if (!selectedCategory) { toast.error('בחר קטגוריה'); return }
    if (!files.length) { toast.error('בחר קבצים'); return }

    setUploading(true)
    try {
      let totalUploaded = 0
      const allImageUrls: string[] = []

      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const form = new FormData()
        form.append('category_key', selectedCategory)
        if (folderName.trim()) form.append('folder_name', folderName.trim())
        form.append('files', file)

        const res = await authFetch('/admin-api/gallery/upload', { method: 'POST', body: form })
        const { ok, data } = await parseUploadResponse(res)

        if (!ok) {
          throw new Error(
            data.error ??
              `העלאה נכשלה (${file.name}). נסה קובץ קטן יותר או העלה פחות תמונות בכל פעם.`,
          )
        }

        const count = data.uploaded ?? 0
        totalUploaded += count
        if (data.images) {
          data.images.forEach((img) => allImageUrls.push(img.url))
        }
      }

      if (folderName.trim() && allImageUrls.length > 0) {
        try {
          const projRes = await authFetch('/admin-api/pergola-projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title_he: folderName.trim(), desc_he: null, images: allImageUrls }),
          })
          if (projRes.ok) {
            toast.success(`הועלו ${totalUploaded} קבצים לתיקייה "${folderName.trim()}" — פרויקט נוצר`)
          } else {
            toast.success(`הועלו ${totalUploaded} קבצים לתיקייה "${folderName.trim()}"`)
          }
        } catch {
          toast.success(`הועלו ${totalUploaded} קבצים לתיקייה "${folderName.trim()}"`)
        }
      } else {
        toast.success(`הועלו ${totalUploaded} קבצים בהצלחה`)
      }

      setFiles([])
      setFolderName('')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Upload failed'
      toast.error(message)
    } finally {
      setUploading(false)
    }
  }

  const showCreator = createOpen || categories.length === 0

  return (
    <div className="bg-white/5 rounded-lg border border-white/10 p-6 space-y-4">
      {categories.length === 0 && (
        <p className="text-sm text-amber-200">
          אין עדיין קטגוריות לחברה הזו. צור קטגוריה כדי להעלות תמונות.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-sm text-white/70">קטגוריה</label>
            {categories.length > 0 && (
              <button
                type="button"
                onClick={() => setCreateOpen((open) => !open)}
                className="text-xs text-blue-300 hover:text-blue-200"
              >
                {showCreator ? 'סגור' : 'צור קטגוריה'}
              </button>
            )}
          </div>
          <select
            value={selectedCategory}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="w-full bg-black/30 border border-white/20 rounded px-3 py-2 text-white"
          >
            {categories.length === 0 && <option value="">אין קטגוריות</option>}
            {categories.map((c) => (
              <option key={c.id} value={c.key}>{c.name_he || c.name_ru || c.name_en || c.name_sr || c.key}</option>
            ))}
          </select>
          {showCreator && (
            <div className="space-y-2 rounded border border-white/10 p-3">
              <p className="text-xs text-white/50">יש למלא שם לפחות בשפה אחת.</p>
              <label className="text-sm text-white/70">שם בעברית</label>
              <input
                type="text"
                value={nameHe}
                onChange={(e) => setNameHe(e.target.value)}
                className="w-full bg-black/30 border border-white/20 rounded px-3 py-2 text-white"
              />
              <label className="text-sm text-white/70">שם ברוסית (לא חובה)</label>
              <input
                type="text"
                value={nameRu}
                onChange={(e) => setNameRu(e.target.value)}
                className="w-full bg-black/30 border border-white/20 rounded px-3 py-2 text-white"
              />
              <label className="text-sm text-white/70">שם באנגלית (לא חובה)</label>
              <input
                type="text"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                className="w-full bg-black/30 border border-white/20 rounded px-3 py-2 text-white"
              />
              <label className="text-sm text-white/70">שם בסרבית (לא חובה)</label>
              <input
                type="text"
                value={nameSr}
                onChange={(e) => setNameSr(e.target.value)}
                className="w-full bg-black/30 border border-white/20 rounded px-3 py-2 text-white"
              />
              <button
                type="button"
                onClick={handleCreateCategory}
                disabled={creating}
                className="px-3 py-2 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-sm"
              >
                {creating ? 'יוצר...' : 'צור קטגוריה'}
              </button>
            </div>
          )}
        </div>
        <div className="space-y-2">
          <label className="text-sm text-white/70">
            שם תיקייה / פרויקט <span className="text-white/40">(אופציונלי)</span>
          </label>
          <input
            type="text"
            value={folderName}
            onChange={(e) => setFolderName(e.target.value)}
            placeholder="לדוגמה: פרגולה אשדוד"
            className="w-full bg-black/30 border border-white/20 rounded px-3 py-2 text-white placeholder:text-white/30"
          />
          <p className="text-xs text-white/40">
            זה שם תיקייה בתוך הקטגוריה, לא קטגוריה חדשה.
            {' '}
            images/{selectedCategory || '…'}/{folderName.trim() || '<ללא תיקייה>'}/...
            {folderName.trim() && ' • פרויקט ייווצר אוטומטית'}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <label className="text-sm text-white/70">קבצים (jpg/png/webp/gif)</label>
        <input
          type="file"
          multiple
          accept="image/*"
          onChange={(e) => setFiles(e.target.files ? Array.from(e.target.files) : [])}
          className="w-full text-white"
        />
        {files.length > 0 && (
          <p className="text-xs text-green-300">{files.length} קבצים נבחרו</p>
        )}
      </div>

      <button
        onClick={handleUpload}
        disabled={uploading}
        className="px-4 py-2 rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
      >
        {uploading ? 'מעלה...' : 'העלה ל-S3'}
      </button>

      <p className="text-white/60 text-sm">
        - iPhone (HEIC/HEIF): מתקבלים אוטומטית — המרה ל-WebP בשרת (כיוון לפי EXIF)<br />
        - עד 10MB לכל תמונה (שגיאת 413 — הקטן קובץ או הגדל client_max_body_size ב-Nginx)<br />
        - העלאה: קובץ אחד לבקשה<br />
        - אחסון ב-S3 כ-WebP, מטא-דאטה ב-Supabase (gallery_images)
      </p>
    </div>
  )
}
