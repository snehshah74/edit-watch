# Claim sandbox

Type a claim onto a claim form and see, as you type, which payment edits fire, on which line, why, and what the provider can do to fix it. Change a code, a modifier, a date or the patient and the result updates. An AI agent (optional) reads the claim and the edits with tools and reviews the result.

**The edits are a small illustrative set, not any vendor's content or any payer's policy.** They cover duplicate lines, bundled codes, modifier 25 and 59, age and sex, daily unit limits, diagnosis support, place of service and diagnosis pointers. Code pairs, limits and age bands are sample values for demonstration. Procedure names are plain-words labels, not official descriptors.

The agent can only choose a decision the rules allow (it can never pay a claim the edits deny or deny one they would pay), can request records only from a fixed list, and cannot change what fired or the money. The provider note is written from the edits that fired.

## Run and deploy
```
npm test       # 20 edit tests, 16 agent/server tests
npm start      # http://localhost:3000
```
Page: GitHub Pages (`main`, `/docs`). Backend: Cloudflare (`npx wrangler deploy`, then `wrangler secret put GROQ_API_KEY` and `ACCESS_CODE`) or Render (`render.yaml`). Open the page once with `?api=https://your-backend`. Keys live only in the host's secret settings.

## What is not proven
Real claim editing needs licensed code sets, payer policy and clinical review. This shows the interaction, not the content. It has not been run with a real model.
