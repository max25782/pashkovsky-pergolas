/** The only phone that may hold the platform SuperAdmin role. */
export const ONLY_SUPERADMIN_PHONE = '0524494848'

export function superadminPhoneDigits(phone: string | null | undefined): string {
  return (phone ?? '').replace(/\D/g, '')
}

export function isOnlySuperadminPhone(phone: string | null | undefined): boolean {
  const digits = superadminPhoneDigits(phone)
  return digits === ONLY_SUPERADMIN_PHONE || digits === `972${ONLY_SUPERADMIN_PHONE.slice(1)}`
}
