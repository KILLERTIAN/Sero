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
import { STATE_LABELS } from "@/lib/types"
import type { TranscriptTurn } from "@/lib/types"

import { clock } from "./call-recording"

/**
 * A finished call, read back.
 *
 * Every turn carries the second it was spoken, so the transcript doubles as the
 * index into the recording: clicking a line seeks the audio to it, and the line
 * being spoken is highlighted as it plays. That is the whole reason to keep the
 * timings rather than just the text.
 *
 * A call with no recording — a simulated run, which has no audio and no
 * timings — instead gets each line synthesised on demand, Sero in one voice and
 * the mover in another. Only when there is no recording: real audio is what was
 * actually said, and offering a synthetic reading of it alongside would be
 * offering a worse version of the same thing.
 */
export function RecordedTranscript({
  turns,
  currentTime,
  onSeek,
  playable,
}: {
  turns: TranscriptTurn[]
  currentTime: number
  onSeek: (seconds: number) => void
  /** False when there is no recording, which makes the rows inert. */
  playable: boolean
}) {
  const speech = useTranscriptPlayback(turns)
  const speakable = !playable && turns.length > 0
  // The turn being spoken is the last one that started at or before now. Found
  // by scanning back, so turns without a timestamp are skipped rather than
  // treated as position zero.
  const activeIndex = React.useMemo(() => {
    if (!playable) return -1

    for (let index = turns.length - 1; index >= 0; index -= 1) {
      const at = turns[index]?.at
      if (typeof at === "number" && at <= currentTime) return index
    }
    return -1
  }, [turns, currentTime, playable])

  if (turns.length === 0) {
    return (
      <p className="px-5 py-10 text-center text-sm text-muted-foreground">
        This call has no transcript.
      </p>
    )
  }

  return (
    <>
      {speakable ? (
        <div className="flex items-center gap-3 border-b border-border/40 px-5 py-3">
          <button
            type="button"
            onClick={() => (speech.continuous ? speech.stop() : speech.playFrom(0))}
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 font-mono text-2xs tracking-widest uppercase transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {speech.continuous ? (
              <>
                <PauseIcon size={11} weight="fill" />
                Stop
              </>
            ) : (
              <>
                <SpeakerHighIcon size={11} />
                Listen to the call
              </>
            )}
          </button>

          <span className="font-mono text-2xs text-muted-foreground/70">
            {speech.error ? (
              <span role="alert" className="text-destructive">
                {speech.error}
              </span>
            ) : (
              "No recording — read aloud in two voices"
            )}
          </span>
        </div>
      ) : null}

      <ol className="divide-y divide-border/40">
        {turns.map((turn, index) => (
          <Turn
            key={index}
            turn={turn}
            active={index === activeIndex || speech.playingIndex === index}
            playable={playable}
            onSeek={onSeek}
            speakable={speakable}
            speaking={speech.playingIndex === index}
            loading={speech.loadingIndex === index}
            onToggleSpeech={() => speech.toggle(index)}
          />
        ))}
      </ol>
    </>
  )
}

function Turn({
  turn,
  active,
  playable,
  onSeek,
  speakable,
  speaking,
  loading,
  onToggleSpeech,
}: {
  turn: TranscriptTurn
  active: boolean
  playable: boolean
  onSeek: (seconds: number) => void
  speakable: boolean
  speaking: boolean
  loading: boolean
  onToggleSpeech: () => void
}) {
  const ref = React.useRef<HTMLLIElement>(null)
  const isAgent = turn.role === "agent"
  const seekable = playable && typeof turn.at === "number"

  // Follow playback, but only when this turn becomes the active one, so a user
  // scrolling back through the transcript is not yanked forward every second.
  React.useEffect(() => {
    if (!active) return
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [active])

  return (
    <li
      ref={ref}
      className={cn(
        "group flex gap-4 px-5 py-3.5 transition-colors",
        active && "bg-primary/5"
      )}
    >
      {/* With a recording the gutter is the timestamp, which seeks. Without
          one there is no timestamp to show and nothing to seek to, so the same
          space becomes the control that speaks this line — rather than a dead
          em dash next to text you cannot hear. */}
      {speakable ? (
        <button
          type="button"
          onClick={onToggleSpeech}
          aria-label={
            speaking
              ? "Stop this line"
              : `Read this line aloud in ${isAgent ? "Sero's" : "the mover's"} voice`
          }
          className={cn(
            "mt-0.5 grid size-5 shrink-0 place-items-center rounded transition-all",
            "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            speaking || loading
              ? "text-primary opacity-100"
              : "text-muted-foreground/60 opacity-40 group-hover:opacity-100 hover:text-primary"
          )}
        >
          {loading ? (
            <SpinnerIcon
              size={12}
              className="animate-spin motion-reduce:animate-none"
            />
          ) : speaking ? (
            <PauseIcon size={12} weight="fill" />
          ) : (
            <PlayIcon size={12} weight="fill" />
          )}
        </button>
      ) : (
        <button
          type="button"
          disabled={!seekable}
          onClick={() => seekable && onSeek(turn.at as number)}
          aria-label={
            seekable ? `Play from ${clock(turn.at as number)}` : undefined
          }
          className={cn(
            "mt-0.5 shrink-0 font-mono text-2xs tabular-nums transition-colors",
            active ? "text-primary" : "text-muted-foreground/60",
            seekable && "hover:text-primary cursor-pointer",
            !seekable && "cursor-default"
          )}
        >
          {typeof turn.at === "number" ? clock(turn.at) : "—"}
        </button>
      )}

      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className={cn(
              "font-mono text-2xs tracking-widest uppercase",
              isAgent ? "text-primary" : "text-muted-foreground"
            )}
          >
            {isAgent ? "Sero" : "Mover"}
          </span>

          {/* A dot rather than bare adjacency. The two spans are separate flex
              items, so the gap between them collapsed visually against the
              wide letter-spacing and rendered as "SEROGREETING". */}
          {turn.state ? (
            <span className="font-mono text-2xs tracking-widest text-muted-foreground/60 uppercase">
              <span aria-hidden="true" className="mr-2 text-muted-foreground/40">
                ·
              </span>
              {STATE_LABELS[turn.state]}
            </span>
          ) : null}

          {turn.interrupted ? (
            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 font-mono text-2xs tracking-wide text-amber-600 uppercase dark:text-amber-500">
              cut off
            </span>
          ) : null}
        </div>

        {/* Capped measure. Left unbounded the lines ran the full width of a
            desktop window, which is roughly 200 characters and past the point
            the eye reliably finds the start of the next line. */}
        <p className="max-w-prose text-sm/relaxed text-pretty break-words">
          {turn.text}
        </p>

        {/* Only present when recognition corrected itself. Worth showing,
            because a call that went wrong usually went wrong here. */}
        {turn.original ? (
          <p className="mt-1.5 font-mono text-2xs text-muted-foreground/70">
            heard first: {turn.original}
          </p>
        ) : null}
      </div>
    </li>
  )
}
