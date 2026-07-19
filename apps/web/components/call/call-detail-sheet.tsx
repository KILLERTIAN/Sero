"use client"

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"

import { formatPrice } from "@/lib/format"
import type { Call, Negotiation, Quote } from "@/lib/types"

import { CallConsole } from "./call-console"

type CallDetailSheetProps = {
  call: Call | null
  vendorName: string
  quote?: Quote
  negotiation?: Negotiation
  onClose: () => void
}

/** Full call detail. Bottom sheet on mobile, side panel on desktop — the
 * transcript needs height, and a bottom sheet gives it more of the phone. */
export function CallDetailSheet({
  call,
  vendorName,
  quote,
  negotiation,
  onClose,
}: CallDetailSheetProps) {
  return (
    <Sheet open={call !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full gap-0 overflow-y-auto sm:max-w-lg"
      >
        {call ? (
          <>
            <SheetHeader>
              <SheetTitle>{vendorName}</SheetTitle>
              <SheetDescription>
                {quote?.eta_window || "Call in progress"}
              </SheetDescription>
            </SheetHeader>

            <div className="flex flex-col gap-4 px-4 pb-6">
              <CallConsole
                call={call}
                vendorName={vendorName}
                negotiation={negotiation}
                className="max-h-[26rem]"
              />

              {quote ? <QuoteBreakdown quote={quote} /> : null}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

function QuoteBreakdown({ quote }: { quote: Quote }) {
  return (
    <div className="flex flex-col gap-4 rounded-lg bg-card p-4 ring-1 ring-foreground/10">
      <Section label="Line items">
        <ul className="flex flex-col gap-1">
          {quote.line_items.map((item) => (
            <li
              key={item.label}
              className="flex items-baseline justify-between gap-4 text-xs/relaxed"
            >
              <span className="text-muted-foreground">{item.label}</span>
              <span className="font-mono tabular-nums">
                {formatPrice(item.amount)}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      {quote.hidden_fees.length ? (
        <Section label="Fees disclosed only on probe">
          <ul className="flex flex-col gap-1">
            {quote.hidden_fees.map((fee) => (
              <li
                key={fee.label}
                className="flex items-baseline justify-between gap-4 text-xs/relaxed"
              >
                <span className="text-muted-foreground">{fee.label}</span>
                <span className="font-mono tabular-nums">
                  {fee.amount > 0 ? `+${formatPrice(fee.amount)}` : "—"}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {quote.red_flags.length ? (
        <Section label="Red flags">
          <ul className="flex flex-col gap-1.5">
            {quote.red_flags.map((flag) => (
              <li
                key={flag}
                className="flex items-start gap-2 text-xs/relaxed text-destructive"
              >
                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-destructive" />
                {flag}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section label="Terms">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <Term label="Binding" value={quote.binding ? "Yes" : "No"} />
          <Term
            label="Crew"
            value={quote.crew_size ? `${quote.crew_size} people` : "—"}
          />
          <Term label="Insurance" value={quote.insurance} />
          <Term label="Cancellation" value={quote.cancellation_terms} />
        </dl>
      </Section>
    </div>
  )
}

function Section({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div>
      <span className="mb-2 block font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
        {label}
      </span>
      {children}
    </div>
  )
}

function Term({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[0.625rem] text-muted-foreground">{label}</dt>
      <dd className="text-xs/relaxed text-pretty">{value}</dd>
    </div>
  )
}
