/**
 * @jest-environment jsdom
 */
import {
  applyTheme,
  normalizeThemePreference,
  resolveThemeClass,
  THEME_STORAGE_KEY,
} from '../../theme'

describe('theme', () => {
  beforeEach(() => {
    document.documentElement.className = ''
    localStorage.clear()
  })

  it('normalizes auto → system and defaults unknown to dark', () => {
    expect(normalizeThemePreference('auto')).toBe('system')
    expect(normalizeThemePreference('system')).toBe('system')
    expect(normalizeThemePreference('light')).toBe('light')
    expect(normalizeThemePreference('weird')).toBe('dark')
  })

  it('applyTheme persists preference and sets resolved class', () => {
    applyTheme('light')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
    expect(document.documentElement.classList.contains('light')).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe('light')

    applyTheme('dark')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('system resolves via matchMedia', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: jest.fn().mockImplementation((query: string) => ({
        matches: query.includes('dark'),
        media: query,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      })),
    })
    expect(resolveThemeClass('system')).toBe('dark')
    applyTheme('system')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('system')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })
})
