import { PageHeader } from "@/components/layout/page-header"
import { QuoteComparison } from "@/components/quotes/quote-comparison"
import { QuoteSummary } from "@/components/quotes/quote-summary"
import { api } from "@/lib/api"

export default async function QuotesPage() {
  const job = await api.activeJob()
  const [quotes, vendors] = await Promise.all([
    api.listQuotes(job.id),
    api.listVendors(),
  ])

  return (
    <>
      <PageHeader
        eyebrow="Comparison"
        title="Every quote, same terms"
        description="Prices are normalized to the same scope. Fees a vendor disclosed only when asked are counted in the total."
      />
      <div className="px-5 pt-6 sm:px-8">
        <QuoteSummary quotes={quotes} />
      </div>
      <QuoteComparison quotes={quotes} vendors={vendors} />
    </>
  )
}
