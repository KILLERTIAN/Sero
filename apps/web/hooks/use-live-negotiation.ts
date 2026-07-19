"use client"

import * as React from "react"

import type { NegotiationState } from "@/lib/types"

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"

export type LiveTurn = {
  id: string
  role: "agent" | "you"
  text: string
  state?: NegotiationState
}

export type StateChange = {
  from: NegotiationState
  to: NegotiationState
  reason: string
}

/** Mirrors ExtractedQuote in apps/api/app/negotiation/extractor.py. */
export type LiveQuote = {
  base_price: number | null
  final_price: number | null
  line_items: {
    label: string
    amount: number | null
    disclosed_upfront: boolean
  }[]
  binding: boolean | null
  crew_size: number | null
  insurance: string
  cancellation_terms: string
  eta_window: string
  red_flags: string[]
  confidence: number
}

export type LiveStatus = "idle" | "connecting" | "live" | "closed" | "error"

/** The move this session is negotiating, as sent in the "ready" frame. */
export type LiveJob = {
  origin: string
  destination: string
  move_date: string
  home_size: string
  budget_target: number | null
}

/**
 * Splits off complete sentences from a running buffer as text streams in.
 *
 * Returns the sentences newly completed by this chunk and whatever is left
 * over (a partial sentence, held back until the next call closes it out).
 * Kept outside the hook since it is pure text handling with no state of its
 * own beyond what the caller threads through.
 */
function takeSentences(buffer: string): { sentences: string[]; rest: string } {
  // The trailing separator is deliberately NOT required. Requiring whitespace
  // after the punctuation meant a finished sentence sat in the buffer unspoken
  // until the *next* token arrived to supply that space, which on the last
  // sentence of a turn never came at all -- it waited for the final
  // agent_turn frame instead. That is a whole token round trip of silence per
  // sentence, on the one path where latency is audible.
  // Scanned rather than matched with a global regex. The obvious pattern
  // (`[^.!?]+` up to a terminator) cannot express "skip this period" -- its
  // leading run stops dead at the decimal point it is meant to ignore, so the
  // matches desync from the buffer and rest ends up repeating text already
  // emitted. Walking the string keeps one cursor and cannot drift.
  const sentences: string[] = []
  let start = 0

  for (let i = 0; i < buffer.length; i += 1) {
    const char = buffer[i]!
    if (char !== "." && char !== "!" && char !== "?") continue

    // A period between two digits is a decimal point, not a sentence end.
    // Splitting there speaks "three point" and then "five" as two separate
    // utterances with the queue's gap between them.
    if (
      char === "." &&
      /\d/.test(buffer[i - 1] ?? "") &&
      /\d/.test(buffer[i + 1] ?? "")
    ) {
      continue
    }

    // Take any run of terminators ("...", "?!") plus a closing bracket or
    // quote, so they travel with the sentence rather than opening the next.
    let end = i + 1
    while (end < buffer.length && /[.!?]/.test(buffer[end]!)) end += 1
    if (end < buffer.length && /[)"']/.test(buffer[end]!)) end += 1

    const sentence = buffer.slice(start, end).trim()
    if (sentence) sentences.push(sentence)
    start = end
    i = end - 1
  }

  return { sentences, rest: buffer.slice(start) }
}

/**
 * Owns the negotiation WebSocket.
 *
 * The socket carries text only. Speech recognition and synthesis run in the
 * browser, which keeps the loop free of voice credits while tactics are being
 * tuned — the same server state machine drives the real voice path later.
 *
 * Replies stream in rather than arriving whole: onSentence fires as soon as a
 * complete sentence has landed, so the caller can start speaking it while the
 * rest of the reply is still being generated, instead of waiting on the full
 * turn before anything is heard.
 */
export function useLiveNegotiation(onSentence?: (text: string, turnId: string) => void) {
  const [status, setStatus] = React.useState<LiveStatus>("idle")
  const [turns, setTurns] = React.useState<LiveTurn[]>([])
  const [state, setState] = React.useState<NegotiationState>("greet")
  const [changes, setChanges] = React.useState<StateChange[]>([])
  const [quote, setQuote] = React.useState<LiveQuote | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [thinking, setThinking] = React.useState(false)
  const [job, setJob] = React.useState<LiveJob | null>(null)

  const socketRef = React.useRef<WebSocket | null>(null)
  // Ref rather than a dependency: the socket is built once per connect() call,
  // and closing over a stale onSentence from that render would miss whatever
  // the caller passes on a later one.
  const onSentenceRef = React.useRef(onSentence)
  onSentenceRef.current = onSentence
  // Buffer for the turn currently streaming in, plus whatever tail hasn't
  // closed into a full sentence yet. Reset per turn, not per call.
  const streamBufferRef = React.useRef("")
  // Id of the agent turn currently streaming. turns.length itself is not safe
  // to read inside onmessage: the handler closes over whatever turns was when
  // connect() ran, not the current value, so it would report every turn as
  // "0-agent". This ref is bumped every time a fresh agent turn starts.
  const currentTurnIdRef = React.useRef("")

  const disconnect = React.useCallback(() => {
    socketRef.current?.close()
    socketRef.current = null
    setStatus("closed")
    setThinking(false)
  }, [])

  const connect = React.useCallback(() => {
    socketRef.current?.close()

    setStatus("connecting")
    setTurns([])
    setChanges([])
    setQuote(null)
    setError(null)
    setState("greet")

    const url = `${API_URL.replace(/^http/, "ws")}/live/negotiate`
    const socket = new WebSocket(url)
    socketRef.current = socket

    socket.onopen = () => {
      setStatus("live")
      setThinking(true)
      socket.send(JSON.stringify({ type: "start" }))
    }

    socket.onmessage = (event) => {
      const message = JSON.parse(event.data as string)

      switch (message.type) {
        case "ready":
          setState(message.state as NegotiationState)
          // The server already sends the move details here. Kept rather than
          // dropped so recognition can be primed with the route: place names
          // are what the recogniser mangles worst.
          if (message.job) setJob(message.job as LiveJob)
          break

        case "agent_turn_start":
          setThinking(false)
          streamBufferRef.current = ""
          setState(message.state as NegotiationState)
          setTurns((previous) => {
            const id = `${previous.length}-agent`
            currentTurnIdRef.current = id
            return [
              ...previous,
              { id, role: "agent", text: "", state: message.state },
            ]
          })
          break

        case "agent_turn_delta": {
          setTurns((previous) => {
            if (previous.length === 0) return previous
            const last = previous[previous.length - 1]!
            if (last.role !== "agent") return previous
            const updated = { ...last, text: last.text + message.text }
            return [...previous.slice(0, -1), updated]
          })

          streamBufferRef.current += message.text
          const { sentences, rest } = takeSentences(streamBufferRef.current)
          streamBufferRef.current = rest
          for (const sentence of sentences) {
            onSentenceRef.current?.(sentence, currentTurnIdRef.current)
          }
          break
        }

        case "agent_turn":
          // Streaming is disabled: the full reply arrives in one frame.
          // Speak the entire text immediately via onSentence so TTS fires
          // without waiting for deltas that will never come.
          setThinking(false)
          setState(message.state as NegotiationState)
          setTurns((previous) => {
            if (previous.length === 0) return previous
            const last = previous[previous.length - 1]!
            if (last.role !== "agent") return previous
            return [...previous.slice(0, -1), { ...last, text: message.text }]
          })
          // Speak the full reply. The speakStream path handles queueing
          // and barge-in, so passing the whole text as one sentence is fine.
          if (message.text?.trim()) {
            onSentenceRef.current?.(
              message.text.trim(),
              currentTurnIdRef.current
            )
          }
          streamBufferRef.current = ""
          break

        case "state_change":
          setState(message.to as NegotiationState)
          setChanges((previous) => [
            ...previous,
            { from: message.from, to: message.to, reason: message.reason },
          ])
          
          // Automatically extract quote when natural conversation ends
          if (message.to === "done") {
            setThinking(true)
            socket.send(JSON.stringify({ type: "end" }))
          }
          break

        case "quote":
          setThinking(false)
          setQuote(message as LiveQuote)
          // The server has already closed the call row and stored the quote;
          // the socket has nothing left to do. Closing here (rather than at
          // the caller) covers both a manual hang up and the natural
          // state_change into "done", which reaches this same message.
          socket.close()
          break

        case "error":
          setThinking(false)
          setError(message.detail)
          setStatus("error")
          break
      }
    }

    socket.onerror = () => {
      setError("Could not reach the negotiator. Is the API running on :8000?")
      setStatus("error")
      setThinking(false)
    }

    socket.onclose = () => {
      setThinking(false)
      setStatus((current) => (current === "error" ? current : "closed"))
    }
  }, [])

  /** Send a turn as the mover. Echoed locally so the UI stays responsive. */
  const say = React.useCallback((text: string) => {
    const trimmed = text.trim()
    if (!trimmed || socketRef.current?.readyState !== WebSocket.OPEN) return

    setTurns((previous) => [
      ...previous,
      { id: `${previous.length}-you`, role: "you", text: trimmed },
    ])
    setThinking(true)
    socketRef.current.send(JSON.stringify({ type: "user_turn", text: trimmed }))
  }, [])

  /** Ask the server to extract the quote from the call so far. */
  const finish = React.useCallback(() => {
    if (socketRef.current?.readyState !== WebSocket.OPEN) return
    setThinking(true)
    socketRef.current.send(JSON.stringify({ type: "end" }))
  }, [])

  React.useEffect(() => () => socketRef.current?.close(), [])

  return {
    status,
    turns,
    state,
    job,
    changes,
    quote,
    error,
    thinking,
    connect,
    disconnect,
    say,
    finish,
  }
}
