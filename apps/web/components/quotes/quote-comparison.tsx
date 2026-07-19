"use client"

import * as React from "react"
import { CheckIcon, WarningIcon, XIcon } from "@phosphor-icons/react"
import { Button } from "@workspace/ui/components/button"

import { formatPercent, formatPrice } from "@/lib/format"
import type { Quote, Vendor } from "@/lib/types"

type SortKey = "price" | "confidence" | "flags"

type QuoteComparisonProps = {
  quotes: Quote[]
  vendors: Vendor[]
}

/**
 * Table on desktop, stacked cards on mobile. A horizontally scrolling table on
 * a phone is unreadable, so the small screen gets a different structure rather
 * than the same one squeezed.
 */
export function QuoteComparison({ quotes, vendors }: QuoteComparisonProps) {
  const [sortKey, setSortKey] = React.useState<SortKey>("price")

  const vendorById = React.useMemo(
    () => Object.fromEntries(vendors.map((vendor) => [vendor.id, vendor])),
    [vendors]
  )

  const sorted = React.useMemo(() => {
    const priceOf = (quote: Quote) =>
      quote.final_price ?? quote.base_price ?? Infinity

    return [...quotes].sort((a, b) => {
      if (sortKey === "price") return priceOf(a) - priceOf(b)
      if (sortKey === "confidence") return b.confidence - a.confidence
      return a.red_flags.length - b.red_flags.length
    })
  }, [quotes, sortKey])

  return (
    <div className="px-5 py-6 sm:px-8">
      <div className="mb-4 flex flex-wrap items-center gap-1">
        <span className="mr-2 font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
          Sort by
        </span>
        {(
          [
            ["price", "Price"],
            ["confidence", "Confidence"],
            ["flags", "Fewest flags"],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            size="xs"
            variant={sortKey === key ? "secondary" : "ghost"}
            onClick={() => setSortKey(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto rounded-lg ring-1 ring-foreground/10 lg:block">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-border bg-card">
              {[
                "Vendor",
                "Total",
                "Binding",
                "Crew",
                "Coverage",
                "Flags",
                "Confidence",
              ].map((heading) => (
                <th
                  key={heading}
                  scope="col"
                  className="px-3 py-2.5 text-left font-mono text-[0.5625rem] font-normal tracking-widest text-muted-foreground uppercase"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((quote) => {
              const vendor = vendorById[quote.vendor_id]
              const total = quote.final_price ?? quote.base_price

              return (
                <tr
                  key={quote.id}
                  className="border-b border-border last:border-0 hover:bg-muted/30"
                >
                  <td className="px-3 py-3 font-medium">
                    {vendor?.name ?? "Unknown"}
                  </td>
                  <td className="px-3 py-3">
                    <span className="font-mono tabular-nums">
                      {formatPrice(total)}
                    </span>
                    {quote.final_price === null ? (
                      <span className="ml-1.5 font-mono text-[0.5625rem] text-muted-foreground uppercase">
                        in progress
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-3">
                    <BoolCell value={quote.binding} />
                  </td>
                  <td className="px-3 py-3 font-mono tabular-nums">
                    {quote.crew_size ?? "—"}
                  </td>
                  <td className="max-w-40 px-3 py-3 text-muted-foreground">
                    {quote.insurance}
                  </td>
                  <td className="px-3 py-3">
                    {quote.red_flags.length ? (
                      <span className="inline-flex items-center gap-1 text-destructive">
                        <WarningIcon className="size-3" />
                        <span className="font-mono tabular-nums">
                          {quote.red_flags.length}
                        </span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <ConfidenceBar value={quote.confidence} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="flex flex-col gap-3 lg:hidden">
        {sorted.map((quote) => {
          const vendor = vendorById[quote.vendor_id]
          const total = quote.final_price ?? quote.base_price

          return (
            <li
              key={quote.id}
              className="rounded-lg bg-card p-4 ring-1 ring-foreground/10"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="font-heading text-sm font-medium">
                  {vendor?.name ?? "Unknown"}
                </span>
                <span className="font-mono text-base tabular-nums">
                  {formatPrice(total)}
                </span>
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                <MobileTerm
                  label="Binding"
                  value={<BoolCell value={quote.binding} />}
                />
                <MobileTerm
                  label="Crew"
                  value={
                    <span className="font-mono tabular-nums">
                      {quote.crew_size ?? "—"}
                    </span>
                  }
                />
                <MobileTerm label="Coverage" value={quote.insurance} />
                <MobileTerm
                  label="Confidence"
                  value={<ConfidenceBar value={quote.confidence} />}
                />
              </dl>

              {quote.red_flags.length ? (
                <ul className="mt-3 flex flex-col gap-1 border-t border-border pt-3">
                  {quote.red_flags.map((flag) => (
                    <li
                      key={flag}
                      className="flex items-start gap-2 text-[0.625rem] text-destructive"
                    >
                      <WarningIcon className="mt-0.5 size-3 shrink-0" />
                      {flag}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function BoolCell({ value }: { value: boolean | null }) {
  if (value === null) {
    return <span className="text-muted-foreground">—</span>
  }

  return value ? (
    <CheckIcon className="size-3.5 text-foreground" />
  ) : (
    <XIcon className="size-3.5 text-muted-foreground" />
  )
}

function ConfidenceBar({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-1 w-10 overflow-hidden rounded-full bg-border">
        <span
          className="block h-full rounded-full bg-foreground/40"
          style={{ width: `${value * 100}%` }}
        />
      </span>
      <span className="font-mono text-[0.625rem] text-muted-foreground tabular-nums">
        {formatPercent(value)}
      </span>
    </span>
  )
}

function MobileTerm({
  label,
  value,
}: {
  label: string
  value: React.ReactNode
}) {
  return (
    <div>
      <dt className="text-[0.625rem] text-muted-foreground">{label}</dt>
      <dd className="text-xs/relaxed">{value}</dd>
    </div>
  )
}
