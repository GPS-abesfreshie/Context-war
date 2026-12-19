'use strict';
const { decide, validate } = require('../lib/engine');
const cases = require('./cases');

let pass = 0;
for (const c of cases) {
  const out = decide({ question: c.question, documents: c.documents });
  const valid = validate(out, c.documents);
  const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  const ok = valid && out.decision === c.expect.decision && sameSet(out.evidence, c.expect.evidence);
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}`);
  if (!ok) {
    console.log('   got     ', out.decision, out.evidence.join(','));
    console.log('   expected', c.expect.decision, c.expect.evidence.join(','));
    out.reasoning.forEach((r) => console.log('     ·', r));
  }
}
console.log(`\n${pass}/${cases.length} passed`);
process.exit(pass === cases.length ? 0 : 1);
