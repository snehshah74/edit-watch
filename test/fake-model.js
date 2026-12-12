'use strict';
// Scripted stand-in for an OpenAI-compatible model API. For browser tests only. Not a real model.
const http = require('http');
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
http.createServer((req, res) => { let body = ''; req.on('data', c => body += c); req.on('end', () => {
  const m = JSON.parse(body), q = /Question from/.test(m.messages[1].content);
  const steps = [[call('t1', 'get_claim', {}), call('t1b', 'run_edits', {})], [call('t2', 'explain_edit', { edit_id: 'E02' })],
    [call('t3', 'submit_review', { decision: 'pend', records: ['documentation for modifier 59'], analyst_note: 'Glucose may have been a separate draw, so ask before denying.', answer: q ? 'Pend it and ask for the modifier 59 documentation.' : '' })]];
  const step = steps[Math.min(m.messages.filter(x => x.role === 'tool').length, 2)];
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null, tool_calls: step } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
}); }).listen(+process.env.FAKE_PORT || 5702);
