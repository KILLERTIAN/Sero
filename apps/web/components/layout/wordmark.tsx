import { cn } from "@workspace/ui/lib/utils"

/** A waveform flattening left to right — a negotiation settling.
 *
 * Uses the wordmark token rather than the brand primary: primary is tuned for
 * dark surfaces and washes out on a near-white sidebar, so the token carries a
 * deeper green in light mode and the lime in dark. */
export function WordmarkIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 24"
      fill="none"
      aria-hidden="true"
      className={cn("text-wordmark", className)}
    >
      <g
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      >
        <line x1="3" y1="7" x2="3" y2="17" />
        <line x1="11" y1="3" x2="11" y2="21" />
        <line x1="19" y1="8" x2="19" y2="16" />
        <line x1="27" y1="10.5" x2="27" y2="13.5" />
        <line x1="35" y1="12" x2="35" y2="12" />
      </g>
    </svg>
  )
}
