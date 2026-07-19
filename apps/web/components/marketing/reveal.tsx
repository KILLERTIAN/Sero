"use client"

import * as React from "react"
import { cn } from "@workspace/ui/lib/utils"

import { useInView } from "@/hooks/use-in-view"
import { useReducedMotion } from "@/hooks/use-reduced-motion"

/**
 * Fades content up as it scrolls into view, once.
 *
 * The transform is small on purpose — enough to give the eye a direction to
 * follow down the page, not enough to make the reader wait for the content to
 * arrive. Reduced motion renders it plain and static.
 */
export function Reveal({
  children,
  delay = 0,
  className,
  as: Component = "div",
}: {
  children: React.ReactNode
  /** Milliseconds, for staggering siblings. Keep well under ~250ms total. */
  delay?: number
  className?: string
  as?: "div" | "li" | "section"
}) {
  const reducedMotion = useReducedMotion()
  const { ref, inView } = useInView<HTMLElement>({ disabled: reducedMotion })

  return (
    <Component
      // `Component` is a union of intrinsic tags, so its ref type narrows to
      // the intersection of their element types. The observer only ever calls
      // `.observe()`, for which the base HTMLElement ref is correct.
      ref={ref as React.Ref<HTMLDivElement & HTMLLIElement>}
      className={cn(
        !reducedMotion && [
          "transition-[opacity,transform] duration-700 ease-out motion-reduce:transition-none",
          inView ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
        ],
        className
      )}
      style={
        reducedMotion || !delay ? undefined : { transitionDelay: `${delay}ms` }
      }
    >
      {children}
    </Component>
  )
}
