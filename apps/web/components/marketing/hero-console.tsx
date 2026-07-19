"use client"

import { CallConsole } from "@/components/call/call-console"
import { MOCK_CALLS, MOCK_NEGOTIATIONS, VENDOR_BY_ID } from "@/lib/mock-data"

/**
 * The hero. Rather than a screenshot, this replays the real BudgetVan call —
 * the one where a $89/hour headline resolves into $940 once Sero audits the
 * fees. It is the same component the app uses on the call detail page.
 */
export function HeroConsole() {
  const call = MOCK_CALLS.find((item) => item.id === "call_budgetvan")!
  const negotiation = MOCK_NEGOTIATIONS.find(
    (item) => item.call_id === call.id
  )!
  const vendor = VENDOR_BY_ID[call.vendor_id]!

  return (
    <CallConsole
      call={call}
      vendorName={vendor.name}
      negotiation={negotiation}
      loop
      className="h-[30rem] shadow-2xl shadow-foreground/10 sm:h-[34rem] lg:h-[min(38rem,calc(100svh-11rem))]"
    />
  )
}
