# Placement Eligibility Engine (Context War)

An agent for a fictional campus placement office. Given a question and a packet of short records, it decides
whether a student qualifies for a drive and cites **the fewest records (never more than five)** that prove it.

* **Console:** open `/` — choose a sample candidate, pull the lever, read the decision.
* **API:** `POST /api/context-war`
* **Zero dependencies.** Node 18+.

## Run it

```bash
npm start            # http://localhost:3000
npm test              # 12 reasoning cases
```

## API

Request

```json
{
  "case_id": "demo",
  "question": "Does Asha qualify for the Nexa drive?",
  "documents": [
    { "id": "D1", "text": "Nexa requires a CGPA of at least 7.0 and zero active backlogs." },
    { "id": "D2", "text": "Draft: Nexa requires a CGPA of at least 7.5." },
    { "id": "D3", "text": "Asha has a 7.2 CGPA." },
    { "id": "D5", "text": "Official record: Asha has no active backlogs." }
  ]
}
```

Response

```json
{ "decision": "eligible", "evidence": ["D1", "D3", "D5"], "case_id": "demo" }
```

* `decision` is `eligible`, `ineligible` or `insufficient_info`.
* `evidence` is 1–5 distinct IDs that exist in the packet. The engine validates this before every reply and
  falls back to a valid `insufficient_info` answer rather than send an invalid one.
* Add `"explain": true` to also get `reasoning` (a tape of pass/fail/gap lines) and `trace` (how each record was treated).
* Packets may be an array of `{id, text}` (extra fields such as `title`, `type`, `date` are read as text) or an `{id: text}` map.

## How the decision is made (`lib/engine.js`)

| Step | What happens |
|---|---|
| Classify | Each record is a policy, an official record, an official correction, or unofficial (chat, rumour, claim). Policies are final or draft. |
| Supersede | "replaces/supersedes/corrects Dx" and "superseded by Dx" retire documents. A newer final policy retires an older one. Drafts never govern. |
| Scope | Only the policy for the drive named in the question, and only records about the student named in it. A correction inherits the student of the record it amends. |
| Extract | Criteria from the live policy; facts from live official records. Values introduced as "was / recorded as / previously" are skipped. Supported: CGPA, active backlogs, attendance %, Class 10 %, Class 12 %, branch. |
| Resolve | Per criterion: pass, fail, missing, or conflict. Highest authority wins, then the latest date. Equal authority with different values is a conflict. |
| Decide | Any proven fail → `ineligible`. Otherwise any gap or conflict → `insufficient_info`. Otherwise `eligible`. |
| Cite | Policy record + official record per criterion (a failing case cites only the failing criterion). |

Optional: if `ANTHROPIC_API_KEY` is set and the rules cannot read *any* criterion in the policy, a model gives a
second opinion. Its answer is re-validated against the same contract. Without a key this path is skipped.

## Deploy

* **Render / Railway / Fly:** start command `node server.js` (`render.yaml` included). Health check: `/health`.
* **Vercel:** `vercel --prod`. `public/` is served statically and `api/context-war.js` is the function.

## Known limits

* Criteria outside the supported list are ignored unless the optional model path is enabled.
* Records are parsed from natural-language text with patterns; very unusual phrasing can be missed. Add cases to `test/cases.js` and a pattern in `CRITERIA` to extend it.
* `AI_USAGE_LOG.md` (project root) documents how the project was built with AI assistance. It is not shown on the website.
