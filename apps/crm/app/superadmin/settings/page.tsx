/**
 * SuperAdmin Settings
 * Platform configuration
 */

'use client'

import { useState, useEffect } from 'react'
import { Save, Settings, DollarSign, Bot, CreditCard, Shield } from 'lucide-react'
import type { PlatformSettings } from '@/types/platform-settings'
import { useLocale, useTranslations } from 'next-intl'

const AI_DAILY_LIMIT_MAX = 50

const CATALOG_PLANS: Array<{ plan_key: string; display_name: Record<string, string> }> = [
  { plan_key: 'trial', display_name: { he: 'ניסיון', en: 'Trial', ru: 'Пробный' } },
  { plan_key: 'quick_offer', display_name: { he: 'הצעה מהירה', en: 'Quick Offer', ru: 'Быстрое КП' } },
  { plan_key: 'starter', display_name: { he: 'סטארטר', en: 'Starter', ru: 'Starter' } },
  { plan_key: 'professional', display_name: { he: 'מקצועי', en: 'Professional', ru: 'Professional' } },
  { plan_key: 'enterprise', display_name: { he: 'ארגוני', en: 'Enterprise', ru: 'Enterprise' } },
]

function clampAiDailyLimit(value: number): number {
  if (!Number.isFinite(value)) return AI_DAILY_LIMIT_MAX
  return Math.min(AI_DAILY_LIMIT_MAX, Math.max(1, Math.floor(value)))
}

function planChoices(
  loaded: Array<{ plan_key: string; display_name?: Record<string, string> }>,
  current: string,
) {
  const map = new Map(CATALOG_PLANS.map((plan) => [plan.plan_key, plan]))
  for (const plan of loaded) {
    if (!plan.plan_key) continue
    const known = map.get(plan.plan_key)
    map.set(plan.plan_key, {
      plan_key: plan.plan_key,
      display_name: { ...known?.display_name, ...plan.display_name },
    })
  }
  if (current && !map.has(current)) {
    map.set(current, { plan_key: current, display_name: { he: current, en: current, ru: current } })
  }
  return [...map.values()]
}

function planLabel(plan: { plan_key: string; display_name?: Record<string, string> }, locale: string): string {
  const language = locale.slice(0, 2)
  return plan.display_name?.[language] || plan.display_name?.he || plan.display_name?.en || plan.plan_key
}

export default function SettingsPage() {
  const t = useTranslations('platformSettings')
  const locale = useLocale()
  const [settings, setSettings] = useState<PlatformSettings | null>(null)
  const [activePlans, setActivePlans] = useState<Array<{ plan_key: string; display_name?: Record<string, string> }>>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{type: 'success' | 'error', text: string} | null>(null)

  useEffect(() => {
    fetchSettings()
  }, [])

  async function fetchSettings() {
    try {
      const [res, plansRes] = await Promise.all([
        fetch('/api/platform/settings', { credentials: 'include' }),
        fetch('/api/platform/plans', { credentials: 'include' }),
      ])
      if (!res.ok) throw new Error('Failed to fetch settings')
      const data = await res.json()
      setSettings({ ...data, ai_daily_limit: clampAiDailyLimit(data.ai_daily_limit) })
      if (plansRes.ok) {
        const plansData = await plansRes.json()
        setActivePlans(plansData.plans ?? [])
      }
    } catch (error: unknown) {
      showMessage('error', (error instanceof Error ? error.message : String(error)) || t('loadFailed'))
    } finally {
      setLoading(false)
    }
  }

  async function handleSave() {
    if (!settings) return
    
    setSaving(true)
    setMessage(null)

    try {
      const res = await fetch('/api/platform/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(settings)
      })

      if (!res.ok) {
        const error = await res.json()
        throw new Error(error.error || t('saveFailed'))
      }

      const updated = await res.json()
      setSettings(updated)
      showMessage('success', t('savedSuccess'))
    } catch (error: unknown) {
      showMessage('error', (error instanceof Error ? error.message : String(error)) || t('saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  function showMessage(type: 'success' | 'error', text: string) {
    setMessage({ type, text })
    setTimeout(() => setMessage(null), 5000)
  }

  function updateField(field: keyof PlatformSettings, value: any) {
    if (!settings) return
    setSettings({ ...settings, [field]: value })
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">{t('loading')}</p>
        </div>
      </div>
    )
  }

  if (!settings) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center text-red-600">
          <p>{t('loadFailed')}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-gray-900">{t('title')}</h1>
        <p className="text-gray-600 mt-1">{t('subtitle')}</p>
      </div>

      {/* Message */}
      {message && (
        <div className={`p-4 rounded-lg ${
          message.type === 'success' ? 'bg-green-50 text-green-800 border border-green-200' : 'bg-red-50 text-red-800 border border-red-200'
        }`}>
          {message.text}
        </div>
      )}

      {/* System Settings */}
      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
          <Shield className="h-5 w-5 text-blue-600" />
          {t('systemSettings')}
        </h2>
        
        <div className="space-y-4">
          <div className="flex items-center justify-between py-3 border-b">
            <div>
              <p className="font-medium text-gray-900">{t('maintenanceMode')}</p>
              <p className="text-sm text-gray-500">{t('maintenanceModeDesc')}</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input 
                type="checkbox"
                checked={settings.maintenance_mode}
                onChange={(e) => updateField('maintenance_mode', e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-blue-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
            </label>
          </div>
        </div>
      </div>

      {/* Subscription Settings */}
      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
          <Settings className="h-5 w-5 text-blue-600" />
          {t('subscriptionSettings')}
        </h2>
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {t('defaultPlan')}
            </label>
            <select
              value={settings.default_plan}
              onChange={(e) => updateField('default_plan', e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white"
            >
              {planChoices(activePlans, settings.default_plan).map((p) => (
                <option key={p.plan_key} value={p.plan_key}>
                  {planLabel(p, locale)}
                  {' '}({p.plan_key})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {t('trialDays')}
            </label>
            <input 
              type="number"
              min="0"
              max="90"
              value={settings.trial_days}
              onChange={(e) => updateField('trial_days', parseInt(e.target.value))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
        </div>
      </div>

      {/* Payment Settings */}
      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
          <CreditCard className="h-5 w-5 text-blue-600" />
          {t('paymentSettings')}
        </h2>
        
        <div className="space-y-4">
          <div className="flex items-center justify-between py-3 border-b">
            <div>
              <p className="font-medium text-gray-900">{t('manualPayments')}</p>
              <p className="text-sm text-gray-500">{t('manualPaymentsDesc')}</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input 
                type="checkbox"
                checked={settings.manual_payments_enabled}
                onChange={(e) => updateField('manual_payments_enabled', e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-blue-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
            </label>
          </div>
        </div>
      </div>

      {/* AI Settings */}
      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
          <Bot className="h-5 w-5 text-blue-600" />
          {t('aiConfiguration')}
        </h2>
        
        <div className="space-y-4">
          <div className="flex items-center justify-between py-3 border-b">
            <div>
              <p className="font-medium text-gray-900">{t('aiFeatures')}</p>
              <p className="text-sm text-gray-500">{t('aiFeaturesDesc')}</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input 
                type="checkbox"
                checked={settings.ai_enabled}
                onChange={(e) => updateField('ai_enabled', e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-blue-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
            </label>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {t('aiDailyLimit')}
            </label>
            <input 
              type="number"
              min="1"
              max={AI_DAILY_LIMIT_MAX}
              value={settings.ai_daily_limit}
              onChange={(e) => updateField('ai_daily_limit', clampAiDailyLimit(parseInt(e.target.value, 10)))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
        </div>
      </div>

      {/* Billing Settings */}
      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
          <DollarSign className="h-5 w-5 text-blue-600" />
          {t('billingSettings')}
        </h2>
        
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            {t('defaultVAT')}
          </label>
          <input 
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={settings.vat_percent}
            onChange={(e) => updateField('vat_percent', parseFloat(e.target.value))}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          />
        </div>
      </div>

      {/* Last Updated */}
      {settings.updated_at && (
        <div className="text-sm text-gray-500 text-center">
          {t('lastUpdated')} {new Date(settings.updated_at).toLocaleString()}
        </div>
      )}

      {/* Save Button */}
      <div className="flex justify-end sticky bottom-4">
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-8 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shadow-lg"
        >
          <Save className="h-5 w-5" />
          {saving ? t('saving') : t('saveChanges')}
        </button>
      </div>
    </div>
  )
}

