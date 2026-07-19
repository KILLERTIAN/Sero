import { WarningIcon } from "@phosphor-icons/react/dist/ssr"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { formatPrice } from "@/lib/format"
import type { Quote, Recommendation, Vendor } from "@/lib/types"

type DecisionViewProps = {
  recommendation: Recommendation
  quotes: Quote[]
  vendors: Vendor[]
}

export function DecisionView({
  recommendation,
  quotes,
  vendors,
}: DecisionViewProps) {
  const vendorById = Object.fromEntries(
    vendors.map((vendor) => [vendor.id, vendor])
  )
  const quoteById = Object.fromEntries(quotes.map((quote) => [quote.id, quote]))

  const [winner, ...rest] = recommendation.ranked
  const winnerQuote = winner ? quoteById[winner.quote_id] : undefined
  const winnerVendor = winner ? vendorById[winner.vendor_id] : undefined

  return (
    <div className="px-5 py-6 sm:px-8">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          {/* The pick */}
          {winner && winnerQuote && winnerVendor ? (
            <section className="rounded-xl bg-card p-5 ring-1 ring-primary/30">
              <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 font-mono text-[0.5625rem] tracking-widest text-primary uppercase">
                Recommended
              </span>

              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="font-heading text-xl font-medium tracking-tight">
                    {winnerVendor.name}
                  </h2>
                  <p className="mt-1 text-xs/relaxed text-muted-foreground">
                    {winner.rationale}
                  </p>
                </div>
                <span className="font-mono text-3xl font-medium tabular-nums">
                  {formatPrice(winnerQuote.final_price)}
                </span>
              </div>

              <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-4 sm:grid-cols-4">
                <Stat label="Binding" value={winnerQuote.binding ? "Yes" : "No"} />
                <Stat
                  label="Crew"
                  value={`${winnerQuote.crew_size ?? "—"} people`}
                />
                <Stat label="Coverage" value={winnerQuote.insurance} />
                <Stat label="Arrival" value={winnerQuote.eta_window} />
              </dl>

              <Button size="lg" className="mt-5 w-full sm:w-auto">
                Book {winnerVendor.name}
              </Button>
            </section>
          ) : null}

          {/* Why */}
          <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
            <span className="mb-3 block font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
              Why this one
            </span>
            <p className="text-xs/relaxed text-pretty">
              {recommendation.reasoning}
            </p>
          </section>
        </div>

        <div className="flex flex-col gap-6">
          {/* Savings */}
          <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
            <span className="mb-2 block font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
              Negotiated down
            </span>
            <span className="font-mono text-3xl font-medium tabular-nums">
              {formatPrice(recommendation.total_savings)}
            </span>
            <p className="mt-2 text-xs/relaxed text-muted-foreground text-pretty">
              Total taken off the opening asks across every call.
            </p>
          </section>

          {/* Runners up */}
          <section>
            <span className="mb-3 block font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
              Also considered
            </span>
            <ul className="flex flex-col gap-2">
              {rest.map((entry) => {
                const quote = quoteById[entry.quote_id]
                const vendor = vendorById[entry.vendor_id]

                return (
                  <li
                    key={entry.quote_id}
                    className="rounded-lg bg-card p-4 ring-1 ring-foreground/10"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-[0.625rem] text-muted-foreground tabular-nums">
                          {entry.rank}
                        </span>
                        <span className="font-heading text-sm font-medium">
                          {vendor?.name}
                        </span>
                      </div>
                      <span className="font-mono text-sm tabular-nums">
                        {formatPrice(quote?.final_price ?? quote?.base_price)}
                      </span>
                    </div>

                    <p className="mt-1.5 pl-5 text-xs/relaxed text-muted-foreground text-pretty">
                      {entry.rationale}
                    </p>

                    {quote?.red_flags.length ? (
                      <span
                        className={cn(
                          "mt-2 ml-5 inline-flex items-center gap-1 font-mono text-[0.5625rem] text-destructive uppercase"
                        )}
                      >
                        <WarningIcon className="size-3" />
                        {quote.red_flags.length} red{" "}
                        {quote.red_flags.length === 1 ? "flag" : "flags"}
                      </span>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[0.625rem] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-xs/relaxed text-pretty">{value}</dd>
    </div>
  )
}
