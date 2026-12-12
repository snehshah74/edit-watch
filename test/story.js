'use strict';
module.exports = {
  sample: 'sample-edits.csv', rows: 3600, skipped: 2, asOf: '2026-12-08', idRe: /^CL\d+$/,
  issues: [
    { customer: 'Harborline Health Plan', workflow: 'Implant billed separately', payer: 'Hospital outpatient', reason: /retired code list/, suggestion: /code set/i },
    { customer: 'Summit Valley Health', workflow: 'Modifier 25 with E/M visit', payer: 'Physician group', reason: /Medical records/, suggestion: /documentation/i },
  ],
  win: { customer: 'Ridgeway Medicaid Plan', payer: 'Imaging center' },
  decoy: { customer: 'Ridgeway Medicaid Plan', workflow: 'Lab panel unbundled', payer: 'Independent lab' },
  extras: [/Lab panel unbundled: \d+ of \d+ older edits have no decision/],
  words: { Overturned: 'failed', 'Partially upheld': 'handoff', Upheld: 'completed', 'Pending provider response': 'noanswer', 'Not upheld': 'failed', Banana: 'other' },
  mini: { head: 'claim_id,flagged_date,client,edit,provider_type,outcome,overturn_reason,savings_amount', row: (d, c, w, p, word, reason) => ['CL1', d, c, w, p, word, reason, '100.00'].join(','), ok: 'Upheld', bad: 'Overturned', wait: 'Pending' },
  note: { customer: 'Summit Valley Health', has: [/Modifier 25 with E\/M visit/, /Medical records supplied with appeal/, /upheld rate dropped/], hasNot: [/Harborline|Ridgeway/] },
  headline: /upheld rate fell/, fakeHeadline: 'Two edits are losing at appeal. Start with the implant edit for Harborline.', fakeAnswer: 'No. Only Harborline Health Plan is affected by the implant problem.',
};
