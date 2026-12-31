// node scripts/score.mjs cases heldout : compares the runs with and without memory
import { readFileSync, writeFileSync } from 'node:fs';
const row = (name) => {
  const { records, store, model } = JSON.parse(readFileSync(`out/${name}.json`, 'utf8'));
  const got = (r) => r.judge.decision.outcome, ok = (r) => r.expected.includes(got(r));
  const later = records.filter((r) => r.role === 'follow' || r.role === 'trap');
  const usage = records.map((r) => [r.intake, r.clerk, r.doubter, r.judge].flatMap((s) => [s.usage].flat().filter(Boolean)));
  const sum = (f) => usage.flat().reduce((a, u) => a + f(u), 0);
  return {
    run: name, store, model, claims: records.length, right: records.filter(ok).length,
    'later claims right': `${later.filter(ok).length}/${later.length}`,
    'asked a person': records.filter((r) => got(r) === 'ask_human').length,
    'wrong without asking': records.filter((r) => !ok(r) && got(r) !== 'ask_human').length,
    'sent back': records.filter((r) => r.judge.sentBack.length).length,
    'tokens per claim': Math.round(sum((u) => u.input + u.output) / records.length),
    'model seconds per claim': +(sum((u) => u.ms) / 1000 / records.length).toFixed(1),
  };
};
const rows = process.argv.slice(2).flatMap((s) => [row(`${s}-memory`), row(`${s}-baseline`)]);
console.table(rows);
writeFileSync('out/score.json', JSON.stringify(rows, null, 1));
