"use client"

import { NEGOTIATION_STATES, STATE_LABELS_SHORT } from "@/lib/types"
import type { NegotiationState } from "@/lib/types"
import { cn } from "@workspace/ui/lib/utils"

/**
 * Progress through the call. Reads as a rail rather than a list because the
 * states are strictly ordered, so position carries meaning on its own.
 */
export function StateRail({ current }: { current: NegotiationState }) {
  const currentIndex = NEGOTIATION_STATES.indexOf(current)

  return (
    <div className="flex items-center gap-1">
      {NEGOTIATION_STATES.map((state, index) => {
        const isDone = index < currentIndex
        const isCurrent = index === currentIndex

        return (
          <div key={state} className="flex flex-1 flex-col gap-1.5">
            <div
              className={cn(
                "h-1 rounded-full transition-colors duration-500",
                isDone && "bg-primary/40",
                isCurrent && "bg-primary",
                !isDone && !isCurrent && "bg-border"
              )}
            />
            <span
              className={cn(
                "hidden text-[10px] font-medium tracking-tight transition-colors sm:block",
                isCurrent ? "text-foreground" : "text-muted-foreground/60"
              )}
            >
              {STATE_LABELS_SHORT[state]}
            </span>
          </div>
        )
      })}
    </div>
  )
}
