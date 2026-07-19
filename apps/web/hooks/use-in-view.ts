"use client"

import * as React from "react"

/**
 * Fires once when an element scrolls into view. One-shot by design: reveal
 * animations that replay on every scroll-past turn a page into a slideshow.
 *
 * The observer is disconnected as soon as it fires, so a long page does not
 * accumulate live observers.
 */
export function useInView<T extends HTMLElement>(options?: {
  /** Trigger before the element is fully on screen. */
  rootMargin?: string
  /** Skip observation entirely and report visible immediately. */
  disabled?: boolean
}) {
  const { rootMargin = "0px 0px -10% 0px", disabled = false } = options ?? {}

  const ref = React.useRef<T>(null)
  const [seen, setSeen] = React.useState(false)

  React.useEffect(() => {
    if (disabled) return

    const element = ref.current
    if (!element) return

    // An element already on screen at mount (above the fold) resolves on the
    // observer's first callback, which fires immediately after observe().
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setSeen(true)
          observer.disconnect()
        }
      },
      { rootMargin }
    )

    observer.observe(element)
    return () => observer.disconnect()
  }, [rootMargin, disabled])

  // Disabled is known during render, so it resolves here rather than through a
  // state write in the effect: no observer, no animation, visible immediately.
  return { ref, inView: disabled || seen }
}
