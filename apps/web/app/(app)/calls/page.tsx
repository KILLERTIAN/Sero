import { CallBoard } from "@/components/call/call-board"
import { PageHeader } from "@/components/layout/page-header"
import { api } from "@/lib/api"
import { formatMoveDate } from "@/lib/format"

export default async function CallsPage() {
  // Which job to show is a question about the data, so the backend answers it:
  // ranking here would need every call loaded first, and the fixture fallback
  // on that list would skew the count toward a job that does not exist.
  const job = await api.activeJob()

  const [{ calls, vendors }, quotes, negotiations] = await Promise.all([
    api.listCallsWithVendors(job.id),
    api.listQuotes(job.id),
    api.listNegotiations(job.id),
  ])

  return (
    <>
      <PageHeader
        eyebrow="Call board"
        title={`${job.origin} → ${job.destination}`}
        description={`${job.home_size.toUpperCase()} moving ${formatMoveDate(job.move_date)}. Sero is working every vendor in parallel.`}
      />
      <CallBoard
        job={job}
        calls={calls}
        vendors={vendors}
        quotes={quotes}
        negotiations={negotiations}
      />
    </>
  )
}
