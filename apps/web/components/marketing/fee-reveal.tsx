"use client"

import { useInView } from "@/hooks/use-in-view"
import { useReducedMotion } from "@/hooks/use-reduced-motion"
import { formatPrice } from "@/lib/format"
import type { Quote } from "@/lib/types"

import { AnimatedNumber } from "./animated-number"
import { Reveal } from "./reveal"
import { Eyebrow, Section, SectionTitle } from "./section"

/**
 * The argument for the product, made with one real quote: the headline number
 * versus what it became once each undisclosed fee was named. The bar widths are
 * proportional to the fee amounts, so the visual is the data.
 */
export function FeeReveal({ quote }: { quote: Quote }) {
  const headline = quote.base_price ?? 0
  const settled = quote.final_price ?? 0
  const largestFee = Math.max(...quote.hidden_fees.map((fee) => fee.amount), 1)

  const reducedMotion = useReducedMotion()
  const { ref, inView } = useInView<HTMLUListElement>({
    disabled: reducedMotion,
  })

  return (
    <Section raised>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] lg:gap-16">
        <Reveal>
          <Eyebrow>What the headline rate hides</Eyebrow>
          <SectionTitle>
            A $89 hourly rate is not a price. It&apos;s an opening position.
          </SectionTitle>
          <p className="mt-4 max-w-md text-sm text-muted-foreground text-pretty">
            Movers quote the number that wins the call and disclose the rest
            only when asked directly. Sero asks directly, every time, and writes
            down what comes back.
          </p>

          <div className="mt-8 flex items-end gap-6">
            <div>
              <span className="mb-1 block font-mono text-2xs tracking-widest text-muted-foreground uppercase">
                Quoted
              </span>
              <span className="font-mono text-2xl text-muted-foreground line-through tabular-nums">
                {formatPrice(headline)}
              </span>
            </div>
            <div>
              <span className="mb-1 block font-mono text-2xs tracking-widest text-muted-foreground uppercase">
                Actual
              </span>
              {/* Counts up from the quoted number, not from zero: the point of
                  the section is the distance between the two. */}
              <AnimatedNumber
                value={settled}
                format="price"
                from={headline}
                duration={1100}
                className="font-mono text-4xl font-medium tabular-nums"
              />
            </div>
          </div>
        </Reveal>

        {/* Each fee, sized by what it costs */}
        <Reveal
          delay={120}
          className="rounded-xl bg-card p-6 ring-1 ring-foreground/10 ring-inset"
        >
          <span className="mb-5 block font-mono text-2xs tracking-widest text-muted-foreground uppercase">
            Each disclosed only when asked
          </span>
          <ul ref={ref} className="flex flex-col gap-5">
            {quote.hidden_fees.map((fee, index) => (
              <li key={fee.label}>
                <div className="mb-2 flex items-baseline justify-between gap-4">
                  <span className="text-xs">{fee.label}</span>
                  <span className="shrink-0 font-mono text-xs tabular-nums">
                    +{formatPrice(fee.amount)}
                  </span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-border">
                  {/* Bars wipe in one after another, so the total reads as an
                      accumulation rather than as a finished chart. */}
                  <div
                    className="h-full rounded-full bg-foreground/35 transition-[width] duration-700 ease-out"
                    style={{
                      width: inView
                        ? `${(fee.amount / largestFee) * 100}%`
                        : "0%",
                      transitionDelay: reducedMotion
                        ? undefined
                        : `${index * 90}ms`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </Section>
  )
}
