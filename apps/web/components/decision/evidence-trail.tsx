import { formatDuration, formatPrice } from "@/lib/format"
import type { Call, Quote, Recommendation, Vendor } from "@/lib/types"

/**
 * Each ranked vendor, with the transcript turns its rationale rests on.
 *
 * The rationale is Sero's claim; the quoted turns are what the vendor actually
 * said. Putting them next to each other is what makes the ranking checkable
 * rather than something to take on trust.
 */
export function EvidenceTrail({
  recommendation,
  quotes,
  calls,
  vendors,
}: {
  recommendation: Recommendation
  quotes: Quote[]
  calls: Call[]
  vendors: Vendor[]
}) {
  return (
    <div className="flex flex-col gap-4 px-5 py-6 sm:px-8">
      {recommendation.ranked.map((entry) => {
        const vendor = vendors.find((v) => v.id === entry.vendor_id)
        const quote = quotes.find((q) => q.id === entry.quote_id)
        const call = calls.find((c) => c.vendor_id === entry.vendor_id)
        const evidence = call ? selectEvidence(call) : []

        return (
          // Keyed on vendor, not quote: a vendor that declined has no quote id,
          // so two of them would collide on an empty string.
          <section
            key={entry.vendor_id}
            className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10 ring-inset"
          >
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div className="flex min-w-0 items-baseline gap-3">
                <span className="font-mono text-2xs text-muted-foreground tabular-nums">
                  {String(entry.rank).padStart(2, "0")}
                </span>
                <div className="min-w-0">
                  <h2 className="font-heading text-sm font-medium">
                    {vendor?.name ?? "Unknown vendor"}
                  </h2>
                  <p className="mt-1 max-w-prose text-xs/relaxed text-muted-foreground text-pretty">
                    {entry.rationale}
                  </p>
                </div>
              </div>

              {quote?.final_price != null ? (
                <span className="shrink-0 font-mono text-sm font-medium tabular-nums">
                  {formatPrice(quote.final_price)}
                </span>
              ) : null}
            </header>

            {evidence.length > 0 ? (
              <ul className="mt-4 flex flex-col gap-3">
                {evidence.map((turn, index) => (
                  <li
                    key={`${entry.vendor_id}-${index}`}
                    className="border-l-2 border-border pl-3.5"
                  >
                    <span className="mb-1 block font-mono text-2xs tracking-widest text-muted-foreground uppercase">
                      Vendor{turn.at == null ? "" : ` · ${formatDuration(turn.at)}`}
                    </span>
                    <p className="text-xs/relaxed text-pretty">
                      &ldquo;{turn.text}&rdquo;
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-xs text-muted-foreground">
                No transcript was recorded for this vendor.
              </p>
            )}
          </section>
        )
      })}
    </div>
  )
}

/**
 * The vendor turns worth quoting: the ones where they committed to something —
 * a price, a crew, coverage, a deposit — or refused to.
 *
 * A transcript is far too long to reproduce whole, and the turns that matter
 * are the ones carrying a number or a refusal. Capped at three so the page
 * stays readable; the full record lives under Calls › Transcripts.
 */
function selectEvidence(call: Call) {
  const COMMITMENT =
    /\$|\bper hour\b|\bcrew\b|\bbinding\b|\bdeposit\b|\bcoverage\b|\binsur|\blicen|\bUSDOT\b|\bcannot\b|\bwon't\b|\bcan't\b/i

  return call.transcript
    .filter((turn) => turn.role === "vendor" && COMMITMENT.test(turn.text))
    .slice(0, 3)
}
