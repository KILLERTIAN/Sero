"use client"

import * as React from "react"
import {
  PauseIcon,
  PlayIcon,
  SpeakerHighIcon,
  SpinnerIcon,
} from "@phosphor-icons/react"

import { cn } from "@workspace/ui/lib/utils"

import { useTranscriptPlayback } from "@/hooks/use-transcript-playback"
import { formatDuration } from "@/lib/format"
import { STATE_LABELS, type TranscriptTurn } from "@/lib/types"

type TranscriptProps = {
  turns: TranscriptTurn[]
  vendorName: string
  /** Pins the newest turn in view as the call plays. */
  autoScroll?: boolean
  /** Marks the newest turn as still being transcribed. */
  decoding?: boolean
  /** Adds per-turn playback, each side in its own voice. Off during a live
   * call, where the audio is already arriving and synthesising it again would
   * talk over it. */
  speakable?: boolean
  /** Speech state owned by a parent. The call console drives voice from its
   * own header control, so it has to hold the hook: two instances would each
   * have their own audio element and both would play at once. */
  speech?: TranscriptSpeech
  className?: string
}

export type TranscriptSpeech = ReturnType<typeof useTranscriptPlayback>

export function Transcript({
  turns,
  vendorName,
  autoScroll = true,
  decoding = false,
  speakable = false,
  speech,
  className,
}: TranscriptProps) {
  const endRef = React.useRef<HTMLDivElement>(null)
  // Hooks cannot be called conditionally, so the local instance is always
  // created and simply unused when a parent supplies one. Idle until played,
  // so the cost is a few refs.
  const local = useTranscriptPlayback(turns)
  const playback = speech ?? local

  React.useEffect(() => {
    if (!autoScroll) {
      return
    }

    // scrollIntoView walks every scrollable ancestor, which drags the whole
    // page down when the transcript is embedded in a landing hero. Scroll the
    // container itself so the effect stays local.
    const end = endRef.current
    const scroller = end?.closest<HTMLElement>("[data-transcript-scroller]")

    if (!scroller) {
      return
    }

    scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" })
  }, [turns.length, autoScroll])

  return (
    <div
      className={cn("flex flex-col gap-4", className)}
      role="log"
      aria-live="polite"
      aria-label="Call transcript"
    >
      {/* Suppressed when a parent owns speech: the console puts this control
          in its header, and a second one here would be two buttons doing the
          same thing a few pixels apart. */}
      {speakable && !speech && turns.length > 0 ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              playback.continuous ? playback.stop() : playback.playFrom(0)
            }
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 font-mono text-[0.5625rem] tracking-wide text-muted-foreground uppercase transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {playback.continuous ? (
              <>
                <PauseIcon size={10} weight="fill" />
                Stop
              </>
            ) : (
              <>
                <SpeakerHighIcon size={10} />
                Listen
              </>
            )}
          </button>

          {playback.error ? (
            <span role="alert" className="text-[0.625rem] text-destructive">
              {playback.error}
            </span>
          ) : null}
        </div>
      ) : null}

      {turns.map((turn, index) => {
        const isAgent = turn.role === "agent"
        const previous = turns[index - 1]
        const showState = turn.state && turn.state !== previous?.state
        const isDecoding = decoding && index === turns.length - 1
        const isPlaying = playback.playingIndex === index
        const isLoading = playback.loadingIndex === index

        return (
          <React.Fragment key={`${turn.at}-${index}`}>
            {showState ? (
              <div className="flex items-center gap-2 pt-1">
                <span className="h-px flex-1 bg-border" />
                <span className="font-mono text-[0.5625rem] tracking-widest text-muted-foreground uppercase">
                  {STATE_LABELS[turn.state!]}
                </span>
                <span className="h-px flex-1 bg-border" />
              </div>
            ) : null}

            <div
              className={cn(
                "group/turn grid grid-cols-[2.75rem_1fr] gap-x-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-300",
                // The line being spoken should be findable at a glance while
                // listening, without shifting anything around it.
                isPlaying && "rounded-sm bg-primary/5"
              )}
            >
              <span className="pt-0.5 text-right font-mono text-[0.625rem] text-muted-foreground/60 tabular-nums">
                {turn.at == null ? "" : formatDuration(turn.at)}
              </span>

              <div className="min-w-0">
                <span
                  className={cn(
                    "mb-1 flex items-center gap-1.5 font-mono text-[0.625rem] tracking-wide uppercase",
                    isAgent ? "text-primary" : "text-muted-foreground"
                  )}
                >
                  {isAgent ? "Sero" : vendorName}
                  {isDecoding ? (
                    <span className="text-[0.5625rem] text-muted-foreground/60">
                      transcribing
                    </span>
                  ) : null}

                  {/* Sits in the label row rather than beside the text so it
                      never reflows the paragraph, and stays visible once
                      playing — a control that vanishes mid-playback gives you
                      nothing to press to stop it. */}
                  {speakable ? (
                    <button
                      type="button"
                      onClick={() => playback.toggle(index)}
                      aria-label={
                        isPlaying
                          ? `Stop ${isAgent ? "Sero" : vendorName}`
                          : `Play this line in ${isAgent ? "Sero's" : `${vendorName}'s`} voice`
                      }
                      className={cn(
                        "grid size-4 place-items-center rounded transition-opacity focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        isPlaying || isLoading
                          ? "opacity-100"
                          : "opacity-0 group-hover/turn:opacity-70 hover:opacity-100 focus-visible:opacity-100"
                      )}
                    >
                      {isLoading ? (
                        <SpinnerIcon
                          size={10}
                          className="animate-spin motion-reduce:animate-none"
                        />
                      ) : isPlaying ? (
                        <PauseIcon size={10} weight="fill" />
                      ) : (
                        <PlayIcon size={10} weight="fill" />
                      )}
                    </button>
                  ) : null}
                </span>
                <p
                  className={cn(
                    "text-xs/relaxed text-balance",
                    isAgent
                      ? "text-foreground"
                      : "border-l-2 border-border pl-3 text-muted-foreground"
                  )}
                >
                  {turn.text}
                  {isDecoding ? (
                    <span
                      aria-hidden="true"
                      className="ml-0.5 inline-block h-3 w-1.5 translate-y-px bg-primary motion-safe:animate-[caret_1s_step-end_infinite]"
                    />
                  ) : null}
                </p>
              </div>
            </div>
          </React.Fragment>
        )
      })}
      <div ref={endRef} />
    </div>
  )
}
