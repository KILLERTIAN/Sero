import { PageHeader } from "@/components/layout/page-header"
import { NoRecommendation } from "@/components/decision/no-recommendation"
import { DecisionView } from "@/components/quotes/decision-view"
import { api } from "@/lib/api"

export default async function DecisionPage() {
  const job = await api.activeJob()
  const [recommendation, quotes, vendors, calls] = await Promise.all([
    api.getRecommendation(job.id),
    api.listQuotes(job.id),
    api.listVendors(),
    api.listCalls(job.id),
  ])

  return (
    <>
      <PageHeader
        eyebrow="Recommendation"
        title="Sero's pick"
        description="Ranked on total cost, what the price actually buys, and whether the vendor answered straight."
      />
      {recommendation ? (
        <DecisionView
          recommendation={recommendation}
          quotes={quotes}
          vendors={vendors}
        />
      ) : (
        <NoRecommendation
          callsRun={calls.some((call) => call.transcript.length > 0)}
        />
      )}
    </>
  )
}
