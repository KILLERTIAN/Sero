import { PageHeader } from "@/components/layout/page-header"
import { TranscriptArchive } from "@/components/call/transcript-archive"
import { api } from "@/lib/api"

export const metadata = {
  title: "Transcripts",
  description: "Read back any call, turn by turn.",
}

export default async function TranscriptsPage() {
  // Every call on every job, not just the active one. This is the archive: a
  // transcript from last week is exactly what someone comes here for, and
  // scoping it to whichever job is currently active meant finishing a new call
  // silently hid all the older ones.
  const [{ calls, vendors }, jobs] = await Promise.all([
    api.listCallsWithVendors(),
    api.listJobs(),
  ])

  return (
    <>
      <PageHeader
        eyebrow="Transcripts"
        title="Every call, on the record"
        description="What was actually said, turn by turn. The moments a vendor disclosed a fee only after being asked are marked."
      />
      <TranscriptArchive calls={calls} vendors={vendors} jobs={jobs} />
    </>
  )
}
