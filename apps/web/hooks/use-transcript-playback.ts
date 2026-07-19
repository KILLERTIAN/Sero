"use client"

import * as React from "react"

import { api } from "@/lib/api"
import type { TranscriptTurn } from "@/lib/types"

/**
 * Reads a transcript aloud, each side in its own voice.
 *
 * Synthesised per turn on demand rather than as one file: a transcript is
 * usually skimmed, not listened to end to end, and rendering twenty lines to
 * play three is most of a minute of synthesis nobody hears.
 *
 * Audio is cached by turn index, so replaying a line or stepping back through
 * a call is instant and costs nothing. The cache lives for the life of the
 * component and its object URLs are revoked on unmount, which is the whole
 * reason this is a hook rather than a function.
 */
export function useTranscriptPlayback(turns: TranscriptTurn[]) {
  const [playingIndex, setPlayingIndex] = React.useState<number | null>(null)
  const [loadingIndex, setLoadingIndex] = React.useState<number | null>(null)
  const [continuous, setContinuous] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const audioRef = React.useRef<HTMLAudioElement | null>(null)
  const cacheRef = React.useRef<Map<number, string>>(new Map())
  const abortRef = React.useRef<AbortController | null>(null)

  // Continuous playback advances from inside an event handler, which closes
  // over the turns it was created with. A ref keeps the advancing logic on the
  // current list, so a transcript that grows mid-playback does not replay the
  // old one.
  const turnsRef = React.useRef(turns)
  turnsRef.current = turns

  const stop = React.useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null

    const audio = audioRef.current
    if (audio) {
      audio.pause()
      // Detach the handler before clearing src: pausing then unsetting src
      // fires 'ended' on some browsers, which would advance the queue as if
      // the line had finished playing.
      audio.onended = null
      audio.src = ""
    }

    setPlayingIndex(null)
    setLoadingIndex(null)
    setContinuous(false)
  }, [])

  // Continuous playback is recursive — a finished line starts the next — and
  // a callback cannot reference itself at the point it is defined. The ref
  // holds the current definition so 'ended' always advances with the latest
  // one rather than whichever closure was captured first.
  const playIndexRef = React.useRef<
    ((index: number, thenContinue: boolean) => Promise<void>) | null
  >(null)

  const playIndex = React.useCallback(
    async (index: number, thenContinue: boolean) => {
      const turn = turnsRef.current[index]
      if (!turn?.text?.trim()) {
        stop()
        return
      }

      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      setError(null)
      setLoadingIndex(index)

      try {
        let src = cacheRef.current.get(index)
        if (!src) {
          src = await api.speakTurn(
            turn.text,
            turn.role === "agent" ? "agent" : "vendor",
            controller.signal
          )
          cacheRef.current.set(index, src)
        }

        // Another line was started while this one was synthesising. Its
        // request aborted ours, so dropping out here leaves the newer line
        // in charge rather than both playing over each other.
        if (controller.signal.aborted) return

        const audio = audioRef.current ?? new Audio()
        audioRef.current = audio
        audio.src = src

        audio.onended = () => {
          if (!thenContinue) {
            setPlayingIndex(null)
            return
          }

          const next = index + 1
          if (next < turnsRef.current.length) {
            void playIndexRef.current?.(next, true)
          } else {
            setPlayingIndex(null)
            setContinuous(false)
          }
        }

        setLoadingIndex(null)
        setPlayingIndex(index)
        await audio.play()
      } catch (cause) {
        if (controller.signal.aborted) return
        // A play() rejection is usually the browser's autoplay policy, which
        // the user can fix by clicking. Anything else is synthesis failing.
        setError(
          cause instanceof Error && cause.name === "NotAllowedError"
            ? "Your browser blocked playback. Click play again."
            : "Could not play that line."
        )
        setLoadingIndex(null)
        setPlayingIndex(null)
        setContinuous(false)
      }
    },
    [stop]
  )

  React.useEffect(() => {
    playIndexRef.current = playIndex
  }, [playIndex])

  const playFrom = React.useCallback(
    (index: number) => {
      setContinuous(true)
      void playIndex(index, true)
    },
    [playIndex]
  )

  const playOne = React.useCallback(
    (index: number) => {
      setContinuous(false)
      void playIndex(index, false)
    },
    [playIndex]
  )

  const toggle = React.useCallback(
    (index: number) => {
      if (playingIndex === index || loadingIndex === index) {
        stop()
        return
      }
      playOne(index)
    },
    [playingIndex, loadingIndex, playOne, stop]
  )

  React.useEffect(() => {
    const cache = cacheRef.current
    return () => {
      abortRef.current?.abort()
      audioRef.current?.pause()
      // Object URLs hold their blob in memory until revoked. A long call read
      // twice is tens of megabytes that never comes back otherwise.
      for (const url of cache.values()) URL.revokeObjectURL(url)
      cache.clear()
    }
  }, [])

  return {
    playingIndex,
    loadingIndex,
    continuous,
    error,
    toggle,
    playFrom,
    stop,
  }
}
