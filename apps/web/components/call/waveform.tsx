"use client"

import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"
import { usePrefersReducedMotion } from "@/hooks/use-call-playback"

const BAR_COUNT = 48

/** Deterministic per-bar shape so the server and client agree, and so the
 * waveform reads as a voice rather than uniform noise. */
const ENVELOPE = Array.from({ length: BAR_COUNT }, (_, i) => {
  const t = i / BAR_COUNT
  return 0.35 + 0.65 * Math.abs(Math.sin(t * 9.4) * Math.cos(t * 3.1))
})

type WaveformProps = {
  /** Who is speaking. Silence flattens the line. */
  speaking: "agent" | "vendor" | null
  className?: string
}

/**
 * Voice activity for the current turn. Animated via CSS custom properties on a
 * single element rather than per-frame React state, so it costs nothing to run
 * continuously next to the transcript.
 */
export function Waveform({ speaking, className }: WaveformProps) {
  const prefersReduced = usePrefersReducedMotion()
  const isActive = speaking !== null && !prefersReduced

  return (
    <div
      aria-hidden="true"
      className={cn("flex h-8 items-center gap-[2px]", className)}
    >
      {ENVELOPE.map((height, index) => (
        <span
          key={index}
          className={cn(
            "w-[2px] shrink-0 rounded-full transition-[height,background-color] duration-200",
            speaking === "agent"
              ? "bg-primary"
              : speaking === "vendor"
                ? "bg-muted-foreground/70"
                : "bg-border",
            isActive && "motion-safe:animate-[wave_1.1s_ease-in-out_infinite]"
          )}
          style={{
            height: isActive ? `${height * 100}%` : "12%",
            animationDelay: `${(index % 12) * 90}ms`,
          }}
        />
      ))}
    </div>
  )
}
