import { cn } from "@workspace/ui/lib/utils"

import type { CallSummary as CallSummaryData } from "@/lib/types"

/**
 * What the call established, above the turns that established it.
 *
 * A negotiation runs to forty turns and almost nobody reads forty turns. The
 * questions someone actually arrives with are "what did they quote", "what did
 * we agree", "what never got answered" -- so those are the four buckets, and
 * they sit above the transcript rather than inside it.
 *
 * Written during the call by the same summariser that keeps the agent's own
 * memory, so this is the record the agent negotiated against, not a second
 * account of it produced later for display.
 */
export function CallSummary({
  summary,
  turns,
  className,
}: {
  summary: CallSummaryData | null | undefined
  /** Total turns, so the header can say what the digest covers. */
  turns?: number
  className?: string
}) {
  if (!summary) return null

  const sections = [
    { label: "Established", items: summary.facts, tone: "default" as const },
    { label: "Agreed", items: summary.commitments, tone: "good" as const },
    { label: "Refused", items: summary.refusals, tone: "warn" as const },
    {
      label: "Never answered",
      items: summary.open_questions,
      tone: "muted" as const,
    },
  ].filter((section) => section.items?.length)

  // Every bucket empty happens on a call too short to have established
  // anything. An empty panel with four empty headings is worse than no panel.
  if (sections.length === 0) return null

  return (
    <section
      className={cn(
        "rounded-2xl bg-card/60 ring-1 ring-foreground/10 ring-inset",
        className
      )}
      aria-label="Call summary"
    >
      <header className="flex items-baseline justify-between gap-3 border-b border-border/50 px-5 py-3.5">
        <h2 className="font-heading text-sm font-medium">Summary</h2>
        {turns ? (
          <span className="font-mono text-2xs tracking-widest text-muted-foreground uppercase">
            from {turns} turns
          </span>
        ) : null}
      </header>

      {/* Two columns on wide screens: these are short lists read side by side,
          and stacking them puts "never answered" below the fold on a long
          call, which is the section most worth seeing. */}
      <div className="grid gap-x-8 gap-y-5 px-5 py-4 sm:grid-cols-2">
        {sections.map((section) => (
          <div key={section.label}>
            <h3
              className={cn(
                "mb-2 font-mono text-2xs tracking-widest uppercase",
                section.tone === "good" && "text-emerald-600 dark:text-emerald-500",
                section.tone === "warn" && "text-amber-600 dark:text-amber-500",
                section.tone === "default" && "text-muted-foreground",
                section.tone === "muted" && "text-muted-foreground"
              )}
            >
              {section.label}
            </h3>
            <ul className="flex flex-col gap-1.5">
              {section.items.map((item, index) => (
                <li
                  key={`${section.label}-${index}`}
                  className="flex gap-2 text-xs/relaxed text-pretty"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-1.5 size-1 shrink-0 rounded-full",
                      section.tone === "good" && "bg-emerald-600 dark:bg-emerald-500",
                      section.tone === "warn" && "bg-amber-600 dark:bg-amber-500",
                      (section.tone === "default" || section.tone === "muted") &&
                        "bg-muted-foreground/50"
                    )}
                  />
                  <span className="min-w-0">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}
