// node scripts/overrule.mjs --run <run> --ruling R-002 --case C-024 --outcome replace --holding "..."
// A person overrules a ruling. Every decision that leaned on it is reopened and decided again (round 2).
import { readFileSync, writeFileSync } from 'node:fs';
import { openStore } from '../src/meko.mjs';
import { LLM } from '../src/llm.mjs';
import { Desk, reliedOn } from '../src/desk.mjs';
const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1]; };
const run = arg('--run'), old = arg('--ruling'), id = arg('--case');
const file = `out/${run}.json`, data = JSON.parse(readFileSync(file, 'utf8'));
const desk = new Desk({ store: await openStore(), llm: LLM.fromEnv(), run });
const self = data.records.find((r) => r.id === id);
const hit = reliedOn(data.records, old).filter((r) => r.id !== id);
const ruling = await desk.rule({ id, outcome: arg('--outcome'), holding: arg('--holding'), facts: self.intake.facts.summary, by: 'a person on appeal', overrules: old });
console.log(`${ruling.id} overrules ${old}. Reopened: ${hit.map((r) => r.id).join(', ') || 'none'}`);
data.reopened = [];
for (const r of hit) {
  const again = await desk.decide({ id: r.id, claim: r.intake.claim }, 2);
  data.reopened.push({ ...again, because: ruling.id });
  console.log(r.id, r.judge.decision.outcome, '->', again.judge.decision.outcome, (again.judge.decision.rulings ?? []).map((x) => x.id).join());
}
writeFileSync(file, JSON.stringify(data, null, 1));
