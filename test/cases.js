'use strict';
// Each case: name, question, documents, expect {decision, evidence (accepted minimal set)}
const Q = 'Does Asha qualify for the Nexa drive?';
const mk = (...texts) => texts.map((t, i) => ({ id: `D${i + 1}`, text: t }));

module.exports = [
  {
    name: 'demo: final policy beats draft',
    question: Q,
    documents: mk(
      'Final policy: Nexa requires a CGPA of at least 7.0 and zero active backlogs.',
      'Draft policy: Nexa requires a CGPA of at least 7.5.',
      'Official transcript: Asha has a CGPA of 7.2.',
      'Asha enjoys robotics club.',
      'Registrar record: Asha has no active backlogs.'
    ),
    expect: { decision: 'eligible', evidence: ['D1', 'D3', 'D5'] },
  },
  {
    name: 'single fact flip: CGPA below cut-off',
    question: Q,
    documents: mk(
      'Final policy: Nexa requires a CGPA of at least 7.0 and zero active backlogs.',
      'Draft policy: Nexa requires a CGPA of at least 6.5.',
      'Official transcript: Asha has a CGPA of 6.8.',
      'Registrar record: Asha has no active backlogs.'
    ),
    expect: { decision: 'ineligible', evidence: ['D1', 'D3'] },
  },
  {
    name: 'official correction replaces earlier record (flips to eligible)',
    question: Q,
    documents: mk(
      'Final policy: Nexa requires a CGPA of at least 7.0 and zero active backlogs.',
      'Official transcript (12 Jan 2026): Asha has a CGPA of 6.5.',
      'Official correction (3 Feb 2026) corrects D2: Asha CGPA was recorded as 6.5; the correct value is 7.4.',
      'Registrar record: Asha has no active backlogs.'
    ),
    expect: { decision: 'eligible', evidence: ['D1', 'D3', 'D4'] },
  },
  {
    name: 'correction flips to ineligible',
    question: Q,
    documents: mk(
      'Final policy: Nexa requires a CGPA of at least 7.0 and zero active backlogs.',
      'Official transcript (12 Jan 2026): Asha has a CGPA of 7.6.',
      'Official correction (3 Feb 2026) corrects D2: CGPA was recorded as 7.6; the correct value is 6.9.',
      'Registrar record: Asha has no active backlogs.'
    ),
    expect: { decision: 'ineligible', evidence: ['D1', 'D3'] },
  },
  {
    name: 'misleading WhatsApp message is ignored',
    question: Q,
    documents: mk(
      'Final policy: Nexa requires a CGPA of at least 7.0 and zero active backlogs.',
      'Official transcript: Asha has a CGPA of 7.2.',
      'Registrar record: Asha has 2 active backlogs.',
      'WhatsApp message from a friend: Asha says she has no active backlogs now.'
    ),
    expect: { decision: 'ineligible', evidence: ['D1', 'D3'] },
  },
  {
    name: 'missing backlog record -> insufficient',
    question: Q,
    documents: mk(
      'Final policy: Nexa requires a CGPA of at least 7.0 and zero active backlogs.',
      'Official transcript: Asha has a CGPA of 7.2.',
      'Ravi has no active backlogs.'
    ),
    expect: { decision: 'insufficient_info', evidence: ['D1'] },
  },
  {
    name: 'equal-authority conflict -> insufficient',
    question: Q,
    documents: mk(
      'Final policy: Nexa requires a CGPA of at least 7.0.',
      'Official transcript: Asha has a CGPA of 7.2.',
      'Registrar record: Asha has a CGPA of 6.4.'
    ),
    expect: { decision: 'insufficient_info', evidence: ['D1', 'D2', 'D3'] },
  },
  {
    name: 'proven disqualifier beats missing evidence',
    question: Q,
    documents: mk(
      'Final policy: Nexa requires a CGPA of at least 7.0 and zero active backlogs.',
      'Official transcript: Asha has a CGPA of 6.2.'
    ),
    expect: { decision: 'ineligible', evidence: ['D1', 'D2'] },
  },
  {
    name: 'other drive policy and other student are ignored',
    question: Q,
    documents: mk(
      'Final policy: Orbit requires a CGPA of at least 8.5.',
      'Final policy: Nexa requires a CGPA of at least 7.0.',
      'Official transcript: Meera has a CGPA of 9.1.',
      'Official transcript: Asha has a CGPA of 7.1.'
    ),
    expect: { decision: 'eligible', evidence: ['D2', 'D4'] },
  },
  {
    name: 'newer final policy replaces older final (explicit)',
    question: Q,
    documents: mk(
      'Final policy (1 Aug 2026): Nexa requires a CGPA of at least 8.0.',
      'Final policy (1 Oct 2026) supersedes D1: Nexa requires a CGPA of at least 7.0.',
      'Official transcript: Asha has a CGPA of 7.3.'
    ),
    expect: { decision: 'eligible', evidence: ['D2', 'D3'] },
  },
  {
    name: 'backlog allowance and attendance',
    question: Q,
    documents: mk(
      'Final policy: Nexa requires a CGPA of at least 6.5, at most 1 active backlog and attendance of at least 75%.',
      'Official transcript: Asha has a CGPA of 7.0, with 1 active backlog.',
      'Official record: Asha attendance is 71%.'
    ),
    expect: { decision: 'ineligible', evidence: ['D1', 'D3'] },
  },
  {
    name: 'branch restriction',
    question: Q,
    documents: mk(
      'Final policy: Nexa is open to CSE, IT and ECE students with a CGPA of at least 7.0.',
      'Official record: Asha branch: Mechanical Engineering. CGPA 8.1.'
    ),
    expect: { decision: 'ineligible', evidence: ['D1', 'D2'] },
  },
];
