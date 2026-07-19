"use client"

import * as React from "react"

import { api } from "@/lib/api"
import type { Call, Quote, Vendor } from "@/lib/types"

import { CallRecording, clock } from "./call-recording"
import { CallSummary } from "./call-summary"
import { RecordedTranscript } from "./recorded-transcript"

/**
 * One finished call, in full.
 *
 * The recording and the transcript share a clock, so playback position lives
 * here rather than in either of them: the player writes it, the transcript
 * reads it to highlight, and a seek from the transcript is handed back to the
 * player through a ref.
 */
export function CallDetail({
  call,
  vendor,
  quote,
}: {
  call: Call
  vendor: Vendor | null
  quote: Quote | null
}) {
  const [currentTime, setCurrentTime] = React.useState(0)
  const seekRef = React.useRef<((seconds: number) => void) | null>(null)

  const hasRecording = Boolean(call.has_audio && call.provider_conversation_id)

  const seek = React.useCallback((seconds: number) => {
    seekRef.current?.(seconds)
  }, [])

  return (
    <div className="mx-auto w-full max-w-4xl px-5 pb-16 lg:px-8">
      <div className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-2 border-b pb-5">
        <h1 className="font-heading min-w-0 flex-1 truncate text-xl font-medium">
          {vendor?.name ?? "Unknown vendor"}
        </h1>
        {/* shrink-0 so the metadata never compresses into a column when the
            vendor name is long: these are three short values that belong on
            one line. */}
        <dl className="flex shrink-0 items-center gap-4 font-mono text-2xs tracking-widest text-muted-foreground uppercase">
          <div className="flex items-center gap-1.5">
            <dt className="sr-only">Status</dt>
            <dd>{call.status.replace("_", " ")}</dd>
          </div>
          {call.duration_secs ? (
            <div className="flex items-center gap-1.5">
              <dt className="sr-only">Duration</dt>
              <dd className="tabular-nums">{clock(call.duration_secs)}</dd>
            </div>
          ) : null}
          <div className="flex items-center gap-1.5">
            <dt className="sr-only">Turns</dt>
            <dd className="tabular-nums">{call.transcript.length} turns</dd>
          </div>
        </dl>
      </div>

      {hasRecording ? (
        <div className="mb-6">
          <CallRecording
            src={api.callAudioUrl(call.id)}
            duration={call.duration_secs ?? null}
            currentTime={currentTime}
            onTime={setCurrentTime}
            seekRef={seekRef}
          />
        </div>
      ) : null}

      {quote ? <QuoteSummary quote={quote} /> : null}

      {/* Above the transcript: what the call established is what someone came
          for, and the turns are the evidence for it. */}
      <CallSummary
        summary={call.summary}
        turns={call.transcript.length}
        className="mb-6"
      />

      <section className="overflow-hidden rounded-2xl bg-card/60 ring-1 ring-foreground/10 ring-inset">
        <header className="flex items-baseline justify-between gap-3 border-b border-border/50 px-5 py-3.5">
          <h2 className="font-heading text-sm font-medium">Transcript</h2>
          {hasRecording ? (
            <span className="font-mono text-2xs tracking-widest text-muted-foreground uppercase">
              click a time to play
            </span>
          ) : null}
        </header>

        <RecordedTranscript
          turns={call.transcript}
          currentTime={currentTime}
          onSeek={seek}
          playable={hasRecording}
        />
      </section>
    </div>
  )
}

function QuoteSummary({ quote }: { quote: Quote }) {
  const saved =
    quote.base_price !== null && quote.final_price !== null
      ? quote.base_price - quote.final_price
      : null

  return (
    // A grid rather than a baseline-aligned flex row. The stats carry very
    // different type sizes, and on a shared baseline the large "Final" figure
    // butted straight against "Opening" with only a gap between them, reading
    // as one run of digits: "$148,000$148,000". Columns give each stat its own
    // track, and items-start stops the sizes fighting for a common baseline.
    <div className="mb-6 grid grid-cols-2 items-start gap-x-6 gap-y-4 rounded-2xl bg-card/60 px-5 py-4 ring-1 ring-foreground/10 ring-inset sm:flex sm:flex-wrap sm:gap-x-10">
      <Stat label="Opening" value={money(quote.base_price)} />
      <Stat label="Final" value={money(quote.final_price)} emphasis />
      {saved !== null && saved > 0 ? (
        <Stat label="Saved" value={money(saved)} positive />
      ) : null}
      {quote.red_flags.length > 0 ? (
        <Stat
          label="Red flags"
          value={String(quote.red_flags.length)}
          warning
        />
      ) : null}
    </div>
  )
}

function money(value: number | null) {
  return value === null ? "—" : `$${value.toLocaleString()}`
}

function Stat({
  label,
  value,
  emphasis,
  positive,
  warning,
}: {
  label: string
  value: string
  emphasis?: boolean
  positive?: boolean
  warning?: boolean
}) {
  return (
    <div className="min-w-0">
      <div className="font-mono text-2xs tracking-widest text-muted-foreground uppercase">
        {label}
      </div>
      <div
        className={[
          // A price is one token. Left to wrap it breaks after the comma and
          // puts "000" on its own line, which reads as a different number.
          "mt-0.5 whitespace-nowrap tabular-nums",
          emphasis ? "text-2xl font-semibold tracking-tight" : "text-lg",
          positive ? "text-emerald-600 dark:text-emerald-500" : "",
          warning ? "text-amber-600 dark:text-amber-500" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {value}
      </div>
    </div>
  )
}
