// node scripts/export.mjs --run <run> : builds web/data.json from what Meko stored, not from the run's own log
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { openStore } from '../src/meko.mjs';
import { Desk } from '../src/desk.mjs';
const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1]; };
const run = arg('--run');
const store = await openStore();
const desk = new Desk({ store, llm: null, run });
const ids = JSON.parse(readFileSync(`out/${run}.json`, 'utf8')).records.map((r) => r.id);
const claims = [];
for (const id of ids) claims.push({ id, steps: await desk.history(await desk.open(id)) });
const rulings = (await desk.rulings()).map(({ memoryId, ...r }) => r);
const score = existsSync('out/score.json') ? JSON.parse(readFileSync('out/score.json', 'utf8')) : [];
writeFileSync('web/data.json', JSON.stringify({ run, store: store.kind, claims, rulings, score }));
console.log(claims.length, 'claims,', rulings.length, 'rulings,', claims.reduce((a, c) => a + c.steps.length, 0), 'stored steps');
