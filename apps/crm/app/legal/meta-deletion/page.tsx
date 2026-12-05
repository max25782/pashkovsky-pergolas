export const metadata = { title: 'Data deletion' }

export default async function MetaDeletionStatusPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 text-neutral-900">
      <h1 className="mb-4 text-3xl font-bold">Data deletion request</h1>
      <p>{code ? `Request ${code} was received.` : 'No request code was provided.'}</p>
    </main>
  )
}
