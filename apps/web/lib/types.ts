/**
 * Mirrors the SQLModel tables in apps/api/app/models.py.
 * Keep field names identical so the mock layer can be swapped for real fetches
 * without touching component code.
 */

export const CALL_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "failed",
] as const

export type CallStatus = (typeof CALL_STATUSES)[number]

/** Ordered. The negotiator walks these in sequence, so index doubles as progress. */
export const NEGOTIATION_STATES = [
  "greet",
  "discover",
  "collect_quote",
  "probe_fees",
  "negotiate",
  "confirm",
  "close",
  "done",
] as const

export type NegotiationState = (typeof NEGOTIATION_STATES)[number]

export const STATE_LABELS: Record<NegotiationState, string> = {
  greet: "Greeting",
  discover: "Discovery",
  collect_quote: "Collecting quote",
  probe_fees: "Probing fees",
  negotiate: "Negotiating",
  confirm: "Confirming",
  close: "Closing",
  done: "Done",
}

/** Fits the per-segment rail, where seven labels share one row. */
export const STATE_LABELS_SHORT: Record<NegotiationState, string> = {
  greet: "Greet",
  discover: "Discover",
  collect_quote: "Quote",
  probe_fees: "Fees",
  negotiate: "Negotiate",
  confirm: "Confirm",
  close: "Close",
  done: "Done",
}

export type Job = {
  id: string
  created_at: string
  origin: string
  destination: string
  move_date: string
  home_size: string
  inventory: InventoryItem[]
  flags: Record<string, boolean>
  constraints: string[]
  budget_target: number | null
  notes: string
}

export type InventoryItem = {
  label: string
  count: number
}

/** Public vendor view. The API deliberately withholds persona_prompt and the
 * simulator knobs, so the client type does not model them. */
export type Vendor = {
  id: string
  name: string
  phone: string
}

export type TranscriptTurn = {
  role: "agent" | "vendor"
  text: string
  /** Absent on turns recovered from the provider, which does not record it. */
  state?: NegotiationState | null
  /** Seconds from call start. Drives the transcript timestamp gutter and the
   * seek target when a recording is playing. Null when the turn came from a
   * text session, which has no clock. */
  at?: number | null
  /** The turn was cut off by the other side talking over it. */
  interrupted?: boolean
  /** What speech recognition heard first, kept only when the final text
   * differs. The gap is where a misheard call goes wrong. */
  original?: string
}

export type Call = {
  id: string
  job_id: string
  vendor_id: string
  status: CallStatus
  state: NegotiationState
  transcript: TranscriptTurn[]
  audio_url: string | null
  started_at: string | null
  ended_at: string | null
  error: string | null
  /** Set when the call was carried by the voice provider, which is also what
   * makes a recording available. */
  provider_conversation_id?: string | null
  has_audio?: boolean
  duration_secs?: number | null
  /** "live" for calls actually spoken, "simulated" for generated fixtures. */
  source?: string
  /** Rolling digest of the call, written while it runs and refreshed at the
   * end. Null on a call that never got far enough to have one. */
  summary?: CallSummary | null
  summary_through?: number
}

/** Mirrors CallMemory in apps/api/app/negotiation/memory.py. */
export type CallSummary = {
  facts: string[]
  commitments: string[]
  refusals: string[]
  open_questions: string[]
}

export type LineItem = {
  label: string
  amount: number
}

export type HiddenFee = {
  label: string
  amount: number
  /** True when the vendor only disclosed this after Sero asked directly. */
  disclosed_on_probe: boolean
}

export type Quote = {
  id: string
  call_id: string
  job_id: string
  vendor_id: string
  base_price: number | null
  final_price: number | null
  line_items: LineItem[]
  hidden_fees: HiddenFee[]
  insurance: string
  cancellation_terms: string
  binding: boolean | null
  crew_size: number | null
  eta_window: string
  red_flags: string[]
  confidence: number
}

export type Negotiation = {
  id: string
  call_id: string
  opening_ask: number | null
  final_price: number | null
  rounds: number
  counters: Counter[]
  concessions_won: string[]
  tactics_used: string[]
  walked_away: boolean
}

export type Counter = {
  round: number
  agent: number
  vendor: number
}

export type RankedEntry = {
  vendor_id: string
  quote_id: string
  rank: number
  score: number
  rationale: string
}

export type Recommendation = {
  id: string
  job_id: string
  created_at: string
  ranked: RankedEntry[]
  reasoning: string
  total_savings: number
}
