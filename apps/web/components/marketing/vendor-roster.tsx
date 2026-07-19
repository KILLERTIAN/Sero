import { MOCK_VENDORS } from "@/lib/mock-data"

import { Reveal } from "./reveal"
import { Eyebrow, Section, SectionTitle } from "./section"

/** Each seeded persona exercises a different failure mode the negotiator has to
 * survive. Naming the behavior is more convincing than naming the company. */
const BEHAVIORS: Record<string, string> = {
  "Apex Moving Co.": "Premium and rigid. Concedes extras, not price.",
  "BudgetVan Movers": "Cheap headline. Four fees held back until asked.",
  "Harbor Relocation": "Straight answers. Discloses everything unprompted.",
  "Titan Transport": "Relentless upsell. Dodges the license question.",
  "Clearway Movers": "Beats any number, then quietly shrinks the crew.",
  "Sterling Van Lines": "Tariff pricing. Will not move, will not commit.",
}

export function VendorRoster() {
  return (
    <Section>
      <Reveal>
        <Eyebrow>Who picks up the phone</Eyebrow>
        <SectionTitle className="max-w-lg">
          Every mover runs a different play. Sero has heard all of them.
        </SectionTitle>
      </Reveal>

      <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MOCK_VENDORS.map((vendor, index) => (
          // Cards land in sequence, which reads as a roster being assembled.
          // Capped so the last card never lags noticeably behind the first.
          <Reveal
            as="li"
            key={vendor.id}
            delay={Math.min(index, 5) * 45}
            className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 ring-inset"
          >
            <span className="block font-heading text-sm font-medium">
              {vendor.name}
            </span>
            <p className="mt-2 text-xs text-muted-foreground text-pretty">
              {BEHAVIORS[vendor.name]}
            </p>
          </Reveal>
        ))}
      </ul>
    </Section>
  )
}
