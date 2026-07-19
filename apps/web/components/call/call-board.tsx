"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  CaretRightIcon,
  PhoneCallIcon,
  SpinnerIcon,
  WarningIcon,
} from "@phosphor-icons/react"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { JobBrief } from "@/components/job/job-brief"
import { api } from "@/lib/api"
import { formatPrice } from "@/lib/format"
import { STATE_LABELS } from "@/lib/types"
import type { Call, Job, Negotiation, Quote, Vendor } from "@/lib/types"

import { CallConsole } from "./call-console"
import { CallDetailSheet } from "./call-detail-sheet"
import { LiveIndicator } from "./live-indicator"
import { StateRail } from "./state-rail"

type CallBoardProps = {
  job: Job
  calls: Call[]
  vendors: Vendor[]
  quotes: Quote[]
  negotiations: Negotiation[]
}

/** Live calls first — the board should lead with what needs attention. */
const STATUS_ORDER = { in_progress: 0, pending: 1, completed: 2, failed: 3 }

/**
 * Two panes on desktop: the roster on the left, the selected call playing on
 * the right, so the page is doing something at rest instead of waiting to be
 * clicked. Below lg there is no room for both, and the console opens in a sheet.
 */
export function CallBoard({
  job,
  calls,
  vendors,
  quotes,
  negotiations,
}: CallBoardProps) {
  const router = useRouter()

  const vendorById = React.useMemo(
    () => Object.fromEntries(vendors.map((vendor) => [vendor.id, vendor])),
    [vendors]
  )

  const sorted = React.useMemo(
    () => [...calls].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]),
    [calls]
  )

  // Default to whatever is live, so the pane is never empty on arrival.
  const [selectedId, setSelectedId] = React.useState<string | null>(
    () => sorted[0]?.id ?? null
  )
  const [sheetId, setSheetId] = React.useState<string | null>(null)

  const selected = calls.find((call) => call.id === selectedId) ?? null
  const sheetCall = calls.find((call) => call.id === sheetId) ?? null
  const liveCount = calls.filter((call) => call.status === "in_progress").length
  // Failed calls are runnable too — the API retries them, since a call fails
  // for reasons that have nothing to do with the vendor.
  const runnableCount = calls.filter(
    (call) => call.status === "pending" || call.status === "failed"
  ).length

  const [requested, setRequested] = React.useState(false)
  const [runError, setRunError] = React.useState<string | null>(null)

  // Derived rather than an effect that clears a flag: once a call is actually
  // live, the run has visibly started and the button has nothing left to say.
  const starting = requested && liveCount === 0

  // Transcripts are written per turn, so the board fills in while the run is
  // still going — but this is a server component's data, so only a refresh
  // brings the new turns down. Polling stops when nothing is moving, otherwise
  // an idle board would refetch forever.
  const isRunning = liveCount > 0 || starting
  React.useEffect(() => {
    if (!isRunning) return

    const timer = setInterval(() => router.refresh(), 4000)
    return () => clearInterval(timer)
  }, [isRunning, router])

  async function startRun() {
    setRequested(true)
    setRunError(null)
    try {
      await api.runCalls(job.id)
      // The first call takes a moment to move off pending; refreshing straight
      // away usually shows no change, which reads as the button not working.
      setTimeout(() => router.refresh(), 1500)
    } catch {
      setRunError("Could not start the calls. Is the API running?")
      setRequested(false)
    }
  }

  function findQuote(callId?: string) {
    return quotes.find((quote) => quote.call_id === callId)
  }

  function findNegotiation(callId?: string) {
    return negotiations.find((negotiation) => negotiation.call_id === callId)
  }

  return (
    <div className="grid gap-6 px-5 py-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
      <div className="flex min-w-0 flex-col gap-4 lg:max-h-[calc(100svh-10.5rem)]">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[0.625rem] tracking-wide text-muted-foreground uppercase">
          <span>{calls.length} vendors</span>
          <span className="text-muted-foreground/40">/</span>
          <span className={cn(liveCount > 0 && "text-primary")}>
            {liveCount} live
          </span>

          {/* Queued calls do nothing until something drives them. Hidden once
              a run is under way as well as when the board is finished: the
              calls run one at a time, so there are still pending rows while
              the first is speaking, and offering to start them again would
              queue a second run over the top of the first. */}
          {runnableCount > 0 && !isRunning ? (
            <Button
              size="xs"
              variant="outline"
              className="ml-auto"
              onClick={() => void startRun()}
              disabled={starting}
            >
              {starting ? (
                <>
                  <SpinnerIcon
                    data-icon="inline-start"
                    className="animate-spin motion-reduce:animate-none"
                  />
                  Dialling
                </>
              ) : (
                <>
                  <PhoneCallIcon data-icon="inline-start" />
                  Run {runnableCount} queued
                </>
              )}
            </Button>
          ) : null}
        </div>

        {runError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
          >
            {runError}
          </p>
        ) : null}

        {/* Cards keep their natural height — stretching them just moves the gap
            inside the card. The roster scrolls if it outgrows the pane. */}
        <ul className="grid shrink-0 content-start gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {sorted.map((call) => {
            const vendor = vendorById[call.vendor_id]
            const quote = findQuote(call.id)
            const negotiation = findNegotiation(call.id)
            const isSelected = call.id === selectedId

            const price = quote?.final_price ?? quote?.base_price ?? null
            const saved =
              negotiation?.opening_ask && negotiation.final_price
                ? negotiation.opening_ask - negotiation.final_price
                : 0

            return (
              <li key={call.id}>
                <button
                  onClick={() => {
                    setSelectedId(call.id)
                    // Below lg the detail pane is not rendered, so open the sheet.
                    if (!window.matchMedia("(min-width: 1024px)").matches) {
                      setSheetId(call.id)
                    }
                  }}
                  aria-pressed={isSelected}
                  className={cn(
                    "@container flex w-full flex-col gap-3 rounded-lg bg-card p-4 text-left ring-1 transition-all outline-none hover:ring-foreground/25 focus-visible:ring-2 focus-visible:ring-ring",
                    isSelected
                      ? "ring-foreground/30 lg:shadow-sm"
                      : "ring-foreground/10"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 truncate font-heading text-sm font-medium">
                      {vendor?.name ?? "Unknown vendor"}
                    </span>
                    <LiveIndicator status={call.status} />
                  </div>

                  <StateRail current={call.state} labels="none" />

                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <span className="font-mono text-lg font-medium tabular-nums">
                        {formatPrice(price)}
                      </span>
                      {saved > 0 ? (
                        <span className="ml-2 font-mono text-[0.625rem] text-primary tabular-nums">
                          −{formatPrice(saved)}
                        </span>
                      ) : null}
                    </div>

                    {quote?.red_flags.length ? (
                      <span className="flex items-center gap-1 font-mono text-[0.625rem] text-destructive">
                        <WarningIcon className="size-3" />
                        {quote.red_flags.length}
                      </span>
                    ) : null}
                  </div>

                  <span className="font-mono text-[0.5625rem] tracking-wide text-muted-foreground uppercase">
                    {STATE_LABELS[call.state]}
                  </span>
                </button>

                {/* Outside the button: a link nested in a button is invalid and
                    the browser drops one of the two interactions. Only offered
                    once there is something to open. */}
                {call.transcript.length > 0 ? (
                  <Link
                    href={`/calls/${call.id}`}
                    className="mt-1.5 flex items-center gap-1 px-4 font-mono text-[0.5625rem] tracking-wide text-muted-foreground uppercase transition-colors hover:text-foreground"
                  >
                    {call.has_audio ? "Play recording" : "Read transcript"}
                    <CaretRightIcon className="size-2.5" />
                  </Link>
                ) : null}
              </li>
            )
          })}
        </ul>

        <div className="min-h-0 lg:overflow-y-auto lg:pr-1">
          <JobBrief job={job} />
        </div>
      </div>

      {/* Detail pane, desktop only. Sticks while the roster scrolls. */}
      <aside className="hidden min-w-0 lg:block">
        {selected ? (
          <CallConsole
            key={selected.id}
            call={selected}
            vendorName={vendorById[selected.vendor_id]?.name ?? "Vendor"}
            negotiation={findNegotiation(selected.id)}
            className="sticky top-6 h-[calc(100svh-10.5rem)]"
          />
        ) : (
          // Same card shell CallConsole renders, so an empty board reads as
          // "nothing dialled yet" rather than a layout gap where the console
          // should be.
          <div className="sticky top-6 flex h-[calc(100svh-10.5rem)] flex-col items-center justify-center gap-2 rounded-2xl bg-card/95 text-center ring-1 ring-foreground/10 backdrop-blur-xl ring-inset">
            <p className="font-heading text-sm font-medium text-muted-foreground">
              No call selected
            </p>
            <p className="max-w-56 text-xs/relaxed text-muted-foreground/70 text-pretty">
              Once Sero starts dialling vendors, pick one from the roster to
              watch it live.
            </p>
          </div>
        )}
      </aside>

      <CallDetailSheet
        call={sheetCall}
        vendorName={
          sheetCall ? (vendorById[sheetCall.vendor_id]?.name ?? "Vendor") : ""
        }
        quote={findQuote(sheetCall?.id)}
        negotiation={findNegotiation(sheetCall?.id)}
        onClose={() => setSheetId(null)}
      />
    </div>
  )
}
