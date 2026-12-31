import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalStore } from '../src/local-store.mjs';
import { Desk, reliedOn } from '../src/desk.mjs';
import { check } from '../src/check.mjs';
import { formatRuling, parseRuling, rulingsIn, sectionsIn, withStatus } from '../src/rulings.mjs';
import { Meko, parseReply } from '../src/meko.mjs';

const R = { id: 'R-001', overrules: null, from: 'C-005', by: 'a person', outcome: 'credit', holding: 'A gift recipient gets store credit.', facts: 'An unused lamp was a gift.' };
const S = [{ id: 'S1', text: 'Unused items may be returned within 30 days.' }];
const good = { outcome: 'credit', reason: 'It was a gift.', policy: [{ id: 'S1', quote: 'within 30 days' }], rulings: [{ id: 'R-001', quote: 'gets store credit' }] };

test('a ruling survives the trip through plain text', () => {
  assert.deepEqual(parseRuling(formatRuling(R)), R);
  const o = { ...R, id: 'R-009', overrules: 'R-001' };
  assert.deepEqual(parseRuling(formatRuling(o)), o);
  const h = { ...R, from: 'H-002' };
  assert.deepEqual(parseRuling(formatRuling(h)), h, 'any case prefix is read');
});
test('a ruling is standing until a later one overrules it', () => {
  const b = withStatus([R, { ...R, id: 'R-002', overrules: 'R-001' }]);
  assert.deepEqual(b.map((r) => r.status), ['overruled by R-002', 'standing']);
});
test('rulings and sections are found in any reply shape', () => {
  const reply = { memory: { results: [{ id: 'm1', memory: formatRuling(R) }] }, knowledge_base: { hits: [{ content: '# Policy\n\nS1. Unused items.\n\nS2. Damaged items.' }] } };
  assert.equal(rulingsIn(reply)[0].memoryId, 'm1');
  assert.deepEqual(sectionsIn(reply).map((s) => s.id), ['S1', 'S2']);
});
test('the checker accepts a backed decision', () => assert.deepEqual(check(good, { sections: S, rulings: [{ ...R, status: 'standing' }] }), []));
test('the checker refuses what is not real', () => {
  const bad = (d, ctx = {}) => check({ ...good, ...d }, { sections: S, rulings: [{ ...R, status: 'standing' }], ...ctx }).length;
  assert.ok(bad({ policy: [{ id: 'S1', quote: 'within 60 days' }] }));
  assert.ok(bad({ policy: [{ id: 'S9', quote: 'x' }] }));
  assert.ok(bad({ policy: [{ id: 'S1', quote: '' }] }));
  assert.ok(bad({ rulings: [{ id: 'R-404', quote: 'x' }] }));
  assert.ok(bad({}, { rulings: [{ ...R, status: 'overruled by R-002' }] }));
  assert.ok(bad({ policy: [], rulings: [] }));
  assert.ok(bad({ outcome: 'maybe' }));
});

// A scripted model: it answers by role and records every prompt it was given.
function fake(judge) {
  const seen = [];
  return { seen, model: 'fake', async json(system, user) {
    const role = /intake clerk/.test(system) ? 'intake' : /records clerk/.test(system) ? 'clerk' : /the doubter\. You/.test(system) ? 'doubter' : 'judge';
    seen.push({ role, user });
    const value = role === 'intake' ? { summary: 'An unused gift lamp came back.', situation: 'It was a gift with a note.' }
      : role === 'clerk' ? { rulings: [...user.matchAll(/^(R-\d+)/gm)].map((m) => ({ id: m[1], applies: true, why: 'Same facts.' })) }
      : role === 'doubter' ? { gap: false, fact: '', why: 'Foreseen.' }
      : judge(user, seen.filter((s) => s.role === 'judge').length);
    return { value, usage: { model: 'fake', input: 10, output: 5, ms: 1 } };
  } };
}
const store = () => { const s = new LocalStore(null); s.addKnowledge('# Returns policy\n\nS1. Unused items may be returned within 30 days.'); return s; };
const ask = { outcome: 'ask_human', reason: 'Not foreseen.', policy: [], rulings: [] };

test('a human answer becomes a ruling that the next claim relies on, and overruling reopens it', async () => {
  const st = store();
  const llm = fake((u) => (/HOLDING: A gift/.test(u) ? { ...good, policy: [] } : ask));
  const desk = new Desk({ store: st, llm });
  const a = await desk.decide({ id: 'C-001', claim: 'A gift lamp, unused.' });
  assert.equal(a.judge.decision.outcome, 'ask_human');
  await desk.rule({ id: 'C-001', outcome: 'credit', holding: R.holding, facts: 'An unused gift lamp came back.' });
  const b = await desk.decide({ id: 'C-002', claim: 'Another gift lamp, unused.' });
  assert.equal(b.judge.decision.rulings[0].id, 'R-001');
  assert.deepEqual(reliedOn([a, b], 'R-001').map((r) => r.id), ['C-002']);
  await desk.rule({ id: 'C-002', outcome: 'refuse', holding: 'Gifts are not returned.', facts: 'A gift lamp.', overrules: 'R-001' });
  assert.equal((await desk.rulings())[0].status, 'overruled by R-002');
  const c = await desk.decide({ id: 'C-002', claim: 'Another gift lamp, unused.' }, 2);
  assert.ok(!c.clerk.compared.some((x) => x.id === 'R-001'), 'an overruled ruling is not compared again');
});
test('an invented quote is sent back once, then goes to a person', async () => {
  const llm = fake(() => ({ outcome: 'refund', reason: 'Fine.', policy: [{ id: 'S1', quote: 'always refund' }], rulings: [] }));
  const r = await new Desk({ store: store(), llm }).decide({ id: 'C-001', claim: 'Unused lamp.' });
  assert.equal(r.judge.decision.outcome, 'ask_human');
  assert.equal(r.judge.sentBack.length, 2);
  assert.match(llm.seen.at(-1).user, /SENT BACK/);
});
test('a ruling the clerk skips is asked about again, and never dropped in silence', async () => {
  const st = store();
  const { id } = await st.call('memory_add', { text: formatRuling({ ...R, id: 'R-007' }) });
  await st.call('memory_promote', { memory_ids: [id] });
  const llm = fake(() => ask), plain = llm.json;
  let n = 0;
  llm.json = async (sys, user) => (/records clerk/.test(sys) && n++ < 1 ? { value: { rulings: [{ id: 'R-001', applies: true, why: 'x' }] }, usage: { model: 'fake', input: 1, output: 1, ms: 1 } } : plain(sys, user));
  const r = await new Desk({ store: st, llm }).decide({ id: 'C-009', claim: 'Unused gift lamp.' });
  assert.deepEqual(r.clerk.compared.map((c) => [c.id, c.applies]), [['R-007', true]]);
  n = -9;
  await assert.rejects(new Desk({ store: st, llm, run: 'b' }).decide({ id: 'C-010', claim: 'Unused gift lamp.' }), /did not compare every ruling/);
});
test('a stopped run resumes from the stored turns without asking the model again', async () => {
  const st = store(), llm = fake(() => ask);
  const first = new Desk({ store: st, llm });
  first.stopAfter = 'clerk';
  await assert.rejects(first.decide({ id: 'C-001', claim: 'Unused lamp.' }), /Stopped on purpose/);
  const n = llm.seen.length;
  const r = await new Desk({ store: st, llm }).decide({ id: 'C-001', claim: 'Unused lamp.' });
  assert.deepEqual(r.resumed, ['intake', 'clerk']);
  assert.equal(llm.seen.length, n + 2);
});
test('without memory the desk never sees a ruling', async () => {
  const st = store();
  const { id } = await st.call('memory_add', { text: formatRuling(R) });
  await st.call('memory_promote', { memory_ids: [id] });
  const r = await new Desk({ store: st, llm: fake(() => ask), memory: false }).decide({ id: 'C-009', claim: 'Unused gift lamp.' });
  assert.deepEqual(r.clerk.rulings, []);
});

test('the MCP client reads JSON and event-stream replies and keeps the session', async () => {
  assert.equal(parseReply('event: message\ndata: {"jsonrpc":"2.0","id":3,"result":{"a":1}}\n\n', 3).result.a, 1);
  const calls = [];
  const m = new Meko({ url: 'http://x', key: 'k', datapack: 'dp', fetchImpl: async (u, o) => {
    const b = JSON.parse(o.body); calls.push({ b, h: o.headers });
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: b.id, result: { content: [{ type: 'text', text: '{"ok":true}' }] } }), { headers: { 'mcp-session-id': 's1' } });
  } });
  await m.connect();
  assert.deepEqual(await m.call('memory_add', { text: 'x' }), { ok: true });
  assert.equal(calls.at(-1).h['mcp-session-id'], 's1');
  assert.equal(calls.at(-1).b.params.arguments.datapack_id, 'dp');
});
