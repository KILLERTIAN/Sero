import Link from "next/link"
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr"
import { Button } from "@workspace/ui/components/button"

import {
  AnimatedNumber,
  type NumberFormat,
} from "@/components/marketing/animated-number"
import { HeroBackdrop } from "@/components/marketing/hero-backdrop"
import { HeroConsole } from "@/components/marketing/hero-console"
import { FeeReveal } from "@/components/marketing/fee-reveal"
import { MarketingHeader } from "@/components/marketing/marketing-header"
import { Reveal } from "@/components/marketing/reveal"
import { Section, SectionTitle } from "@/components/marketing/section"
import { VendorRoster } from "@/components/marketing/vendor-roster"
import { GradientWaves } from "@/components/marketing/gradient-waves"
import { CompanyMarquee } from "@/components/marketing/company-marquee"
import { MOCK_QUOTES } from "@/lib/mock-data"

export default function LandingPage() {
  const budgetVan = MOCK_QUOTES.find((quote) => quote.id === "q_budgetvan")!

  return (
    <div className="min-h-svh">
      <MarketingHeader />

      <main>
        {/* Hero: the claim, then the product proving it. Fills the viewport
            below the header so the fold is never mostly empty. */}
        <section className="relative isolate overflow-hidden border-b border-border">
          <HeroBackdrop />

          {/* Top padding clears the floating nav, which is fixed and so does
              not occupy layout space. */}
          <div className="mx-auto grid max-w-6xl gap-8 px-5 pt-24 pb-12 sm:px-8 lg:min-h-svh lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-center lg:gap-12 lg:pt-20 lg:pb-10">
            {/* The fold arrives in reading order: claim, then support, then
                the actions. Delays stay under a quarter second in total so the
                page still feels immediate. */}
            <div className="lg:py-6">
              <Reveal>
                <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1 font-mono text-2xs tracking-wide text-muted-foreground uppercase backdrop-blur-sm">
                  <span className="size-1.5 rounded-full bg-primary" />
                  Six calls, one afternoon
                </span>

                <h1 className="font-heading text-[2.5rem] leading-[1.04] font-medium tracking-tight text-balance sm:text-5xl lg:text-[3.5rem] xl:text-[3.75rem]">
                  Never call a moving company again.
                </h1>
              </Reveal>

              <Reveal delay={80}>
                <p className="mt-5 max-w-md text-sm/relaxed text-muted-foreground text-pretty">
                  Sero phones every mover on your list, asks the questions you
                  wouldn&apos;t think to ask, negotiates the price down, and
                  hands you a ranked comparison with the hidden fees pulled into
                  the open.
                </p>
              </Reveal>

              <Reveal delay={160}>
                <div className="mt-7 flex flex-wrap items-center gap-2">
                  <Button
                    size="lg"
                    nativeButton={false}
                    render={<Link href="/new" />}
                  >
                    Get quotes
                    <ArrowRightIcon data-icon="inline-end" />
                  </Button>
                  <Button
                    size="lg"
                    variant="outline"
                    nativeButton={false}
                    render={<Link href="/calls" />}
                  >
                    See a live board
                  </Button>
                </div>
              </Reveal>

              <Reveal delay={220}>
                <dl className="mt-9 grid max-w-md grid-cols-3 gap-4 border-t border-border pt-5">
                  <HeroStat value={6} label="Vendors called at once" />
                  <HeroStat
                    value={475}
                    format="price"
                    label="Negotiated off, this move"
                  />
                  <HeroStat value={4} label="Hidden fees surfaced" />
                </dl>
              </Reveal>
            </div>

            <HeroConsole />
          </div>
        </section>

        {/* Anchor targets for the nav. scroll-mt clears the floating header,
            which is fixed and so takes no layout space — without it an anchored
            section lands with its heading under the pill. */}
        <div id="fees" className="scroll-mt-24">
          <FeeReveal quote={budgetVan} />
        </div>
        <div id="vendors" className="scroll-mt-24">
          <VendorRoster />
          <CompanyMarquee />
        </div>

        {/* Close */}
        <GradientWaves className="pt-10 pb-20">
          <Section>
            <Reveal className="relative z-20 rounded-2xl bg-card/80 backdrop-blur-xl px-6 py-14 text-center ring-1 ring-foreground/20 ring-inset shadow-2xl sm:px-12 mx-auto max-w-3xl">
              <SectionTitle>Tell Sero where you're moving.</SectionTitle>
              <p className="mx-auto mt-4 max-w-sm text-base text-muted-foreground text-pretty">
                Describe the move in a sentence. Sero handles the phone calls and
                comes back with the numbers.
              </p>
              <Button
                size="lg"
                className="mt-8 shadow-lg shadow-primary/20 scale-105"
                nativeButton={false}
                render={<Link href="/new" />}
              >
                Start a request
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            </Reveal>
          </Section>
        </GradientWaves>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 sm:px-8">
          <span className="font-mono text-2xs text-muted-foreground">
            Sero
          </span>
          <span className="font-mono text-2xs text-muted-foreground">
            Vendor calls shown are simulated personas
          </span>
        </div>
      </footer>
    </div>
  )
}

function HeroStat({
  value,
  label,
  format,
}: {
  value: number
  label: string
  format?: NumberFormat
}) {
  return (
    <div>
      <dt className="font-mono text-xl font-medium tabular-nums">
        <AnimatedNumber value={value} format={format} />
      </dt>
      <dd className="mt-0.5 text-2xs leading-snug text-muted-foreground text-pretty">
        {label}
      </dd>
    </div>
  )
}
