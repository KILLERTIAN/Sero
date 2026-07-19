import { notFound } from "next/navigation"

import { CallDetail } from "@/components/call/call-detail"
import { api } from "@/lib/api"

export default async function CallDetailPage({
  params,
}: {
  params: Promise<{ callId: string }>
}) {
  const { callId } = await params
  const call = await api.getCall(callId)

  if (!call) notFound()

  // Fetched after the call, because both lookups key off fields on it.
  const [vendors, quotes] = await Promise.all([
    api.listVendors(),
    api.listQuotes(call.job_id),
  ])

  return (
    <CallDetail
      call={call}
      vendor={vendors.find((vendor) => vendor.id === call.vendor_id) ?? null}
      quote={quotes.find((quote) => quote.call_id === call.id) ?? null}
    />
  )
}
