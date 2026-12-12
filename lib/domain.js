'use strict';
// A small, illustrative claim edit engine. The edits, code pairs, limits and age rules below are SAMPLE rules written to show the idea.
// They are not any vendor's content or any payer's policy. Runs in the browser and on the server.
const NAME = { 99202: 'new patient office visit', 99203: 'new patient office visit', 99204: 'new patient office visit', 99212: 'established patient office visit', 99213: 'established patient office visit', 99214: 'established patient office visit', 99215: 'established patient office visit', 99381: 'preventive visit, infant', 99382: 'preventive visit, age 1 to 4', 99383: 'preventive visit, age 5 to 11', 99384: 'preventive visit, age 12 to 17', 99385: 'preventive visit, age 18 to 39', 99386: 'preventive visit, age 40 to 64', 99387: 'preventive visit, age 65 and over', 36415: 'blood draw', 80053: 'comprehensive metabolic panel', 82947: 'glucose test', 84520: 'BUN test', 82565: 'creatinine test', 84132: 'potassium test', 84295: 'sodium test', 93000: 'EKG with report', 93005: 'EKG tracing only', 93010: 'EKG report only', 45378: 'diagnostic colonoscopy', 45380: 'colonoscopy with biopsy', 11102: 'skin biopsy', 17000: 'wart or lesion destruction', 20610: 'joint injection', 71046: 'chest x-ray, 2 views', 88141: 'cervical cytology review', 55700: 'prostate biopsy', 59400: 'maternity care', 90460: 'vaccine administration, child', 99283: 'emergency visit', 96372: 'injection' };
const isEM = c => /^992(0[2-5]|1[2-5])$/.test(c), isPrev = c => /^993(8[1-7]|9[1-7])$/.test(c), isER = c => /^9928[1-5]$/.test(c);
const PROCS = ['11102', '11104', '17000', '17110', '20610', '20550', '96372', '69210'];
const PAIRS = [{ major: '80053', minor: ['82947', '84520', '82565', '84132', '84295'] }, { major: '45380', minor: ['45378'] }, { major: '93000', minor: ['93005', '93010'] }];
const LIMIT = { 99202: 1, 99203: 1, 99204: 1, 99212: 1, 99213: 1, 99214: 1, 99215: 1, 36415: 1, 93000: 1, 80053: 1, 71046: 1 };
const SEX = { 88141: 'F', 59400: 'F', 55700: 'M' };
const AGE = { 99381: [0, 0], 99382: [1, 4], 99383: [5, 11], 99384: [12, 17], 99385: [18, 39], 99386: [40, 64], 99387: [65, 200], 90460: [0, 18] };
const SUPPORT = { 93000: ['I', 'R00', 'R01', 'R03', 'R07', 'R55', 'Z01.8', 'Z13.6'], 20610: ['M', 'S83', 'S43'], 71046: ['J', 'R05', 'R06', 'R07', 'R09', 'A15', 'C34', 'Z87.01'] };
const SUPPORT_TEXT = { 93000: 'heart or chest symptoms, circulatory disease, or a screening for one', 20610: 'a joint or musculoskeletal condition', 71046: 'a lung, breathing or chest symptom or condition' };
const POS_NAME = { 11: 'office', 21: 'inpatient hospital', 22: 'outpatient hospital', 23: 'emergency room', 12: 'home' };
const MODS_BYPASS = ['59', 'XE', 'XS', 'XP', 'XU'];

const EDITS = {
  E00: { name: 'Procedure code not valid', action: 'deny', fix: 'Correct the procedure code and resubmit.' },
  E01: { name: 'Duplicate line', action: 'deny', fix: 'Remove the repeated line. If the service was truly done twice, add the right modifier and records.' },
  E02: { name: 'Included in another procedure', action: 'deny', fix: 'Do not bill the included code separately. If it was a separate, distinct service, add modifier 59 and send records.' },
  E03: { name: 'Office visit with a procedure, no modifier 25', action: 'deny', fix: 'If the visit was significant and separate from the procedure, add modifier 25 to the visit and send the visit note.' },
  E04: { name: 'Does not fit the patient', action: 'deny', fix: 'Check the patient age or sex, or the code. Resubmit with the right code for this patient.' },
  E05: { name: 'More units than the daily limit', action: 'adjust', fix: 'Pay up to the limit. To bill more, send records that show the extra units were needed.' },
  E06: { name: 'Diagnosis does not support the service', action: 'pend', fix: 'Send the visit note that shows why the service was needed, or link the diagnosis that supports it.' },
  E07: { name: 'Place of service does not fit the code', action: 'deny', fix: 'Use a code that matches where the service was done, or correct the place of service.' },
  E08: { name: 'No diagnosis linked to the line', action: 'deny', fix: 'Link at least one diagnosis letter (A to F) that is on the claim.' },
  E09: { name: 'Modifier 59 needs records', action: 'pend', fix: 'Send the records that show this was a separate, distinct service.' },
};
const clean = c => ({ age: c.age === '' || c.age == null ? null : +c.age, sex: /^[MFU]$/i.test(c.sex) ? c.sex.toUpperCase() : 'U', dx: (c.dx || []).map(d => String(d || '').trim().toUpperCase()), lines: (c.lines || []).map(l => ({ dos: String(l.dos || '').trim(), pos: String(l.pos || '').trim(), cpt: String(l.cpt || '').trim().toUpperCase(), mod: String(l.mod || '').trim().toUpperCase(), ptr: String(l.ptr || '').trim().toUpperCase().replace(/[^A-F]/g, ''), units: l.units === '' || l.units == null ? 1 : Math.max(0, Math.floor(+l.units) || 0), charge: Math.max(0, +String(l.charge || '0').replace(/[$,]/g, '') || 0) })) });
const blank = l => !l.cpt && !l.dos && !l.charge;

function runEdits(input) {
  const c = clean(input), fired = [], L = c.lines.map((l, i) => Object.assign({ idx: i, n: i + 1 }, l)).filter(l => !blank(l));
  const add = (id, lines, msg) => fired.push({ id, name: EDITS[id].name, action: EDITS[id].action, lines: lines.map(l => l.n), message: msg, fix: EDITS[id].fix });
  const desc = cpt => NAME[cpt] || 'procedure';
  L.forEach(l => { if (!/^([0-9]{5}|[A-V][0-9]{4})$/.test(l.cpt)) add('E00', [l], 'Line ' + l.n + ': "' + (l.cpt || 'blank') + '" is not a valid 5-character procedure code.'); });
  const V = L.filter(l => /^([0-9]{5}|[A-V][0-9]{4})$/.test(l.cpt));
  // E01 duplicates
  const seen = {}; V.forEach(l => { const k = [l.cpt, l.dos, l.mod].join('|'); if (seen[k]) add('E01', [l], 'Line ' + l.n + ' repeats line ' + seen[k] + ': same code ' + l.cpt + ', same date and modifier.'); else seen[k] = l.n; });
  const dupLines = new Set(fired.filter(f => f.id === 'E01').flatMap(f => f.lines));
  // E02 included codes, E09 when 59 is used
  PAIRS.forEach(p => { V.filter(l => l.cpt === p.major).forEach(M => V.filter(l => p.minor.includes(l.cpt) && l.dos === M.dos).forEach(m => { const by = MODS_BYPASS.some(x => m.mod.split(/[ ,]+/).includes(x)); if (by) add('E09', [m], 'Line ' + m.n + ' (' + m.cpt + ', ' + desc(m.cpt) + ') is billed with modifier ' + m.mod + ' alongside ' + M.cpt + ' on line ' + M.n + '. The modifier says it was separate, so records are needed.'); else add('E02', [m], 'Line ' + m.n + ' (' + m.cpt + ', ' + desc(m.cpt) + ') is already included in ' + M.cpt + ' (' + desc(M.cpt) + ') on line ' + M.n + ' for the same date.'); })); });
  // E03 E/M with procedure
  V.filter(l => isEM(l.cpt) && !dupLines.has(l.n)).forEach(e => { const p = V.find(x => PROCS.includes(x.cpt) && x.dos === e.dos); if (p && !e.mod.split(/[ ,]+/).includes('25')) add('E03', [e], 'Line ' + e.n + ' (office visit ' + e.cpt + ') is billed on the same date as ' + p.cpt + ' (' + desc(p.cpt) + ', line ' + p.n + ') without modifier 25.'); });
  // E04 age and sex
  V.forEach(l => { if (SEX[l.cpt] && c.sex !== 'U' && c.sex !== SEX[l.cpt]) add('E04', [l], 'Line ' + l.n + ' (' + l.cpt + ', ' + desc(l.cpt) + ') is only for ' + (SEX[l.cpt] === 'F' ? 'female' : 'male') + ' patients. The claim says ' + (c.sex === 'F' ? 'female' : 'male') + '.'); const a = AGE[l.cpt]; if (a && c.age != null && (c.age < a[0] || c.age > a[1])) add('E04', [l], 'Line ' + l.n + ' (' + l.cpt + ', ' + desc(l.cpt) + ') is for ' + (a[1] >= 200 ? 'age ' + a[0] + ' and over' : a[0] === a[1] ? 'age ' + a[0] : 'ages ' + a[0] + ' to ' + a[1]) + '. The patient is ' + c.age + '.'); });
  // E05 units
  const tot = {}; V.forEach(l => { if (LIMIT[l.cpt] && !dupLines.has(l.n)) { const k = l.cpt + '|' + l.dos; (tot[k] = tot[k] || { cpt: l.cpt, units: 0, lines: [] }); tot[k].units += l.units; tot[k].lines.push(l); } });
  Object.values(tot).forEach(t => { if (t.units > LIMIT[t.cpt]) add('E05', t.lines, (t.lines.length > 1 ? 'Lines ' + t.lines.map(x => x.n).join(' and ') : 'Line ' + t.lines[0].n) + ' bill ' + t.units + ' units of ' + t.cpt + ' (' + desc(t.cpt) + '). The sample daily limit is ' + LIMIT[t.cpt] + '.'); });
  // E08 pointer, E06 support
  V.forEach(l => { const pd = l.ptr.split('').map(ch => c.dx['ABCDEF'.indexOf(ch)]).filter(Boolean); if (!pd.length) { add('E08', [l], 'Line ' + l.n + ' has no diagnosis linked' + (l.ptr ? ': letter ' + l.ptr + ' is empty on this claim.' : '.')); return; } const S = SUPPORT[l.cpt]; if (S && !pd.some(d => S.some(p => d.startsWith(p)))) add('E06', [l], 'Line ' + l.n + ' (' + l.cpt + ', ' + desc(l.cpt) + ') is linked to ' + pd.join(', ') + '. This service is normally for ' + SUPPORT_TEXT[l.cpt] + '.'); });
  // E07 POS
  V.forEach(l => { const p = +l.pos; if (!p) return; if ((isEM(l.cpt) || isPrev(l.cpt)) && [21, 23].includes(p)) add('E07', [l], 'Line ' + l.n + ' (' + l.cpt + ', ' + desc(l.cpt) + ') is an office-type code, but the place of service is ' + p + ' (' + POS_NAME[p] + ').'); if (isER(l.cpt) && p !== 23) add('E07', [l], 'Line ' + l.n + ' (' + l.cpt + ', ' + desc(l.cpt) + ') is an emergency room code, but the place of service is ' + p + ' (' + (POS_NAME[p] || 'other') + ').'); });
  // line outcomes
  const rank = { deny: 3, pend: 2, adjust: 1 }; const lines = L.map(l => {
    const es = fired.filter(f => f.lines.includes(l.n)); let status = 'pay', worst = 0; es.forEach(f => { if (rank[f.action] > worst) { worst = rank[f.action]; status = f.action === 'deny' ? 'deny' : f.action === 'pend' ? 'pend' : 'adjust'; } });
    let pay = l.charge; if (status === 'deny' || status === 'pend') pay = 0; else if (status === 'adjust') { const t = Object.values(tot).find(x => x.lines.includes(l)); pay = t && l.units ? l.charge * Math.min(1, LIMIT[l.cpt] / t.units) : l.charge; }
    return { n: l.n, cpt: l.cpt, name: NAME[l.cpt] || '', status, edits: es.map(f => f.id), billed: l.charge, payable: Math.round(pay * 100) / 100 };
  });
  const billed = lines.reduce((a, l) => a + l.billed, 0), payable = lines.reduce((a, l) => a + l.payable, 0);
  const anyPend = lines.some(l => l.status === 'pend'), anyDeny = lines.some(l => l.status === 'deny'), anyAdj = lines.some(l => l.status === 'adjust'), allDeny = lines.length && lines.every(l => l.status === 'deny');
  const decision = !lines.length ? 'empty' : anyPend ? 'pend' : allDeny ? 'deny' : (anyDeny || anyAdj) ? 'pay_with_adjustments' : 'pay';
  const r = { claim: c, fired, lines, billed: Math.round(billed * 100) / 100, payable: Math.round(payable * 100) / 100, atRisk: Math.round((billed - payable) * 100) / 100, decision, records: [], analystNote: '' };
  return finalize(r);
}
const DEC = { pay: 'Pay the claim', pay_with_adjustments: 'Pay with adjustments', pend: 'Pend and ask for records', deny: 'Deny the claim', empty: 'Add a service line' };
const RECORDS = ['visit note', 'procedure note', 'lab or test results', 'imaging report', 'documentation for modifier 59', 'documentation for modifier 25'];
function finalize(r) {
  r.decisionLabel = DEC[r.decision];
  const parts = r.fired.filter(f => f.action !== 'adjust' || true).map(f => f.message + ' ' + f.fix);
  if (r.decision === 'empty') r.providerNote = '';
  else if (!r.fired.length) r.providerNote = 'All ' + r.lines.length + ' line' + (r.lines.length > 1 ? 's' : '') + ' pass the sample edits. Payable: $' + r.payable.toFixed(2) + '.';
  else r.providerNote = 'Claim result: ' + r.decisionLabel.toLowerCase() + '. Billed $' + r.billed.toFixed(2) + ', payable $' + r.payable.toFixed(2) + '.\n' + parts.map((p, i) => (i + 1) + '. ' + p).join('\n') + (r.decision === 'pend' && r.records.length ? '\nPlease send: ' + r.records.join(', ') + '.' : '');
  return r;
}
const L = (dos, cpt, mod, ptr, units, charge, pos) => ({ dos, pos: pos || '11', cpt, mod: mod || '', ptr, units, charge });
const EXAMPLES = [
  { id: 'C1', label: 'Clean visit', claim: { age: 52, sex: 'M', dx: ['I10', 'E11.9', '', '', '', ''], lines: [L('12/08/26', '99214', '', 'AB', 1, 185), L('12/08/26', '36415', '', 'A', 1, 20), L('12/08/26', '93000', '', 'A', 1, 60)] } },
  { id: 'C2', label: 'Lab panel plus glucose', claim: { age: 61, sex: 'F', dx: ['E11.9', 'Z00.00', '', '', '', ''], lines: [L('12/08/26', '80053', '', 'A', 1, 45), L('12/08/26', '82947', '', 'A', 1, 15), L('12/08/26', '36415', '', 'A', 1, 20)] } },
  { id: 'C3', label: 'Visit plus skin biopsy', claim: { age: 44, sex: 'F', dx: ['L98.9', '', '', '', '', ''], lines: [L('12/09/26', '99213', '', 'A', 1, 140), L('12/09/26', '11102', '', 'A', 1, 210)] } },
  { id: 'C4', label: 'Wrong patient for the code', claim: { age: 70, sex: 'M', dx: ['Z00.00', '', '', '', '', ''], lines: [L('12/07/26', '99385', '', 'A', 1, 220), L('12/07/26', '88141', '', 'A', 1, 55)] } },
  { id: 'C5', label: 'Repeated lines and extra units', claim: { age: 33, sex: 'F', dx: ['M17.11', 'R07.9', '', '', '', ''], lines: [L('12/05/26', '99213', '', 'A', 1, 140), L('12/05/26', '99213', '', 'A', 1, 140), L('12/05/26', '36415', '', 'B', 3, 60), L('12/05/26', '20610', '', 'B', 1, 160), L('12/05/26', '93000', '', 'A', 1, 60, '21')] } },
];
module.exports = { EDITS, NAME, DEC, RECORDS, runEdits, finalize, clean, EXAMPLES, POS_NAME, LIMIT,
  prepare(body) { const c = body && body.claim; if (!c || typeof c !== 'object' || !Array.isArray(c.lines)) return { error: 'Send a claim with a lines list.' }; if (c.lines.length > 12) return { error: 'The sandbox takes up to 12 service lines.' }; const r = runEdits(c); if (r.decision === 'empty') return { error: 'Add at least one service line first.' }; return { ctx: { claim: r.claim, rules: r } }; } };
