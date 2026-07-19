import { formatPrice } from "@/lib/format"
import type { Quote, Vendor } from "@/lib/types"

/**
 * Every probed fee across every vendor, grouped by who charged it.
 *
 * Ordered by how much the fees added, because the size of the gap between the
 * headline and the settled price is the thing worth comparing — not the number
 * of fees, which rewards vendors who bundle.
 */
export function FeeLedger({
  quotes,
  vendors,
}: {
  quotes: Quote[]
  vendors: Vendor[]
}) {
  const rows = quotes
    .map((quote) => {
      const probed = quote.hidden_fees.filter((fee) => fee.disclosed_on_probe)
      const total = probed.reduce((sum, fee) => sum + fee.amount, 0)

      return {
        quote,
        probed,
        total,
        vendor: vendors.find((vendor) => vendor.id === quote.vendor_id),
      }
    })
    .filter((row) => row.probed.length > 0)
    .sort((a, b) => b.total - a.total)

  if (rows.length === 0) {
    return (
      <p className="px-5 py-16 text-center text-sm text-muted-foreground sm:px-8">
        No vendor held a fee back on this job.
      </p>
    )
  }

  const largest = Math.max(...rows.map((row) => row.total), 1)

  return (
    <div className="flex flex-col gap-4 px-5 py-6 sm:px-8">
      {rows.map(({ quote, probed, total, vendor }) => (
        <section
          key={quote.id}
          className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10 ring-inset"
        >
          <header className="mb-4 flex flex-wrap items-baseline justify-between gap-3 border-b border-border pb-3">
            <div>
              <h2 className="font-heading text-sm font-medium">
                {vendor?.name ?? "Unknown vendor"}
              </h2>
              <p className="mt-0.5 font-mono text-2xs tracking-widest text-muted-foreground uppercase">
                {probed.length} {probed.length === 1 ? "fee" : "fees"} held back
              </p>
            </div>

            <div className="text-right">
              <span className="block font-mono text-lg font-medium tabular-nums">
                +{formatPrice(total)}
              </span>
              <span className="font-mono text-2xs text-muted-foreground">
                on top of {formatPrice(quote.base_price ?? 0)}
              </span>
            </div>
          </header>

          <ul className="flex flex-col gap-3">
            {probed.map((fee) => (
              <li key={`${quote.id}-${fee.label}`}>
                <div className="mb-1.5 flex items-baseline justify-between gap-4">
                  <span className="text-xs">{fee.label}</span>
                  <span className="shrink-0 font-mono text-xs tabular-nums">
                    +{formatPrice(fee.amount)}
                  </span>
                </div>
                {/* Bars are scaled against the largest total on the page, not
                    per card, so a glance compares vendors rather than fees. */}
                <div className="h-1 overflow-hidden rounded-full bg-border">
                  <div
                    className="h-full rounded-full bg-foreground/35"
                    style={{ width: `${(fee.amount / largest) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
