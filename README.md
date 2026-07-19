# Sero

Sero calls movers and negotiates your price down. You describe a move once,
by voice or by typing; Sero phones every vendor on your list, argues for a
lower price using leverage it researched beforehand, and comes back with a
ranked comparison of what each one actually offered, backed by the full
transcript and (where available) the recording.

Built for the ElevenLabs × Hack-Nation "The Negotiator" challenge. Vertical:
residential moving.

## How it works, end to end

1. **You describe the move.** Either fill in a form or just talk/type a
   sentence like "moving a 2-bedroom from Brooklyn to Austin, August 15th,
   budget around $3,200." An LLM structures that into a typed job spec
   (`origin`, `destination`, `move_date`, `home_size`, `budget_target`,
   `inventory`, `constraints`, ...). Only origin and destination are hard
   requirements — that's the minimum needed to open a call. Everything else
   missing comes back as a `missing` field list so the UI can ask for it.

2. **Sero researches leverage before dialling.** For each job, a market-rate
   lookup runs once (via Tavily, if configured) and the result — a real
   comparable rate to cite — is baked into the call as a fact Sero can use,
   not looked up mid-conversation. A lookup takes seconds; a live phone call
   has an ~8 second turn budget, so doing this beforehand is what keeps a
   negotiation from going audibly silent while Sero "thinks."

3. **Sero calls every vendor and negotiates.** Each call runs through a
   state machine: greet → discover → collect quote → probe fees → negotiate
   → confirm → close. Sero pushes back on price, asks about fees the vendor
   didn't volunteer, cites the researched market rate, and holds a floor —
   it's instructed to never invent a number that wasn't actually said. Calls
   run against either a real human (the `/live` practice harness, where you
   play the mover) or a simulated vendor persona for automated batch runs.

4. **Every call closes to a structured quote.** However the call ends —
   a clean hangup, a dropped connection, a natural conclusion — the
   transcript is preserved and, if the call actually finished, an extraction
   pass pulls out a structured `Quote`: base price, final price, itemised
   fees (and which ones were only disclosed after being asked), whether the
   estimate is binding, crew size, insurance, cancellation terms, red flags.

5. **You get a ranked recommendation.** Once every call on a job is done,
   another model pass compares the quotes — not just on price, since a
   binding number and a non-binding one at the same total aren't the same
   deal — and writes a ranked recommendation with reasoning, citing the
   transcripts it drew from. Total dollar figures are computed in plain
   Python, not by the model: language models are good at judgment calls
   like "which of these is the better deal," not at arithmetic.

## Architecture

```
apps/
  api/    FastAPI backend — negotiation engine, persistence, voice
  web/    Next.js frontend — job intake, live call UI, dashboards
```

### Backend (`apps/api`)

FastAPI + SQLModel over Postgres (async, via `asyncpg`). No migration
tool yet — schema changes are applied as raw `ALTER TABLE` statements, and
`init_db()` creates everything from the model definitions on a fresh
database.

```
app/
  main.py              app startup: DB init, vendor seeding, stranded-call
                        recovery, speech-cache warmup
  models.py             Job, Vendor, Call, Quote, Negotiation, Recommendation
  llm.py                 single entry point for every OpenAI call — model
                          tier selection, usage accounting, spend guard
  config.py              settings (models, voice provider, API keys)

  negotiation/
    structurer.py        free text / voice → structured Job
    state_machine.py      the call's state machine; agent_turn / agent_turn_stream
    prompts.py             system prompt, style rules, scope guardrails
    guardrails.py          regex safety net over every turn (no model call —
                            sits in front of the live turn timeout)
    memory.py               rolling summary once a call passes ~12 turns
    market.py                pre-call market-rate research (Tavily)
    extractor.py              transcript → structured Quote
    ranker.py                  quotes → ranked Recommendation
    runner.py                   drives every queued call on a job to completion

  routers/
    jobs.py         intake (voice/typed → Job), active-job resolution
    calls.py         queue calls, run a job's calls, list/delete calls
    live.py            the /live practice WebSocket — human plays the mover
    llm_shim.py          ElevenLabs custom-LLM webhook for real voice calls
    quotes.py              GET /recommendations/{job_id}
    voice.py                 TTS proxy, audio transcription
    vendors.py                 vendor list (personas, seeded)
    usage.py                    token/spend snapshot

  voice/            TTS provider abstraction (ElevenLabs / Chatterbox / mock),
                     with a warm-render cache for the fixed lines every call
                     opens with
```

### Frontend (`apps/web`)

Next.js 16 (App Router, React 19), TypeScript, Tailwind, shadcn/ui
components (`packages/ui`).

```
app/(app)/
  new/                 job intake form + freeform description
  calls/                call board, call detail (transcript + audio player)
  calls/transcripts/     transcript archive — picker + reading pane
  quotes/                 quote comparison, itemised fees
  decision/                 ranked recommendation + evidence
  live/                      practice call harness (you play the mover)
```

Server components fetch from the FastAPI backend directly
(`lib/api.ts`); real pages hit Postgres on every load — `getRecommendation`
and a few list endpoints fall back to fixture data only when the backend is
completely unreachable, and the write paths (creating a job, queuing calls)
throw instead of silently falling back, so a broken backend fails loudly on
write and only degrades gracefully on read.

## Models in use

Three tiers, selected per call site in `llm.py`, all currently pointed at
OpenAI:

| Tier | Model | Used for |
| --- | --- | --- |
| `reasoning` | `gpt-5.1` | Ranking quotes into a recommendation — the one place that needs actual judgment, not just fluent dialogue |
| `fast` | `gpt-5-mini` | Every negotiation turn — by far the highest-volume call path, since it fires once per turn of every call |
| `extraction` | `gpt-5-mini` | Structuring free-text job descriptions, pulling a `Quote` out of a finished transcript |

Voice: ElevenLabs for text-to-speech (`eleven_flash_v2_5`) and real-time
speech-to-text (`scribe_realtime`) on the production call path; the
browser's own Web Speech API on the `/live` practice harness, so tactics
can be iterated on without spending voice credits on every test call.

## Response time

No formal load-testing has been done — the numbers below are what was
observed manually during development, not a benchmark suite.

- **Time to first token on a negotiation turn:** roughly 2 to 2.5 seconds
  on `gpt-5-mini` at `reasoning_effort=low`, measured by watching raw
  WebSocket frames arrive on `/live/negotiate`.
- **Perceived latency is lower than that** in practice: replies stream to
  the UI token by token as they generate, and text-to-speech starts on the
  first completed sentence rather than waiting for the whole reply, so the
  first words are usually audible well before the full turn has finished
  generating.
- **Market research** (Tavily lookup) runs once per job, before any call
  starts, specifically so it never adds latency to a live turn.
- **Guardrails** (`negotiation/guardrails.py`) are pure regex, deliberately
  with no model call, since they run on every turn ahead of an ~8 second
  turn timeout on the live voice path.

## Running it locally

```bash
# backend
cd apps/api
python -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env.local   # fill in DATABASE_URL, OPENAI_API_KEY, etc.
.venv/bin/uvicorn app.main:app --reload --port 8000

# frontend
pnpm install
pnpm dev
```

Postgres must exist and be reachable at `DATABASE_URL` before the backend
starts — `init_db()` creates tables on an empty database but does not
create the database itself.
