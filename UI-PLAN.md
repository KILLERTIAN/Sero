# Sero — Master UI/UX Plan

Derived from the ElevenLabs "The Negotiator" challenge brief. Every screen below
traces to a stated success criterion; the criterion is named so nothing gets
built that the judges are not looking for, and nothing they *are* looking for is
missing.

## The seven success criteria

| # | Criterion (from brief) | Surfaced by |
|---|---|---|
| C1 | Closed loop: intake → calls → negotiation → ranked recommendation | Global flow + progress rail |
| C2 | One job spec, built by **voice interview + ≥1 document type**, user-confirmed, reused verbatim | `/new` (Estimator) |
| C3 | Live calls vs **≥3 distinct negotiation styles**, quotes structured + fees itemised | `/calls` (Caller) |
| C4 | **≥1 negotiation where price/terms move mid-call** because of leverage | Leverage moment UI |
| C5 | AI disclosure + honesty constraints; friction handled gracefully | Trust panel + honesty ledger |
| C6 | Every call ends in a **structured outcome** (quote / callback / decline) | Call outcome chip |
| C7 | Final report ranks all quotes, **cites transcript evidence**, plain-language reasoning | `/decision` |

**Status legend:** ✅ built · 🟡 partial · ❌ missing

---

## Gap analysis of what exists today

| Area | Status | Gap |
|---|---|---|
| Landing page | ✅ | — |
| Call board (parallel) | ✅ | Outcome chips missing (C6) |
| Live console + transcript | ✅ | No evidence citation anchors (C7) |
| Quote comparison | ✅ | No market benchmark / 30% red-flag rule (C3) |
| Decision report | 🟡 | Does not cite transcript quotes (C7) |
| Intake | 🟡 | **Text only. No voice interview, no document upload (C2)** |
| Negotiation leverage moment | ❌ | **Nothing shows price moving mid-call (C4)** |
| AI disclosure / honesty | ❌ | **Not surfaced anywhere (C5)** |
| Vendor research dossier | ❌ | Past rates, sources, drafted strategy |
| Config-driven vertical | ❌ | Brief wants vertical as config, not code |

The three ❌ rows are graded requirements. They are the priority.

---

## Screen-by-screen plan

### 1. `/new` — The Estimator (C2)

Three intake paths converging on one confirmed JSON spec.

```
┌─────────────────────────────────────────────────┐
│  How should we build your job spec?             │
│  ┌───────────┐ ┌───────────┐ ┌───────────┐      │
│  │ 🎙 Voice   │ │ 📄 Upload │ │ ⌨ Type    │      │
│  │ interview │ │ documents │ │ it out    │      │
│  └───────────┘ └───────────┘ └───────────┘      │
├─────────────────────────────────────────────────┤
│  ● Live interview          [waveform]  0:42     │
│  Sero: How many flights of stairs at pickup?    │
│  You:  Three, no elevator.                      │
├─────────────────────────────────────────────────┤
│  SPEC BUILDING          ← fills in as you talk  │
│  Rooms 2br ✓   Stairs 3 ✓   Boxes ~42 ✓         │
│  Long carry — not asked yet                     │
└─────────────────────────────────────────────────┘
```

- **Voice interview** — ElevenLabs Agents session; asks what a professional
  estimator asks. Spec fields populate live so the user watches it fill.
- **Document upload** — photos / existing quote / inventory PDF → vision parse →
  **same** schema. Show extracted-vs-confirmed diff.
- **Confirmation gate** — an explicit "This is my job. Start calling." step. The
  brief requires user confirmation *before any calls*; make it a hard gate, not
  a checkbox.
- **Completeness meter** — "Spec 8/11 complete. Missing fields are where quotes
  blow up." Directly attacks the 40% sight-unseen stat.

### 2. `/calls` — The Caller (C3, C6)

Keep the parallel board — the brief requires parallel gathering.

Additions:
- **Negotiation-style badge** per vendor card (Stonewaller / Lowballer /
  Upseller / Straight shooter). Proves ≥3 distinct styles at a glance.
- **Structured outcome chip** on every finished call: `Itemised quote` /
  `Callback committed` / `Declined to quote`. No call may end unlabelled (C6).
- **Friction markers** inline in the transcript: interruption, evasion,
  "someone will call you back", "are you a robot?".
- **Identical-spec proof** — a "same spec sent to all 6" indicator, since the
  brief demands the job be described identically every time.

### 3. Leverage moment — The Closer (C4) ← *highest-value missing piece*

This is the single most graded interaction. It deserves a dedicated visual.

```
LEVERAGE APPLIED                        0:74
  Sero cited: Harbor's binding $1,240
        ↓
  BudgetVan  $1,180 ──────────► $940
                     −$240 in 3 rounds
  Won: stairs fee waived · fuel waived · deposit 40%→20%
```

- Price ladder animating down as each counter lands.
- Each drop **labelled with the lever that caused it** — proving the price moved
  because of gathered leverage, not a script.
- Round counter, concessions list, walk-away marker.

### 4. Trust & honesty panel (C5) ← *missing, and it is a stated criterion*

A persistent, inspectable record:
- **AI disclosure** — show the exact moment the agent identified itself, and its
  scripted-but-graceful answer to "am I talking to a robot?"
- **Honesty ledger** — every competing quote used as leverage links to the real
  call that produced it. Visually proves no invented bids.
- **Constraint list** — what Sero is forbidden to do (invent inventory, fake a
  bid, misrepresent the job), shown to the user as a guarantee.

### 5. `/vendors/[id]` — Research dossier (your ask, supports C3/C4)

Per-organization depth, feeding the negotiation:
- Past/benchmark rates found, **with sources cited** (FMCSA, moveBuddha).
- BBB complaint volume, licence/USDOT status.
- Drafted opening, target, and walk-away numbers.
- Predicted counterparty style + the levers most likely to work on it.

### 6. `/quotes` — Comparison (C3)

- **Market benchmark band** behind the price column — where a fair price sits.
- **30%-below-market red flag** rendered explicitly as a warning, per brief.
- Fee itemisation always visible, not hidden behind a click.

### 7. `/decision` — Final report (C7)

- Ranked list with plain-language reasoning ✅ (exists).
- **Add: evidence citations.** Each claim links to the transcript line and
  timestamp that supports it. "Cites transcript evidence" is explicit in C7.
- Recording playback per call.
- Exportable summary.

---

## Cross-cutting

**Vertical as configuration (brief: "config file, not rewriting agents")**
One `vertical.config.ts`: job-spec taxonomy, price benchmarks, red-flag rules,
negotiation levers, vendor personas. Swapping movers → auto body should be a
config swap. This is called out in the brief and is currently hardcoded.

**Design system**
- 16px base type scale (in progress).
- Tactile depth: soft bevels, layered shadows, floating rounded nav.
- Lime reserved exclusively for "live call" — never decorative.
- Colors only via CSS tokens; no hex in components.

**Quality floor**
Responsive 320→1920, light + dark, keyboard navigable, reduced-motion honored,
no horizontal overflow. Verified in-browser, not assumed.

---

## Build order

**P0 — graded requirements currently missing**
1. Leverage moment visualization (C4)
2. Trust / AI-disclosure panel (C5)
3. Voice interview + document intake (C2)
4. Structured outcome chips (C6)
5. Transcript evidence citations in report (C7)

**P1 — strengthens graded areas**
6. Negotiation-style badges (C3)
7. Market benchmark + 30% red-flag rule (C3)
8. Vendor research dossier

**P2 — polish**
9. 16px type scale rollout
10. Tactile depth + floating nav
11. `vertical.config.ts` extraction

P0 items are what a judge checks against the rubric. Polish that leaves a
criterion unmet scores worse than plain UI that meets all seven.
