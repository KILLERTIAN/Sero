"use client"

import { useCountUp } from "@/hooks/use-count-up"
import { useInView } from "@/hooks/use-in-view"
import { useReducedMotion } from "@/hooks/use-reduced-motion"
import { formatPrice } from "@/lib/format"

/** Formatters live here, addressed by name, because a server component cannot
 * pass a function across the client boundary. */
const FORMATTERS = {
  count: (value: number) => Math.round(value).toLocaleString(),
  price: formatPrice,
} satisfies Record<string, (value: number) => string>

export type NumberFormat = keyof typeof FORMATTERS

/**
 * A number that counts up the first time it is seen.
 *
 * `format` runs on every frame, so the tick reads in the number's real units —
 * a price counts in dollars, not in bare integers that gain a `$` at the end.
 * `tabular-nums` on the caller keeps the digits from reflowing while it runs.
 */
export function AnimatedNumber({
  value,
  format = "count",
  duration,
  from,
  className,
}: {
  value: number
  format?: NumberFormat
  duration?: number
  /** Start the count somewhere other than zero, when the distance between two
   * numbers is the thing being shown. */
  from?: number
  className?: string
}) {
  const reducedMotion = useReducedMotion()
  const { ref, inView } = useInView<HTMLSpanElement>({
    disabled: reducedMotion,
    // Numbers should already be moving by the time they are read.
    rootMargin: "0px 0px -20% 0px",
  })

  const display = useCountUp(value, { active: inView, duration, from })

  return (
    <span ref={ref} className={className}>
      {FORMATTERS[format](display)}
    </span>
  )
}
