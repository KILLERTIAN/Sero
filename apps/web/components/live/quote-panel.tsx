"use client"

import { WarningIcon } from "@phosphor-icons/react"
import { Badge } from "@workspace/ui/components/badge"
import { cn } from "@workspace/ui/lib/utils"

import type { LiveQuote } from "@/hooks/use-live-negotiation"

/** Human labels for the slugs in extractor.py's RED_FLAG_RULES. */
const RED_FLAG_LABELS: Record<string, string> = {
  non_binding_estimate: "Non binding estimate",
  hidden_fees: "Hidden fees",
  low_insurance: "Low insurance",
  large_deposit: "Large deposit",
  vague_crew: "Vague crew size",
  wide_delivery_window: "Wide delivery window",
  no_license: "No license given",
  pressure_tactics: "Pressure tactics",
  travel_time_billed: "Travel time billed",
  high_minimum: "High minimum",
}

function money(value: number | null) {
  return value === null ? "—" : `$${value.toLocaleString()}`
}

export function QuotePanel({ quote }: { quote: LiveQuote }) {
  const saved =
    quote.base_price !== null && quote.final_price !== null
      ? quote.base_price - quote.final_price
      : null

  return (
    // Matches the state rail beside it: same radius, same inset ring. A plain
    // border here read as a different kind of surface.
    <div className="space-y-5 rounded-2xl bg-card/60 p-5 shadow-sm ring-1 ring-foreground/10 ring-inset">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-heading text-sm font-medium">Extracted quote</h2>
        <span className="shrink-0 font-mono text-2xs tracking-widest text-muted-foreground uppercase">
          {Math.round(quote.confidence * 100)}% sure
        </span>
      </div>

      {/* The headline is the drop, so Final and Saved sit together on their own
          row where the big figure has room, rather than in a three way split
          that crowds them into each other. */}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <Figure label="Opening" value={money(quote.base_price)} />
          <Figure
            label="Saved"
            value={saved !== null && saved > 0 ? `$${saved.toLocaleString()}` : "—"}
            positive={saved !== null && saved > 0}
            align="right"
          />
        </div>
        <div className="border-t pt-3">
          <Figure label="Final" value={money(quote.final_price)} emphasis />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-4 text-sm">
        <Row label="Binding" value={quote.binding === null ? "Not stated" : quote.binding ? "Yes" : "No"} />
        <Row label="Crew" value={quote.crew_size ? `${quote.crew_size} movers` : "Not stated"} />
        <Row label="Delivery" value={quote.eta_window || "Not stated"} />
        <Row label="Insurance" value={quote.insurance || "Not stated"} />
      </dl>

      {quote.line_items.length > 0 && (
        <div className="border-t pt-4">
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">
            Line items
          </h3>
          <ul className="space-y-1.5 text-sm">
            {quote.line_items.map((item, index) => (
              <li key={index} className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 break-words">
                  {item.label}
                  {!item.disclosed_upfront && (
                    // The whole point of probe_fees: what they hid until asked.
                    <span className="text-[10px] font-medium text-amber-600 dark:text-amber-500">
                      only when asked
                    </span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {money(item.amount)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {quote.red_flags.length > 0 && (
        <div className="border-t pt-4">
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <WarningIcon size={13} weight="fill" className="text-amber-500" />
            {quote.red_flags.length} red{" "}
            {quote.red_flags.length === 1 ? "flag" : "flags"}
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {quote.red_flags.map((flag) => (
              <Badge key={flag} variant="secondary" className="font-normal">
                {RED_FLAG_LABELS[flag] ?? flag}
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Figure({
  label,
  value,
  emphasis,
  positive,
  align,
}: {
  label: string
  value: string
  emphasis?: boolean
  positive?: boolean
  align?: "right"
}) {
  return (
    <div className={cn("min-w-0", align === "right" && "text-right")}>
      <div className="font-mono text-2xs tracking-widest text-muted-foreground uppercase">
        {label}
      </div>
      <div
        className={cn(
          "tabular-nums",
          emphasis ? "text-3xl font-semibold tracking-tight" : "text-lg",
          positive && "text-emerald-600 dark:text-emerald-500"
        )}
      >
        {value}
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="font-mono text-2xs tracking-widest text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="text-sm/snug text-pretty break-words">{value}</dd>
    </div>
  )
}
