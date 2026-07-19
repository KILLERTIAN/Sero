"use client"

import * as React from "react"
import { ArrowUpIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { Button } from "@workspace/ui/components/button"
import { Textarea } from "@workspace/ui/components/textarea"

import { useLiveNegotiation, type LiveJob } from "@/hooks/use-live-negotiation"
import { useCallSpeech } from "@/hooks/use-call-speech"

import { CallPhone } from "./call-phone"
import { IntroDialog } from "./intro-dialog"
import { LiveTranscript } from "./live-transcript"
import { QuotePanel } from "./quote-panel"
import { StateRail } from "./state-rail"

export function LiveNegotiation() {
  const [draft, setDraft] = React.useState("")
  const [voiceReplies, setVoiceReplies] = React.useState(true)
  const [elapsed, setElapsed] = React.useState(0)
  // Mute is the phone-call gesture: the mic is otherwise open for the whole
  // call, so the only thing worth exposing is the ability to silence it.
  const [muted, setMuted] = React.useState(false)

  // Read fresh inside the socket's onSentence callback, which is bound once
  // per connect() and would otherwise always see the voiceReplies value from
  // whichever render connect() happened to run in.
  const voiceRepliesRef = React.useRef(voiceReplies)
  voiceRepliesRef.current = voiceReplies

  const say = React.useCallback((text: string) => sayRef.current(text), [])
  // useLiveNegotiation needs onSentence, which needs speakStream, which comes
  // from useSpeech -- and useSpeech needs `say` to hand transcribed speech
  // back to the socket. Neither hook can fully exist before the other, so
  // `say` is a stable wrapper that forwards to whatever the negotiation hook
  // returns once it is constructed below.
  const sayRef = React.useRef<(text: string) => void>(() => {})
  // Mirrors the job from the socket hook below, which cannot be referenced
  // before it is constructed. Synced in an effect once it arrives.
  const [liveJob, setLiveJob] = React.useState<LiveJob | null>(null)

  const {
    listening,
    speaking,
    interim,
    misheard,
    isSupported,
    startListening,
    stopListening,
    speakStream,
    stopSpeaking,
    permission,
    requestMic,
    recognitionError,
  } = useCallSpeech({
    onTranscript: say,
    // Feeds keyterm prompting: the route is the set of words the recogniser
    // mangles worst and the one thing we know before the call starts.
    //
    // Read through state rather than directly, for the same reason `say` is a
    // ref: the socket hook that supplies the job is constructed below this
    // one, so naming it here is a temporal dead zone error.
    job: liveJob,
  })

  const onSentence = React.useCallback(
    (text: string, turnId: string) => {
      if (!voiceRepliesRef.current) return
      speakStream(text, turnId)
    },
    [speakStream]
  )

  const {
    status,
    turns,
    state,
    changes,
    quote,
    error,
    thinking,
    connect,
    disconnect,
    say: sayToSocket,
    finish,
    job,
  } = useLiveNegotiation(onSentence)

  sayRef.current = sayToSocket

  React.useEffect(() => {
    if (job) setLiveJob(job)
  }, [job])

  const isLive = status === "live"

  // The mic stays open for the whole call, the way a phone call works. Echo
  // cancellation keeps the agent's own voice out of it, and barge in lets the
  // user talk over Sero, so there is nothing to toggle between turns.
  React.useEffect(() => {
    if (!isLive || muted || listening || permission === "denied") return

    const id = setTimeout(() => void startListening(), 200)
    return () => clearTimeout(id)
  }, [isLive, muted, listening, permission, startListening])

  // Hanging up must also drop the mic, or the browser keeps the tab's recording
  // indicator lit after the call is over.
  React.useEffect(() => {
    if (!isLive && listening) stopListening()
  }, [isLive, listening, stopListening])

  React.useEffect(() => {
    if (!isLive) return

    const startedAt = Date.now()
    const id = setInterval(
      () => setElapsed(Math.floor((Date.now() - startedAt) / 1000)),
      1000
    )

    return () => clearInterval(id)
  }, [isLive])

  function submit() {
    if (!draft.trim()) return
    say(draft)
    setDraft("")
  }

  /**
   * Ask for the mic before dialling rather than at the first agent turn. The
   * permission dialog steals focus and pauses everything behind it, so getting
   * it out of the way up front keeps the call itself uninterrupted. A refusal
   * is not fatal: the call proceeds and the transcript box takes over.
   */
  async function startCall() {
    if (isSupported && permission === "unknown") await requestMic()
    connect()
  }

  function hangUp() {
    stopListening()
    stopSpeaking()
    // "end" makes the server extract the quote and mark the call
    // completed; the socket then closes itself once the quote message
    // arrives (see the "quote" case in use-live-negotiation). Closing it
    // here instead would race that reply and could drop the extraction.
    if (status === "live") {
      finish()
      // A dropped connection never sends the quote back, which would
      // otherwise leave the call screen stuck on "live" forever.
      setTimeout(() => disconnect(), 4000)
    } else {
      disconnect()
    }
  }

  const transcriptContent = (
    <div className="flex flex-1 flex-col h-full bg-background/50 lg:bg-card overflow-hidden relative">
      <header className="flex shrink-0 items-baseline justify-between gap-3 border-b border-border/50 px-5 pt-12 lg:pt-3.5 pb-3.5 bg-background/95 lg:bg-card backdrop-blur-md sticky top-0 z-20">
        <h2 className="font-heading text-sm font-medium">Transcript</h2>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
            {turns.length} {turns.length === 1 ? "turn" : "turns"}
          </span>
          {isLive && turns.length > 2 ? (
            <Button variant="outline" size="sm" onClick={finish} className="h-7 text-xs px-2">
              Extract quote
            </Button>
          ) : null}
        </div>
      </header>

      {/* No overflow of its own: LiveTranscript is the scroller, and a second
          one here would take the overflow instead, leaving the inner element
          unscrollable and the autoscroll a no-op. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden bg-background/30 lg:bg-transparent">
        {turns.length === 0 && !thinking ? (
          <EmptyState error={error} />
        ) : (
          <LiveTranscript turns={turns} interim={interim} thinking={thinking} />
        )}
      </div>

      {error && turns.length > 0 ? (
        <p className="shrink-0 border-t border-destructive/30 bg-destructive/5 px-5 py-2.5 text-xs text-destructive relative z-20">
          {error}
        </p>
      ) : null}

      {/* Recognition failing is not the call failing: the typed reply box below
          still works, so this says what stopped rather than taking the screen
          over with an error. */}
      {recognitionError && isLive ? (
        <p className="shrink-0 border-t border-amber-500/30 bg-amber-500/5 px-5 py-2.5 text-xs text-amber-600 dark:text-amber-500 relative z-20">
          Microphone trouble: {recognitionError}. You can still type below.
        </p>
      ) : null}

      <div className="flex shrink-0 items-end gap-2 border-t border-border/50 px-4 py-3 bg-background/95 lg:bg-card backdrop-blur-md relative z-20">
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }}
          disabled={!isLive}
          rows={1}
          placeholder={
            isLive ? "Reply as mover…" : "Start call to reply"
          }
          aria-label="Your reply, as the mover"
          className="min-h-9 text-sm flex-1 resize-none bg-muted/50 focus-visible:ring-1 focus-visible:ring-ring border-0"
        />
        <Button
          size="icon"
          className="size-9 shrink-0 rounded-full"
          disabled={!isLive || !draft.trim()}
          onClick={submit}
          aria-label="Send reply"
        >
          <ArrowUpIcon size={16} />
        </Button>
      </div>
    </div>
  )

  return (
    <div className="flex flex-col lg:flex-row p-0 lg:p-6 lg:gap-6 h-[calc(100svh-4rem)] w-full">
      <IntroDialog />

      {/* Left Column: Call phone and Panels */}
      {/* Fixed rail on desktop. lg:shrink-0 rather than shrink-0: while the
          layout is still a column the rail is the only child and must be free
          to size itself, and pinning it early leaves the transcript no room to
          give back, which pushes it past the viewport edge. */}
      {/* h-full, not h-[100dvh]: the parent has already taken the header's 4rem
          off the viewport, so a full-viewport child is guaranteed to overflow
          it by exactly that much and show a scrollbar with nothing to scroll.
          overflow-y-auto only past lg, where the rail can actually be shorter
          than its panels. */}
      <div className="w-full lg:w-[19rem] xl:w-[21rem] lg:shrink-0 flex flex-col gap-6 z-10 min-h-0 h-full bg-background lg:bg-transparent relative lg:overflow-y-auto scrollbar-hide lg:pt-6 lg:pb-6">
        <CallPhone
          status={status}
          state={state}
          elapsed={elapsed}
          stateReason={changes[changes.length - 1]?.reason}
          listening={listening}
          speaking={speaking}
          misheard={misheard}
          voiceReplies={voiceReplies}
          micSupported={isSupported}
          micPermission={permission}
          muted={muted}
          onStart={() => void startCall()}
          onEnd={hangUp}
          onToggleMute={() => {
            if (muted) {
              setMuted(false)
            } else {
              setMuted(true)
              stopListening()
            }
          }}
          onToggleVoice={() => {
            if (speaking) stopSpeaking()
            setVoiceReplies((on) => !on)
          }}
          transcriptContent={transcriptContent} // Rendered only on mobile via CallPhone
        />

        {/* Desktop panels (Hidden on mobile) */}
        <div className="hidden lg:flex flex-col gap-6 w-full">
          {quote ? (
            <QuotePanel quote={quote} />
          ) : null}
          <div className="rounded-2xl bg-card/60 p-5 ring-1 ring-foreground/10 ring-inset shadow-sm">
            <span className="mb-4 block font-mono text-2xs tracking-widest text-muted-foreground uppercase">
              Where the call is
            </span>
            <StateRail current={state} />
            {changes[changes.length - 1]?.reason ? (
              <p className="mt-4 text-xs/relaxed text-muted-foreground text-pretty">
                {changes[changes.length - 1]?.reason}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {/* Right Column: Transcript (Desktop only) */}
      {/* min-w-0 is load bearing: a flex child defaults to min-width:auto, so a
          long transcript line refuses to shrink below its own text and widens
          the row until the tail is clipped off the right edge. */}
      {/* min-h-0 rather than a floor: the row is already a fixed viewport
          height, so a 26rem minimum only bites on a short window, where it
          overflows the row and scrolls the page instead of the transcript. */}
      <div className="hidden lg:flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-card/95 ring-1 ring-foreground/10 backdrop-blur-xl ring-inset">
        {transcriptContent}
      </div>
    </div>
  )
}

function EmptyState({ error }: { error: string | null }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center h-full min-h-[16rem]">
      {error ? (
        <>
          <WarningCircleIcon className="size-6 text-destructive" />
          <p className="max-w-[200px] text-sm text-muted-foreground text-pretty">
            {error}
          </p>
        </>
      ) : (
        <>
          <p className="max-w-[220px] text-sm text-muted-foreground text-pretty">
            Pick up the phone and Sero will open. Answer the way a mover would:
            quote high, add fees, resist the discount.
          </p>
          <p className="max-w-[200px] font-mono text-[10px] text-muted-foreground/70 mt-2">
            Try &ldquo;for a two bedroom that far, about forty two hundred&rdquo;
          </p>
        </>
      )}
    </div>
  )
}
