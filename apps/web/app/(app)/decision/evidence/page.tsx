import { PageHeader } from "@/components/layout/page-header"
import { EvidenceTrail } from "@/components/decision/evidence-trail"
import { NoRecommendation } from "@/components/decision/no-recommendation"
import { api } from "@/lib/api"

export const metadata = {
  title: "Evidence",
  description: "The transcript lines behind each claim.",
}

export default async function EvidencePage() {
  const job = await api.activeJob()
  const [recommendation, quotes, { calls, vendors }] = await Promise.all([
    api.getRecommendation(job.id),
    api.listQuotes(job.id),
    api.listCallsWithVendors(job.id),
  ])

  return (
    <>
      <PageHeader
        eyebrow="Evidence"
        title="Where each claim came from"
        description="Nothing in the recommendation is Sero's opinion alone. Every ranking rests on something a vendor said on the call, quoted here in full."
      />
      {recommendation ? (
        <EvidenceTrail
          recommendation={recommendation}
          quotes={quotes}
          calls={calls}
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
