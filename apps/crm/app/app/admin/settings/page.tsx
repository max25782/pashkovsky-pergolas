'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { User, Building2, Bell, Shield, Palette, Columns3, Plug, CreditCard } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { authFetch } from '@/lib/api/auth-fetch'
import {
  applyTheme,
  isThemePreference,
  readStoredTheme,
  type ThemePreference,
} from '@/lib/theme'

interface PlanUsagePayload {
  plan?: string
  display_name?: Record<string, string> | null
  limits?: Record<string, number> | null
  usage?: Record<string, number> | null
}

function formatLimit(used: number, limit: number | undefined, unlimitedLabel: string, usedOf: string) {
  if (limit === undefined || limit === null) return '—'
  if (limit === -1) return `${used} / ${unlimitedLabel}`
  return usedOf.replace('{used}', String(used)).replace('{limit}', String(limit))
}

export default function SettingsPage() {
  const tSettings = useTranslations('settings')
  const tStages = useTranslations('dealStages')
  const tCommon = useTranslations('common')
  const [user, setUser] = useState<{ name: string; email: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [theme, setTheme] = useState<ThemePreference>('dark')
  const [planInfo, setPlanInfo] = useState<PlanUsagePayload | null>(null)

  useEffect(() => {
    const token = localStorage.getItem('token') || localStorage.getItem('admin_token')
    if (token) {
      setUser({ name: 'Admin User', email: 'admin@example.com' })
    }
    setTheme(readStoredTheme())
    setLoading(false)

    void (async () => {
      try {
        const res = await authFetch('/api/me/subscription')
        if (res.ok) setPlanInfo(await res.json())
      } catch {
        // ignore — section stays empty
      }
    })()
  }, [])

  useEffect(() => {
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    function onChange() {
      applyTheme('system')
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme])

  function handleThemeChange(next: string) {
    if (!isThemePreference(next)) return
    setTheme(next)
    applyTheme(next)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-neutral-50 text-neutral-900 dark:bg-gradient-to-b dark:from-neutral-950 dark:to-neutral-900 dark:text-white flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-neutral-900 dark:border-white mx-auto mb-4" />
          <p className="text-neutral-600 dark:text-white/70">{tSettings('loading')}</p>
        </div>
      </div>
    )
  }

  return (
    <main className="min-h-screen bg-neutral-50 text-neutral-900 dark:bg-gradient-to-b dark:from-neutral-950 dark:to-neutral-900 dark:text-white py-20">
      <div className="container mx-auto px-6 max-w-4xl">
        <div className="mb-12">
          <h1 className="text-4xl md:text-5xl font-extrabold mb-4">{tSettings('title')}</h1>
          <p className="text-xl text-neutral-600 dark:text-white/70">{tSettings('subtitle')}</p>
        </div>

        <div className="space-y-6">
          {planInfo?.limits && (
            <div className="rounded-2xl border border-neutral-200 bg-white p-8 dark:border-white/10 dark:bg-white/5">
              <div className="flex items-center gap-4 mb-6">
                <div className="p-3 bg-indigo-500/20 rounded-xl">
                  <CreditCard className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
                </div>
                <div>
                  <h2 className="text-2xl font-bold">{tSettings('myPlan.title')}</h2>
                  <p className="text-neutral-500 dark:text-white/60">{tSettings('myPlan.subtitle')}</p>
                </div>
              </div>
              <p className="mb-4 text-sm text-neutral-600 dark:text-white/70">
                {tSettings('myPlan.plan')}:{' '}
                <span className="font-semibold">
                  {planInfo.display_name?.he ||
                    planInfo.display_name?.en ||
                    planInfo.plan ||
                    '—'}
                </span>
              </p>
              <ul className="space-y-2 text-sm">
                {(
                  [
                    ['users', 'users', 'users'],
                    ['deals', 'deals_per_month', 'deals_per_month'],
                    ['leads', 'leads_total', 'leads_total'],
                    ['storage', 'storage_mb', 'storage_mb'],
                    ['aiDaily', 'ai_requests_per_day', 'ai_requests_per_day'],
                  ] as const
                ).map(([labelKey, usageKey, limitKey]) => (
                  <li
                    key={limitKey}
                    className="flex justify-between gap-4 border-b border-neutral-100 py-2 dark:border-white/10"
                  >
                    <span>{tSettings(`myPlan.${labelKey}`)}</span>
                    <span className="font-medium tabular-nums">
                      {formatLimit(
                        Number(planInfo.usage?.[usageKey] ?? 0),
                        planInfo.limits?.[limitKey],
                        tSettings('myPlan.unlimited'),
                        tSettings('myPlan.usedOf'),
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Link
            href="/app/settings/integrations"
            className="flex items-center gap-4 rounded-2xl border border-neutral-200 bg-white p-8 transition-all hover:bg-neutral-100 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"
          >
            <div className="p-3 bg-sky-500/20 rounded-xl">
              <Plug className="w-6 h-6 text-sky-600 dark:text-sky-400" />
            </div>
            <div>
              <h2 className="text-2xl font-bold">אינטגרציות</h2>
              <p className="text-neutral-500 dark:text-white/60">Интеграции</p>
            </div>
          </Link>

          <Link
            href="/app/admin/settings/deal-stages"
            className="flex items-center gap-4 rounded-2xl border border-neutral-200 bg-white p-8 transition-all hover:bg-neutral-100 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"
          >
            <div className="p-3 bg-emerald-500/20 rounded-xl">
              <Columns3 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <h2 className="text-2xl font-bold">{tStages('title')}</h2>
              <p className="text-neutral-500 dark:text-white/60">{tStages('subtitle')}</p>
            </div>
          </Link>

          <div className="rounded-2xl border border-neutral-200 bg-white p-8 transition-all hover:bg-neutral-100 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10">
            <div className="flex items-center gap-4 mb-6">
              <div className="p-3 bg-blue-500/20 rounded-xl">
                <User className="w-6 h-6 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <h2 className="text-2xl font-bold">{tSettings('profile.title')}</h2>
                <p className="text-neutral-500 dark:text-white/60">{tSettings('profile.subtitle')}</p>
              </div>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm text-neutral-600 dark:text-white/70 mb-2">{tSettings('profile.fullName')}</label>
                <input
                  type="text"
                  defaultValue={user?.name || ''}
                  className="w-full rounded-lg border border-neutral-300 bg-white px-4 py-3 text-neutral-900 focus:border-blue-500 focus:outline-none dark:border-white/20 dark:bg-black/30 dark:text-white"
                  placeholder={tSettings('profile.fullNamePlaceholder')}
                />
              </div>
              <div>
                <label className="block text-sm text-neutral-600 dark:text-white/70 mb-2">{tCommon('email')}</label>
                <input
                  type="email"
                  defaultValue={user?.email || ''}
                  className="w-full rounded-lg border border-neutral-300 bg-white px-4 py-3 text-neutral-900 focus:border-blue-500 focus:outline-none dark:border-white/20 dark:bg-black/30 dark:text-white"
                  placeholder={tSettings('profile.emailPlaceholder')}
                />
              </div>
              <button className="px-6 py-3 bg-blue-600 hover:bg-blue-700 rounded-lg font-semibold transition-colors text-white">
                {tSettings('profile.save')}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-neutral-200 bg-white p-8 transition-all hover:bg-neutral-100 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10">
            <div className="flex items-center gap-4 mb-6">
              <div className="p-3 bg-green-500/20 rounded-xl">
                <Building2 className="w-6 h-6 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <h2 className="text-2xl font-bold">{tSettings('company.title')}</h2>
                <p className="text-neutral-500 dark:text-white/60">{tSettings('company.subtitle')}</p>
              </div>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm text-neutral-600 dark:text-white/70 mb-2">{tSettings('company.companyName')}</label>
                <input
                  type="text"
                  className="w-full rounded-lg border border-neutral-300 bg-white px-4 py-3 text-neutral-900 focus:border-green-500 focus:outline-none dark:border-white/20 dark:bg-black/30 dark:text-white"
                  placeholder={tSettings('company.companyNamePlaceholder')}
                />
              </div>
              <div>
                <label className="block text-sm text-neutral-600 dark:text-white/70 mb-2">{tSettings('company.industry')}</label>
                <select className="w-full rounded-lg border border-neutral-300 bg-white px-4 py-3 text-neutral-900 focus:border-green-500 focus:outline-none dark:border-white/20 dark:bg-black/30 dark:text-white">
                  <option value="pergola">{tSettings('company.industryPergola')}</option>
                  <option value="construction">{tSettings('company.industryConstruction')}</option>
                  <option value="design">{tSettings('company.industryDesign')}</option>
                  <option value="other">{tSettings('company.industryOther')}</option>
                </select>
              </div>
              <button className="px-6 py-3 bg-green-600 hover:bg-green-700 rounded-lg font-semibold transition-colors text-white">
                {tSettings('company.save')}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-neutral-200 bg-white p-8 transition-all hover:bg-neutral-100 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10">
            <div className="flex items-center gap-4 mb-6">
              <div className="p-3 bg-purple-500/20 rounded-xl">
                <Bell className="w-6 h-6 text-purple-600 dark:text-purple-400" />
              </div>
              <div>
                <h2 className="text-2xl font-bold">{tSettings('notifications.title')}</h2>
                <p className="text-neutral-500 dark:text-white/60">{tSettings('notifications.subtitle')}</p>
              </div>
            </div>
            <div className="space-y-4">
              <label className="flex items-center justify-between cursor-pointer">
                <span>{tSettings('notifications.emailNotifications')}</span>
                <input type="checkbox" className="w-5 h-5 rounded" defaultChecked />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span>{tSettings('notifications.newLeadNotifications')}</span>
                <input type="checkbox" className="w-5 h-5 rounded" defaultChecked />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span>{tSettings('notifications.weeklyReports')}</span>
                <input type="checkbox" className="w-5 h-5 rounded" />
              </label>
            </div>
          </div>

          <div className="rounded-2xl border border-neutral-200 bg-white p-8 transition-all hover:bg-neutral-100 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10">
            <div className="flex items-center gap-4 mb-6">
              <div className="p-3 bg-red-500/20 rounded-xl">
                <Shield className="w-6 h-6 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <h2 className="text-2xl font-bold">{tSettings('security.title')}</h2>
                <p className="text-neutral-500 dark:text-white/60">{tSettings('security.subtitle')}</p>
              </div>
            </div>
            <div className="space-y-4">
              <button className="w-full rounded-lg border border-red-300 bg-red-50 px-6 py-3 font-semibold text-right text-red-700 transition-colors hover:bg-red-100 dark:border-red-500/50 dark:bg-red-600/20 dark:text-white dark:hover:bg-red-600/30">
                {tSettings('security.changePassword')}
              </button>
              <button className="w-full rounded-lg border border-red-300 bg-red-50 px-6 py-3 font-semibold text-right text-red-700 transition-colors hover:bg-red-100 dark:border-red-500/50 dark:bg-red-600/20 dark:text-white dark:hover:bg-red-600/30">
                {tSettings('security.logoutAll')}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-neutral-200 bg-white p-8 transition-all hover:bg-neutral-100 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10">
            <div className="flex items-center gap-4 mb-6">
              <div className="p-3 bg-yellow-500/20 rounded-xl">
                <Palette className="w-6 h-6 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div>
                <h2 className="text-2xl font-bold">{tSettings('appearance.title')}</h2>
                <p className="text-neutral-500 dark:text-white/60">{tSettings('appearance.subtitle')}</p>
              </div>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm text-neutral-600 dark:text-white/70 mb-2" htmlFor="color-scheme">
                  {tSettings('appearance.colorScheme')}
                </label>
                <select
                  id="color-scheme"
                  value={theme}
                  onChange={(e) => handleThemeChange(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 bg-white px-4 py-3 text-neutral-900 focus:border-yellow-500 focus:outline-none dark:border-white/20 dark:bg-black/30 dark:text-white"
                >
                  <option value="light">{tSettings('appearance.light')}</option>
                  <option value="dark">{tSettings('appearance.dark')}</option>
                  <option value="system">{tSettings('appearance.auto')}</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
