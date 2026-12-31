// node scripts/run.mjs [--no-memory] [--run name] [--set heldout] [--only C-001,C-002]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { openStore } from '../src/meko.mjs';
import { LLM } from '../src/llm.mjs';
import { Desk } from '../src/desk.mjs';
const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1]; };
const memory = !process.argv.includes('--no-memory');
const run = arg('--run') ?? `${(arg('--set') ?? 'cases').replaceAll(',', '-')}-${memory ? 'memory' : 'baseline'}`;
const only = arg('--only')?.split(',');
const store = await openStore();
const desk = new Desk({ store, llm: LLM.fromEnv(), run, memory });
const cases = (arg('--set') ?? 'cases').split(',').flatMap((f) => JSON.parse(readFileSync(`data/${f}.json`, 'utf8')).map((c) => ({ ...c, set: f }))).filter((c) => !only || only.includes(c.id));
mkdirSync('out', { recursive: true });
const out = [];
for (const c of cases) {
  // The desk sees the claim only. Family, role and expected answer stay out of every prompt.
  const r = await desk.decide({ id: c.id, claim: c.claim });
  const got = r.judge.decision.outcome;
  // A person rules when the desk asks. When the desk decided alone and got it wrong, the customer appeals and a person rules too.
  if (memory && c.human && !(await desk.rulings()).some((x) => x.from === c.id)) {
    r.human = await desk.rule({ id: c.id, ...c.human, facts: r.intake.facts.summary, by: got === 'ask_human' ? 'a person' : 'a person on appeal' });
  }
  out.push({ ...r, family: c.family, role: c.role, set: c.set, expected: c.expected });
  writeFileSync(`out/${run}.json`, JSON.stringify({ run, store: store.kind, model: desk.llm.model, records: out }, null, 1));
  console.log(c.id, c.family.padEnd(9), c.role.padEnd(6), got.padEnd(9), c.expected.includes(got) ? 'ok' : `EXPECTED ${c.expected}`, (r.judge.decision.rulings ?? []).map((x) => x.id).join(), r.judge.sentBack.length ? `sent back ${r.judge.sentBack.length}` : '');
}
