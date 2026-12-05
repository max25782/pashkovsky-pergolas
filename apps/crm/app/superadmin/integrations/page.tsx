'use client'

import { useEffect, useState } from 'react'
import { useToast } from '@/components/ui/toast'
import { INTEGRATION_CATALOG, type IntegrationCategory } from '@/lib/integrations/catalog'

const CATEGORY_LABEL: Record<IntegrationCategory, string> = {
  leads: 'Leads and ads',
  messaging: 'Messaging',
  calendar: 'Calendar and reputation',
  money: 'Money',
}

interface OverviewIntegration {
  id: string
  company_id: string
  company_name: string | null
  integration_key: string
  type: string
  status: string
  website_url: string | null
  error_message: string | null
  last_event_at: string | null
  has_secret: boolean
}

interface OverviewEvent {
  integration_id: string | null
  company_id: string
  event_type: string
  created_at: string
}

interface RequestCount {
  integration_key: string
  count: number
}

export default function SuperAdminIntegrationsPage() {
  const toast = useToast()
  const [integrations, setIntegrations] = useState<OverviewIntegration[]>([])
  const [events, setEvents] = useState<OverviewEvent[]>([])
  const [requests, setRequests] = useState<RequestCount[]>([])
  const [problems, setProblems] = useState<Array<{ company_id: string; company_name: string | null; integration_key: string; kind: string }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const token = localStorage.getItem('admin_token') || localStorage.getItem('token')
      const response = await fetch('/api/platform/integrations/list', {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Failed to load integrations')
      setIntegrations(Array.isArray(data.integrations) ? data.integrations : [])
      setEvents(Array.isArray(data.events) ? data.events : [])
      setRequests(Array.isArray(data.requests) ? data.requests : [])
      setProblems(Array.isArray(data.problems) ? data.problems : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load integrations')
    } finally {
      setLoading(false)
    }
  }

  async function handleAction(action: 'activate' | 'suspend', row: OverviewIntegration) {
    try {
      const token = localStorage.getItem('admin_token') || localStorage.getItem('token')
      const endpoint = `/api/platform/integrations/${action}`
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ company_id: row.company_id, integration_id: row.id }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Action failed')
      toast.success('Updated')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed')
    }
  }

  const requestCount = new Map(requests.map((item) => [item.integration_key, item.count]))

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Integrations</h1>
        <p className="text-gray-600">Catalog cards, then company connections. Secrets are not shown and cannot be reissued here.</p>
      </div>

      {(['leads', 'messaging', 'calendar', 'money'] as const).map((category) => (
        <section key={category} className="mb-8">
          <h2 className="font-semibold mb-3">{CATEGORY_LABEL[category]}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {INTEGRATION_CATALOG.filter((card) => card.category === category).map((card) => (
              <article key={card.key} className="bg-white rounded-lg border border-gray-200 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-gray-900">{card.title.en}</h3>
                    <p className="text-sm text-gray-500">{card.title.ru}</p>
                  </div>
                  <span className={`shrink-0 rounded px-2 py-1 text-xs ${card.availability === 'live' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>
                    {card.availability === 'live' ? 'Live' : 'Coming soon'}
                  </span>
                </div>
                <p className="mt-2 text-sm text-gray-600">{card.description.en}</p>
                {card.platformApproval ? (
                  <p className="mt-2 text-xs text-amber-700">Needs platform app approval before a company can connect.</p>
                ) : null}
                <p className="mt-3 text-xs text-gray-500">
                  Requests: {requestCount.get(card.key) ?? 0}
                </p>
              </article>
            ))}
          </div>
        </section>
      ))}

      {loading ? <p className="text-gray-600">Loading connections...</p> : null}
      {error && <p className="mb-4 text-red-600">{error}</p>}
      {loading ? null : <>

      <section className="mb-8 bg-white rounded-lg border border-amber-200 p-4">
        <h2 className="font-semibold mb-3">Problems</h2>
        {problems.length === 0 ? (
          <p className="text-sm text-gray-500">No open problems.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {problems.map((item) => (
              <li key={`${item.company_id}-${item.integration_key}-${item.kind}`}>
                {item.company_name || item.company_id.slice(0, 8)} · {item.integration_key} · {item.kind}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mb-8 bg-white rounded-lg border border-gray-200 p-4">
        <h2 className="font-semibold mb-3">Connection requests</h2>
        {requests.length === 0 ? (
          <p className="text-sm text-gray-500">No requests yet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {requests.map((item) => (
              <li key={item.integration_key}>{item.integration_key}: {item.count}</li>
            ))}
          </ul>
        )}
      </section>

      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden mb-8">
        <table className="w-full">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['Company', 'Card', 'Status', 'Error', 'Last event', 'Actions'].map((heading) => (
                <th key={heading} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {integrations.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-500">No connections</td></tr>
            ) : integrations.map((row) => (
              <tr key={row.id}>
                <td className="px-4 py-3 text-sm">{row.company_name || row.company_id.slice(0, 8)}</td>
                <td className="px-4 py-3 text-sm">{row.integration_key}</td>
                <td className="px-4 py-3 text-sm">{row.status}</td>
                <td className="px-4 py-3 text-sm text-red-600">{row.error_message || '—'}</td>
                <td className="px-4 py-3 text-sm">{row.last_event_at ? new Date(row.last_event_at).toLocaleString() : '—'}</td>
                <td className="px-4 py-3 text-right text-xs space-x-2">
                  {row.status !== 'active' && (
                    <button type="button" onClick={() => handleAction('activate', row)} className="px-2 py-1 bg-green-600 text-white rounded">Activate</button>
                  )}
                  {row.status === 'active' && (
                    <button type="button" onClick={() => handleAction('suspend', row)} className="px-2 py-1 bg-orange-600 text-white rounded">Suspend</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="bg-white rounded-lg border border-gray-200 p-4">
        <h2 className="font-semibold mb-3">Recent events</h2>
        {events.length === 0 ? (
          <p className="text-sm text-gray-500">No events.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {events.map((event, index) => (
              <li key={`${event.integration_id ?? 'none'}-${event.created_at}-${index}`}>
                {new Date(event.created_at).toLocaleString()} · {event.event_type} · {event.company_id.slice(0, 8)}
              </li>
            ))}
          </ul>
        )}
      </section>
      </>}
    </div>
  )
}
