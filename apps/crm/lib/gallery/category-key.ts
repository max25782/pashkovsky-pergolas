const HEBREW: Record<string, string> = {
  א: 'a',
  ב: 'b',
  ג: 'g',
  ד: 'd',
  ה: 'h',
  ו: 'v',
  ז: 'z',
  ח: 'h',
  ט: 't',
  י: 'y',
  כ: 'k',
  ך: 'k',
  ל: 'l',
  מ: 'm',
  ם: 'm',
  נ: 'n',
  ן: 'n',
  ס: 's',
  ע: 'a',
  פ: 'p',
  ף: 'p',
  צ: 'ts',
  ץ: 'ts',
  ק: 'k',
  ר: 'r',
  ש: 'sh',
  ת: 't',
}

const CYRILLIC: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
}

function transliterate(value: string): string {
  let out = ''
  for (const char of value.normalize('NFKD')) {
    if (/\p{M}/u.test(char)) continue
    const lower = char.toLowerCase()
    out += HEBREW[char] ?? HEBREW[lower] ?? CYRILLIC[lower] ?? char
  }
  return out
}

export interface CategoryNames {
  name_he?: string | null
  name_ru?: string | null
  name_en?: string | null
  name_sr?: string | null
}

/** First filled name in HE, RU, EN, SR order. */
export function firstCategoryName(names: CategoryNames): string | null {
  for (const value of [names.name_he, names.name_ru, names.name_en, names.name_sr]) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

/** Stable storage key from a display name. Empty input becomes "category". */
export function categoryKeyFromName(name: string): string {
  const slug = transliterate(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '')
  return slug || 'category'
}

/** Pick a key that is free inside one company's existing key set. */
export function allocateCategoryKey(base: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  if (!used.has(base)) return base
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base}-${suffix}`
    if (!used.has(candidate)) return candidate
  }
  return `${base}-${Date.now()}`
}
