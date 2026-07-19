"use client"

import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"

import { usePrefersReducedMotion } from "@/hooks/use-call-playback"
import { formatPrice } from "@/lib/format"

/** Counts toward a target rather than snapping, so a price drop is legible as
 * movement. Reduced motion gets the final value with no tween. */
function useCountTo(target: number | null, durationMs = 700) {
  const [value, setValue] = React.useState(target ?? 0)
  const fromRef = React.useRef(target ?? 0)
  const prefersReduced = usePrefersReducedMotion()

  React.useEffect(() => {
    if (target === null || prefersReduced) {
      return
    }

    const from = fromRef.current
    const start = performance.now()
    let frame = 0

    function step(now: number) {
      const progress = Math.min((now - start) / durationMs, 1)
      // Ease-out cubic: fast commit, soft landing.
      const eased = 1 - Math.pow(1 - progress, 3)
      setValue(from + (target! - from) * eased)

      if (progress < 1) {
        frame = requestAnimationFrame(step)
      } else {
        fromRef.current = target!
      }
    }

    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target, durationMs, prefersReduced])

  if (target === null) {
    return null
  }

  return prefersReduced ? target : Math.round(value)
}

type PriceTickerProps = {
  opening: number | null
  current: number | null
  className?: string
}

export function PriceTicker({ opening, current, className }: PriceTickerProps) {
  const animated = useCountTo(current)
  const saved = opening !== null && current !== null ? opening - current : 0

  return (
    <div className={cn("flex items-baseline gap-3", className)}>
      <div>
        <span className="mb-1 block font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
          On the table
        </span>
        <span className="font-mono text-2xl font-medium tabular-nums">
          {formatPrice(animated)}
        </span>
      </div>

      {saved > 0 ? (
        <div className="flex items-baseline gap-1.5">
          <span className="font-mono text-xs text-muted-foreground line-through tabular-nums">
            {formatPrice(opening)}
          </span>
          <span className="font-mono text-xs text-primary tabular-nums">
            −{formatPrice(saved)}
          </span>
        </div>
      ) : null}
    </div>
  )
}
