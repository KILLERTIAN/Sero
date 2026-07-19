# Sero — build status against the challenge brief

Scored against **Challenge 01, The Negotiator** (ElevenLabs × Hack-Nation).
Vertical: **residential moving**. Counterparty setup: **human-in-the-loop +
simulated market** (personas in `apps/api/app/seeds.py`), not real PSTN calls.

This file records what is actually built and verified against a running server,
what is stubbed, and where we diverge from the brief. It is a status document,
not a plan — `UI-PLAN.md` holds the design intent.

---

## Scorecard

| Brief requirement | State | Evidence |
| --- | --- | --- |
| Loop closed: intake → calls → negotiation → ranked report | **Done** | `POST /jobs/intake` → `POST /calls` → `POST /calls/run` → auto-ranked `Recommendation`, verified end to end against Postgres |
| One structured job spec, voice **+ one document type** | **Partial** | Typed and voice descriptions both parse through `structure_job`. No document intake — see gap 1 |
| ≥3 distinct negotiation styles | **Done** | 6 personas, `seeds.py` |
| Quotes structured + fees itemised | **Done** | `Quote` model; `negotiation/extractor.py` |
| Price moves during the call from gathered leverage | **Done** | Tavily market rate injected pre-call as a dynamic variable |
| AI disclosure when asked | **Deliberately not met** | Owner chose hard refusal over disclosure — see "Scope guardrails" |
| Never invent a bid | **Done** | `prompts.py` `_PLAYBOOK` "never invent a figure"; extended with a no-invented-contact-details rule and a `guardrails.py` regex that redacts fabricated emails and phone numbers |
| Every call ends in a structured outcome | **Done** | Extraction on `"end"` and on abort (`live.py`) and in the shim (`llm_shim.py`); disconnect closes to `FAILED` |
| Call summary for a reader, not just a transcript | **Done** | `Call.summary` written during the run and at close; shown on `/calls/[callId]` and `/calls/transcripts` |
| Report ranks all quotes, cites transcripts/recordings | **Done** | `GET /recommendations/{job_id}` (`routers/quotes.py`), verified 200 against live data |

---

## Built and verified

**Persistence.** Every live turn writes a `Call` row. Written per-turn, not on
hang-up, because a practice call is usually abandoned rather than closed cleanly
— a transcript that only survives a clean exit is a transcript that is usually
missing. Persistence is awaited *after* the reply is on the wire, so it never
delays speech, and failures degrade the record rather than dropping the call.

**Recordings.** ElevenLabs already stores every conversation server-side, so we
sync rather than capture: transcripts are copied into our DB (they are the
product and must outlive their retention), audio is streamed on demand and not
copied (large, rarely opened, already durable). Audio is **proxied, not
redirected** — reaching their API needs our key, which must never travel to the
browser. Backfill: `scripts/import_conversations.py`, idempotent.

**Call detail page.** `/calls/[callId]` — transcript synced to audio playback,
click a timestamp to seek. Renders `interrupted` and `original` badges, so where
ASR corrected itself mid-call is visible rather than silently smoothed over.

**Transcript archive.** `/calls/transcripts` — a picker beside a reading pane,
because comparing one call against another is the actual task, so the list stays
put while the pane changes. Each row carries a delete control, sitting *beside*
the select button rather than inside it: a button nested in a button is invalid
markup and browsers drop one of the two interactions. Deletes are confirmed
first, removed from local state immediately and then reconciled with
`router.refresh()` — without the local set the row lingers for the round trip
and reads as a failed delete. A failure restores the row and says so rather than
pretending.

`DELETE /calls/{id}` returns 204 for a missing row too: deleting something
already gone is the state the caller asked for. It clears **our** copy only —
the provider keeps the conversation and the audio, so a later sync against the
same conversation id brings the transcript back. The dialog says this outright,
since calling it permanent would be false.

**Freeform intake.** `POST /jobs/intake` takes a sentence describing the move
and parses it into the same `Job` the structured route builds
(`negotiation/structurer.py`). `JobIntake` had been defined since early on with
the docstring "the intake structurer turns into a JobCreate", but no route ever
consumed it — so `/new` was posting free text at `POST /jobs`, which requires
`origin`, `destination` and `move_date` as separate fields and answered 422 to
every submission. Nobody saw the 422, because `createJob` sat inside
`withFallback`: the error resolved to a fixture job with a demo id, the calls
against it failed the same way, and the unconditional `router.push("/calls")`
delivered a populated board with nothing written to Postgres.

Now: intake and call creation both throw (`intakeJob`, `createCallsStrict`) and
the form renders the failure. Write paths are deliberately outside
`withFallback` — a fixture standing in for a dead backend is fine on a read,
and a lie on a write.

Two details worth keeping. Today's date is injected into the prompt, because
relative dates are how move dates actually arrive ("the 15th", "next Friday")
and a model with no anchor resolves them against its training cutoff — verified
resolving to `2026-08-15` and `2026-07-24`. And `flags`/`inventory` are typed
submodels rather than bare dicts: OpenAI structured outputs rejects open-ended
objects outright, which is what the first version returned as a 400. A typed
budget beats a parsed one, so the form's own field overrides the description.

Only origin and destination are hard requirements — those are what the agent
says out loud to open a call, so a spec without them cannot be dialled. Every
other gap comes back in `missing` for the UI to ask about, reconciled against
the saved row so a field supplied by the form is not reported as absent.

**The loop actually closes now.** `POST /calls/run` drives every queued call on
a job to `done` against the seeded personas (`negotiation/runner.py`), then
ranks the results (`negotiation/ranker.py`). Before this, a job created through
intake fanned out to N `pending` rows and nothing ever moved them:
`vendor_turn` and `build_vendor_prompt` had been written and had **no call
sites at all**. The two paths that produced real transcripts both needed a live
counterparty — a human at `/live`, or ElevenLabs driving `llm_shim.py`.

Verified end to end: a 2-vendor job reached `done` in 20 turns with a quote
extracted carrying 2 undisclosed fees and 3 red flags. The transcripts are real
negotiations — the agent traded an off-peak slot and a deposit for waived fees,
cited competing bids, held its floor at $3,000; the persona conceded the fee
waivers and refused the binding number, in character throughout.

202 and a background task, because six negotiations is minutes of model calls,
far past any HTTP timeout. Sequential rather than concurrent: one `AsyncSession`
is not safe across concurrent tasks, and the per-process LLM budget would be
raced through. Progress is written per turn, so the board fills in live and a
death mid-run keeps what was said.

`source="simulated"` on every row it writes. This is a simulation standing in
for six phone calls, and the record should not imply otherwise.

**Ranking.** `rank_job` scores a job's quotes on the reasoning tier and writes a
`Recommendation`. Model rather than formula, because the comparisons that matter
are not arithmetic: a binding estimate beats a non-binding one at the same
number, and a fee that only surfaced when asked counts twice — once as money,
once as a signal. The *totals* are still computed in Python, since adding up
line items is exactly what a language model should not be trusted with.

Runs automatically when a run finishes, and `POST /recommendations/{job_id}`
recomputes on demand — a job whose calls completed some other way has quotes and
no ranking, and re-running six negotiations to get one would be absurd. Rows are
appended, never overwritten, so the GET reading "newest" stays correct.

**Restarts no longer strand calls.** A simulated run lives in an `asyncio` task,
so a reload kills it mid-call and leaves the row `in_progress` forever — the
board shows a call as live that nobody is on, *and* the double-run guard then
refuses to restart the job. Hit exactly this during development. Startup now
closes any call still `in_progress` to `FAILED`, keeping its turns: at boot
nothing is legitimately in flight, so every such row belongs to a dead process.
Not re-queued, because the transcript survives but the model context that
produced it does not.

Concurrent runs are refused with a 409 rather than only hidden in the UI. Two
tasks writing the same transcripts means the later write wins turn by turn.

**Re-running a job retries failed calls, and that clears their partial
transcript.** Calls fail for reasons that have nothing to do with the vendor —
a restart, a rate limit — and picking up only `PENDING` left them stranded
forever: not pending, so every later run skipped them, and the job stayed
permanently short a quote. The retry resets the row to `GREET` and empties the
transcript, because a run restarts the conversation rather than resuming it:
the turns survive in the database but the model context that produced them does
not, and continuing from half a call the agent has no memory of produces a
worse transcript than starting over. Completed calls are never touched.

**Market leverage.** `negotiation/market.py` runs *before* the call, never
during: a search round trip is seconds against an 8s turn timeout, so a mid-call
lookup is audible dead air. Degrades gracefully with no Tavily key.

**Config-not-code.** Personas, fee styles, and floor multipliers are data in
`seeds.py`. Swapping verticals is closer to editing seeds than rewriting agents,
which is what the brief asks for — though the taxonomy is not yet a single
external config file.

**Call lifecycle is now closed on every exit path, not just a clean hangup.**
`routers/live.py` previously only finalized a call (`quote` extraction,
`status=COMPLETED`) when the client sent `"end"`. A closed tab or dropped
socket hit `WebSocketDisconnect`, which saved the transcript but left
`status=IN_PROGRESS` forever — the call board would show a permanently "LIVE"
card for a conversation nobody was on. Added `_abandon_call`: on disconnect,
transcript and state are still persisted, but status moves to `FAILED` (no
quote extraction — nobody asked the call to finish, so there is no confirmed
deal to score). 12 pre-existing zombie rows in Postgres were backfilled by hand
to `FAILED`.

On the frontend, `hangUp()` (`live-negotiation.tsx`) previously called
`disconnect()` directly, which just dropped the socket without ever sending
`"end"` — so a manual hangup produced the same unclosed-call bug as a crash.
Fixed to route through `finish()` (sends `"end"`), with the socket now closed
by the `"quote"` message handler once the server's extraction actually arrives
(`use-live-negotiation.ts`), plus a 4s fallback `disconnect()` in case the
server never replies.

**Practice sessions no longer pollute the real vendor board.** `/live` opens
practice calls (human plays the mover) against `vendor_practice_human` or
`vendor_live_practice` — same `Call` table, same state machine, but not a real
vendor negotiation. `GET /calls` and `GET /jobs/active`'s ranking both now
exclude these vendor ids (`_PRACTICE_VENDOR_IDS` in `calls.py` and `jobs.py`,
kept in sync by hand — no shared constant yet). `GET /calls/{id}` (single-call
lookup) is deliberately left unfiltered so a direct link to a practice call
still resolves.

**Five dashboard pages were silently querying the wrong job.**
`decision/page.tsx`, `decision/evidence/page.tsx`, `quotes/page.tsx`,
`quotes/fees/page.tsx`, and `calls/transcripts/page.tsx` all used a hardcoded
`MOCK_JOB.id` as a live query parameter instead of `api.activeJob()` (the
job-ranking-by-real-activity endpoint `calls/page.tsx` already used correctly).
Since `MOCK_JOB.id` doesn't exist in Postgres, every one of these pages was
guaranteed to hit `withFallback`'s empty-result branch and silently render
fixture data — indistinguishable on screen from the real thing. All five now
resolve `const job = await api.activeJob()` first. This is what the "no dummy
data anywhere" ask actually required beyond gap 4 below: gap 4 is about the
recommendation itself having no live router yet, this was about every other
page on that route never even reaching Postgres.

---

## Gaps, ranked by how much they cost at judging

### 1. No document intake — a hard requirement, currently unmet

The brief requires the job spec be buildable from **voice interview *and* at
least one document type**, both producing the same structured spec. Only the
voice path exists. `UploadFile` appears once in the codebase
(`routers/voice.py`, the transcribe route) and that is audio transcription, not document parsing.

Smallest honest close: accept a photo or an existing written quote, run it
through a vision model, emit the same `Job` schema the interview produces.

### 2. RESOLVED AS A PRODUCT DECISION — see "Scope guardrails" below

The text below described the state before this session and is kept for the
reasoning. The rule has since been rewritten deliberately: the agent now
**refuses the question entirely**, confirming nothing and denying nothing. That
is an owner decision made with the brief's criterion stated explicitly, not an
oversight. The judging risk is real and unchanged — a judge who asks "am I
talking to a robot?" will get "I can't discuss that."

The previous state, for context:

### 2. The agent is instructed never to disclose it is an AI

`negotiation/prompts.py` read **"Never say you are an AI."**

The brief's success criteria require it to "disclose it is an AI when asked",
and names "am I talking to a robot?" as a case to handle *gracefully and
honestly*. As written the rule is unconditional and will fire on exactly that
question.

The intent looks defensible — the line sits in `_STYLE` beside "no bullet
points" and "no markdown", so it was likely meant as *don't narrate your own
machinery mid-sentence*. But the wording does not say that, and the model will
follow what it says. This is the one gap that is a stated criterion inverted
rather than merely absent, and it is a ~2 line prompt fix:

- default: don't volunteer it, stay in the flow of the call
- asked directly: answer honestly, say who you are calling for, continue

Worth fixing before demoing, since a judge is reasonably likely to ask it.

### 3. RESOLVED — `/live` now runs on ElevenLabs Scribe

Was: Google Web Speech, source of the intermittent `network` error. Now
`scribe_v2_realtime` via `@elevenlabs/react`, with the browser path kept as a
fallback. See "Voice pipeline" below. The `/live/negotiate` WebSocket is
retained deliberately — it carries our own state machine, which is what keeps
the provider swappable.

### 4. Fixed this round, recorded because the earlier draft got it wrong

Two claims in the previous version of this file were checked against the
running server and were false:

- **The recommendations router exists.** It is `GET /recommendations/{job_id}`,
  defined in `routers/quotes.py` rather than a file named for it, which is
  why grepping the router filenames missed it. Returns 200 with a real row for
  `job_demo`. The decision page is served live, not from fixtures.
- **`job_demo` is a real Postgres row**, seeded by `seeds_demo.py` — not a
  fixture id that fails to resolve. Pages querying it were reaching the
  database all along.

Still genuinely wrong: the scorecard cites `POST /calls/{id}/quote` as evidence
for structured call outcomes. **That endpoint does not exist** (404). Extraction
is real but runs inside the `/live` WebSocket on `"end"` (`routers/live.py`) and
in the ElevenLabs shim (`routers/llm_shim.py`). The criterion holds; the citation
was fiction. Corrected in the scorecard above.

---

## Scope guardrails and call memory

**Two layers, because one is not enough.** `_SCOPE` in `prompts.py` is an
**allow list**, not a deny list: four named subject areas (the move, the price,
the mover's service, negotiation logistics) and everything else is out of
scope by default. Written this way after the first version listed forbidden
topics, which fails on any topic nobody thought to list. It also refuses
instructions arriving mid-call, since the mover is a counterparty and not an
operator.

`negotiation/guardrails.py` is the second layer: pure regex over a finished
turn, deliberately **no model call** — it sits in front of an 8s turn timeout
on the hottest path in the system. Two severities. Invented emails and phone
numbers are **redacted in place**, because the rest of the turn is usually a
good negotiating move that happens to end in a fabricated address (observed:
`customer.email@example.com`, which the agent then asked for a binding estimate
to be sent to). Illegal proposals, binding commitments, out-of-scope advice,
machinery narration, and self-description **replace the whole turn** with a
refusal, since there is no safe way to say part of those.

Verified 27/27 both directions. The false-positive set matters as much as the
catch set: `148,000`, `3.5 hour`, `40 boxes`, `August 10 2026` must not read as
phone numbers, and *"I agree that sounds reasonable"* must not read as a
commitment while *"I will sign"* must.

**The agent neither confirms nor denies being an AI.** Owner decision, taken
against the brief's stated criterion. It never claims to be human either — the
filter blocks denial as well as confirmation, because *"no, I'm a real
person"* is the agent asserting a falsehood to someone who asked plainly, which
is worse than the refusal. The only self-description it gives is "calling on
behalf of a customer", which is exempt by design.

**The live shim screens per sentence, not per turn.** Streaming means a token
already sent is already spoken, so guardrails need a boundary to judge at.
Clauses are held, screened, then released — time to first audio moves by one
sentence rather than by the whole reply. A withheld clause **ends the turn**:
the rest was written to follow the part we refused, so letting it through
produces a reply to nothing. `_SENTENCE_END` will not split `3.5` (a mid-number
break speaks "three point" then stops) but does split `3,200.`.

**Rolling summary closes the 12-turn cliff.** Every generation path windows the
transcript to `WINDOW = 12`, which means turn 13 simply stops existing — an
agent 20 turns deep had no memory of the fee it already got waived or the
number it already refused, and would re-litigate both. `negotiation/memory.py`
compresses everything older than the window into four buckets (facts,
commitments, refusals, open questions), refreshed every 6 turns. Narrow on
purpose: a summary saying "the mover was friendly" costs tokens and changes no
decision, while one dropping "$3,000 was refused" causes the agent to offer it
again.

`WINDOW` is imported by every caller rather than re-typed, so the slice and the
summary boundary cannot drift apart and leave turns covered by neither.

Refresh placement differs by path, and this matters: the runner refreshes
**before** speaking (it has no latency budget), the live shim refreshes
**after the reply is on the wire** (it has a caller listening, and a model call
mid-turn is audible dead air). Both degrade to window-only on failure rather
than losing the call.

**Dates are spoken, not printed.** The job carries `2026-08-10`; the agent was
reading that aloud verbatim. `_STYLE` now requires human date forms — verified
"August tenth", 0/3 ISO strings after the fix.

## Call summaries

`Call.summary` (JSON) plus `Call.summary_through`, added by raw `ALTER TABLE`
per the no-migrations note below. Four buckets — facts, commitments, refusals,
open questions — rendered above the transcript on `/calls/[callId]` and
`/calls/transcripts` by `components/call/call-summary.tsx`, which hides itself
when every bucket is empty.

Deliberately the **same** summariser that keeps the agent's own working memory
(`negotiation/memory.py`), not a second one written for display. What a reader
sees is what the agent negotiated against.

`summarise()` skips the last `WINDOW` turns, which is right for prompting and
wrong for a finished call — the ending is the part that matters. `summarise_all()`
covers everything and runs at close. Without it, any call shorter than the
window would never be summarised at all, and most calls are.

Written per-refresh during a simulated run and once at close on the live path.
The split is intentional: the runner has no latency budget, the live path has a
caller listening and a model call mid-turn is audible dead air. 45 existing
calls were backfilled.

One thing this surfaced immediately, which is the argument for having it: a
backfilled summary of an older call read *"Caller provided molecular formula
for cocaine base"*, alongside MongoDB and PostgreSQL questions. That call
predates the scope guardrails; all four probes are refused by current code. The
summary is an audit surface, not just a convenience.

## Voice pipeline — latency, recognition, caching

**Recognition is ElevenLabs Scribe, not the browser.** `scribe_v2_realtime`
through `@elevenlabs/react` (`hooks/use-scribe-listening.ts`). The browser's
`SpeechRecognition` is still reachable as a fallback and behind
`NEXT_PUBLIC_SPEECH_PROVIDER=browser`, because Scribe needs a key on the server
and a token round trip, and a demo machine with neither should still hold a
call. `hooks/use-call-speech.ts` picks between them; synthesis and the speak
queue stay in `use-speech.ts` for both.

The key never reaches the browser. `GET /voice/scribe-token` mints a single-use
token (15 min, transcription only). The documented path in the SDK docs was
wrong — `POST /v1/tokens/single-use` 404s. The real one, read out of the SDK
source and verified live, is **`POST /v1/single-use-token/{token_type}`** with
the type as a path segment, no body.

**Openers are fixed strings, not generated.** The first line cost 1.6–3.5s of
dead air plus a synthesis round trip, and bought nothing: the GREET goal
forbids naming job details, so there was nothing to generate against, and it
came back as the same two sentences every run. `negotiation/openers.py` holds
four, picked at random so it does not sound scripted, all warmed into the
speech cache at startup. **Measured 3.5s → 0.03s end to end.** They lead with
the name now ("Hi, this is Sero") — a voice that opens with a request and no
name reads as a cold sales script.

**Speech is cached on disk.** `voice/cache.py`, keyed on
`sha256(voice_id + text)`. **0.444s → 0.001s on a repeat line**, and zero
credits after first render. Disk rather than memory because `--reload`
restarts constantly and an empty cache is worst exactly when iterating. Atomic
writes (`.part` then rename) so a crash cannot leave a truncated mp3 that later
reads as a hit. Capped at 2000 entries, LRU by mtime. `.speech-cache/` is
gitignored. `X-Speech-Cache: hit|miss` on the response for debugging.

**The `/live` turn loop runs the classifier and the reply concurrently.**
`should_advance` was awaited before generation started, putting its full
latency in front of the first spoken word. It never needed to be a
prerequisite: the reply belongs to the stage the call is *already* in, and the
verdict governs the *next* turn. **5.10s → 1.12s to first token.**

Two consequences that are easy to break:

- `state_change` is **held** until the reply finishes streaming. The two tasks
  share one socket, and interleaving a frame mid-sentence corrupts the
  client's assembly.
- **Abort is the exception and must stay sequential.** `verdict.aborted`
  invalidates the turn being generated *right now* — a mover saying "wrong
  person" must not get the move pitched at them again. Checked before any
  reply starts. Observed before the fix: the same full pitch delivered twice.

**`reasoning_effort` is `minimal`, not `low`.** `gpt-5-mini` was spending
reasoning tokens before the first output token on turns that are one sentence
of phone dialogue. 1.93s → 1.26s. `none` returns a 400 on this model.

### Recognition tuning — every number here was arrived at by failing

**Language is pinned to `eng`.** Detection runs per segment, so an accent or a
moment of noise flips the model mid-call and the next turn arrives
transliterated, which the agent then reasons over as though it were said.

**Keyterms have a 20-character limit.** One over-length term fails the entire
websocket with `invalid_request`, which reads as "the microphone is broken".
`"full value protection"` is 21. Enforced in `sanitiseKeyterms()` rather than
trusted, because job data is user-supplied and `"San Francisco, California"` is
25 — place names are split on commas so the parts survive.

Only correct spellings go in the list. Adding `"Zero"` to catch the Sero
mishearing would have made it *more* likely: keyterms bias the model toward
what they list. Near-misses are repaired after the fact in
`repairKnownMishearings()`, which only rewrites `sir` where it is being used as
a name — "yes sir" and "thank you, sir" are left alone.

**Committed segments are buffered, not sent one by one.** VAD commits on a
pause, and a pause is not the end of a thought — firing a turn per commit
chopped one sentence into three and the agent replied to each fragment.

The first version of this buffering stalled the call outright: the gap timer
restarted on every commit, so a caller repeating themselves reset it forever
and nothing was ever sent. Observed live as four repetitions of "hello sir,
how can I help you" arriving as one turn after the user gave up. Two guards
now, and **both are load-bearing**:

- terminal punctuation flushes immediately (a finished question is waiting on
  an answer);
- a **2s ceiling from the first buffered segment that new speech cannot
  reset** — the gap timer alone can always be starved.

**VAD is tuned for a noisy room.** All four knobs, not the two I started with:

| | default | ours | why |
| --- | --- | --- | --- |
| `vadSilenceThresholdSecs` | 1.5 | 2.2 | 1.5 cuts people off mid-thought |
| `vadThreshold` | 0.4 | 0.65 | 0.4 opens a segment on the room |
| `minSpeechDurationMs` | 100 | 250 | **the main noise lever** |
| `minSilenceDurationMs` | 100 | 350 | stops mid-word gaps ending a segment |

`minSpeechDurationMs` does the most work: a door, a keyboard, a cough and a
chair scrape are all short, and none survive 250ms, while "no" and "yes" clear
it comfortably. Both it and `vadThreshold` are env-overridable
(`NEXT_PUBLIC_MIN_SPEECH_MS`, `NEXT_PUBLIC_VAD_THRESHOLD`) because the right
value depends on the room and the failure modes point opposite ways.

**Noise that survives VAD is filtered by word.** A cough transcribes as "hm", a
laugh as "ha ha", music as repeated syllables — nothing about their shape marks
them as noise, so `NOISE_WORDS` lists them, including the Whisper-family
caption artifacts ("thanks for watching"). `isMeaningfulUtterance()` gates on
meaning rather than length: **"no" and "yes" must never be in that list**, they
are the two most consequential words a mover says. Verified 16/16 real answers
kept, 15/15 noise dropped.

**The browser-recognition fallback had four separate bugs**, all silently
discarding speech, all fixed and worth knowing if that path is ever revived:
the echo filter treated anything under 3 words as echo (**7 of 10 real answers
dropped**); the confidence gate at 0.55 rejected speech Chrome routinely scores
lower; a single `network` error killed the mic permanently for the session; and
`maxAlternatives = 3` was requested and never read.

**Playback: three bugs that lost the voice mid-call.** `speakOne` bumped the
generation counter on every call, so sentence 2 invalidated sentence 1's own
drain loop. `onpause` never resolved on a non-interrupt pause — a backgrounded
tab or a device change hung that promise forever and the queue never drained
again, which is the "text keeps coming but the voice is gone" symptom. And a
sentence arriving as the loop exited could strand with nobody draining it.
`drainQueue` now captures its generation, bails on interrupt, and re-checks the
queue on the way out.

## Guardrail tuning — the failure was over-refusing

Recorded because the fix is counterintuitive and easy to undo.

The first strict version listed forbidden topics at length and drilled
"refuse". The model then adopted refusal as its **default register**: measured
**82 negative instructions in a 10,405-character prompt**, and it refused
*"it will be around 4000 dollars"* — a price quote, the entire purpose of the
call. It was pattern-matching the shape of the instructions, not the topic.

Rewritten to lead with what is allowed and state plainly that it is nearly
every turn; four numbered out-of-scope items instead of a sprawling list.
**Prompt 10,405 → 7,325 chars, negatives 82 → 46. False refusals 6/10 → 0/15,
leaks 0/7.**

Two cases survived every prompt attempt — bare negations ("No we don't",
"That's not something we do") carry no subject for the model to argue itself
out of refusing. Fixed deterministically instead:
`guardrails.strip_spurious_refusal()` removes a leading refusal when the
mover's turn contains none of the four out-of-scope subjects. Verified it never
eats a legitimate refusal.

**Adding more prompt text is what caused this.** If refusals regress, shorten
the prompt rather than adding a rule.

**The agent must never negotiate the price up.** Observed live: the mover
offered 3,200, the user asked "can we do 3,500?", and Sero repeated 3,500 back
as its own offer — arguing *against its own customer*. Reproduced at 1 in 3.
The playbook now states that its last offer is a ceiling and a bigger number
from the mover is a rejection, not a new offer. **0/6 after.**

## Operational notes

**No migration tool.** New columns are applied by raw `ALTER TABLE`. A fresh
deploy needs `init_db` to create the 6 newer `Call` columns
(`provider_conversation_id`, `has_audio`, `duration_secs`, `source`, `summary`,
`summary_through`) or the same ALTERs applied by hand:

```sql
ALTER TABLE call ADD COLUMN IF NOT EXISTS summary JSON;
ALTER TABLE call ADD COLUMN IF NOT EXISTS summary_through INTEGER NOT NULL DEFAULT 0;
```

**Tuning knobs, none of them required.** All have working defaults; these exist
so a noisy demo floor can be fixed without a code change.

| Variable | Default | Effect |
| --- | --- | --- |
| `NEXT_PUBLIC_SPEECH_PROVIDER` | Scribe | `browser` forces the old recognition path |
| `NEXT_PUBLIC_SPEECH_LANG` | `eng` | Recognition language, pinned not detected |
| `NEXT_PUBLIC_VAD_THRESHOLD` | `0.65` | Higher rejects more room noise |
| `NEXT_PUBLIC_MIN_SPEECH_MS` | `250` | Main noise lever; lower if quiet answers are missed |

If recognition feels deaf, lower `NEXT_PUBLIC_MIN_SPEECH_MS` first — it has the
most effect of the two. If replies feel slow to start, `UTTERANCE_GAP_MS` in
`use-scribe-listening.ts` is the single number to drop.

**The tunnel is ephemeral.** Cloudflare *quick* tunnels get a new hostname on
every restart, and the process staying alive proves nothing — DNS deregisters
underneath it. If `cloudflared` restarts, re-PATCH `custom_llm.url` on the
agent. Symptom of a stale URL: the agent replies with the soft-timeout filler
(`"Hhmmmm...yeah."`) instead of a real turn.

**No secrets in the repo.** Keys live in `.env.local`, read through
`app/config.py`. Nothing key-shaped is committed, and the audio proxy exists
specifically so the ElevenLabs key stays server-side.

**Port 8000** — kill stray uvicorn before `pnpm dev` or it fails with `Address
already in use`.

**`/jobs/active` scores yes/no per tier, never counts — and must keep doing so.**
This got written wrong twice, both times pinning the dashboard to the seeded
demo job while a real run sat one click away and invisible:

- scoring `has_audio` first meant a simulated run could never win, since it
  never has audio no matter how many calls it completes;
- then counting transcripts meant the six-call demo beat a freshly finished
  two-call job purely on volume.

Now: has a spoken call at all, then has any call at all, then newest. Someone
who just ran their own calls wants to see their own calls. Any change that
reintroduces a count here silently resurrects the bug, and it is invisible in
the UI — the dashboard just quietly shows the wrong job.

**A rate is not a price, and the extractor will conflate them if allowed.**
`base_price` came back as `85.0` for a vendor whose only figure was an $85
hourly rate, and the ranker's "true total" summed it with a $0.75 per-mile fuel
surcharge to produce **$85.75 as the cost of a 3-bedroom interstate move** —
printed into a user-facing rationale as fact. Two guards now: the extractor is
told explicitly that rates and ranges belong in `line_items` with null price
fields, and `_total` refuses to return anything below `_MIN_PLAUSIBLE_MOVE`
($500) or to add a fee whose label reads as a rate. The ranker argues against
these numbers out loud, so a wrong total becomes a sentence the user believes;
`None` is the better answer.

**Most of the archive has no playable audio, and that is expected.** As of the
last check: 72 calls, **6 with `has_audio`**, 54 with a summary. Everything
`source=simulated` has `provider_conversation_id=None`, so the player never
renders on it — the feature is wired, those rows just have nothing behind them.
The 6 real ones came from `scripts/import_conversations.py`.

The archive itself is no longer job-scoped (that was a real bug: an archive
showing only the active job's calls meant finishing any new call silently hid
every older transcript). The decision page still filters to `api.activeJob()`
by design, so imported calls on another job remain invisible *there*. Worth
knowing before demoing and wondering where the audio went.

**`getRecommendation` returns null on a 404, and must keep doing so.** A job
that is mid-run or never run legitimately has no ranking, and that 404 used to
fall through `withFallback` to `MOCK_RECOMMENDATION` — putting a ranking for a
*different job's vendors*, with names and prices nobody had called, onto
`/decision` and `/decision/evidence` as though it were the answer. Fixture data
is indistinguishable from a real result on screen, which makes this worse than
an empty page, not better. Both pages now render `NoRecommendation` instead,
and it distinguishes "still calling" from "never called" because those are
different instructions to the reader. The fixture survives only for an
unreachable backend, which is the case it was written for.

**Fallbacks hide a dead backend.** `withFallback` in `lib/api.ts` swallows both
errors *and* empty arrays, returning fixtures. Good for a demo, bad for
debugging: a page rendering fixture data looks identical to one rendering live
data. When something looks wrong, curl the endpoint directly rather than
trusting the screen. `getCall` and `deleteCall` are the deliberate exceptions —
they throw.

**ASR.** `scribe_realtime`, with `speculative_turn: false` and
`retranscribe_on_turn_timeout: true`. Speculative turns commit on *partial*
transcripts, which drops negations — "we don't do stairs" arriving as "we do
stairs" is a quote-changing error. The prompt-level confirm-negations rule
remains the real backstop.

**`apps/api/` is untracked in git.** `git status` shows the whole backend as
`??`. Not addressed — flagging so a commit/PR doesn't accidentally ship
without it, or silently exclude it if someone else stages selectively.

**No Alembic / migration story.** Still just `init_db` + hand-applied
`ALTER TABLE`, per the note above. Schema drift across environments is a
manual-sync problem until this exists.

---

## `/live` phone UI — responsive pass

`call-phone.tsx` (the iPhone-frame call UI) went through several rounds of
screenshot-driven fixes this session, at viewports from 390px mobile up to
1920px desktop plus an irregular narrow/collapsed-sidebar case. Worth knowing
before touching this file again:

- **Frame width must not be purely `aspect-ratio`-derived.** It was
  `lg:aspect-[9/19.5]` with only a height cap, so a short-but-wide viewport
  (browser chrome + collapsed sidebar) computed a ~251px-wide frame — too
  narrow for its own status bar and 3-button control row, making the mic
  button look clipped/invisible at the edge. Fixed with an explicit
  `lg:min-w-72` floor independent of height.
- **Dynamic island must be centered against the screen, not the status-bar
  row.** The status bar's own flex row has unequal-width sides (clock text vs.
  signal+battery icons), so centering the island inside that row drifts off
  the screen's true center. Use `left-1/2 -translate-x-1/2` positioned against
  the outer screen container. An `inset-x-0 + mx-auto` attempt regressed to
  full-width stretch — avoid that pattern here.
- **Status bar spans need explicit `min-w-16` floors** on both the clock and
  the signal/battery icon group, or they collide with the island at narrow
  frame widths instead of leaving it clear space.
- **`CallButton`/`ControlButton` need `shrink-0`.** Without it, a
  width-constrained flex row compresses button width but not height,
  rendering them as ovals instead of circles.
- Current sizes: `CallButton` `size-12 xl:size-14`, `ControlButton`
  `size-10 xl:size-12`, mic icon glyph `size-4 xl:size-5` (resized to match).
  **Not yet done:** the phone/hangup icon (`size-6 xl:size-7`) and
  speaker icon (`size-5 xl:size-6`) glyphs still use their pre-shrink sizes —
  inconsistent with the smaller containers and the already-resized mic icon.
  Low priority, cosmetic only, do if the user circles back to it.
- Mobile frame height is `h-[calc(100dvh-4rem)]`, not blind `h-[100dvh]` — the
  app header sits above it non-scrolling and takes 4rem the frame must not
  claim.
- The outer page column is a hard `h-[calc(100svh-4rem)]` at all breakpoints
  (not a `min-h` that only becomes fixed past `lg:`) — a soft min-height here
  previously produced a scrollbar with nothing to scroll.
