"use client"

import * as React from "react"

import type { Call, NegotiationState, TranscriptTurn } from "@/lib/types"

/** The marketing demo has seconds of attention to earn, so it compresses a
 * 140s call into about 21s. Anywhere the clock is shown as a real duration
 * this has to stay 1, or the timer races ahead of the wall clock. */
export const DEMO_SPEED = 6.5

const TICK_MS = 100

type PlaybackOptions = {
  autoPlay?: boolean
  /** Replay from the top once the transcript ends. */
  loop?: boolean
  /** Multiplier on wall clock time. Defaults to real time: a surface that
   * shows a duration is claiming that duration is true. */
  speed?: number
}

/**
 * Replays a recorded transcript as if the call were happening now. Returns only
 * the turns that have "arrived" at the current playhead, so the same hook drives
 * both the landing page demo and the live call console.
 */
export function useCallPlayback(call: Call, options: PlaybackOptions = {}) {
  const { autoPlay = true, loop = false, speed = 1 } = options

  const [elapsed, setElapsed] = React.useState(0)
  const [isPlaying, setIsPlaying] = React.useState(autoPlay)

  const duration = React.useMemo(() => {
    const last = call.transcript[call.transcript.length - 1]
    // Tail padding so the final turn is readable before the loop restarts.
    return (last?.at ?? 0) + 8
  }, [call.transcript])

  const prefersReducedMotion = usePrefersReducedMotion()

  React.useEffect(() => {
    if (!isPlaying || prefersReducedMotion) {
      return
    }

    const id = window.setInterval(() => {
      setElapsed((current) => {
        const next = current + (TICK_MS / 1000) * speed

        if (next >= duration) {
          if (loop) {
            return 0
          }

          setIsPlaying(false)
          return duration
        }

        return next
      })
    }, TICK_MS)

    return () => window.clearInterval(id)
  }, [isPlaying, duration, loop, speed, prefersReducedMotion])

  // Reduced motion gets the finished transcript with no animation.
  const playhead = prefersReducedMotion ? duration : elapsed

  const visibleTurns = React.useMemo(
    // A turn with no clock belongs to a text session, which has no playback to
    // be ahead of: show it rather than hiding it behind a playhead it can never
    // satisfy.
    () => call.transcript.filter((turn) => (turn.at ?? 0) <= playhead),
    [call.transcript, playhead]
  )

  const currentState: NegotiationState =
    visibleTurns[visibleTurns.length - 1]?.state ?? "greet"

  return {
    visibleTurns,
    currentState,
    elapsed: playhead,
    duration,
    isPlaying: isPlaying && !prefersReducedMotion,
    isComplete: playhead >= duration,
    play: () => setIsPlaying(true),
    pause: () => setIsPlaying(false),
    toggle: () => setIsPlaying((value) => !value),
    restart: () => {
      setElapsed(0)
      setIsPlaying(true)
    },
  }
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

function subscribeToReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

/** Reads the media query as an external store so the value is correct on the
 * first client render instead of flipping after an effect. */
export function usePrefersReducedMotion() {
  return React.useSyncExternalStore(
    subscribeToReducedMotion,
    () => window.matchMedia(REDUCED_MOTION_QUERY).matches,
    // The server cannot know the preference; assume motion is allowed.
    () => false
  )
}

export type { TranscriptTurn }
