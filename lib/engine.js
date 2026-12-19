'use strict';
/**
 * Context War engine — deterministic eligibility reasoning.
 *
 * Pipeline (the "gear train"):
 *   1. normalize   – accept many packet shapes, give every record an id + text
 *   2. classify    – policy / record / correction; draft vs final; official vs unofficial
 *   3. supersede   – explicit references ("replaces D2") and newer finals retire older docs
 *   4. extract     – criteria from the live policy, facts from live official records
 *   5. resolve     – per criterion: pass / fail / missing / conflict
 *   6. decide      – any proven fail => ineligible; else gaps => insufficient_info; else eligible
 *   7. cite        – smallest set of ids that proves the decision (never more than five)
 */

const MAX_EVIDENCE = 5;

/* ------------------------------------------------------------------ helpers */

const WORDNUM = { zero: 0, no: 0, nil: 0, none: 0, one: 1, two: 2, three: 3, four: 4, five: 5 };
const toNum = (s) => {
  const k = String(s).toLowerCase();
  return k in WORDNUM ? WORDNUM[k] : parseFloat(k);
};
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const STOP = new Set(
  ('does do is are can will would did has have should could what which who whom the a an for at in on of and or to ' +
    'student drive campus placement cgpa based using given per if whether qualify qualifies eligible eligibility ' +
    'please under by from with office policy final draft question case answer check').split(' ')
);

function parseDate(text) {
  const found = [];
  let m;
  const iso = /\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/g;
  while ((m = iso.exec(text))) found.push(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const dmy = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(20\d\d)\b/gi;
  while ((m = dmy.exec(text))) found.push(Date.UTC(+m[3], MONTHS[m[2].toLowerCase()], +m[1]));
  const mdy = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b/gi;
  while ((m = mdy.exec(text))) found.push(Date.UTC(+m[3], MONTHS[m[1].toLowerCase()], +m[2]));
  const slash = /\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/g;
  while ((m = slash.exec(text))) found.push(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  return found.length ? Math.max(...found) : null;
}

function parseVersion(text) {
  const m = text.match(/\b(?:v|version|revision|rev\.?)\s*(\d+(?:\.\d+)?)\b/i);
  return m ? parseFloat(m[1]) : null;
}

const sentences = (text, keepSemi) =>
  text
    .split(keepSemi ? /(?<!\d)\.(?!\d)|\n/ : /(?<!\d)\.(?!\d)|[;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

const wordsOf = (t) =>
  new Set((t.toLowerCase().match(/[a-z][a-z'’-]*/g) || []).map((w) => w.replace(/['’]s$/, '')));

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Pick the "current" number in a sentence: skip values introduced as old/incorrect. */
function pickValue(cands, sentence) {
  if (!cands.length) return null;
  const fresh = cands.filter((c) => {
    const before = sentence.slice(Math.max(0, c.index - 28), c.index);
    return !/(was|were|previously|earlier|formerly|recorded as|listed as|shown as|incorrect\w*|mistaken\w*|erroneous\w*|instead of|rather than|not|from|old|prior)\b[^\d]*$/i.test(before);
  });
  const pool = fresh.length ? fresh : cands;
  return fresh.length ? pool[0].value : pool[pool.length - 1].value;
}

const stripScale = (s) => s.replace(/\/\s*\d+(?:\.\d+)?/g, '').replace(/out of\s+\d+(?:\.\d+)?/gi, '');

/* --------------------------------------------------------- criterion library */

const BRANCH_ALIASES = [
  ['cs', /^(cse|cs|computerscience|computerscienceandengineering|computerscienceengineering)$/],
  ['it', /^(it|informationtechnology)$/],
  ['ece', /^(ece|electronicsandcommunication|electronicscommunication|electronicsandcommunications|electronicscommunications)$/],
  ['eee', /^(eee|electricalandelectronics|electricalelectronics)$/],
  ['ee', /^(ee|electrical)$/],
  ['me', /^(me|mech|mechanical)$/],
  ['ce', /^(ce|civil)$/],
  ['ai', /^(aiml|ai|aids|artificialintelligence|artificialintelligenceandmachinelearning|datascience|aiandds|aiandml)$/],
];
function normBranch(s) {
  const base = s.toLowerCase().replace(/engineering|branch|department|dept\.?|stream|b\.?tech/g, '').replace(/[^a-z]/g, '');
  for (const [key, re] of BRANCH_ALIASES) if (re.test(base)) return key;
  return base;
}
const splitBranches = (s) =>
  s
    .split(/,|\/|&|\band\b(?![a-z])|\bor\b/i)
    .map((x) => x.trim())
    .filter((x) => x.length >= 2)
    .map(normBranch);

const GE = /(at least|minimum|min\.?|>=|≥|not below|no less than|not less than|or above|and above|or higher|or more|\+|required|requires|should have|must have|must be)/i;
const GT = /(above|more than|greater than|over|exceed\w*)\s*$/i;
const LE = /(at most|maximum|max\.?|<=|≤|up to|upto|not more than|no more than|not exceed\w*|below|under|less than)/i;

function numericPolicy(sentence, keyRe, unit) {
  const s = stripScale(sentence);
  const re = new RegExp(`${keyRe}([^.;]{0,60}?)(\\d+(?:\\.\\d+)?)\\s*${unit}([^.;]{0,16})`, 'i');
  let m = s.match(re);
  let mid, val, tail;
  if (m) {
    mid = m[1];
    val = parseFloat(m[2]);
    tail = m[3] || '';
  } else {
    const rev = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${unit}\\s*(?:\\+|or above|and above|minimum|or higher)?\\s*(?:in\\s+)?${keyRe}`, 'i');
    m = s.match(rev);
    if (!m) return null;
    val = parseFloat(m[1]);
    mid = '';
    tail = m[0];
  }
  const ctx = `${mid} ${tail}`;
  let op = '>=';
  if (GE.test(ctx)) op = '>=';
  else if (GT.test(mid)) op = '>';
  else if (LE.test(ctx)) op = '<=';
  return { op, val };
}

const stripDates = (s) =>
  s
    .replace(/\b20\d\d-\d{1,2}-\d{1,2}\b/g, ' ')
    .replace(/\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+20\d\d\b/gi, ' ')
    .replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+20\d\d\b/gi, ' ')
    .replace(/\b\d{1,2}\/\d{1,2}\/20\d\d\b/g, ' ');
const NOT_VALUE_BEFORE = /(semester|sem\.?|year|term|batch|class|section|page|round)\s*$/i;
const OTHER_KEYS = /\b(?:backlogs?|arrears?|attendance|branch|stream|12th|10th|twelfth|tenth|cgpa|gpa)\b/i;

function numericFact(sentence, keyRe, unit) {
  const s = stripDates(stripScale(sentence));
  const cands = [];
  const kre = new RegExp(keyRe, 'gi');
  let m;
  while ((m = kre.exec(s))) {
    const start = m.index + m[0].length;
    let win = s.slice(start, start + 110);
    const stop = win.search(OTHER_KEYS);
    if (stop >= 0) win = win.slice(0, stop);
    const nre = new RegExp(`(?<![A-Za-z\\d.])(\\d+(?:\\.\\d+)?)(?=\\s*${unit})`, 'g');
    let n;
    while ((n = nre.exec(win))) {
      if (NOT_VALUE_BEFORE.test(win.slice(0, n.index))) continue;
      cands.push({ value: parseFloat(n[1]), index: start + n.index });
    }
  }
  const rev = new RegExp(`(?<![A-Za-z\\d.])(\\d+(?:\\.\\d+)?)\\s*${unit}\\s*(?:in\\s+)?${keyRe}`, 'gi');
  while ((m = rev.exec(s))) cands.push({ value: parseFloat(m[1]), index: m.index });
  cands.sort((a, b) => a.index - b.index);
  return pickValue(cands, s);
}

const CRITERIA = [
  {
    key: 'cgpa',
    label: 'CGPA',
    policy: (s) => numericPolicy(s, '\\b(?:cgpa|gpa)\\b', ''),
    fact: (s) => numericFact(s, '\\b(?:cgpa|gpa)\\b', ''),
  },
  {
    key: 'backlogs',
    label: 'active backlogs',
    policy(sentence) {
      const s = sentence;
      let m = s.match(new RegExp(`(?:at most|maximum(?: of)?|max\\.?|up to|upto|not more than|no more than|<=|≤)\\s*${'(\\d+|zero|one|two|three|four|five)'}\\s+(?:active\\s+|current\\s+|pending\\s+)?(?:backlogs?|arrears?|KTs?)`, 'i'));
      if (m) return { op: '<=', val: toNum(m[1]) };
      m = s.match(/(?:fewer|less) than\s+(\d+|one|two|three|four|five)\s+(?:active\s+)?(?:backlogs?|arrears?)/i);
      if (m) return { op: '<', val: toNum(m[1]) };
      if (/\b(?:zero|no|nil|0)\s+(?:active\s+|current\s+|pending\s+|standing\s+)?(?:backlogs?|arrears?|KTs?)\b/i.test(s) ||
          /\bnot?\s+(?:have|having)\s+any\s+(?:active\s+)?backlogs?/i.test(s) ||
          /(?:backlogs?|arrears?)\s*(?:allowed)?\s*[:=-]\s*(?:0|zero|nil|none|not allowed)\b/i.test(s) ||
          /\bbacklogs?\s+(?:are\s+)?not\s+(?:allowed|permitted)/i.test(s))
        return { op: '<=', val: 0 };
      return null;
    },
    fact(sentence) {
      const s = sentence;
      if (!/backlog|arrear|\bKTs?\b/i.test(s)) return null;
      const cands = [];
      let m;
      const zero = /\b(?:no|zero|nil|0|without)\s+(?:active\s+|current\s+|pending\s+|standing\s+)?(?:backlogs?|arrears?|KTs?)\b/gi;
      while ((m = zero.exec(s))) cands.push({ value: 0, index: m.index });
      const cleared = /\b(?:all\s+)?(?:backlogs?|arrears?)\s+(?:have been |are |were |stand )?(?:cleared|completed|passed)\b/gi;
      while ((m = cleared.exec(s))) cands.push({ value: 0, index: m.index });
      const n = /\b(\d+|one|two|three|four|five)\s+(?:active\s+|current\s+|pending\s+|standing\s+|uncleared\s+)?(?:backlogs?|arrears?|KTs?)\b(?!\s+(?:have been |are |were )?(?:cleared|completed|passed))/gi;
      while ((m = n.exec(s))) cands.push({ value: toNum(m[1]), index: m.index });
      const labWord = /(?:backlogs?|arrears?)\s*(?:count|status)?\s*[:=-]\s*(?:all\s+)?(?:cleared|nil|none|zero|0)\b/gi;
      while ((m = labWord.exec(s))) cands.push({ value: 0, index: m.index });
      const lab = /(?:active\s+)?(?:backlogs?|arrears?)\s*(?:count)?\s*[:=]\s*(\d+)/gi;
      while ((m = lab.exec(s))) cands.push({ value: toNum(m[1]), index: m.index });
      cands.sort((a, b) => a.index - b.index);
      return pickValue(cands, s);
    },
  },
  {
    key: 'attendance',
    label: 'attendance %',
    policy: (s) => numericPolicy(s, '\\battendance\\b', '%'),
    fact: (s) => numericFact(s, '\\battendance\\b', '%'),
  },
  {
    key: 'twelfth',
    label: 'Class 12 %',
    policy: (s) => numericPolicy(s, '(?:12th|twelfth|class xii|hsc|intermediate)', '%'),
    fact: (s) => numericFact(s, '(?:12th|twelfth|class xii|hsc|intermediate)', '%'),
  },
  {
    key: 'tenth',
    label: 'Class 10 %',
    policy: (s) => numericPolicy(s, '(?:10th|tenth|class x|ssc|matriculation)', '%'),
    fact: (s) => numericFact(s, '(?:10th|tenth|class x|ssc|matriculation)', '%'),
  },
  {
    key: 'branch',
    label: 'branch',
    kind: 'set',
    policy(s) {
      let m =
        s.match(/(?:open to|only for|restricted to|limited to|open for)\s+([A-Za-z ,/&]+?)\s+(?:students|branches|stream|candidates)/i) ||
        s.match(/(?:eligible|allowed|permitted)\s+(?:branches|streams|departments)\s*(?:are|:|include|is)?\s*:?\s*([A-Za-z ,/&]+?)(?=$|\s+(?:with|and (?:a|an|zero|no|at)))/i) ||
        s.match(/(?:branches|streams|departments)\s*(?::|are|is)\s*([A-Za-z ,/&]+?)(?=$|\s+(?:with|and (?:a|an|zero|no|at)))/i);
      if (!m) return null;
      const set = splitBranches(m[1]);
      return set.length ? { op: 'in', val: set } : null;
    },
    fact(s) {
      const m =
        s.match(/\b(?:branch|stream|department|major|discipline)\s*(?:is|:|=|of)?\s*([A-Za-z][A-Za-z &]+?)(?=$|[,(]|\s+(?:with|and|has|cgpa|student))/i) ||
        s.match(/\b(?:studies|enrolled in|belongs to|is in)\s+(?:the\s+)?([A-Za-z][A-Za-z &]+?)\s+(?:branch|department|stream)/i);
      return m ? normBranch(m[1]) : null;
    },
  },
];

const REQ_WORDS = /\b(requires?|required|requirements?|criteria|cut-?off|threshold|minimum|min\.|eligib\w*|must|policy|open to|only for)\b/i;

function holds(rule, value) {
  switch (rule.op) {
    case '>=': return value >= rule.val - 1e-9;
    case '>': return value > rule.val + 1e-9;
    case '<=': return value <= rule.val + 1e-9;
    case '<': return value < rule.val - 1e-9;
    case 'in': return rule.val.includes(value);
    default: return false;
  }
}
const fmtRule = (c, r) =>
  r.op === 'in' ? `${c.label} in {${r.val.join(', ')}}` : `${c.label} ${r.op} ${r.val}`;
const fmtVal = (c, v) => (c.kind === 'set' ? String(v) : String(v));

/* -------------------------------------------------------------- normalizing */

const ID_KEYS = ['id', 'doc_id', 'docId', 'document_id', 'documentId', 'ref', 'key'];

function normalize(documents) {
  let list;
  if (Array.isArray(documents)) list = documents.map((d, i) => [d, i]);
  else if (documents && typeof documents === 'object')
    list = Object.entries(documents).map(([k, v], i) => [v && typeof v === 'object' ? { id: k, ...v } : { id: k, text: String(v) }, i]);
  else throw new Error('"documents" must be an array or an object of records');

  return list.map(([d, i]) => {
    if (typeof d === 'string') d = { id: `D${i + 1}`, text: d };
    let id = null;
    for (const k of ID_KEYS) if (d[k] != null && d[k] !== '') { id = String(d[k]); break; }
    if (id == null) id = `D${i + 1}`;
    const parts = [];
    for (const [k, v] of Object.entries(d)) {
      if (ID_KEYS.includes(k)) continue;
      if (typeof v === 'string' || typeof v === 'number') parts.push(String(v));
      else if (v && typeof v === 'object') parts.push(JSON.stringify(v));
    }
    const text = parts.join('. ').replace(/\s+/g, ' ').trim();
    return { id, text, order: i };
  });
}

/* ----------------------------------------------------------------- analysis */

const DRAFT_RE = /^\W*(?:draft|proposed|tentative|obsolete|outdated|superseded|archived|withdrawn)\b|\b(?:this is a|a|the)\s+(?:draft|proposal)\b|status\s*[:=-]?\s*(?:draft|proposed|tentative|obsolete|outdated|superseded|withdrawn|archived)|\(draft\)|\bdraft\s+(?:policy|criteria|version|requirement|eligibility|rules?)\b|\b(?:not yet|not) (?:been )?(?:approved|final|ratified|adopted)\b|\bunder (?:review|discussion)\b|\bpending approval\b|\bfor discussion\b/i;
const FINAL_RE = /\b(final|approved|ratified|in force|effective|current|official|notified)\b/i;
const ACTIVE_SUPERSEDE = /\b(supersedes|replaces|overrides|overrules|voids|cancels|invalidates|corrects|amends|updates|rescinds|revokes)\b([^.;]*)/gi;
const PASSIVE_SUPERSEDE = /\b(?:superseded|replaced|overridden|overruled|voided|cancelled|canceled|invalidated|obsoleted|rescinded|revoked)\s+by\b([^.;]*)/gi;
const UNOFF_RE = /\b(unofficial|rumou?rs?|hearsay|heard|whats\s?app|forwarded|gossip|self[- ]reported|claims?|claimed|told me|group chat|chat|text message|dm|tweet|social media|forum|word of mouth|allegedly|apparently|screenshot|peers?|friends?|seniors?|messages?)\b/i;
const CORRECTION_RE = /\b(correction|corrected|corrects|amend\w*|errata|erratum|revis(?:ed|ion)|rectif\w*|re-?issued)\b/i;
const POLICYISH = /\b(requires?|required|requirements?|criteria|eligibility|policy|open to|only for|cut-?off|minimum)\b/i;

function refsIn(clause, ids, self) {
  const out = [];
  for (const id of ids) {
    if (id === self) continue;
    if (new RegExp(`(^|[^A-Za-z0-9_])${esc(id)}(?![A-Za-z0-9_])`, 'i').test(clause)) out.push(id);
  }
  return out;
}

function analyse(question, documents) {
  const docs = normalize(documents);
  const ids = docs.map((d) => d.id);
  const q = String(question || '');

  /* --- identify student and company tokens from the question --- */
  let studentTokens = [];
  const who =
    q.match(/\b(?:[Dd]oes|[Dd]o|[Ii]s|[Cc]an|[Ww]ill|[Ww]ould|[Dd]id|[Hh]as|[Ss]hould|[Cc]ould|[Ww]hether)\s+([A-Z][A-Za-z'’-]+(?:\s+[A-Z][A-Za-z'’-]+)?)\s+(?:still\s+|currently\s+|now\s+)?(?:qualif|meet|satisf|clear|pass|appear|have|get|remain|fulfil|make|stand|cross|become|clear)/) ||
    q.match(/\b([A-Z][A-Za-z'’-]+)(?:['’]s)\s+(?:eligibility|candidature|application|profile|record)/);
  if (who) studentTokens = who[1].toLowerCase().split(/\s+/).map((w) => w.replace(/['’]s$/, ''));
  const qTokens = [...new Set((q.match(/\b[A-Z][A-Za-z'’-]+/g) || []).map((w) => w.replace(/['’]s$/, '').toLowerCase()).filter((w) => !STOP.has(w)))];
  if (!studentTokens.length) {
    // fallback: tokens that never occur in requirement-style documents
    const pw = new Set();
    docs.filter((d) => POLICYISH.test(d.text)).forEach((d) => wordsOf(d.text).forEach((w) => pw.add(w)));
    studentTokens = qTokens.filter((t) => !pw.has(t));
  }

  for (const d of docs) {
    d.words = wordsOf(d.text);
    d.date = parseDate(d.text);
    d.version = parseVersion(d.text);
    d.mentionsStudent = studentTokens.some((t) => d.words.has(t));
    d.policy = POLICYISH.test(d.text) && !d.mentionsStudent;
    d.notes = [];
  }

  /* --- supersession --- */
  const superseded = new Map(); // id -> by
  for (const d of docs) {
    let m;
    ACTIVE_SUPERSEDE.lastIndex = 0;
    d.clean = d.text;
    while ((m = ACTIVE_SUPERSEDE.exec(d.text))) {
      d.clean = d.clean.replace(m[0], ' ');
      for (const r of refsIn(m[2], ids, d.id)) {
        (d.refs = d.refs || []).push(r);
        if (!superseded.has(r)) superseded.set(r, d.id);
      }
    }
    PASSIVE_SUPERSEDE.lastIndex = 0;
    while ((m = PASSIVE_SUPERSEDE.exec(d.text))) {
      d.clean = d.clean.replace(m[0], ' ');
      if (refsIn(m[1], ids, d.id).length) superseded.set(d.id, refsIn(m[1], ids, d.id)[0]);
    }
  }

  /* --- a correction inherits the student link of the record it amends --- */
  const byId = new Map(docs.map((d) => [d.id, d]));
  for (const d of docs) {
    if (!d.mentionsStudent && CORRECTION_RE.test(d.text) && (d.refs || []).some((r) => byId.get(r) && byId.get(r).mentionsStudent)) {
      d.mentionsStudent = true;
      d.policy = false;
    }
  }

  /* --- classify --- */
  for (const d of docs) {
    if (d.policy) {
      const isDraft = DRAFT_RE.test(d.clean) && !/status\s*[:=-]?\s*final/i.test(d.clean);
      d.role = isDraft ? 'draft-policy' : 'policy';
      d.rules = {};
      if (!isDraft) {
        for (const s of sentences(d.text)) {
          for (const c of CRITERIA) {
            if (d.rules[c.key]) continue;
            const r = c.policy(s);
            if (r) d.rules[c.key] = r;
          }
        }
      }
    } else {
      const strong = /\bofficial\b|registrar|exam cell|transcript|verified|certified/i.test(d.text.replace(/unofficial/gi, ''));
      const unofficial = UNOFF_RE.test(d.text) && !strong;
      d.authority = unofficial ? 0 : CORRECTION_RE.test(d.text) ? 3 : 2;
      d.role = unofficial ? 'unofficial' : d.authority === 3 ? 'correction' : 'record';
      d.facts = {};
      for (const s of sentences(d.text, d.authority === 3)) {
        if (REQ_WORDS.test(s) && !CORRECTION_RE.test(s)) continue;
        for (const c of CRITERIA) {
          const v = c.fact(stripScale(s));
          if (v != null && !Number.isNaN(v)) d.facts[c.key] = v;
        }
      }
    }
    if (superseded.has(d.id)) d.notes.push(`superseded by ${superseded.get(d.id)}`);
  }

  /* --- company filter for policies --- */
  let policies = docs.filter((d) => d.role === 'policy' && !superseded.has(d.id));
  const rawPolicies = docs.filter((d) => d.policy);
  const companyTokens = qTokens.filter((t) => !studentTokens.includes(t)).filter((t) => {
    const n = rawPolicies.filter((d) => d.words.has(t)).length;
    return n > 0 && n < rawPolicies.length;
  });
  if (companyTokens.length) {
    const scoped = policies.filter((d) => companyTokens.some((t) => d.words.has(t)));
    docs.filter((d) => d.role === 'policy' && !scoped.includes(d)).forEach((d) => d.notes.push('other drive'));
    if (scoped.length) policies = scoped;
  }

  /* --- live rule per criterion --- */
  const live = []; // {c, rule, doc, conflict?:[docs]}
  for (const c of CRITERIA) {
    const have = policies.filter((d) => d.rules[c.key]);
    if (!have.length) continue;
    const dated = have.filter((d) => d.date != null || d.version != null);
    let pool = have;
    if (dated.length && dated.length < have.length) pool = dated;
    if (pool.length > 1) {
      const key = (d) => [d.date ?? -1, d.version ?? -1];
      const best = pool.reduce((a, b) => {
        const [ad, av] = key(a), [bd, bv] = key(b);
        return bd > ad || (bd === ad && bv > av) ? b : a;
      });
      const [bd, bv] = key(best);
      pool = pool.filter((d) => key(d)[0] === bd && key(d)[1] === bv);
    }
    const sig = (d) => JSON.stringify(d.rules[c.key]);
    const distinct = [...new Set(pool.map(sig))];
    if (distinct.length > 1) live.push({ c, conflict: pool });
    else live.push({ c, rule: pool[0].rules[c.key], doc: pool[0], dupes: pool });
    have.filter((d) => !pool.includes(d)).forEach((d) => d.notes.push(`older policy value for ${c.label}`));
  }

  /* --- student records --- */
  const scopeAll = !studentTokens.length;
  const records = docs.filter((d) => d.role !== 'policy' && d.role !== 'draft-policy' && (scopeAll || d.mentionsStudent));
  docs.filter((d) => d.role !== 'policy' && d.role !== 'draft-policy' && !scopeAll && !d.mentionsStudent).forEach((d) => d.notes.push('about someone else'));

  const results = [];
  for (const L of live) {
    const { c } = L;
    if (L.conflict) {
      results.push({ c, status: 'policy-conflict', docs: L.conflict.map((d) => d.id) });
      continue;
    }
    let cands = records.filter((d) => d.facts && d.facts[c.key] != null && !superseded.has(d.id) && d.authority > 0);
    if (!cands.length) {
      results.push({ c, status: 'missing', rule: L.rule, policyDoc: L.doc.id });
      continue;
    }
    const top = Math.max(...cands.map((d) => d.authority));
    cands = cands.filter((d) => d.authority === top);
    const dated = cands.filter((d) => d.date != null);
    if (dated.length) {
      const latest = Math.max(...dated.map((d) => d.date));
      cands = dated.filter((d) => d.date === latest);
    }
    const vals = [...new Set(cands.map((d) => String(d.facts[c.key])))];
    if (vals.length > 1) {
      results.push({ c, status: 'conflict', rule: L.rule, policyDoc: L.doc.id, docs: cands.map((d) => d.id) });
      continue;
    }
    const value = cands[0].facts[c.key];
    const pass = holds(L.rule, value);
    results.push({ c, status: pass ? 'pass' : 'fail', rule: L.rule, value, policyDoc: L.doc.id, recordDoc: cands[0].id });
    cands.slice(1).forEach((d) => d.notes.push('duplicate of cited record'));
  }

  return { docs, records, policies, results, studentTokens, companyTokens, superseded };
}

/* ----------------------------------------------------------------- deciding */

const uniq = (a) => [...new Set(a)];

function decideFromAnalysis(a) {
  const { results, docs } = a;
  const reasoning = [];
  let decision;
  let evidence;

  if (!results.length) {
    decision = 'insufficient_info';
    const drafts = docs.filter((d) => d.role === 'draft-policy' || d.policy);
    evidence = [(drafts[0] || docs[0] || {}).id].filter(Boolean);
    reasoning.push('No usable (final, in-force) policy criteria could be read from the packet.');
    return { decision, evidence, reasoning, unparsed: true };
  }

  for (const r of results) {
    const c = r.c;
    if (r.status === 'pass') reasoning.push(`PASS  ${fmtRule(c, r.rule)} — ${r.recordDoc} shows ${fmtVal(c, r.value)} (policy ${r.policyDoc}).`);
    if (r.status === 'fail') reasoning.push(`FAIL  ${fmtRule(c, r.rule)} — ${r.recordDoc} shows ${fmtVal(c, r.value)} (policy ${r.policyDoc}).`);
    if (r.status === 'missing') reasoning.push(`GAP   ${fmtRule(c, r.rule)} — no official record states the student's ${c.label}.`);
    if (r.status === 'conflict') reasoning.push(`CLASH ${fmtRule(c, r.rule)} — ${r.docs.join(' and ')} disagree with equal authority.`);
    if (r.status === 'policy-conflict') reasoning.push(`CLASH two in-force policies disagree on ${c.label}: ${r.docs.join(' and ')}.`);
  }

  const fails = results.filter((r) => r.status === 'fail');
  if (fails.length) {
    const f = fails[0];
    decision = 'ineligible';
    evidence = uniq([f.policyDoc, f.recordDoc]);
    reasoning.push(`A single proven disqualifier is enough: ${fmtRule(f.c, f.rule)} not met.`);
    return { decision, evidence, reasoning };
  }

  const open = results.filter((r) => r.status !== 'pass');
  if (open.length) {
    decision = 'insufficient_info';
    evidence = uniq(open.flatMap((r) => (r.docs ? (r.policyDoc ? [r.policyDoc, ...r.docs] : r.docs) : [r.policyDoc])));
    reasoning.push('No disqualifier is proven, but at least one criterion cannot be settled from the packet.');
    return { decision, evidence: evidence.slice(0, MAX_EVIDENCE), reasoning };
  }

  decision = 'eligible';
  evidence = uniq(results.flatMap((r) => [r.policyDoc, r.recordDoc]));
  reasoning.push('Every in-force criterion is satisfied by an official, current record.');
  return { decision, evidence, reasoning };
}

function annotate(a, evidence) {
  const cited = new Set(evidence);
  return a.docs.map((d) => ({
    id: d.id,
    role: d.notes.some((n) => n.startsWith('superseded')) ? 'superseded' : d.notes.includes('about someone else') ? 'other-student' : d.notes.includes('other drive') ? 'other-drive' : d.role === 'policy' ? 'final-policy' : d.role === 'draft-policy' ? 'draft-policy' : d.role,
    cited: cited.has(d.id),
    notes: d.notes,
  }));
}

function decide(input) {
  const { question, documents } = input || {};
  const a = analyse(question, documents);
  const out = decideFromAnalysis(a);
  out.evidence = out.evidence.slice(0, MAX_EVIDENCE);
  out.trace = annotate(a, out.evidence);
  return out;
}

/** Validate the contract: 1–5 distinct, known ids and a legal decision. */
function validate(result, documents) {
  const known = new Set(normalize(documents).map((d) => d.id));
  if (!['eligible', 'ineligible', 'insufficient_info'].includes(result.decision)) return false;
  const ev = result.evidence;
  if (!Array.isArray(ev) || ev.length < 1 || ev.length > MAX_EVIDENCE) return false;
  if (new Set(ev).size !== ev.length) return false;
  return ev.every((id) => known.has(id));
}

module.exports = { decide, validate, normalize, MAX_EVIDENCE };
