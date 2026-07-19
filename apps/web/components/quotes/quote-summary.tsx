import { formatPrice } from "@/lib/format"
import type { Quote } from "@/lib/types"

/**
 * The comparison at a glance, computed from the quotes themselves rather than
 * stored, so it can never disagree with the table underneath it.
 */
export function QuoteSummary({ quotes }: { quotes: Quote[] }) {
  const settled = quotes.filter((quote) => quote.final_price !== null)

  const prices = settled.map((quote) => quote.final_price!)
  const lowest = prices.length ? Math.min(...prices) : null
  const highest = prices.length ? Math.max(...prices) : null

  const flagged = quotes.filter((quote) => quote.red_flags.length > 0).length
  const probedFees = quotes.reduce(
    (total, quote) => total + quote.hidden_fees.length,
    0
  )

  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border ring-1 ring-foreground/10 sm:grid-cols-4">
      <Stat
        label="Spread across quotes"
        value={
          lowest !== null && highest !== null
            ? formatPrice(highest - lowest)
            : "—"
        }
        detail={
          lowest !== null && highest !== null
            ? `${formatPrice(lowest)} to ${formatPrice(highest)}`
            : "Calls still running"
        }
      />
      <Stat
        label="Quotes settled"
        value={`${settled.length}/${quotes.length}`}
        detail="Negotiation complete"
      />
      <Stat
        label="Fees found on probe"
        value={String(probedFees)}
        detail="Not volunteered by the vendor"
      />
      <Stat
        label="Vendors with red flags"
        value={String(flagged)}
        detail="Terms worth reading twice"
      />
    </dl>
  )
}

function Stat({
  label,
  value,
  detail,
}: {
  label: string
  value: string
  detail: string
}) {
  return (
    <div className="bg-card px-4 py-3">
      <dt className="font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="mt-1.5 font-mono text-xl font-medium tabular-nums">
        {value}
      </dd>
      <dd className="mt-0.5 text-[0.625rem] text-muted-foreground text-pretty">
        {detail}
      </dd>
    </div>
  )
}
