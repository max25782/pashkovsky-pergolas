export const metadata = { title: 'Meta review' }

/** Reviewer notes. Not linked from the product navigation. */
export default function MetaReviewPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 text-neutral-900">
      <h1 className="mb-4 text-3xl font-bold">Meta app review</h1>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Sign in as a company owner. The Meta card stays unavailable until that company is allowed to connect it.</li>
        <li>Connect Facebook, choose one Page and its lead forms. Page tokens stay on the server.</li>
        <li>Submit a test lead. It is stored for that Page&apos;s company, with the lead id in the lead record.</li>
        <li>Privacy policy: /legal/privacy. Data deletion: the callback at /api/meta/data-deletion, status at /legal/meta-deletion.</li>
      </ol>
    </main>
  )
}
