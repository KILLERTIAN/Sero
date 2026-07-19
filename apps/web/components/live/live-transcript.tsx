"use client"

import * as React from "react"

import { cn } from "@workspace/ui/lib/utils"

import { STATE_LABELS } from "@/lib/types"
import type { LiveTurn } from "@/hooks/use-live-negotiation"

/**
 * The call as it is transcribed, laid out as a conversation.
 *
 * Sero sits left and you sit right, the arrangement every messaging app has
 * trained people to read. The state each agent turn was spoken in is stamped on
 * the bubble, so the transcript doubles as the record of how the negotiation
 * moved.
 */
export function LiveTranscript({
  turns,
  interim,
  thinking,
}: {
  turns: LiveTurn[]
  /** Speech recognised but not yet submitted. */
  interim: string
  thinking: boolean
}) {
  const endRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const end = endRef.current
    // Scroll the transcript's own container, never the page: scrollIntoView
    // walks up to the nearest scrollable ancestor and drags the whole layout.
    const scroller = end?.closest<HTMLElement>("[data-transcript-scroller]")
    if (!scroller) return

    scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" })
  }, [turns, interim, thinking])

  return (
    <div
      data-transcript-scroller
      className="min-w-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6"
    >
      <div className="flex flex-col gap-4">
        {turns.map((turn) => (
          <Bubble key={turn.id} turn={turn} />
        ))}

        {interim ? <InterimBubble text={interim} /> : null}
        {thinking ? <Thinking /> : null}

        <div ref={endRef} />
      </div>
    </div>
  )
}

function Bubble({ turn }: { turn: LiveTurn }) {
  const mine = turn.role === "you"

  return (
    <div className={cn("flex flex-col gap-1", mine && "items-end")}>
      <span className="px-1 font-mono text-2xs tracking-widest text-muted-foreground uppercase">
        {mine ? "You, the mover" : "Sero"}
        {/* Only agent turns carry a state, and only when it is worth naming. */}
        {!mine && turn.state ? (
          <span className="text-muted-foreground/60">
            {" · "}
            {STATE_LABELS[turn.state]}
          </span>
        ) : null}
      </span>

      <p
        className={cn(
          // break-words so an unbroken run — a long figure, a pasted address —
          // wraps instead of setting the bubble's floor width.
          "max-w-[85%] break-words rounded-2xl px-4 py-2.5 text-sm/relaxed text-pretty",
          mine
            ? "rounded-br-md bg-primary text-primary-foreground"
            : "rounded-bl-md bg-muted text-foreground"
        )}
      >
        {turn.text}
      </p>
    </div>
  )
}

/** What the mic has heard so far — shown dimmed and dashed so it never reads as
 * something you already said. */
function InterimBubble({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="px-1 font-mono text-2xs tracking-widest text-muted-foreground uppercase">
        Listening
      </span>
      <p className="max-w-[85%] rounded-2xl rounded-br-md border border-dashed border-primary/40 px-4 py-2.5 text-sm/relaxed text-muted-foreground italic">
        {text}
      </p>
    </div>
  )
}

function Thinking() {
  return (
    <div className="flex flex-col gap-1">
      <span className="px-1 font-mono text-2xs tracking-widest text-muted-foreground uppercase">
        Sero
      </span>
      <span className="flex w-fit items-center gap-1 rounded-2xl rounded-bl-md bg-muted px-4 py-3.5">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="size-1.5 animate-bounce rounded-full bg-muted-foreground/50"
            style={{ animationDelay: `${index * 140}ms` }}
          />
        ))}
        <span className="sr-only">Sero is thinking</span>
      </span>
    </div>
  )
}
