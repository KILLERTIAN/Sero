"use client"

import * as React from "react"

/**
 * Speech in and out for the live call.
 *
 * Recognition is the browser's, since it is free and runs locally. Synthesis
 * goes through the backend's /voice/speak, so the agent speaks in the same
 * configured voice as a real call rather than the OS narrator. That also keeps
 * the Chatterbox swap a server side concern: this file asks the provider for
 * audio and does not care which one answered.
 *
 * Recognition is Chromium only in practice. isSupported gates the mic button so
 * Safari and Firefox fall back to typing rather than silently failing.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Recognition = any

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"

export type MicPermission = "unknown" | "granted" | "denied"

/**
 * Recognition language. Overridable because the browser locale is often en-US
 * on machines whose owner does not speak it, and accent mismatch is the single
 * largest source of garbled turns.
 */
const SPEECH_LANG =
  process.env.NEXT_PUBLIC_SPEECH_LANG ??
  (typeof navigator !== "undefined" ? navigator.language : "") ??
  "en-US"

/**
 * Below this, a final result is treated as noise and dropped.
 *
 * Recognition returns a confidence score and the engine emits results for
 * background speech, half-words and cross-talk regardless of how sure it is.
 * Sending those verbatim is what makes the agent look like it is hallucinating:
 * it is reasoning correctly over a sentence the user never said. Chrome reports
 * 0 for some valid results, so a missing score is not treated as a low one.
 */
// Deliberately low. This is a floor for "the engine heard noise", not a
// quality bar: Chrome scores short utterances low as a matter of course, and
// a dropped turn stalls the call while a misheard one only costs a re-ask.
const MIN_CONFIDENCE = 0.2

/**
 * The best of the alternatives the engine returned for one final result.
 *
 * Defaults to the engine's own top pick and only departs from it for numbers:
 * a price is the single most consequential thing said on these calls and the
 * one the recogniser most often garbles, so an alternative carrying digits
 * beats a top pick that spelled them out or lost them. Never invents text --
 * every candidate came from the engine.
 */
function pickBestAlternative(result: any): string {
  const top = result[0]?.transcript ?? ""
  if (/\d/.test(top)) return top

  for (let i = 1; i < (result.length ?? 1); i += 1) {
    const candidate = result[i]?.transcript
    if (typeof candidate === "string" && /\d/.test(candidate)) {
      return candidate
    }
  }

  return top
}

/**
 * Last resort when the provider is unreachable or autoplay is blocked. The OS
 * narrator is obviously not the agent's voice, but a robotic line beats a
 * silent one, and the transcript still carries the words.
 */
function narrate(text: string, onDone: () => void) {
  if (!window.speechSynthesis) {
    onDone()
    return
  }

  const utterance = new SpeechSynthesisUtterance(text)
  utterance.rate = 1.05
  utterance.onend = onDone
  utterance.onerror = onDone
  window.speechSynthesis.speak(utterance)
}

export function useSpeech(onTranscript: (text: string) => void) {
  const [listening, setListening] = React.useState(false)
  const [speaking, setSpeaking] = React.useState(false)
  const [interim, setInterim] = React.useState("")
  const [isSupported, setIsSupported] = React.useState(false)
  const [permission, setPermission] = React.useState<MicPermission>("unknown")
  // True when the last utterance was dropped for low confidence. Surfaced so a
  // discarded turn reads as "say that again" rather than as a dead mic.
  const [misheard, setMisheard] = React.useState(false)

  const recognitionRef = React.useRef<Recognition>(null)
  // Whether the user wants the mic on, as opposed to whether the engine happens
  // to be running. Chrome ends sessions on its own, so intent has to outlive
  // the engine or the mic dies partway through a call.
  const wantsMicRef = React.useRef(false)
  // Permission survives the session, so it is asked once rather than per turn.
  const grantedRef = React.useRef(false)
  const audioRef = React.useRef<HTMLAudioElement | null>(null)
  // Track what the agent is currently speaking for robust echo cancellation
  const spokenTextRef = React.useRef("")
  // Monotonic id per speak() call. Synthesis is async, so a line that finishes
  // rendering after a newer one started must be discarded rather than played.
  const speakSeqRef = React.useRef(0)
  // Sentences queued for the turn currently streaming in, spoken back to back
  // rather than each cancelling the last -- speak() is built for a complete,
  // final reply, and calling it once per sentence would cut every sentence
  // off the moment the next one's fetch resolved.
  const speakQueueRef = React.useRef<string[]>([])
  // Which turn the queue belongs to. A sentence for a new turn arriving while
  // the previous turn is still draining means the user barged in or the
  // conversation moved on, so the old queue is stale and gets dropped instead
  // of played after the fact.
  const queuedTurnRef = React.useRef<string | null>(null)
  const drainingRef = React.useRef(false)
  // Set from an effect below, so drainQueue can restart itself.
  const drainQueueRef = React.useRef<(() => Promise<void>) | null>(null)
  // Kept in a ref so the recognition handler, which is bound once, always sees
  // the current callback instead of the one from first render.
  const onTranscriptRef = React.useRef(onTranscript)
  onTranscriptRef.current = onTranscript
  // Same reason, for the same handler: reading the `speaking` state directly
  // inside onresult reads the value captured on first render, which is always
  // false. That silently disabled both the echo filter and barge in.
  const speakingRef = React.useRef(false)
  // Consecutive network failures from the recognition service. Reset the
  // moment anything is heard, so only a sustained outage stops the mic.
  const networkErrorsRef = React.useRef(0)

  React.useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition

    if (!SpeechRecognition) return
    setIsSupported(true)

    const recognition: Recognition = new SpeechRecognition()
    // Continuous, because a call is many utterances. With this false the engine
    // stops after the first phrase and the mic appears to die mid conversation.
    recognition.continuous = true
    recognition.interimResults = true
    // Follow the browser's own locale rather than forcing en-US. A speaker of
    // Indian or British English transcribed against a US model turns prices
    // into words -- "$3,200" came back as "followed by 200" -- and the agent
    // then negotiates against a sentence nobody said.
    recognition.lang = SPEECH_LANG
    // Ask for alternatives so a low confidence first guess can be checked
    // against the runners up before anything is sent.
    recognition.maxAlternatives = 3

    recognition.onresult = (event: any) => {
      let final = ""
      let pending = ""
      // Lowest confidence across the final pieces: one bad fragment is enough
      // to make the whole utterance untrustworthy.
      let confidence = 1

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i]
        if (result.isFinal) {
          // maxAlternatives was already being requested and then ignored.
          // Prefer an alternative that contains digits when the top pick does
          // not: on this call every number matters, and the engine routinely
          // ranks "thirty two hundred" above "3200" or mangles it into words
          // entirely. Only ever swaps between what the engine itself offered.
          final += pickBestAlternative(result)

          // Chrome reports 0 on some valid results, so only a real score counts.
          if (typeof result[0].confidence === "number" && result[0].confidence > 0) {
            confidence = Math.min(confidence, result[0].confidence)
          }
        } else {
          pending += result[0].transcript
        }
      }

      const heard = (pending || final).trim()
      if (!heard) return

      // Anything heard proves the service is working.
      networkErrorsRef.current = 0

      // Echo cancellation is good but not perfect, so a few words of the
      // agent's own speech can leak back in. Two signals separate leakage from
      // a real interruption: very short fragments, and wording that overlaps
      // what the agent is currently saying.
      const normalised = heard.toLowerCase().replace(/[.,?!]/g, "")
      const userWords = normalised.split(/\s+/).filter(Boolean)
      const agentWords = spokenTextRef.current.split(/\s+/).filter(Boolean)

      let overlap = 0
      for (const word of userWords) {
        if (agentWords.includes(word)) overlap += 1
      }

      // Echo is judged by overlap with what the agent is actually saying, not
      // by length. Treating anything under three words as echo silently ate
      // "yes", "no we don't", "four thousand" and every other short answer --
      // which on a negotiation call is most of them. A short utterance that
      // does not match the agent's words is the user, and dropping it made the
      // agent look deaf.
      //
      // A single word is still ambiguous, so it only counts as echo when it
      // actually appears in what is being spoken right now.
      const isEcho =
        speakingRef.current &&
        userWords.length > 0 &&
        overlap / userWords.length > 0.6

      if (isEcho) {
        setInterim("")
        return
      }

      setInterim(pending)

      // Barge in. Talking over Sero cuts it off the way it would on a real
      // call, rather than leaving both voices running. Done on the interim
      // result, not the final one, so the agent goes quiet as soon as the user
      // starts speaking instead of after they finish the sentence.
      if (speakingRef.current) {
        // Invalidate synthesis still in flight, or a line that finishes
        // rendering after the interruption starts playing over the user.
        // Clearing the queue too: without it, whatever sentences from this
        // turn hadn't played yet would start playing right after, talking
        // over the user a second time.
        speakSeqRef.current += 1
        speakQueueRef.current = []
        queuedTurnRef.current = null
        audioRef.current?.pause()
        window.speechSynthesis?.cancel()
        speakingRef.current = false
        setSpeaking(false)
      }


      if (final.trim()) {
        setInterim("")

        // Only very low confidence is dropped now. The old bar rejected a
        // great deal of correctly transcribed speech: Chrome scores short
        // utterances low as a matter of course, so "yes", "no", and every
        // number came back under the threshold and were thrown away. The user
        // heard themselves answer and watched nothing happen.
        //
        // A wrong transcription is recoverable -- the agent asks again, and
        // the confirm-negations rule in the prompt is the real backstop. A
        // dropped one is not: the call simply stalls.
        if (confidence > 0 && confidence < MIN_CONFIDENCE) {
          setMisheard(true)
          return
        }

        setMisheard(false)
        onTranscriptRef.current(final.trim())
      }
    }

    recognition.onstart = () => {
      // A session that opened is a working service, whatever happened before.
      networkErrorsRef.current = 0
      setListening(true)
    }

    // Chrome ends the session on its own after a stretch of silence. While the
    // user still wants the mic on, restart it so the call is not cut short.
    recognition.onend = () => {
      setInterim("")

      if (!wantsMicRef.current) {
        setListening(false)
        return
      }

      // Restart on the next tick: calling start() from inside onend can throw
      // InvalidStateError because the previous session is still unwinding.
      //
      // Backs off after network failures so a service outage is not hammered
      // several times a second, while an ordinary silence timeout still
      // restarts immediately and the mic feels continuous.
      const delay = networkErrorsRef.current > 0
        ? Math.min(2000, 250 * 2 ** networkErrorsRef.current)
        : 120

      window.setTimeout(() => {
        if (!wantsMicRef.current) return
        try {
          recognition.start()
        } catch {
          // Already running is fine and means the mic is live. Anything else
          // and onend will come round again.
        }
      }, delay)
    }

    recognition.onerror = (event: any) => {
      setInterim("")

      // A network error is not fatal and must not be treated as one. Chrome's
      // Web Speech API is a cloud service, so a dropped request mid-call is
      // routine -- and killing the mic on the first one meant a single blip
      // ended recognition for the rest of the session, with the UI still
      // showing the call as live. That is the "it stopped hearing me" case.
      //
      // Retried with backoff instead, and only given up on after several
      // consecutive failures, which is the case the API really is unavailable
      // (Brave, an unconfigured Chromium, no network at all).
      if (event?.error === "network") {
        networkErrorsRef.current += 1

        if (networkErrorsRef.current < 4) {
          // onend fires next and restarts it. Nothing to do but let it.
          return
        }

        wantsMicRef.current = false
        setPermission("denied")
        setListening(false)
        return
      }

      // A denied mic never recovers, so stop asking.
      if (
        event?.error === "not-allowed" ||
        event?.error === "service-not-allowed"
      ) {
        wantsMicRef.current = false
        grantedRef.current = false
        setPermission("denied")
        setListening(false)
        return
      }

      // "no-speech" and "aborted" are routine. Anything else is worth seeing,
      // since a silently retrying mic is indistinguishable from a broken one.
      if (event?.error && event.error !== "no-speech" && event.error !== "aborted") {
        console.warn("speech recognition error:", event.error)
      } else {
        console.log("[useSpeech] routine error:", event?.error);
      }
    }

    recognitionRef.current = recognition

    return () => {
      wantsMicRef.current = false
      recognition.abort()
    }
  }, [])

  /**
   * Ask for the mic up front rather than letting recognition trigger the prompt.
   * getUserMedia gives a real permission result to act on, so a denial can be
   * shown in the UI instead of failing as silence.
   */
  const requestMic = React.useCallback(async () => {
    // Safari unlock: Create and play a silent Audio element during a user interaction
    // to bypass autoplay restrictions on later async voice playbacks.
    if (!audioRef.current) {
      const audio = new Audio()
      audio.src = "data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU2LjM2LjEwMAAAAAAAAAAAAAAA//OEAAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAAEAAABIAD+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+AAAAAExhdmM1Ni40MS4xMDAAAAAAAAAAAAAAAAACQAAAAAAAAAAAAAAAAAAAAAAA"
      audio.play().then(() => audio.pause()).catch(() => {})
      audioRef.current = audio
    }

    // Granted once is granted for the session. Reopening a stream on every turn
    // churns the device and can leave recognition with nothing to read.
    if (grantedRef.current) return true

    if (!(navigator as any).mediaDevices?.getUserMedia) {
      console.warn("[useSpeech] getUserMedia is not supported");
      setPermission("denied")
      return false
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          // The agent plays out of the speakers, so without cancellation the
          // mic transcribes the agent and it talks to itself.
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      // Recognition opens its own stream; this one was only for the prompt.
      stream.getTracks().forEach((track) => track.stop())
      grantedRef.current = true
      setPermission("granted")
      return true
    } catch {
      setPermission("denied")
      return false
    }
  }, [])

  const startListening = React.useCallback(async () => {
    if (!(await requestMic())) return

    wantsMicRef.current = true
    try {
      console.log("[useSpeech] calling recognition.start()");
      recognitionRef.current?.start()
      setListening(true)
    } catch (e) {
      console.log("[useSpeech] recognition already running or start failed", e);
      // Already running. The engine is live, so reflect that in the UI.
      setListening(true)
    }
  }, [requestMic])

  const stopListening = React.useCallback(() => {
    // Cleared first so the onend restart does not fight the stop.
    wantsMicRef.current = false
    recognitionRef.current?.stop()
    setListening(false)
    setInterim("")
  }, [])

  const speak = React.useCallback((text: string) => {
    // Cancel whatever is playing first: two overlapping agent turns sound like
    // two people, and the narrator fallback is a separate channel that does not
    // stop on its own. Bumping the sequence also invalidates any synthesis
    // still in flight.
    const request = ++speakSeqRef.current
    if (audioRef.current && speakingRef.current) {
      audioRef.current.pause()
    }
    window.speechSynthesis?.cancel()

    speakingRef.current = true
    setSpeaking(true)
    spokenTextRef.current = text.toLowerCase().replace(/[.,?!]/g, '')

    void (async function play() {
      try {
        const response = await fetch(`${API_URL}/voice/speak`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
          signal: AbortSignal.timeout(20000),
        })

        if (!response.ok) throw new Error(`speak failed: ${response.status}`)

        const url = URL.createObjectURL(await response.blob())

        // A newer line started while this one was rendering. Drop it rather
        // than playing a turn the conversation has already moved past.
        if (request !== speakSeqRef.current) {
          URL.revokeObjectURL(url)
          return
        }

        // Reuse the unlocked Audio element from requestMic, or create one as fallback
        const audio = audioRef.current || new Audio()
        audioRef.current = audio
        audio.src = url

        const release = () => {
          URL.revokeObjectURL(url)
          // Do not nullify audioRef.current, we need to reuse it for Safari
          speakingRef.current = false
          setSpeaking(false)
        }

        audio.onended = release
        audio.onerror = release
        await audio.play()
      } catch {
        // Provider down, or autoplay refused before the user has interacted.
        // The narrator is worse but better than a silent agent.
        if (request !== speakSeqRef.current) return
        // Do not nullify audioRef.current so we can reuse it
        narrate(text, () => {
          speakingRef.current = false
          setSpeaking(false)
        })
      }
    })()
  }, [])

  const stopSpeaking = React.useCallback(() => {
    // Invalidate any synthesis still in flight so it cannot start playing.
    speakSeqRef.current += 1
    speakQueueRef.current = []
    queuedTurnRef.current = null

    if (audioRef.current) {
      audioRef.current.pause()
    }
    window.speechSynthesis?.cancel()
    speakingRef.current = false
    setSpeaking(false)
  }, [])

  const speakOne = React.useCallback((text: string): Promise<void> => {
    // Reads the current generation rather than claiming a new one. Bumping it
    // here made every queued sentence invalidate the drain loop that was
    // playing it, so the second sentence of any turn killed the rest of the
    // queue. Only a real interruption -- barge-in or stopSpeaking -- gets to
    // move the generation forward.
    const request = speakSeqRef.current
    speakingRef.current = true
    setSpeaking(true)
    spokenTextRef.current = text.toLowerCase().replace(/[.,?!]/g, "")

    return new Promise((resolve) => {
      void (async () => {
        try {
          const response = await fetch(`${API_URL}/voice/speak`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text }),
            signal: AbortSignal.timeout(20000),
          })

          if (!response.ok) throw new Error(`speak failed: ${response.status}`)

          const url = URL.createObjectURL(await response.blob())

          if (request !== speakSeqRef.current) {
            URL.revokeObjectURL(url)
            resolve()
            return
          }

          const audio = audioRef.current || new Audio()
          audioRef.current = audio
          audio.src = url

          // Backstop for a clip that neither ends nor errors -- a decode that
          // stalls, or a tab throttled hard enough that no media event fires.
          // Without it a single stuck sentence blocks the drain loop for the
          // rest of the call. Generous, so it never cuts a real one short.
          let guard = 0

          const release = () => {
            window.clearTimeout(guard)
            audio.onended = null
            audio.onerror = null
            audio.onpause = null
            URL.revokeObjectURL(url)
            resolve()
          }

          guard = window.setTimeout(release, 30000)

          audio.onended = release
          audio.onerror = release
          audio.onpause = () => {
            // A pause that is not an interruption and not the end of the clip
            // is the OS backgrounding us or a device change. Releasing there
            // would cut the sentence short, but never releasing hangs this
            // promise and with it the whole drain loop, which is how the voice
            // used to disappear for the rest of a call. Resume if we can;
            // release if we cannot.
            if (request !== speakSeqRef.current || audio.ended) {
              release()
              return
            }

            void audio.play().catch(release)
          }

          await audio.play()
        } catch {
          if (request !== speakSeqRef.current) {
            resolve()
            return
          }
          narrate(text, resolve)
        }
      })()
    })
  }, [])

  const drainQueue = React.useCallback(async () => {
    if (drainingRef.current) return
    drainingRef.current = true

    // The generation this drain belongs to. A barge-in bumps speakSeqRef, and
    // without capturing it here the loop kept running against the new value:
    // every remaining speakOne saw request !== speakSeqRef.current, resolved
    // immediately without playing, and the queue drained in silence. Text kept
    // arriving, so the call looked healthy while the voice was simply gone --
    // and it stayed gone, because the loop never exited to be restarted.
    const generation = speakSeqRef.current

    try {
      while (speakQueueRef.current.length > 0) {
        // Stop rather than spin. Anything queued belongs to a turn that has
        // been interrupted, and speaking it now would talk over the user.
        if (speakSeqRef.current !== generation) break

        const next = speakQueueRef.current.shift()!
        await speakOne(next)
      }
    } finally {
      drainingRef.current = false
      speakingRef.current = false
      setSpeaking(false)

      // A sentence that arrived while this drain was finishing would otherwise
      // sit in the queue forever: speakStream only starts a drain when one is
      // not already running, and at that moment one was. Re-check on the way
      // out so the queue can never be left with work and nobody draining it.
      if (speakQueueRef.current.length > 0) {
        void drainQueueRef.current?.()
      }
    }
  }, [speakOne])

  // drainQueue restarts itself on the way out, and a useCallback cannot
  // reference itself at the point it is defined. Assigned in an effect rather
  // than during render, which is a ref write React warns about.
  React.useEffect(() => {
    drainQueueRef.current = drainQueue
  }, [drainQueue])

  /**
   * Queue one sentence of a turn that is still streaming in. First sentence
   * of a new turn starts speaking immediately; later ones queue behind it, so
   * the agent is audibly talking well before the full reply has generated.
   */
  const speakStream = React.useCallback(
    (text: string, turnId: string) => {
      if (queuedTurnRef.current !== turnId) {
        // A different turn than whatever was queued: barge-in or a fresh
        // reply cycle. Drop the old queue rather than let it play after the
        // fact, once whatever interrupted it is already done talking.
        speakQueueRef.current = []
        queuedTurnRef.current = turnId
      }

      speakQueueRef.current.push(text)
      void drainQueue()
    },
    [drainQueue]
  )

  return {
    listening,
    speaking,
    interim,
    misheard,
    isSupported,
    permission,
    requestMic,
    startListening,
    stopListening,
    speak,
    speakStream,
    stopSpeaking,
  }
}
