'use strict';
// Builds samples/sample-edits.csv: a made-up export of flagged claim edits and their outcomes for three invented clients.
// Everything is synthetic. Planted stories, so you can check the tool finds them:
//   1. Harborline Health Plan, implant edit, hospital outpatient: upheld rate collapses from Dec 1 (edit uses a retired code list)
//   2. Summit Valley Health, modifier 25 edit, physician groups: drops from Nov 29 (providers win with medical records)
//   3. Ridgeway Medicaid Plan, duplicate line edit, imaging centers: improves from Dec 2 (a corrected-claim fix)
//   Decoy: Ridgeway lab panel edit for one independent lab has too few edits to trust.
//   Extra: some Harborline lab panel edits from November are still pending.
const fs = require('fs'), path = require('path');
let seed = 20261208; const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)]; const wpick = o => { let r = rnd() * Object.values(o).reduce((a, b) => a + b, 0); for (const k in o) { if ((r -= o[k]) < 0) return k; } return Object.keys(o)[0]; };
const END = Date.UTC(2026, 11, 8), DAY = 864e5;
const IMPL = 'Implant billed separately', M25 = 'Modifier 25 with E/M visit', LAB = 'Lab panel unbundled', DUP = 'Duplicate claim line', IMG = 'Imaging without matching order';
const SEG = [ // client, edit, per day, provider types, base upheld rate, amount range
  ['Harborline Health Plan', IMPL, 14, { 'Hospital outpatient': 5, 'Ambulatory surgery center': 3 }, 0.87, [1800, 4200]],
  ['Harborline Health Plan', M25, 26, { 'Physician group': 4, 'Hospital outpatient': 2 }, 0.8, [90, 230]],
  ['Harborline Health Plan', LAB, 18, { 'Independent lab': 3, 'Hospital outpatient': 3 }, 0.84, [60, 190]],
  ['Summit Valley Health', M25, 30, { 'Physician group': 5, 'Urgent care': 2, 'Hospital outpatient': 2 }, 0.81, [90, 230]],
  ['Summit Valley Health', IMG, 14, { 'Imaging center': 4, 'Hospital outpatient': 3 }, 0.78, [280, 900]],
  ['Summit Valley Health', DUP, 16, { 'Physician group': 3, 'Hospital outpatient': 3 }, 0.9, [140, 800]],
  ['Ridgeway Medicaid Plan', DUP, 20, { 'Imaging center': 4, 'Physician group': 3, 'Hospital outpatient': 3 }, 0.86, [140, 800]],
  ['Ridgeway Medicaid Plan', LAB, 12, { 'Independent lab': 1, 'Physician group': 3, 'Hospital outpatient': 2 }, 0.83, [60, 190]],
  ['Ridgeway Medicaid Plan', IMG, 10, { 'Imaging center': 4, 'Hospital outpatient': 3 }, 0.8, [280, 900]],
];
const REASONS = ['Medical records supplied with appeal', 'Provider contract overrides policy', 'Claim was corrected and resubmitted', 'Modifier documented on the claim', 'Edit does not apply to this place of service', 'Authorization on file'];
const OUT = { completed: ['Upheld', 'Upheld', 'Sustained'], handoff: ['Partially upheld', 'Adjusted'], failed: ['Overturned', 'Overturned on appeal', 'Reversed'], noanswer: ['Pending provider response', 'In review'] };
const rows = [['claim_id', 'flagged_date', 'client', 'edit', 'provider_type', 'outcome', 'overturn_reason', 'savings_amount']]; let n = 4100200;
for (let d = 27; d >= 0; d--) {
  const day = END - d * DAY, dstr = new Date(day).toISOString().slice(0, 10);
  for (const [client, edit, perDay, pw, baseRate, [lo, hi]] of SEG) {
    const count = Math.round(perDay * (0.92 + rnd() * 0.16) * ([0, 6].includes(new Date(day).getUTCDay()) ? 0.3 : 1));
    for (let i = 0; i < count; i++) {
      const pt = wpick(pw); let p = baseRate + (rnd() - 0.5) * 0.03, bias = null;
      if (client === 'Harborline Health Plan' && edit === IMPL && pt === 'Hospital outpatient' && dstr >= '2026-12-01') { p = 0.5; bias = ['failed', 'Edit used a retired code list', 0.7]; }
      if (client === 'Summit Valley Health' && edit === M25 && pt === 'Physician group' && dstr >= '2026-11-29') { p = 0.5; bias = ['failed', 'Medical records supplied with appeal', 0.66]; }
      if (client === 'Ridgeway Medicaid Plan' && edit === DUP && pt === 'Imaging center') { if (dstr >= '2026-12-02') p = 0.93; else { p = 0.64; bias = ['failed', 'Claim was corrected and resubmitted', 0.6]; } }
      let pending = d <= 2 ? 0.34 : d <= 6 ? 0.14 : 0.04;
      if (client === 'Harborline Health Plan' && edit === LAB && pt === 'Independent lab' && d >= 20) pending = 0.4; // old and still undecided
      let outcome, reason = '';
      if (rnd() < pending) outcome = 'noanswer';
      else if (rnd() < p) outcome = 'completed';
      else { outcome = rnd() < 0.2 ? 'handoff' : 'failed'; if (bias && rnd() < bias[2]) { outcome = bias[0]; reason = bias[1]; } else reason = pick(REASONS); }
      if (outcome === 'completed' || outcome === 'noanswer') reason = '';
      const amt = Math.round((lo + rnd() * (hi - lo)) * 100) / 100;
      rows.push(['CL' + (n++), dstr, client, edit, pt, pick(OUT[outcome]), reason, amt.toFixed(2)]);
    }
  }
}
// One tiny segment that looks terrible but has too few edits to trust.
for (let i = 0; i < 9; i++) rows.push(['CL' + (n++), new Date(END - i * DAY).toISOString().slice(0, 10), 'Ridgeway Medicaid Plan', LAB, 'Independent lab', i < 7 ? 'Overturned' : 'Upheld', 'Provider contract overrides policy', '120.00']);
// Untidy rows, like a real export has.
rows.push(['CL' + n++, '', 'Harborline Health Plan', M25, 'Physician group', 'Upheld', '', '150.00']);
rows.push(['CL' + n++, 'not a date', 'Harborline Health Plan', M25, 'Physician group', 'Overturned', 'Authorization on file', '$1,200.00']);
const esc = v => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
fs.writeFileSync(path.join(__dirname, 'sample-edits.csv'), rows.map(r => r.map(esc).join(',')).join('\n') + '\n');
console.log('wrote sample-edits.csv with ' + (rows.length - 1) + ' edits');
