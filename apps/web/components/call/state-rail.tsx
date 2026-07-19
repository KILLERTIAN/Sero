"use client"

import { cn } from "@workspace/ui/lib/utils"

import {
  NEGOTIATION_STATES,
  STATE_LABELS,
  STATE_LABELS_SHORT,
  type NegotiationState,
} from "@/lib/types"

/** "done" is a terminal marker, not a phase the agent works through. */
const PHASES = NEGOTIATION_STATES.filter((state) => state !== "done")

type StateRailProps = {
  current: NegotiationState
  /** Seven labels never fit a phone. "all" labels each segment (wide contexts
   * only), "current" names just the active phase, "none" leaves the bare rail
   * for callers that already display the phase elsewhere. */
  labels?: "all" | "current" | "none"
  className?: string
}

/**
 * The negotiation phases from the backend's NegotiationState enum. These are a
 * real ordered sequence, so position genuinely encodes progress through the call.
 */
export function StateRail({
  current,
  labels = "current",
  className,
}: StateRailProps) {
  const currentIndex =
    current === "done" ? PHASES.length : PHASES.indexOf(current)

  return (
    <div className={className}>
      <ol
        aria-label="Negotiation progress"
        className="flex gap-1"
      >
        {PHASES.map((phase, index) => {
          const isDone = index < currentIndex
          const isCurrent = index === currentIndex

          return (
            <li
              key={phase}
              aria-current={isCurrent ? "step" : undefined}
              className="min-w-0 flex-1"
            >
              <span
                className={cn(
                  "block h-0.5 w-full rounded-full transition-colors duration-500",
                  isDone && "bg-primary/40",
                  isCurrent && "bg-primary",
                  !isDone && !isCurrent && "bg-border"
                )}
              />
              {labels === "all" ? (
                <span
                  className={cn(
                    "mt-1.5 hidden truncate font-mono text-[0.5625rem] tracking-wide uppercase transition-colors duration-500 @md:block",
                    isCurrent
                      ? "text-foreground"
                      : isDone
                        ? "text-muted-foreground"
                        : "text-muted-foreground/40"
                  )}
                >
                  {STATE_LABELS_SHORT[phase]}
                </span>
              ) : null}
              <span className="sr-only">{STATE_LABELS[phase]}</span>
            </li>
          )
        })}
      </ol>

      {labels !== "none" ? (
        <span
          className={cn(
            "mt-1.5 block font-mono text-[0.5625rem] tracking-wide text-muted-foreground uppercase",
            // With per-segment labels, this summary is redundant once they fit.
            labels === "all" && "@md:hidden"
          )}
        >
          {STATE_LABELS[current]}
          <span className="ml-1.5 text-muted-foreground/40 tabular-nums">
            {Math.min(currentIndex + 1, PHASES.length)}/{PHASES.length}
          </span>
        </span>
      ) : null}
    </div>
  )
}
