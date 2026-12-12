'use strict';
// Everything specific to this tool lives here: the words, the outcome rules, the playbook and the extra checks.
const { make } = require('./engine'); const { make: makeAgent } = require('./agentkit');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const cfg = {
  id: 'edit-watch', product: 'Edit watch',
  unit: ['edit', 'edits'], cap,
  dim: { customer: ['client', 'clients'], workflow: ['edit', 'edits'], sub: ['provider type', 'provider types'] },
  all: { customer: 'All clients', workflow: 'All edits' },
  syn: {
    call_id: 'claimid claimnumber lineid flagid findingid editid',
    ts: 'date flaggeddate flagdate decisiondate decidedat reviewdate datetime timestamp',
    customer: 'client plan healthplan payer customer organization account',
    workflow: 'edit editname editrule rule rulename policy policyname editcode ruleid',
    payer: 'providertype facilitytype specialty provider billingprovider claimtype',
    outcome: 'outcome status result disposition decision appealresult resolution',
    reason: 'overturnreason reason disputereason appealreason denialreason',
    amount: 'amount savings savingsamount flaggedamount proposedsavings value dollars',
  },
  need: { ts: 'a date column (the date the edit was flagged)', outcome: 'an outcome column (upheld, overturned, pending)' },
  outcomes: [
    ['noanswer', /pending|\bopen\b|in review|under review|awaiting|not yet|unresolved|queued/],
    ['handoff', /partial|adjust|reduc|modif|settle|compromis|split/],
    ['failed', /overturn|revers|reject|not[\s_-]?upheld|waiv|withdr|dismiss|provider won|paid in full/],
    ['completed', /uphold|upheld|sustain|affirm|accept|recover|realized|confirm/],
  ],
  labels: { completed: 'Upheld', handoff: 'Partly upheld', failed: 'Overturned', noanswer: 'Pending', other: 'Other' },
  rate: { name: 'upheld rate', verb: 'upheld', badVerb: 'were overturned or only partly upheld' },
  minReached: 25,
  playbook: [
    [/code set|outdated|retired|deleted|effective|quarter|hcpcs|version|code list/, 'Check that the edit uses the code set and effective dates in force on the date of service. Refresh the code list, then re-run this edit on the last two weeks of overturned claims.'],
    [/record|documentation|supplied|supporting|chart|notes?\b/, 'Providers are winning with documentation the edit never looks at. Decide whether the edit needs a documentation check or a softer message, and add what was supplied to its test cases.'],
    [/contract|fee schedule|carve|agreement|negotiat/, 'Check the client\'s contract terms for this provider type. If the contract overrides the policy, add an exclusion for it.'],
    [/modifier|bundl|ncci|unbundl|mue|global/, 'Review the modifier and bundling logic against the current NCCI edits and MUE values, and test it with the claims that were overturned.'],
    [/duplicate|already paid|prior payment|corrected/, 'Check how the edit finds earlier payments, and whether corrected claims are being treated as duplicates.'],
    [/member|eligib|coverage|retro/, 'Check the eligibility date logic, including retroactive coverage changes.'],
    [/medical necessity|clinical|guideline|lcd|ncd|criteria/, 'Compare the edit with the current clinical policy or coverage guideline, and route cases that need clinical judgment to a reviewer.'],
  ],
  playbookDefault: 'Pull the overturned claims, group them by what the provider sent back, and write down the pattern before changing the edit.',
  owner: r => { const s = String(r || '').toLowerCase(); if (/code set|outdated|retired|effective|version|code list|hcpcs/.test(s)) return 'Policy and content team (edit logic)'; if (/record|documentation|medical necessity|clinical|guideline/.test(s)) return 'Clinical policy team'; if (/contract|fee/.test(s)) return 'Client success, with the client\'s payment integrity lead'; return 'Policy and content team'; },
  noteTitle: 'edit performance summary', noteSubject: c => 'Weekly edit performance for ' + c,
  system: `You help a payment integrity team at a company that sells claim-editing software to health insurers. A product manager has loaded an export of flagged claim edits and what happened to them (upheld, partly upheld, overturned, pending). Work out which edits are losing at appeal or provider dispute this week, for which client and provider type, why, and what to do first.

Rules:
- Use the tools to check facts before you state them. Never invent clients, edits, provider types, claim ids, rates, dollar amounts or counts.
- Say what changed (before and after upheld rates, edits affected) and the most likely cause from the overturn reasons. If the data does not show a cause, say so. Do not guess at causes the reasons do not support.
- Rank actions by value affected, biggest first. Name an owner: the policy and content team, the clinical policy team, or client success.
- Tickets and client notes are generated from the data, so do not write them.
- Plain language, no jargon beyond normal claims terms, no exclamation marks.
- Finish by calling submit_plan once. If the user asked a question, put the direct answer in "answer".`,
  // Savings flagged more than 21 days before the end of the export that still have no decision.
  extras: (R, h) => {
    const cut = R.asOfMs - 21 * h.DAY, m = new Map();
    R.calls.forEach(c => { if (c.day > cut) return; const k = c.customer + '\u0001' + c.workflow; const o = m.get(k) || { customer: c.customer, workflow: c.workflow, n: 0, all: 0, amt: 0, oldest: c.day }; o.all++; if (c.outcome === 'noanswer') { o.n++; o.amt += c.amt; if (c.day < o.oldest) o.oldest = c.day; } m.set(k, o); });
    return [...m.values()].filter(o => o.n >= 5 && o.n / o.all >= 0.2).sort((a, b) => b.amt - a.amt || b.n - a.n).slice(0, 5).map(o => ({ customer: o.customer, workflow: o.workflow, big: o.amt ? h.money(o.amt) : o.n + '', head: o.workflow + ': ' + o.n + ' of ' + o.all + ' older edits have no decision', where: o.customer, sub: 'These were flagged more than 3 weeks before the end of the export. The oldest was flagged on ' + h.dayStr(o.oldest) + (R.hasAmount ? ', and ' + h.money(o.amt) + ' of flagged savings is waiting.' : '.'), next: 'Ask the client who owns the next step for these, and whether the provider response window has closed.' }));
  },
  ui: {
    tag: 'A weekly review of flagged claim edits and what happened to them',
    h1: 'Which edits are losing at appeal, and why',
    lede: 'Upload an export of your flagged claim edits and their outcomes. You get the edits and provider types where the upheld rate fell, the overturn reason that grew, the savings affected, a ticket for the policy team and a note for each client.',
    sampleBtn: 'Try the sample: 3,600 edits, 3 clients',
    demoCap: 'Every square is one edit. This is invented data for one client\'s edit on hospital outpatient claims over 28 days. When the edit started using a retired code list, the red squares appeared.',
    needs: [['date', 'Required. The date the edit was flagged: 2026-12-08 or 12/08/2026.'], ['outcome', 'Required. Upheld, partially upheld, overturned, pending and similar words are understood.'], ['client', 'The health plan the edit ran for.'], ['edit', 'The edit or policy name or code.'], ['provider type', 'Hospital outpatient, physician group and so on. Needed to find a problem tied to one kind of provider.'], ['overturn reason and savings', 'Why an edit lost, and the dollar amount flagged. Needed to say why and how much.']],
    demoFlag: 'Edit starts using a retired code list',
    tapeTitle: 'The edit tape', tapeSub: 'Each square is one flagged edit. Pick a finding or any client and edit to see what happened day by day. The shaded days are this week.',
    gridTitle: 'Every client and edit', qExample: 'Optional question, for example: is the implant edit losing for every client?',
    c_paper: '#F7F8F6', c_ink: '#0F1A1F', c_done: '#1F6F5B', c_hand: '#C9962B', c_fail: '#BA3B28', c_failbg: '#FBEDE8', c_goodbg: '#E5F1EC',
    colors: { completed: '#1F6F5B', handoff: '#C9962B', failed: '#BA3B28', noanswer: '#D3D8DB', other: '#B7BFC4' }, band: '#E5F1EC',
    legend: { completed: 'Upheld', handoff: 'Partly upheld', failed: 'Overturned', noanswer: 'Pending' },
    verb: 'upheld', verbcap: 'Upheld', bad: 'overturned or cut back', u1: 'edit', u2: 'edits', u2cap: 'Edits',
    t1: 'Edits this week', t2: 'Upheld', t3: 'Partly upheld', custCap: 'Client', wfCap: 'Edit', subCap: 'Provider type',
    whyHead: 'Why edits were overturned or cut back',
    method: 'The upheld rate is upheld edits divided by edits that have a decision. Pending edits are left out. A segment is flagged only when both periods have at least 25 decided edits, the drop is 10 points or more, and it is statistically clear. Dollar figures use the average flagged amount of the overturned edits.',
    extrasTitle: 'Savings waiting on a decision', extrasSub: 'Edits flagged more than 21 days before the end of the export that still have no decision.',
    file: 'edit-watch', sample: 'sample-edits.csv',
  },
};
const E = make(cfg); const A = makeAgent(cfg, E);
module.exports = { cfg, E, A };
