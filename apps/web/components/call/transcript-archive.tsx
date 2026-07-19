"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { TrashIcon } from "@phosphor-icons/react"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { cn } from "@workspace/ui/lib/utils"

import { api } from "@/lib/api"
import { formatDuration } from "@/lib/format"
import { STATE_LABELS } from "@/lib/types"
import type { Call, Job, Vendor } from "@/lib/types"

import { CallRecording } from "./call-recording"
import { CallSummary } from "./call-summary"

/**
 * The completed calls, read back in full.
 *
 * A picker rather than a stack of six transcripts: these are long, and reading
 * one against another is the actual task, so the list stays put while the
 * reading pane changes.
 */
export function TranscriptArchive({
  calls,
  vendors,
  jobs = [],
}: {
  calls: Call[]
  vendors: Vendor[]
  /** Used to label which move each call belongs to. The archive spans every
   * job, so a vendor name alone is ambiguous: the same mover is called on
   * every move, and five rows reading "Apex Moving Co." tell you nothing. */
  jobs?: Job[]
}) {
  const router = useRouter()

  // Deleted ids are held here as well as refreshed from the server: the router
  // refresh is a round trip, and without this the row stays on screen until it
  // lands, which reads as the delete having failed.
  const [removed, setRemoved] = React.useState<ReadonlySet<string>>(
    () => new Set()
  )
  const [pendingDelete, setPendingDelete] = React.useState<Call | null>(null)
  const [deleting, setDeleting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  // Only calls with something to read. A queued call has an empty transcript
  // and would open to a blank pane.
  const readable = React.useMemo(
    () =>
      calls.filter(
        (call) => call.transcript.length > 0 && !removed.has(call.id)
      ),
    [calls, removed]
  )

  const [selectedId, setSelectedId] = React.useState(() => readable[0]?.id)
  const selected =
    readable.find((call) => call.id === selectedId) ?? readable[0]

  const vendorName = React.useCallback(
    (vendorId: string) =>
      vendors.find((vendor) => vendor.id === vendorId)?.name ?? "Unknown vendor",
    [vendors]
  )

  const routeFor = React.useCallback(
    (jobId: string) => {
      const job = jobs.find((candidate) => candidate.id === jobId)
      return job ? `${job.origin} → ${job.destination}` : null
    },
    [jobs]
  )

  async function confirmDelete() {
    if (!pendingDelete) return

    setDeleting(true)
    setError(null)

    try {
      await api.deleteCall(pendingDelete.id)
      setRemoved((current) => new Set(current).add(pendingDelete.id))
      setPendingDelete(null)
      // The page is a server component, so the list it rendered is now stale.
      router.refresh()
    } catch {
      setError("Could not delete that call. It is still here — try again.")
    } finally {
      setDeleting(false)
    }
  }

  if (!selected) {
    return (
      <p className="px-5 py-16 text-center text-sm text-muted-foreground sm:px-8">
        No calls have been transcribed yet.
      </p>
    )
  }

  return (
    <div className="grid min-w-0 gap-5 px-5 py-6 sm:px-8 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] lg:gap-6">
      {/* Picker */}
      {/* min-w-0 lets the picker's horizontal scroller be bounded by the grid
          column instead of being sized by its own content, which would push the
          whole page wider than the viewport below lg. */}
      <nav
        aria-label="Calls"
        className="min-w-0 lg:sticky lg:top-20 lg:self-start"
      >
        <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
          {readable.map((call) => {
            const isSelected = call.id === selected.id

            return (
              <li key={call.id} className="w-44 shrink-0 lg:w-auto">
                {/* The delete control sits beside the button rather than
                    inside it: a button nested in a button is invalid, and
                    browsers drop one of the two interactions. */}
                <div
                  className={cn(
                    "group relative flex items-center rounded-xl transition-colors",
                    isSelected
                      ? "bg-card ring-1 ring-foreground/10 ring-inset"
                      : "hover:bg-card/60"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(call.id)}
                    aria-current={isSelected ? "true" : undefined}
                    className={cn(
                      "min-w-0 flex-1 rounded-xl py-3 pr-1 pl-3.5 text-left outline-none",
                      "focus-visible:ring-2 focus-visible:ring-ring"
                    )}
                  >
                    <span
                      className={cn(
                        "block truncate text-xs font-medium",
                        !isSelected && "text-muted-foreground"
                      )}
                    >
                      {vendorName(call.vendor_id)}
                    </span>
                    {/* Which move this call was for. The archive spans jobs,
                        so without it the same vendor appears several times
                        with nothing to tell the rows apart. */}
                    {routeFor(call.job_id) ? (
                      <span className="mt-0.5 block truncate text-2xs text-muted-foreground/70">
                        {routeFor(call.job_id)}
                      </span>
                    ) : null}
                    <span className="mt-1 block font-mono text-2xs text-muted-foreground">
                      {call.started_at ? new Date(call.started_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + " · " : ""}
                      {call.transcript.length} turns
                      {call.has_audio ? " · audio" : ""}
                    </span>
                  </button>

                  {/* Always present for keyboard and touch, which have no
                      hover to reveal it; visually it fades up on pointer
                      devices so the list stays quiet. */}
                  <button
                    type="button"
                    onClick={() => {
                      setError(null)
                      setPendingDelete(call)
                    }}
                    aria-label={`Delete the call with ${vendorName(call.vendor_id)}`}
                    className={cn(
                      "mr-2 grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none",
                      "hover:bg-destructive/10 hover:text-destructive",
                      "focus-visible:ring-2 focus-visible:ring-ring",
                      "sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                    )}
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </nav>

      {/* Reading pane */}
      <article className="min-w-0 rounded-2xl bg-card/60 p-5 ring-1 ring-foreground/10 ring-inset sm:p-6">
        <header className="mb-5 border-b border-border pb-4">
          <h2 className="font-heading text-sm font-medium">
            {vendorName(selected.vendor_id)}
          </h2>
          <p className="mt-1 font-mono text-2xs tracking-widest text-muted-foreground uppercase">
            {selected.started_at ? new Date(selected.started_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + " · " : ""}
            Ended in {STATE_LABELS[selected.state]}
          </p>
        </header>

        {error ? (
          <p className="mb-5 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-xs text-destructive">
            {error}
          </p>
        ) : null}

        {/* Keyed by call id so switching calls rebuilds the player rather than
            leaving the previous recording's position on the new one. */}
        {selected.has_audio ? (
          <ArchiveRecording key={selected.id} call={selected} />
        ) : null}

        {/* The point of the archive is comparing calls, and comparing forty
            turns against forty turns is not something anyone does. The digest
            is what makes two transcripts comparable at a glance. */}
        <CallSummary
          summary={selected.summary}
          turns={selected.transcript.length}
          className="mb-6"
        />

        <ol className="flex flex-col gap-5">
          {selected.transcript.map((turn, index) => (
            <li
              key={`${selected.id}-${index}`}
              className="grid grid-cols-[3rem_minmax(0,1fr)] gap-3 sm:grid-cols-[4rem_minmax(0,1fr)] sm:gap-4"
            >
              {/* Timestamp gutter: lets you find a moment by when it happened
                  rather than by counting turns. */}
              <span className="pt-0.5 font-mono text-2xs text-muted-foreground/70 tabular-nums">
                {/* No clock on text sessions: leave the gutter blank rather
                    than claiming the turn happened at 0:00. */}
                {turn.at == null ? "" : formatDuration(turn.at)}
              </span>

              <div className="min-w-0">
                <span
                  className={cn(
                    "mb-1 block font-mono text-2xs tracking-widest uppercase",
                    turn.role === "agent"
                      ? "text-primary"
                      : "text-muted-foreground"
                  )}
                >
                  {turn.role === "agent" ? "Sero" : "Vendor"}
                  {turn.state ? (
                    <span className="text-muted-foreground/60">
                      {" · "}
                      {STATE_LABELS[turn.state]}
                    </span>
                  ) : null}
                </span>
                <p className="text-xs/relaxed text-pretty">{turn.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </article>

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setPendingDelete(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this transcript?</DialogTitle>
            <DialogDescription>
              {pendingDelete
                ? `The call with ${vendorName(pendingDelete.vendor_id)} will be removed from the archive, along with any quote read off it.`
                : null}
            </DialogDescription>
          </DialogHeader>

          {/* Says plainly what survives. The provider keeps its own copy, so
              calling this permanent would be a lie. */}
          <p className="text-xs/relaxed text-muted-foreground text-pretty">
            {pendingDelete?.has_audio
              ? "The recording stays with the voice provider and is not deleted there."
              : "This only removes our copy."}
          </p>

          <DialogFooter>
            <DialogClose
              render={
                <Button variant="outline" disabled={deleting}>
                  Keep it
                </Button>
              }
            />
            <Button
              variant="destructive"
              onClick={() => void confirmDelete()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** The player, wired to nothing but itself.
 *
 * The detail page syncs playback to the transcript; here the transcript is a
 * plain reading column, so the clock is the player's own business. */
function ArchiveRecording({ call }: { call: Call }) {
  const [currentTime, setCurrentTime] = React.useState(0)
  const seekRef = React.useRef<((seconds: number) => void) | null>(null)

  return (
    <div className="mb-6">
      <CallRecording
        src={api.callAudioUrl(call.id)}
        duration={call.duration_secs ?? null}
        currentTime={currentTime}
        onTime={setCurrentTime}
        seekRef={seekRef}
      />
    </div>
  )
}
