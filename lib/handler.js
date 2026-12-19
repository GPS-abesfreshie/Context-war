'use strict';
const { decide, validate } = require('./engine');
const { askModel } = require('./llm');

/** Shared by the local server and the serverless function. Returns {status, body}. */
async function handle(payload) {
  const p = payload || {};
  const question = p.question ?? p.query ?? '';
  const documents = p.documents ?? p.docs ?? p.records;
  const explain = p.explain === true;
  const n = documents && typeof documents === 'object' ? Object.keys(documents).length : 0;
  if (!n) {
    return { status: 400, body: { error: 'Send JSON with "question" and "documents" (an array of {id, text}).' } };
  }
  try {
    let out = decide({ question, documents });
    if (out.unparsed) {
      const second = await askModel({ question, documents });
      if (second) out = { ...out, ...second, reasoning: [...out.reasoning, 'Model second opinion used (criteria not readable by rules).'] };
    }
    if (!validate(out, documents)) {
      // last-resort: keep the contract valid
      const first = (Array.isArray(documents) ? documents : Object.keys(documents).map((k) => ({ id: k })))[0];
      out = { decision: 'insufficient_info', evidence: [String(first.id ?? first)], reasoning: ['Could not build a valid answer.'], trace: [] };
    }
    const body = { decision: out.decision, evidence: out.evidence };
    if (p.case_id != null || p.caseId != null || p.id != null) body.case_id = p.case_id ?? p.caseId ?? p.id;
    if (explain) { body.reasoning = out.reasoning; body.trace = out.trace; }
    return { status: 200, body };
  } catch (e) {
    return { status: 400, body: { error: e.message } };
  }
}
module.exports = { handle };
