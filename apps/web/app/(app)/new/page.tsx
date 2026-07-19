import { PageHeader } from "@/components/layout/page-header"
import { IntakeForm } from "@/components/job/intake-form"
import { api } from "@/lib/api"

export default async function NewRequestPage() {
  const vendors = await api.listVendors()

  return (
    <>
      <PageHeader
        eyebrow="New request"
        title="Describe the move"
        description="Write it however you'd say it out loud. Sero fills in the details and asks the vendors the rest."
      />
      <div className="flex justify-center">
        <IntakeForm vendors={vendors} />
      </div>
    </>
  )
}
