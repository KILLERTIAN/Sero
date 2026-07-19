"use client"

import * as React from "react"
import {
  ArrowCounterClockwiseIcon,
  PauseIcon,
  PhoneIcon,
  PlayIcon,
  SpeakerHighIcon,
} from "@phosphor-icons/react"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { DEMO_SPEED, useCallPlayback } from "@/hooks/use-call-playback"
import { useTranscriptPlayback } from "@/hooks/use-transcript-playback"
import { formatDuration } from "@/lib/format"
import type { Call, Negotiation } from "@/lib/types"

import { LiveIndicator } from "./live-indicator"
import { PriceTicker } from "./price-ticker"
import { StateRail } from "./state-rail"
import { Transcript } from "./transcript"
import { Waveform } from "./waveform"

type CallConsoleProps = {
  call: Call
  vendorName: string
  negotiation?: Negotiation
  /** Loops the replay. Used by the landing page hero. */
  loop?: boolean
  className?: string
}

/**
 * The product's signature surface: a call in flight. Shared by the marketing
 * hero and the app's call detail view so the landing page shows the real thing
 * rather than a mockup of it.
 */
export function CallConsole({
  call,
  vendorName,
  negotiation,
  loop = false,
  className,
}: CallConsoleProps) {
  // The hero is the only surface that compresses time, and it is the only one
  // that loops. Everywhere else the header shows the elapsed figure as a real
  // duration, so replaying faster than the clock makes that figure a lie.
  const playback = useCallPlayback(call, {
    loop,
    speed: loop ? DEMO_SPEED : 1,
  })

  // Voice for the whole call, read aloud turn by turn. Held here rather than
  // inside Transcript because the header control below drives it, and two
  // instances of the hook would each own an audio element and talk over each
  // other.
  const speech = useTranscriptPlayback(call.transcript)

  // The header button means "play the call". Before the replay has finished
  // that is the reveal timeline; once every turn is on screen there is nothing
  // left to reveal, so the same button speaks it instead. Previously it stayed
  // bound to the timeline, which left a play button on a finished transcript
  // that silently toggled a clock nobody was watching.
  const isSpeaking = speech.continuous || speech.playingIndex !== null
  const speakMode = playback.isComplete && !loop && call.transcript.length > 0

  const togglePlay = React.useCallback(() => {
    if (!speakMode) {
      playback.toggle()
      return
    }
    if (isSpeaking) speech.stop()
    else speech.playFrom(0)
  }, [speakMode, isSpeaking, playback, speech])

  const lastTurn = playback.visibleTurns[playback.visibleTurns.length - 1]

  /** Whoever spoke last holds the floor until the next turn lands. Expiring it
   * on a fixed timeout made the label read "Idle" during the natural gap
   * between turns while the waveform was still animating. */
  const speaking = React.useMemo(() => {
    // While a line is being read aloud, the floor belongs to whoever that line
    // is. This outranks the replay clock: the audio is the call now.
    const spokenIndex = speech.playingIndex
    if (spokenIndex !== null) {
      return call.transcript[spokenIndex]?.role ?? null
    }

    if (!lastTurn || playback.isComplete || !playback.isPlaying) {
      return null
    }

    return lastTurn.role
  }, [
    speech.playingIndex,
    call.transcript,
    lastTurn,
    playback.isComplete,
    playback.isPlaying,
  ])

  /** The caret is a narrower signal than the floor: it marks the moment a turn
   * is still being transcribed, not the whole gap before the next one. */
  const isTranscribing =
    speaking !== null &&
    lastTurn !== undefined &&
    playback.elapsed - (lastTurn.at ?? 0) < 6

  // The bars animate for either source. Kept separate from isTranscribing,
  // which also drives the caret on the newest turn: a line being read back is
  // not a line still arriving, and showing that caret during playback would
  // claim a finished call was still in progress.
  const isAudible = speech.playingIndex !== null || isTranscribing

  // The price the vendor has landed on as of the current playhead.
  const currentPrice = React.useMemo(() => {
    if (!negotiation) {
      return null
    }

    const reached = negotiation.counters.filter(
      (_, index) => playback.elapsed > 74 + index * 25
    )

    return reached[reached.length - 1]?.vendor ?? negotiation.opening_ask
  }, [negotiation, playback.elapsed])

  const status = playback.isComplete ? call.status : "in_progress"

  return (
    <section
      className={cn(
        // Layered edges: a hairline ring plus an inset highlight reads as a
        // raised panel rather than a flat rectangle on the gradient.
        "@container flex flex-col overflow-hidden rounded-2xl bg-card/95 ring-1 ring-foreground/10 backdrop-blur-xl ring-inset",
        "shadow-[0_1px_0_0_var(--color-background)_inset,0_24px_60px_-20px_rgb(0_0_0/0.45)]",
        className
      )}
      aria-label={`Call with ${vendorName}`}
    >
      {/* Connection bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/30 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted">
            <PhoneIcon className="size-3.5 text-muted-foreground" />
          </span>
          <div className="min-w-0">
            <span className="block truncate font-heading text-sm font-medium">
              {vendorName}
            </span>
            <span className="flex items-center gap-2">
              <LiveIndicator status={status} />
              <span className="font-mono text-[0.625rem] text-muted-foreground tabular-nums">
                {formatDuration(playback.elapsed)}
              </span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={togglePlay}
            aria-label={
              speakMode
                ? isSpeaking
                  ? "Stop reading the call aloud"
                  : "Read the call aloud"
                : playback.isPlaying
                  ? "Pause replay"
                  : "Play replay"
            }
          >
            {speakMode ? (
              isSpeaking ? (
                <PauseIcon />
              ) : (
                <SpeakerHighIcon />
              )
            ) : playback.isPlaying ? (
              <PauseIcon />
            ) : (
              <PlayIcon />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              speech.stop()
              playback.restart()
            }}
            aria-label="Restart replay"
          >
            <ArrowCounterClockwiseIcon />
          </Button>
        </div>
      </header>

      {/* Voice activity + who holds the floor */}
      <div className="flex shrink-0 items-center gap-3 border-b border-border bg-muted/20 px-4 py-2.5">
        <span
          className={cn(
            "shrink-0 font-mono text-[0.5625rem] tracking-widest uppercase transition-colors",
            speaking === "agent"
              ? "text-primary"
              : speaking === "vendor"
                ? "text-foreground"
                : "text-muted-foreground/50"
          )}
        >
          {speaking === "agent"
            ? "Sero"
            : speaking === "vendor"
              ? "Vendor"
              : "Idle"}
        </span>
        {/* Bars move only while a turn is actively landing; the label keeps
            naming who holds the floor through the pause after it. */}
        <Waveform
          speaking={isAudible ? speaking : null}
          className="min-w-0 flex-1"
        />
      </div>

      <div className="shrink-0 border-b border-border px-4 py-3">
        <StateRail current={playback.currentState} labels="all" />
      </div>

      {negotiation ? (
        <div className="shrink-0 border-b border-border bg-muted/30 px-4 py-3">
          <PriceTicker
            opening={negotiation.opening_ask}
            current={currentPrice}
          />
        </div>
      ) : null}

      {/* The fade marks where the transcript passes under the header, so a
          part-scrolled line reads as scrolled rather than clipped. */}
      <div className="relative min-h-0 flex-1">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-gradient-to-b from-card to-transparent"
        />
        <div
          data-transcript-scroller
          className="h-full overflow-y-auto px-4 py-4"
        >
          <Transcript
            turns={playback.visibleTurns}
            vendorName={vendorName}
            decoding={isTranscribing}
            // Only once the replay has finished. While it is still revealing
            // turns there is a play button in the header doing something else
            // entirely, and two controls both labelled play — one scrubbing a
            // timeline, one speaking a line — is a worse panel than one.
            speakable={playback.isComplete}
            speech={speech}
          />
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-6 bg-gradient-to-t from-card to-transparent"
        />
      </div>

      {negotiation && playback.isComplete ? (
        <footer className="shrink-0 border-t border-border px-4 py-3">
          <span className="mb-2 block font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
            Concessions won
          </span>
          <ul className="flex flex-col gap-1">
            {negotiation.concessions_won.map((concession) => (
              <li
                key={concession}
                className="flex items-start gap-2 text-xs/relaxed"
              >
                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-primary" />
                {concession}
              </li>
            ))}
          </ul>
        </footer>
      ) : null}
    </section>
  )
}
