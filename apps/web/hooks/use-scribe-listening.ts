"use client"

import * as React from "react"
import { CommitStrategy, useScribe } from "@elevenlabs/react"

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"

/**
 * Recognition language, pinned rather than detected.
 *
 * Overridable so a deployment in another market can change it in one place,
 * but never left empty: auto-detection is what produces a turn of Hindi or
 * Spanish in the middle of an English call.
 */
const SPEECH_LANGUAGE = process.env.NEXT_PUBLIC_SPEECH_LANG ?? "eng"

/**
 * How long after a committed segment to wait before treating the utterance as
 * finished and sending it.
 *
 * Stacks on top of VAD's own 2.2s silence threshold, so the real wait is
 * longer than this number suggests. Short enough that a finished answer does
 * not feel like it is being ignored, long enough that "we don't cover that
 * route" does not arrive as two turns.
 */
const UTTERANCE_GAP_MS = 900

/**
 * Noise rejection, overridable per environment.
 *
 * The right values depend on the room, and the failure modes point opposite
 * ways: too permissive and the television becomes a turn, too strict and a
 * quiet "no" is never heard. Exposed as env vars so a noisy demo floor can be
 * tuned without a code change.
 */
const numberFromEnv = (raw: string | undefined, fallback: number) => {
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : fallback
}

/** 0-1. Higher rejects more. Raise in a noisy room, lower for a quiet talker. */
const VAD_THRESHOLD = numberFromEnv(
  process.env.NEXT_PUBLIC_VAD_THRESHOLD,
  0.65
)

/** Sounds shorter than this are never speech. The main background-noise knob. */
const MIN_SPEECH_MS = numberFromEnv(
  process.env.NEXT_PUBLIC_MIN_SPEECH_MS,
  250
)

/**
 * Hard ceiling on how long a segment can sit in the buffer.
 *
 * The gap timer restarts on every new commit, which is correct for a pause
 * mid-sentence and catastrophic when someone keeps talking: a caller who
 * repeats themselves because they got no answer resets the timer each time and
 * nothing is ever sent. Observed on a live call as four repetitions of "hello,
 * sir, how can I help you" arriving as a single turn after the caller gave up.
 *
 * This fires from the first buffered segment and is never extended, so the
 * agent always answers within it no matter how much is still being said.
 */
const MAX_BUFFER_MS = 2000

/**
 * A committed segment that clearly ends an utterance goes out immediately
 * rather than waiting on the gap timer. Someone who has just asked a question
 * is waiting for an answer, and making them wait another second reads as the
 * agent not listening.
 */
function endsUtterance(text: string): boolean {
  return /[.!?]$/.test(text.trim())
}

/**
 * Microphone input through ElevenLabs Scribe.
 *
 * Replaces the browser's SpeechRecognition, which is a cloud service behind a
 * local-looking API: it is unavailable in several browsers, dies on a single
 * network blip, scores short utterances so low they get discarded, and has no
 * way to be told what words to expect. Every one of those cost real turns on
 * live calls.
 *
 * Scribe fixes the last one in particular. keyterms let us name the words this
 * call is going to contain -- the cities, the vendor, "binding estimate",
 * "long carry" -- which is the difference between hearing "$3,200" and hearing
 * "followed by 200". That is a quote-changing error, and no amount of
 * post-processing recovers it.
 *
 * VAD commits on silence, so a finished sentence lands without the caller
 * having to pause awkwardly or press anything.
 */
export function useScribeListening({
  onTranscript,
  keyterms = [],
  onSpeechStart,
  enabled = true,
}: {
  /** Fires once per committed utterance. */
  onTranscript: (text: string) => void
  /** Words this call is likely to contain. Up to 100. */
  keyterms?: string[]
  /** Fires as soon as the user starts speaking, for barge-in. */
  onSpeechStart?: () => void
  enabled?: boolean
}) {
  const [interim, setInterim] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)

  // Read fresh inside callbacks that Scribe binds once, so a re-render does
  // not leave them pointing at the first render's closures.
  const onTranscriptRef = React.useRef(onTranscript)
  const onSpeechStartRef = React.useRef(onSpeechStart)
  React.useEffect(() => {
    onTranscriptRef.current = onTranscript
    onSpeechStartRef.current = onSpeechStart
  }, [onTranscript, onSpeechStart])

  // Whether the user is mid-utterance, so barge-in fires once per turn rather
  // than on every partial frame.
  const speakingRef = React.useRef(false)
  // Guards against opening a second socket while one is being negotiated.
  const connectingRef = React.useRef(false)

  // Committed segments waiting to be sent as one turn, and the timer that
  // sends them once the speaker has genuinely stopped.
  const pendingRef = React.useRef("")
  const flushTimerRef = React.useRef<number | undefined>(undefined)
  // Separate from the gap timer because it must NOT be reset by new speech.
  const maxTimerRef = React.useRef<number | undefined>(undefined)

  const flushPending = React.useCallback(() => {
    const text = repairKnownMishearings(pendingRef.current.trim())
    pendingRef.current = ""

    window.clearTimeout(flushTimerRef.current)
    window.clearTimeout(maxTimerRef.current)
    flushTimerRef.current = undefined
    maxTimerRef.current = undefined

    if (text) onTranscriptRef.current(text)
  }, [])
  // Set when the service rejected us rather than the network dropping. The
  // caller stops retrying on this and falls back, because retrying a request
  // the server called invalid produces the same rejection forever.
  const [fatal, setFatal] = React.useState(false)

  const scribe = useScribe({
    modelId: "scribe_v2_realtime",

    // Pinned to English rather than left to auto-detect. Detection runs per
    // segment, so an accent, a place name, or a moment of noise can flip the
    // model mid-call and the next turn comes back transliterated into another
    // language -- which the agent then reasons over as though it were said.
    // This call is in English; saying so removes a whole class of failure.
    languageCode: SPEECH_LANGUAGE,
    // Auto-commit on silence. The alternative is committing manually, which
    // on a phone call means guessing when someone has finished talking.
    commitStrategy: CommitStrategy.VAD,

    // Wait longer before deciding a sentence is finished. The default 1.5s
    // cuts people off mid-thought: a negotiation is full of pauses -- someone
    // reading a number off a screen, or working out whether they can go lower
    // -- and committing during one sends half a sentence to the agent, which
    // then answers a question nobody finished asking.
    //
    // The cost of waiting is a beat of extra latency. The cost of not waiting
    // is the agent responding to a fragment, which takes several turns to
    // recover from. Patience is the cheaper failure.
    vadSilenceThresholdSecs: 2.2,

    // How confident the detector must be that a sound is speech. The default
    // 0.4 is tuned for catching quiet talkers; on a call with a television,
    // an air conditioner or an open office behind you it opens a segment on
    // the room and commits whatever the recogniser makes of it.
    vadThreshold: VAD_THRESHOLD,

    // A sound has to last this long to count as speech at all. This is the
    // single most effective control for background noise: a door, a keyboard,
    // a cough and a chair scrape are all short, and none of them survive a
    // 250ms floor, while the shortest real word on this call ("no", "yes")
    // comfortably clears it.
    minSpeechDurationMs: MIN_SPEECH_MS,

    // Ignore gaps shorter than this rather than treating them as the end of a
    // segment. Raised from the 100ms default because natural speech is full
    // of stops that brief -- between words, before a number -- and treating
    // each one as a boundary is what chops a sentence into fragments.
    minSilenceDurationMs: 350,
    // Sanitised again here even though keytermsForCall already does it: this
    // is a public prop and an over-length term fails the whole connection.
    keyterms: sanitiseKeyterms(keyterms),
    // Drops filler and false starts. On a negotiation what matters is the
    // content of the answer, not that they said "um" first.
    noVerbatim: true,

    onPartialTranscript: (data: { text?: string }) => {
      const text = data?.text?.trim()
      if (!text) return

      setInterim(text)

      // Still talking, so whatever is buffered is not a finished thought yet.
      // Cancelling here is what makes a mid-sentence pause safe: the timer
      // restarts when the next segment commits.
      //
      // Only the gap timer. The ceiling deliberately survives continued
      // speech -- that is the whole point of it.
      window.clearTimeout(flushTimerRef.current)

      // Barge-in on the first partial, not on the commit: the agent should go
      // quiet the moment the user starts talking, not after they finish the
      // sentence.
      if (!speakingRef.current) {
        speakingRef.current = true
        onSpeechStartRef.current?.()
      }
    },

    onCommittedTranscript: (data: { text?: string }) => {
      const text = data?.text?.trim()
      speakingRef.current = false
      setInterim("")
      if (!text) return

      // A committed segment can still be a fragment: a cough, a "mm", the tail
      // of a word caught as the segment closed. Sending those makes the agent
      // answer something nobody said, and it is not recoverable afterwards --
      // the turn is in the transcript and the agent reasons over it forever.
      //
      // Short answers are real, though: "yes", "no", "nope" are the most
      // common replies on this call. So the bar is not length, it is whether
      // the words carry meaning. A single recognised word passes only when it
      // is one people actually say on its own.
      if (!isMeaningfulUtterance(text)) return

      // Held rather than sent. A commit means VAD heard a pause, not that the
      // speaker finished a thought -- people pause mid-sentence constantly,
      // and firing a turn on each commit chopped one spoken sentence into
      // three separate turns with the agent replying to each fragment.
      pendingRef.current = pendingRef.current
        ? `${pendingRef.current} ${text}`
        : text

      // A segment ending in terminal punctuation is a finished sentence. Send
      // it now: the speaker is waiting on an answer, and holding a completed
      // question for another second is what makes the agent feel deaf.
      if (endsUtterance(text)) {
        flushPending()
        return
      }

      window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = window.setTimeout(flushPending, UTTERANCE_GAP_MS)

      // Ceiling from the first buffered segment, never extended. Without it a
      // speaker who keeps going resets the gap timer forever and the agent
      // never gets a turn at all.
      if (maxTimerRef.current === undefined) {
        maxTimerRef.current = window.setTimeout(flushPending, MAX_BUFFER_MS)
      }
    },

    onError: (cause: unknown) => {
      const detail =
        cause instanceof Error
          ? cause.message
          : typeof cause === "string"
            ? cause
            : "transcription failed"

      setError(detail)

      // invalid_request means the service refused what we sent -- a keyterm
      // over the length limit, a malformed option. Retrying sends the same
      // thing again and gets the same answer, so this is terminal: the caller
      // falls back to browser recognition instead of looping.
      if (/invalid_request|1008/.test(detail)) setFatal(true)
    },

    onDisconnect: () => {
      speakingRef.current = false
      setInterim("")
    },
  })

  const connect = React.useCallback(async () => {
    // A connection already in flight, or one that failed and is being retried
    // by the caller's effect, must not open a second socket. Without this the
    // SDK logs "Already connected" on every retry and the loop never settles.
    if (connectingRef.current) return
    connectingRef.current = true

    setError(null)

    try {
      // The key never reaches the browser: this is a single-use token, good
      // for 15 minutes and for realtime transcription only.
      const response = await fetch(`${API_URL}/voice/scribe-token`)
      if (!response.ok) throw new Error(`token request failed: ${response.status}`)
      const { token } = await response.json()

      await scribe.connect({
        token,
        microphone: {
          // The agent plays through the speakers, so without cancellation the
          // mic transcribes the agent and it answers itself.
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,

          // Mono. A second channel is only ever more room for the room, and
          // the model works from one channel regardless. sampleRate is
          // deliberately not set here: the SDK's own microphone options do
          // not accept it, and it configures the capture rate itself.
          channelCount: 1,
        },
      })
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "could not start the microphone"
      )
      throw cause
    } finally {
      connectingRef.current = false
    }
  }, [scribe])

  const disconnect = React.useCallback(() => {
    // Send whatever was buffered before tearing down. Dropping it would lose a
    // sentence the user finished saying just as they hung up.
    flushPending()
    speakingRef.current = false
    setInterim("")
    scribe.disconnect()
  }, [scribe, flushPending])

  // Same on unmount, and so a pending timer cannot fire into a dead component.
  React.useEffect(
    () => () => {
      window.clearTimeout(flushTimerRef.current)
      window.clearTimeout(maxTimerRef.current)
    },
    []
  )

  React.useEffect(() => {
    if (!enabled) disconnect()
  }, [enabled, disconnect])

  return {
    connect,
    disconnect,
    // Mute rather than disconnect for the call's mute button: disconnecting
    // tears down the session and the next unmute pays a fresh token fetch and
    // handshake, which on a live call is a gap the mover hears.
    mute: scribe.mute,
    unmute: scribe.unmute,
    isMuted: scribe.isMuted,
    interim,
    // The hook surfaces its own error too; ours covers the token fetch, which
    // happens before the connection exists.
    error: error ?? scribe.error,
    /** The service rejected us. Retrying will not help; fall back. */
    fatal,
    status: scribe.status,
    // "transcribing" is also a live microphone -- it means audio is arriving
    // right now. Treating only "connected" as listening made the indicator
    // flick off every time the user actually spoke.
    isListening:
      scribe.status === "connected" || scribe.status === "transcribing",
  }
}

/**
 * Words this call is likely to contain, for keyterm prompting.
 *
 * Place names and company names are what the recogniser mangles worst, and
 * they are exactly what we know in advance. Deduped and capped, since the API
 * takes at most 100.
 */
export function keytermsForCall({
  origin,
  destination,
  vendorName,
}: {
  origin?: string
  destination?: string
  vendorName?: string
}): string[] {
  // The agent's own name, first. It is said on every call, it is not a common
  // English word, and without it the recogniser reliably hears "sir" -- which
  // is both a real word and a plausible thing to say on a phone call, so
  // nothing downstream would flag it.
  //
  // Only the correct spelling goes in: a keyterm biases the model *towards*
  // what it lists, so adding "Zero" would make the wrong transcription more
  // likely rather than less. Near-misses are repaired after the fact instead,
  // in repairKnownMishearings.
  const terms = new Set<string>(["Sero"])

  // Split "Brooklyn, New York" into its parts too: the recogniser is more
  // likely to be asked to hear "Brooklyn" alone than the full string, and the
  // full string is often over the length limit anyway ("San Francisco,
  // California" is 25 characters).
  for (const place of [origin, destination]) {
    if (!place) continue
    terms.add(place)
    for (const part of place.split(",")) {
      const trimmed = part.trim()
      if (trimmed) terms.add(trimmed)
    }
  }

  if (vendorName) terms.add(vendorName)

  // The vocabulary of this vertical. These are the terms a general model has
  // no reason to prefer, and getting them wrong changes what the quote means.
  for (const term of [
    "binding estimate",
    "non-binding estimate",
    "long carry",
    "fuel surcharge",
    "travel time",
    "flight charge",
    "stair carry",
    "shuttle fee",
    "packing materials",
    // "full value protection" is the real industry term but it is 21
    // characters, one over the API limit. The distinctive half carries the
    // recognition anyway.
    "full value",
    "released value",
    "linehaul",
    "origin",
    "destination",
    "walkup",
    "elevator",
    "crew size",
    "deposit",
    "per hour",
    "flat rate",
  ]) {
    terms.add(term)
  }

  return sanitiseKeyterms([...terms])
}

/**
 * Single words that are a complete answer on this call.
 *
 * Everything else needs two words to be worth sending. These are the ones
 * people genuinely say alone, and dropping them would be worse than letting a
 * stray syllable through -- "no" is the most consequential word a mover says.
 */
const STANDALONE_WORDS = new Set([
  "yes",
  "yeah",
  "yep",
  "yup",
  "no",
  "nope",
  "nah",
  "correct",
  "right",
  "wrong",
  "sure",
  "okay",
  "ok",
  "maybe",
  "possibly",
  "absolutely",
  "definitely",
  "never",
  "always",
  "hello",
  "goodbye",
  "bye",
  "sorry",
  "what",
  "why",
  "when",
  "who",
  "agreed",
  "done",
  "deal",
])

/**
 * Fix transcriptions that are wrong in a way nothing downstream can catch.
 *
 * Kept deliberately tiny. Every rule here rewrites what the user actually
 * said, so it only earns a place when the mistake is both frequent and
 * invisible -- a wrong word that is still a real word, reads naturally in
 * context, and therefore reaches the agent as though it were correct.
 *
 * "Sero" heard as "sir" is the case that matters: it is the agent's name, it
 * comes up constantly, and "sir" is a perfectly ordinary thing to say on a
 * phone call, so the agent has no way to notice it was addressed by name.
 */
export function repairKnownMishearings(text: string): string {
  // Only where "sir" is being used as a name -- addressed directly, or
  // possessive. Left alone in "yes sir" and "thank you, sir", which are real
  // and common usages that must not be rewritten.
  return text
    .replace(/\b(hello|hi|hey)[,\s]+sir\b/gi, "$1 Sero")
    .replace(/\bsir(?=,?\s+(here|speaking)\b)/gi, "Sero")
    .replace(/\btalking to sir\b/gi, "talking to Sero")
    .replace(/\bsir'?s\s+(quote|offer|number|price)\b/gi, "Sero's $1")
}

/**
 * What background noise looks like once it has been transcribed.
 *
 * These arrive as ordinary words, so nothing about their shape marks them as
 * noise -- a cough comes back as "hm", a laugh as "ha ha", music as repeated
 * syllables. Listed rather than detected, because the alternative is a
 * heuristic that would also eat real short answers.
 *
 * "no" and "yes" are deliberately absent even though they are short: they are
 * the two most consequential words a mover says.
 */
const NOISE_WORDS = new Set([
  "uh",
  "um",
  "umm",
  "uhh",
  "er",
  "erm",
  "ah",
  "ahh",
  "oh",
  "hm",
  "hmm",
  "mm",
  "mmm",
  "mhm",
  "huh",
  "ha",
  "haha",
  "heh",
  "eh",
  "la",
  "na",
  "yeah yeah",
  "you",
  "the",
  "and",
  "a",
  "i",
  "it",
  "so",
  // "thanks for watching" and similar are what Whisper-family models emit
  // over music or silence, having been trained on video captions. They are
  // not things anyone says on a moving quote call.
  "thanks for watching",
  "please subscribe",
  "music",
  "applause",
  "laughter",
  "silence",
  "inaudible",
  "background noise",
])

/**
 * Whether a committed segment is worth sending to the agent.
 *
 * Filters noise that survived commit -- a cough, a filler sound, half a word
 * -- without filtering the short answers this call is made of.
 */
export function isMeaningfulUtterance(text: string): boolean {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\w\s'-]/g, " ")
    .trim()

  if (!cleaned) return false

  const words = cleaned.split(/\s+/).filter(Boolean)
  if (words.length === 0) return false

  // Anything with a digit is a price, a date or a count. Always meaningful.
  if (/\d/.test(cleaned)) return true

  // What a room transcribes as: a laugh, a cough, a hum, music picked up as
  // repeated syllables. These reach here as real "words" and read as speech,
  // so length alone does not catch them.
  if (NOISE_WORDS.has(cleaned)) return false

  if (words.length >= 2) {
    // Two or more words, but all of them filler, is still noise -- "uh huh",
    // "mm hmm", "la la la". A genuine short answer has at least one word that
    // carries meaning.
    if (words.every((word) => NOISE_WORDS.has(word))) return false
    return true
  }

  const only = words[0]!

  // A recognised standalone answer.
  if (STANDALONE_WORDS.has(only)) return true

  // A single long word is usually a real word ("Brooklyn", "insurance").
  // A single short one is usually noise ("uh", "mm", "a").
  return only.length >= 4
}

/** Longest keyterm the API accepts. Over this and it rejects the whole
 * connection with invalid_request, so this is enforced rather than trusted. */
const MAX_KEYTERM_LENGTH = 20
const MAX_KEYTERMS = 100

/**
 * Drop anything the API would reject.
 *
 * Enforced at the boundary rather than left to callers. A single over-length
 * term fails the entire websocket handshake with invalid_request, which reads
 * as "the microphone is broken" rather than "one string was too long" -- and
 * job data is user-supplied, so "San Francisco, California" arriving as an
 * origin must not be able to take recognition down.
 */
export function sanitiseKeyterms(terms: string[]): string[] {
  const seen = new Set<string>()

  for (const term of terms) {
    const trimmed = term?.trim()
    if (!trimmed || trimmed.length > MAX_KEYTERM_LENGTH) continue
    seen.add(trimmed)
    if (seen.size >= MAX_KEYTERMS) break
  }

  return [...seen]
}
