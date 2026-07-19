import { PageHeader } from "@/components/layout/page-header"
import { FeeLedger } from "@/components/quotes/fee-ledger"
import { api } from "@/lib/api"

export const metadata = {
  title: "Hidden fees",
  description: "Every charge disclosed only on probe.",
}

export default async function FeesPage() {
  const job = await api.activeJob()
  const [quotes, vendors] = await Promise.all([
    api.listQuotes(job.id),
    api.listVendors(),
  ])

  return (
    <>
      <PageHeader
        eyebrow="Hidden fees"
        title="What came out only when asked"
        description="Each of these was absent from the headline rate. Sero asks the same fee questions on every call, so a vendor that stays quiet is doing so by choice."
      />
      <FeeLedger quotes={quotes} vendors={vendors} />
    </>
  )
}
