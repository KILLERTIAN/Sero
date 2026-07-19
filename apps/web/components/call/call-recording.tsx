"use client"

import * as React from "react"
import {
  PauseIcon,
  PlayIcon,
  SpeakerHighIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"

import { cn } from "@workspace/ui/lib/utils"

/** mm:ss. Calls are minutes, so hours are not worth the extra field. */
export function clock(seconds: number) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`
}

/**
 * The recording, and the clock the transcript reads from.
 *
 * Playback position is lifted here and handed back up so the transcript can
 * highlight the turn being spoken. The audio element is the source of truth for
 * time — mirroring it into state and driving playback from that would fight the
 * element every time it buffers or the user scrubs.
 */
export function CallRecording({
  src,
  duration,
  currentTime,
  onTime,
  seekRef,
}: {
  src: string
  duration: number | null
  currentTime: number
  onTime: (seconds: number) => void
  /** Filled with a seek function so the transcript can jump the audio. */
  seekRef: React.RefObject<((seconds: number) => void) | null>
}) {
  const audioRef = React.useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = React.useState(false)
  const [ready, setReady] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const [length, setLength] = React.useState<number | null>(duration)

  React.useEffect(() => {
    seekRef.current = (seconds: number) => {
      const audio = audioRef.current
      if (!audio) return

      audio.currentTime = seconds
      onTime(seconds)
      void audio.play().catch(() => {
        // Autoplay refusal is not an error worth surfacing: the user still has
        // the play button, and the seek itself landed.
      })
    }

    return () => {
      seekRef.current = null
    }
  }, [onTime, seekRef])

  function toggle() {
    const audio = audioRef.current
    if (!audio) return

    if (audio.paused) {
      void audio.play().catch(() => setFailed(true))
    } else {
      audio.pause()
    }
  }

  function scrub(event: React.ChangeEvent<HTMLInputElement>) {
    const audio = audioRef.current
    if (!audio) return

    const next = Number(event.target.value)
    audio.currentTime = next
    onTime(next)
  }

  const total = length ?? 0
  const progress = total > 0 ? (currentTime / total) * 100 : 0

  if (failed) {
    return (
      <div className="flex items-center gap-2.5 rounded-2xl bg-card/60 px-5 py-4 text-sm text-muted-foreground ring-1 ring-foreground/10 ring-inset">
        <WarningCircleIcon size={16} className="shrink-0 text-amber-500" />
        Recording could not be loaded.
      </div>
    )
  }

  return (
    <div className="rounded-2xl bg-card/60 p-4 shadow-sm ring-1 ring-foreground/10 ring-inset">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(event) => {
          const value = event.currentTarget.duration
          if (Number.isFinite(value) && value > 0) setLength(value)
          setReady(true)
        }}
        onTimeUpdate={(event) => onTime(event.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setFailed(true)}
      />

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          disabled={!ready}
          aria-label={playing ? "Pause recording" : "Play recording"}
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-full transition",
            "bg-primary text-primary-foreground hover:opacity-90",
            "disabled:opacity-40"
          )}
        >
          {playing ? (
            <PauseIcon size={16} weight="fill" />
          ) : (
            <PlayIcon size={16} weight="fill" className="ml-0.5" />
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="relative flex h-6 items-center">
            {/* The visible track. The real input sits transparent on top so the
                thumb stays draggable without restyling it per browser. */}
            <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-100"
                style={{ width: `${Math.min(progress, 100)}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={total || 1}
              step={0.1}
              value={currentTime}
              onChange={scrub}
              disabled={!ready}
              aria-label="Seek recording"
              className="absolute inset-x-0 h-6 w-full cursor-pointer opacity-0"
            />
          </div>

          <div className="flex items-center justify-between font-mono text-2xs text-muted-foreground tabular-nums">
            <span>{clock(currentTime)}</span>
            <span className="flex items-center gap-1">
              <SpeakerHighIcon size={11} />
              {clock(total)}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
