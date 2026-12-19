# AI usage log

**Project:** Placement Eligibility Engine (Context War entry)
**AI assistant:** Claude (chat interface, with a code sandbox for running tests and screenshots)
**Principle:** the AI drafted; every behaviour that matters was fixed by a stated rule from the brief, checked by a test, and kept or rejected on evidence.

## 1. Brief given to the AI

The author supplied the full Context War task text and asked for: the finished project, an AI usage log file, a professional feel,
easy use for anyone, and a mechanical theme (gears, levers).

The scoring rules shaped every later decision: 40 points for the decision, 60 for evidence with a penalty for extra IDs,
invalid responses score zero, and judges look at product judgment, prompting and polish.

## 2. Decisions and how they were reached

| # | Question | Options weighed | Decision and reason |
|---|---|---|---|
| 1 | Rules or LLM as the core? | LLM per request; rules engine; hybrid | **Rules engine as the core.** The brief's logic is explicit (final beats draft, correction beats record, one disqualifier is enough). Rules are deterministic, instant, free, and cannot invent a document ID. A model is only a fallback when no criterion can be read, and its output is re-validated. |
| 2 | How to score well on evidence? | Cite everything relevant; cite the minimum | **Cite the minimum proof.** The formula `120 × matches ÷ (submitted + expected)` punishes extras. Eligible = policy + one record per criterion; ineligible = policy + the one failing record only. |
| 3 | Unknown packet shape | Assume `{id,text}`; accept variants | **Accept variants** (array or map, `title`/`body`/`type` fields read as text) because the hidden tests are not visible. |
| 4 | Never return an invalid response | Trust the engine; validate at the edge | **Validate at the edge.** Duplicate/unknown/missing IDs or more than five invalidate a response, so the handler checks and falls back to a valid `insufficient_info`. |
| 5 | Equal-authority records with different dates | Always conflict; newer wins | **Newer dated official record wins; same authority with the same (or no) date conflicts.** Matches "a single changed fact reverses the answer". |
| 6 | Visual direction | Cream/terracotta or black/neon defaults; brass-and-steel machine | **Brass and gunmetal, verdigris/brick/amber lamps.** Chosen to fit the mechanical brief and avoid the common generated-page look. One memorable element: a lever that is pulled to run the case, with a gear train that speeds up while working. |
| 7 | Show the reasoning? | Hide it; show it | **Show it.** Each record card is tagged (in-force policy, draft ignored, unofficial ignored…) and cited cards get a stamp, so a user can see why the answer came out as it did. |

## 3. Prompts and steering moments

1. **Initial brief** (author): the task text plus the four product requirements above.
2. **AI plan:** a seven-stage pipeline (normalize → classify → supersede → extract → resolve → decide → cite). The author's rules were turned into test cases first (demo case, correction flips, misleading message, conflict, missing evidence, other drive/student).
3. **Test-driven corrections.** The first run passed 10 of 12 cases. The failures drove three fixes rather than being worked around:
   - A corrected value after a semicolon ("recorded as 6.5; the correct value is 7.4") was split off from the CGPA keyword. Fix: keep semicolons inside correction sentences and read numbers in a window after the keyword, skipping values introduced as old.
   - A correction that did not name the student was ignored. Fix: a correction inherits the student link from the record it amends.
   - "Backlogs: all cleared" was not understood as zero. Fix: widened the backlog patterns, then added a title/body packet case.
4. **Robustness pass:** tried object-map packets, title/body documents, later-dated transcripts, a revised policy and a draft-only packet.
5. **UI review:** rendered desktop and mobile screenshots. Changes made after looking: smaller header gears on phones, and records that were not needed now read "not needed" instead of "Official record".

## 4. What was verified, and what was not

| Check | Result |
|---|---|
| `npm test` (12 reasoning cases incl. the brief's demo) | 12 / 12 pass |
| Live `POST /api/context-war` with the demo packet | `eligible`, `["D1","D3","D5"]` |
| Console runs a case end to end (desktop and mobile viewport) | Works; no script errors |
| Optional model fallback | **Not exercised** (no API key in the build environment). It is guarded and re-validated, and is off by default. |
| Hidden test packets | **Not seen.** Phrasing outside the supported patterns may be missed; see "Known limits" in the README. |

## 5. Author's steering notes

Use this section to record your own edits after the first build, for example:

| Date | What you changed or rejected | Why |
|---|---|---|
| | | |
| | | |

Good entries are specific: a phrasing you added to the engine after a failing case, a design element you cut, a default you disagreed with.
