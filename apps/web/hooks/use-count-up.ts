"use client"

import * as React from "react"

import { useReducedMotion } from "./use-reduced-motion"

/** Ease-out cubic: fast off the mark, settling gently onto the final number.
 * A linear ramp reads as a loading spinner; this reads as a value arriving. */
function easeOut(t: number) {
  return 1 - Math.pow(1 - t, 3)
}

/**
 * Counts from `from` to `value` once `active` is true.
 *
 * Returns the final value immediately when the viewer prefers reduced motion,
 * and renders the final value on the server, so the number is never wrong or
 * missing for anyone — the animation is decoration over a correct result.
 */
export function useCountUp(
  value: number,
  options?: { active?: boolean; duration?: number; from?: number }
) {
  const { active = true, duration = 900, from = 0 } = options ?? {}

  const reducedMotion = useReducedMotion()

  // `null` means "not counting yet". Distinguishing that from a real 0 is what
  // lets the value below fall back to `from` instead of flashing the final
  // number for a frame before the first rAF callback lands.
  const [display, setDisplay] = React.useState<number | null>(null)

  const willAnimate = active && !reducedMotion

  React.useEffect(() => {
    if (!willAnimate) return

    let frame = 0
    let start: number | null = null

    const tick = (now: number) => {
      start ??= now
      const progress = Math.min((now - start) / duration, 1)

      setDisplay(from + (value - from) * easeOut(progress))

      if (progress < 1) {
        frame = requestAnimationFrame(tick)
      }
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value, willAnimate, duration, from])

  // Server render and reduced motion both land on the true value, so the
  // number is correct for everyone before any animation is involved.
  if (!willAnimate) return value

  return display ?? from
}
