import { allocateCategoryKey, categoryKeyFromName, firstCategoryName } from '../category-key'

describe('categoryKeyFromName', () => {
  it('transliterates a Hebrew name', () => {
    expect(categoryKeyFromName('פרגולה')).toBe('prgvlh')
  })

  it('transliterates Russian and keeps latin words', () => {
    expect(categoryKeyFromName('Пергола Ashdod')).toBe('pergola-ashdod')
  })

  it('uses a fallback when the name has no letters', () => {
    expect(categoryKeyFromName('---')).toBe('category')
  })

  it('slugs latin text and strips Serbian diacritics', () => {
    expect(categoryKeyFromName('Šator Beograd')).toBe('sator-beograd')
  })
})

describe('firstCategoryName', () => {
  it('uses the first filled language in HE, RU, EN, SR order', () => {
    expect(firstCategoryName({ name_en: 'Roof', name_sr: 'Krov' })).toBe('Roof')
    expect(firstCategoryName({ name_ru: 'Крыша', name_en: 'Roof' })).toBe('Крыша')
    expect(firstCategoryName({ name_he: '  ', name_sr: 'Krov' })).toBe('Krov')
    expect(firstCategoryName({})).toBeNull()
  })
})

describe('allocateCategoryKey', () => {
  it('adds a numeric suffix only when that company already has the key', () => {
    expect(allocateCategoryKey('prgvlh', [])).toBe('prgvlh')
    expect(allocateCategoryKey('prgvlh', ['prgvlh'])).toBe('prgvlh-2')
    expect(allocateCategoryKey('prgvlh', ['prgvlh', 'prgvlh-2'])).toBe('prgvlh-3')
  })
})
