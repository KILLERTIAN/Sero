"use client"

import * as React from "react"

import { useScribeListening, keytermsForCall } from "./use-scribe-listening"
import { useSpeech } from "./use-speech"

/**
 * The call's microphone and voice, with recognition swappable.
 *
 * Recognition moved to ElevenLabs Scribe; synthesis and the speak queue stay
 * in useSpeech, which is where the barge-in and playback logic lives and which
 * is provider-agnostic already.
 *
 * Wrapped rather than replaced so the browser path stays reachable. Scribe
 * needs a key on the server and a network round trip to mint a token, and a
 * demo machine with neither should still be able to hold a call -- worse
 * recognition beats no microphone. NEXT_PUBLIC_SPEECH_PROVIDER=browser forces
 * the old path; anything else uses Scribe and falls back if it cannot start.
 */
export function useCallSpeech({
  onTranscript,
  job,
  vendorName,
}: {
  onTranscript: (text: string) => void
  job?: { origin?: string; destination?: string } | null
  vendorName?: string
}) {
  const preferBrowser =
    process.env.NEXT_PUBLIC_SPEECH_PROVIDER === "browser"

  // Falls back when Scribe cannot start at all -- no key configured, token
  // endpoint unreachable. Sticky for the session: flipping back and forth
  // mid-call would drop audio each way.
  const [scribeFailed, setScribeFailed] = React.useState(false)
  const useBrowser = preferBrowser || scribeFailed

  // useSpeech owns synthesis and the speak queue in both modes. Its own
  // recognition is started only when it is the active backend.
  const speech = useSpeech(onTranscript)

  const keyterms = React.useMemo(
    () =>
      keytermsForCall({
        origin: job?.origin,
        destination: job?.destination,
        vendorName,
      }),
    [job?.origin, job?.destination, vendorName]
  )

  // Barge-in: the user starting to talk cuts the agent off, the same as it
  // would on a real call.
  const handleSpeechStart = React.useCallback(() => {
    speech.stopSpeaking()
  }, [speech])

  const scribe = useScribeListening({
    onTranscript,
    keyterms,
    onSpeechStart: handleSpeechStart,
    enabled: !useBrowser,
  })

  // Scribe reported a rejection rather than a network blip. The socket opens
  // and is then closed by the server, so connect() resolves and the throw
  // below never fires -- without watching this flag the auto-start effect
  // reconnects forever against a request the service has already refused.
  React.useEffect(() => {
    if (!scribe.fatal || scribeFailed) return

    setScribeFailed(true)
    // Hand the microphone straight to the browser path. The caller's
    // auto-start effect would eventually do this, but only after a render
    // where nothing is listening, which on a live call is a gap the user
    // spends talking to a microphone that is not on.
    void speech.startListening()
  }, [scribe.fatal, scribeFailed, speech])

  const startListening = React.useCallback(async () => {
    if (useBrowser) {
      await speech.startListening()
      return
    }

    try {
      await scribe.connect()
    } catch {
      // One fallback, then stay on the browser path for this session.
      setScribeFailed(true)
      await speech.startListening()
    }
  }, [useBrowser, scribe, speech])

  const stopListening = React.useCallback(() => {
    if (useBrowser) {
      speech.stopListening()
      return
    }
    scribe.disconnect()
  }, [useBrowser, scribe, speech])

  return {
    // Recognition, from whichever backend is live.
    listening: useBrowser ? speech.listening : scribe.isListening,
    interim: useBrowser ? speech.interim : scribe.interim,
    misheard: useBrowser ? speech.misheard : false,
    // Scribe runs over a websocket rather than a browser API, so it is
    // available wherever getUserMedia is.
    isSupported: useBrowser ? speech.isSupported : true,
    permission: speech.permission,
    requestMic: speech.requestMic,
    startListening,
    stopListening,

    // Synthesis, always from useSpeech.
    speaking: speech.speaking,
    speak: speech.speak,
    speakStream: speech.speakStream,
    stopSpeaking: speech.stopSpeaking,

    // Which backend actually ran, for the status line.
    recognition: useBrowser ? ("browser" as const) : ("scribe" as const),
    recognitionError: useBrowser ? null : scribe.error,
  }
}
