'use strict';
/**
 * Optional second opinion. Only used when ANTHROPIC_API_KEY is set AND the rules engine
 * could not read any policy criterion (an unfamiliar rule type). Output is re-validated,
 * so a bad model reply can never produce an invalid response.
 */
const { validate, normalize } = require('./engine');

const SYSTEM = `You are the decision unit of a campus placement office.
Rules: a FINAL policy replaces its DRAFT. An OFFICIAL CORRECTION replaces the earlier record.
Unofficial messages, rumours and claims are not evidence. A proven disqualifier is enough for "ineligible".
If evidence is missing, or two records of equal authority conflict, answer "insufficient_info".
Cite the SMALLEST set of document ids (1-5) that proves the answer: the governing policy plus the
official record(s) for each criterion (or just the policy and the disqualifying record).
Reply with JSON only: {"decision":"eligible|ineligible|insufficient_info","evidence":["D1","D3"]}`;

async function askModel({ question, documents }) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const docs = normalize(documents);
  const body = {
    model: process.env.LLM_MODEL || 'claude-sonnet-5-5',
    max_tokens: 300,
    system: SYSTEM,
    messages: [{ role: 'user', content: `Question: ${question}\n\nDocuments:\n${docs.map((d) => `[${d.id}] ${d.text}`).join('\n')}` }],
  };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = (data.content || []).map((b) => b.text || '').join('');
    const parsed = JSON.parse(text.replace(/```json|```/g, '').trim());
    const out = { decision: parsed.decision, evidence: parsed.evidence };
    return validate(out, documents) ? out : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { askModel };
