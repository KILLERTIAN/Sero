/**
 * The single boundary between the UI and the backend.
 *
 * Endpoints that exist in apps/api today (jobs, vendors, calls, voice) hit the
 * real server and fall back to fixtures when it is unreachable, so the demo
 * survives a dead backend. Quotes and recommendations have no routers yet and
 * always resolve from fixtures — swap those bodies for fetchJson when they land
 * and nothing else in the app needs to change.
 */

import {
  MOCK_CALLS,
  MOCK_JOB,
  MOCK_NEGOTIATIONS,
  MOCK_QUOTES,
  MOCK_RECOMMENDATION,
  MOCK_VENDORS,
} from "./mock-data"
import type {
  Call,
  Job,
  Negotiation,
  Quote,
  Recommendation,
  Vendor,
} from "./types"

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"

/** Requests give up quickly — a hanging backend should not stall the UI. */
const TIMEOUT_MS = 4000

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // Calls change while the page is open — a call in progress, a transcript
    // growing, a quote just extracted. Next caches server fetches by default,
    // which serves a snapshot and makes live data look frozen. Last so a
    // caller cannot opt back into a stale read by passing its own init.
    cache: "no-store",
  })

  if (!response.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} failed: ${response.status}`)
  }

  return response.json() as Promise<T>
}

/**
 * Returns live data when the backend answers with something, fixtures when it
 * errors *or* comes back empty. A running-but-unseeded API would otherwise
 * render blank screens, which is worse for a demo than showing the fixtures.
 */
async function withFallback<T>(request: () => Promise<T>, fallback: T) {
  try {
    const result = await request()

    if (Array.isArray(result) && result.length === 0) {
      return fallback
    }

    return result
  } catch {
    return fallback
  }
}

export const api = {
  listVendors: () =>
    withFallback(() => fetchJson<Vendor[]>("/vendors"), MOCK_VENDORS),

  listJobs: () => withFallback(() => fetchJson<Job[]>("/jobs"), [MOCK_JOB]),

  /** The job the dashboard should open on. The backend ranks by calls actually
   * spoken, so a database littered with empty development jobs still lands on
   * the one with something to show. */
  activeJob: () => withFallback(() => fetchJson<Job>("/jobs/active"), MOCK_JOB),

  getJob: (jobId: string) =>
    withFallback(() => fetchJson<Job>(`/jobs/${jobId}`), MOCK_JOB),

  /** Builds a job from a freeform description of the move.
   *
   * Deliberately outside withFallback. The structured POST /jobs it replaces
   * was wrapped, so a rejected payload silently resolved to a fixture job with
   * a demo id, the calls against it also failed silently, and the user was
   * redirected to a board that had nothing behind it. A failed intake must be
   * visible, so this throws and the form catches it.
   *
   * Long timeout because this is a model call, not a database read: the
   * default 4s aborts a parse that was going to succeed. */
  intakeJob: async (
    text: string,
    budgetTarget?: number | null
  ): Promise<{ job: Job; missing: string[] }> => {
    const response = await fetch(`${API_URL}/jobs/intake`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, budget_target: budgetTarget ?? null }),
      signal: AbortSignal.timeout(45_000),
      cache: "no-store",
    })

    if (!response.ok) {
      // The API sends a readable sentence in `detail` for the cases the user
      // can act on — no origin, no destination. Prefer it to a status code.
      const detail = await response
        .json()
        .then((body: { detail?: string }) => body.detail)
        .catch(() => null)

      throw new Error(detail ?? `Could not read that description.`)
    }

    return response.json() as Promise<{ job: Job; missing: string[] }>
  },

  createJob: (payload: Partial<Job>) =>
    withFallback(
      () =>
        fetchJson<Job>("/jobs", {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      { ...MOCK_JOB, ...payload } as Job
    ),

  /** Returns the calls plus the vendors they reference, resolved together.
   * Live vendor IDs are server-generated UUIDs that will not match fixture call
   * records, so the two must come from the same source or neither resolves. */
  listCallsWithVendors: async (
    jobId?: string
  ): Promise<{ calls: Call[]; vendors: Vendor[] }> => {
    try {
      const calls = await fetchJson<Call[]>(
        jobId ? `/calls?job_id=${jobId}` : "/calls"
      )

      if (calls.length > 0) {
        const vendors = await withFallback(
          () => fetchJson<Vendor[]>("/vendors"),
          MOCK_VENDORS
        )
        return { calls, vendors }
      }
    } catch {
      // fall through to fixtures
    }

    return { calls: MOCK_CALLS, vendors: MOCK_VENDORS }
  },

  /** One call with its full transcript. Null rather than a fixture when it is
   * missing: a detail page for a call that does not exist should say so. */
  getCall: async (callId: string): Promise<Call | null> => {
    try {
      return await fetchJson<Call>(`/calls/${callId}`)
    } catch {
      return MOCK_CALLS.find((call) => call.id === callId) ?? null
    }
  },

  /** Where the recording streams from. The key stays server side, so this is
   * proxied by the API rather than pointing at the provider. */
  callAudioUrl: (callId: string) => `${API_URL}/calls/${callId}/audio`,

  /** Removes our record of a call. Throws rather than falling back to fixtures:
   * a delete that quietly failed would leave the row on screen after the next
   * load, and the user would have no way to tell it had not worked.
   *
   * Not routed through fetchJson, which parses a body the 204 does not have. */
  deleteCall: async (callId: string): Promise<void> => {
    const response = await fetch(`${API_URL}/calls/${callId}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    })

    if (!response.ok) {
      throw new Error(`DELETE /calls/${callId} failed: ${response.status}`)
    }
  },

  listCalls: (jobId?: string) =>
    withFallback(
      () => fetchJson<Call[]>(jobId ? `/calls?job_id=${jobId}` : "/calls"),
      MOCK_CALLS
    ),

  createCalls: (jobId: string, vendorIds: string[]) =>
    withFallback(
      () =>
        fetchJson<Call[]>("/calls", {
          method: "POST",
          body: JSON.stringify({ job_id: jobId, vendor_ids: vendorIds }),
        }),
      MOCK_CALLS.filter((call) => vendorIds.includes(call.vendor_id))
    ),

  /** Queues the calls and fails loudly if they were not queued.
   *
   * Same reasoning as intakeJob: the intake form is a write path, and a write
   * that silently resolves to fixtures sends the user to an empty board with
   * no way to tell nothing happened. Read paths keep the fallback, where a
   * fixture is a reasonable stand-in for a dead backend. */
  createCallsStrict: (jobId: string, vendorIds: string[]) =>
    fetchJson<Call[]>("/calls", {
      method: "POST",
      body: JSON.stringify({ job_id: jobId, vendor_ids: vendorIds }),
    }),

  /** Starts the queued calls negotiating against the simulated movers.
   *
   * Returns as soon as the run is accepted, not when it finishes — six
   * negotiations is minutes of model calls. The board polls for the
   * transcripts, which are written per turn.
   *
   * Throws: this is a write, and a silent fixture fallback here would show a
   * board that looks like it is working while nothing runs. */
  runCalls: (jobId: string) =>
    fetchJson<{ started: number; job_id?: string; detail?: string }>(
      "/calls/run",
      { method: "POST", body: JSON.stringify({ job_id: jobId }) }
    ),

  /** Renders one transcript line as speech, in the voice for that side of the
   * call. Returns an object URL the caller is responsible for revoking.
   *
   * The role rather than a voice id: which voice belongs to the mover is a
   * backend decision, and duplicating the id here would mean two places to
   * change it. */
  speakTurn: async (
    text: string,
    role: "agent" | "vendor",
    signal?: AbortSignal
  ): Promise<string> => {
    const response = await fetch(`${API_URL}/voice/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, role }),
      // Synthesis is slower than a database read, and a long line is slower
      // still — the default 4s aborts speech that was about to arrive.
      signal: signal ?? AbortSignal.timeout(20_000),
      cache: "no-store",
    })

    if (!response.ok) {
      throw new Error(`Could not synthesize that line: ${response.status}`)
    }

    return URL.createObjectURL(await response.blob())
  },

  listQuotes: (jobId: string) =>
    withFallback(
      () => fetchJson<Quote[]>(`/quotes?job_id=${jobId}`),
      MOCK_QUOTES.filter((quote) => quote.job_id === jobId)
    ),

  listNegotiations: (jobId?: string) =>
    withFallback(
      () =>
        fetchJson<Negotiation[]>(
          jobId ? `/negotiations?job_id=${jobId}` : "/negotiations"
        ),
      MOCK_NEGOTIATIONS
    ),

  /** The ranking for a job, or null when there is not one yet.
   *
   * A 404 here is an ordinary state, not a failure: the ranking is written
   * when a run finishes, so a job that is mid-run or never run legitimately
   * has none. Falling back to the fixture on that 404 put a recommendation for
   * a different job's vendors on screen — names and prices nobody had called —
   * which is worse than an empty page, because it is indistinguishable from a
   * real answer. The fixture is kept only for an unreachable backend, where
   * standing in for the whole API is the point. */
  getRecommendation: async (jobId: string): Promise<Recommendation | null> => {
    try {
      const response = await fetch(`${API_URL}/recommendations/${jobId}`, {
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      })

      if (response.status === 404) return null
      if (!response.ok) return MOCK_RECOMMENDATION

      return (await response.json()) as Recommendation
    } catch {
      return MOCK_RECOMMENDATION
    }
  },
}
