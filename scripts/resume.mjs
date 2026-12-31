// node scripts/resume.mjs : stops a claim halfway, then finishes it in a new process state from what Meko stored
import { openStore } from '../src/meko.mjs';
import { LLM } from '../src/llm.mjs';
import { Desk } from '../src/desk.mjs';
const run = `resume-${Date.now() % 1e6}`, claim = { id: 'T-001', claim: 'My sister gave me the Heron lamp with a gift note. It is unused and came 8 days ago. I would like to return it.' };
const first = new Desk({ store: await openStore(), llm: LLM.fromEnv(), run });
first.stopAfter = 'clerk';
await first.decide(claim).catch((e) => console.log(e.message));
await new Promise((r) => setTimeout(r, 4000)); // a turn can take a moment to show up in reads; without the wait the last step may simply run again
const again = new Desk({ store: await openStore(), llm: LLM.fromEnv(), run });
const r = await again.decide(claim);
console.log('Read back from Meko:', r.resumed.join(', '));
console.log('Outcome:', r.judge.decision.outcome, (r.judge.decision.rulings ?? []).map((x) => x.id).join());
