export type ThemePreference = 'light' | 'dark' | 'system'

export const THEME_STORAGE_KEY = 'theme'

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system'
}

/** Normalize legacy "auto" to "system". */
export function normalizeThemePreference(value: string | null | undefined): ThemePreference {
  if (value === 'auto' || value === 'system') return 'system'
  if (value === 'light' || value === 'dark') return value
  return 'dark'
}

export function resolveThemeClass(preference: ThemePreference): 'light' | 'dark' {
  if (preference === 'light') return 'light'
  if (preference === 'dark') return 'dark'
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'dark'
}

export function applyTheme(preference: ThemePreference): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const resolved = resolveThemeClass(preference)
  root.classList.remove('light', 'dark')
  root.classList.add(resolved)
  root.style.colorScheme = resolved
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference)
  } catch {
    // ignore quota / private mode
  }
}

export function readStoredTheme(): ThemePreference {
  if (typeof window === 'undefined') return 'dark'
  try {
    return normalizeThemePreference(localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'dark'
  }
}
