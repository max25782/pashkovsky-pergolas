'use client'

import { IntegrationCatalog } from '@/components/integrations/IntegrationCatalog'

export default function IntegrationsSettingsPage() {
  return (
    <main className="min-h-screen bg-neutral-50 px-6 py-10 text-neutral-900 dark:bg-neutral-950 dark:text-white">
      <div className="mx-auto max-w-5xl">
        <IntegrationCatalog />
      </div>
    </main>
  )
}
