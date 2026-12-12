'use strict';
// The agent reviews a claim after the sample edits have run. It can read the claim, re-run the edits and read what each edit means.
// It cannot invent edits or change what fired. The model only chooses between decisions the server allows, picks which records
// to request from a fixed list, and writes a one-sentence note for the analyst. The provider note is written from the fired edits.
const { makeClient } = require('./llm'); const D = require('./domain');
const TOOLS = [
  { name: 'get_claim', description: 'The claim as submitted: patient age and sex, diagnoses A to F, and the service lines.', input_schema: { type: 'object', properties: {} } },
  { name: 'run_edits', description: 'The edits that fired on this claim, which lines each one hit, and the outcome per line.', input_schema: { type: 'object', properties: {} } },
  { name: 'explain_edit', description: 'What an edit checks and how a provider can fix it.', input_schema: { type: 'object', properties: { edit_id: { type: 'string', enum: Object.keys(D.EDITS) } }, required: ['edit_id'] } },
  { name: 'submit_review', description: 'Submit the review once. "decision" must be one of the allowed decisions given in the first message. "records" lists what to request from the provider (only when pending), chosen from the allowed list. "analyst_note" is one plain sentence for the claim analyst. If a question was asked, put the answer in "answer".', input_schema: { type: 'object', properties: { decision: { type: 'string', enum: ['pay', 'pay_with_adjustments', 'pend', 'deny'] }, records: { type: 'array', items: { type: 'string', enum: D.RECORDS } }, analyst_note: { type: 'string' }, answer: { type: 'string' } }, required: ['decision', 'analyst_note'] } },
];
const ALLOWED = { pay: ['pay'], pay_with_adjustments: ['pay_with_adjustments', 'pend'], pend: ['pend'], deny: ['deny', 'pend'] };
const SYSTEM = `You help a claim analyst at a health plan review a claim after a set of illustrative payment edits has run. You are checking the result and writing a short note.

Rules:
- Use the tools to read the claim and the edits that fired before you decide. Never claim an edit fired that did not.
- Choose only a decision from the allowed list in the first message. You may choose to pend instead of deny when records could settle it.
- Choose records to request only from the allowed list, and only when you pend.
- The edits are sample rules, not a real payer's policy. Say so if asked about policy.
- Plain language, no exclamation marks. Finish by calling submit_review once.`;
function runTool(name, input, ctx) {
  const r = ctx.rules;
  if (name === 'get_claim') return { patient_age: r.claim.age, patient_sex: r.claim.sex, diagnoses: r.claim.dx.map((d, i) => d ? 'ABCDEF'[i] + ': ' + d : null).filter(Boolean), lines: r.claim.lines.filter(l => l.cpt || l.charge).map((l, i) => ({ line: i + 1, date: l.dos, place_of_service: l.pos, code: l.cpt, name: D.NAME[l.cpt] || undefined, modifier: l.mod || undefined, diagnosis_pointer: l.ptr, units: l.units, charge: l.charge })) };
  if (name === 'run_edits') return { decision_by_rules: r.decision, edits: r.fired.map(f => ({ id: f.id, name: f.name, outcome: f.action, lines: f.lines, message: f.message })), lines: r.lines.map(l => ({ line: l.n, status: l.status, billed: l.billed, payable: l.payable })) };
  if (name === 'explain_edit') { const e = D.EDITS[input && input.edit_id]; return e ? { name: e.name, outcome: e.action, how_to_fix: e.fix } : { error: 'Unknown edit id.' }; }
  return { error: 'Unknown tool.' };
}
const describe = (n, i, o) => n === 'get_claim' ? 'Read the claim: ' + (o.lines || []).length + ' lines' : n === 'run_edits' ? 'Ran the edits: ' + (o.edits || []).length + ' fired' : n === 'explain_edit' ? 'Read what ' + (i.edit_id || '?') + ' checks' : n;
function build(ctx, sub, source) {
  sub = sub || {}; const r = JSON.parse(JSON.stringify(ctx.rules)); const ok = ALLOWED[r.decision] || [r.decision];
  r.decision = ok.includes(sub.decision) ? sub.decision : r.decision;
  r.records = r.decision === 'pend' ? (Array.isArray(sub.records) ? sub.records.filter(x => D.RECORDS.includes(x)) : []).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3) : [];
  r.analystNote = String(sub.analyst_note || '').slice(0, 240);
  return { source, review: D.finalize(r), answer: String(sub.answer || '').slice(0, 500) };
}
function basePlan(ctx) { return { source: 'rules', review: ctx.rules, answer: '' }; }
async function runAgent(o) {
  const ctx = o.ctx, client = o.client || makeClient(o.llm, { fetchImpl: o.fetchImpl, sleep: o.sleep }), maxTurns = o.maxTurns || 8, r = ctx.rules;
  client.start(SYSTEM, TOOLS, 'A claim has been run through the sample edits. Rules say: ' + r.decision + ' (' + r.fired.length + ' edit' + (r.fired.length === 1 ? '' : 's') + ' fired). Allowed decisions: ' + (ALLOWED[r.decision] || [r.decision]).join(', ') + '. Allowed records to request: ' + D.RECORDS.join('; ') + '.\n\n' + (o.question ? 'Question from the analyst: ' + String(o.question).slice(0, 400) + '\n\n' : '') + 'Read the claim and the edits with the tools, then submit your review.');
  const trace = [], usage = { input: 0, output: 0 }; let sub = null;
  for (let t = 0; t < maxTurns && !sub; t++) {
    const x = await client.step(); usage.input += x.usage.input; usage.output += x.usage.output;
    if (!x.calls.length) { client.nudge('Call submit_review now.'); continue; }
    const results = [];
    for (const c of x.calls) {
      if (c.name === 'submit_review') { sub = c.input || {}; trace.push({ tool: 'submit_review', note: 'Review submitted' }); results.push({ id: c.id, content: 'Received.' }); continue; }
      const out = runTool(c.name, c.input || {}, ctx); trace.push({ tool: c.name, input: c.input || {}, note: describe(c.name, c.input || {}, out) }); results.push({ id: c.id, content: JSON.stringify(out).slice(0, 4500) });
    }
    client.addResults(results);
  }
  if (!sub) { const b = basePlan(ctx); b.note = 'The agent did not finish, so this is the rule-based result.'; return { plan: b, trace, usage }; }
  return { plan: build(ctx, sub, 'agent'), trace, usage, model: client.label };
}
module.exports = { TOOLS, SYSTEM, runTool, basePlan, build, runAgent, ALLOWED };
