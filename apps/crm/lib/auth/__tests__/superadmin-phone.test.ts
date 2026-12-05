import { isOnlySuperadminPhone, ONLY_SUPERADMIN_PHONE } from '../superadmin-phone'

describe('only superadmin phone', () => {
  it('accepts the one platform phone and rejects every other number', () => {
    expect(ONLY_SUPERADMIN_PHONE).toBe('0524494848')
    expect(isOnlySuperadminPhone('0524494848')).toBe(true)
    expect(isOnlySuperadminPhone('972524494848')).toBe(true)
    expect(isOnlySuperadminPhone('052-449-4848')).toBe(true)
    expect(isOnlySuperadminPhone('0500000000')).toBe(false)
    expect(isOnlySuperadminPhone('')).toBe(false)
    expect(isOnlySuperadminPhone(null)).toBe(false)
  })
})