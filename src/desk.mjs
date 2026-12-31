import { formatRuling, rulingsIn, sectionsIn, withStatus } from './rulings.mjs';
import { check } from './check.mjs';

const SHOP = 'You work at the returns desk of Fern & Fuse, a shop for lamps and houseplants. Reply with one JSON object and nothing else.';
const PROMPT = {
  intake: `${SHOP}
You are the intake clerk. Write down what the customer said. Do not judge the claim and do not add anything.
{"summary": one neutral sentence, "item": string, "price": number or null, "days_since_delivery": number or null, "situation": one sentence naming what is unusual about the claim, or "nothing unusual", "asks_for": string}`,
  clerk: `${SHOP}
You are the records clerk. You get a claim and past rulings of this desk. For each ruling, compare the facts. A ruling applies only if the situation its HOLDING describes is the situation in this claim, including when the holding tells the desk to refuse. If a fact that the holding depends on is different or missing, it does not apply.
Compare every ruling you are given, and copy its id exactly.
{"rulings": [{"id": the id of the ruling, "applies": true or false, "why": one short sentence naming the fact that decides it}]}`,
  doubter: `${SHOP}
You are the doubter. You get a claim and the policy. Your only job is to say whether the policy foresees this situation. Go through the claim fact by fact: who received the item, who paid, how it got there, what proof there is, what kind of item it is, what exactly is coming back. There is a gap when a fact would change what a fair desk does, and no section says what to do about it, or when following a section to the letter would be impossible or would harm someone. There is no gap when a section already covers the fact, even if the customer dislikes the answer. A missing detail the customer simply did not mention is not a gap.
{"gap": true or false, "fact": the fact the policy does not foresee, or "", "why": one short sentence}`,
  judge: `${SHOP}
You are the judge. Decide the claim from the policy sections and the past rulings you are given, and from nothing else.
1. A standing ruling that applies says how the policy is read in that situation. Follow it, including its limits.
2. If a policy section says that a person must always decide, the outcome is "ask_human".
3. If the doubter found a gap and no ruling that applies covers it, the outcome is "ask_human". Do not guess.
4. Otherwise apply the policy as written.
"refund" is money back, "credit" is store credit, "replace" is a new or correct item, "refuse" is none of these.
Quote word for word, only the words you rely on. The reason is for the customer: two plain sentences at most.
{"outcome": "refund" | "credit" | "replace" | "refuse" | "ask_human", "reason": string, "policy": [{"id": the id of the section, "quote": string}], "rulings": [{"id": the id of the ruling, "quote": string from its HOLDING}]}`,
};
const rulingText = (r) => `${r.id} (${r.status}, outcome ${r.outcome})\nHOLDING: ${r.holding}\nFACTS: ${r.facts}`;

export class Desk {
  constructor({ store, llm, run = 'main', memory = true, log = () => {} }) {
    Object.assign(this, { store, llm, run, memory, log });
  }
  async open(id) {
    const c = await this.store.call('conversation_create', { agent_id: 'desk', session_id: `${this.run}:${id}`, title: `${this.run} ${id}`, metadata: { app: 'precedent', run: this.run, case: id } });
    return c.conversation_id ?? c.id;
  }
  // Every step is one stored turn. The output is JSON, so the audit page and a resumed run both read it back.
  async step(ctx, name, input, reasoning, plan, output, usage) {
    await this.store.call('conversation_add_message', {
      conversation_id: ctx.conversation, agent_id: 'desk', seed: `${this.run}:${ctx.id}:${ctx.round}:${name}`,
      input, output: JSON.stringify({ step: name, round: ctx.round, ...output, usage }), reasoning, plan,
    });
    for (const u of [usage].flat().filter(Boolean)) {
      await this.store.call('track_token_usage', { conversation_id: ctx.conversation, name, input_tokens: u.input, output_tokens: u.output, total_tokens: u.input + u.output, model: u.model });
    }
    ctx.steps[name] = { step: name, round: ctx.round, ...output, usage };
    this.log(ctx.id, name);
    if (this.stopAfter === name) throw new Error(`Stopped on purpose after ${name}`);
  }
  async history(conversation) {
    const c = await this.store.call('conversation_get', { conversation_id: conversation, agent_id: 'desk', include_messages: true, limit: 100 });
    return stepsIn(c);
  }

  async decide({ id, claim }, round = 1) {
    const conversation = await this.open(id);
    const past = (await this.history(conversation)).filter((s) => s.round === round);
    const ctx = { id, round, conversation, steps: Object.fromEntries(past.map((s) => [s.step, s])) };
    const resumed = past.map((s) => s.step);

    if (!ctx.steps.intake) {
      const { value, usage } = await this.llm.json(PROMPT.intake, claim);
      await this.step(ctx, 'intake', claim, 'Restated the claim without judging it.', ['read claim'], { claim, facts: value }, usage);
    }
    const { facts } = ctx.steps.intake;

    if (!ctx.steps.clerk) {
      const query = `${facts.summary} ${facts.situation}`;
      const search = (q) => this.store.call('knowledgebase_search', { conversation_id: conversation, agent_id: 'clerk', query: q, limit: 6 });
      // The policy is one short document. It is read once per run; the desk stops rather than decide without it.
      this.policy ??= sectionsIn(await search('returns policy: unused, damaged, opened, made-to-order, goods over $200, when the desk asks a person'));
      if (!this.policy.length) throw new Error('The policy is not in the knowledge base. Run scripts/setup.mjs first.');
      const sections = this.policy;
      const book = this.memory ? await this.rulings(conversation) : [];
      const rulings = book.length ? withStatus(rulingsIn(await search(query)), book).filter((r) => r.from !== id) : [];
      const standing = rulings.filter((r) => r.status === 'standing');
      const compared = [], usage = [];
      // A ruling the clerk skips would vanish without a trace, so the skipped ones are asked about again.
      for (let i = 0; i < 3 && compared.length < standing.length; i++) {
        const left = standing.filter((s) => !compared.some((c) => c.id === s.id));
        const r = await this.llm.json(PROMPT.clerk, `CLAIM\n${claim}\n\nPAST RULINGS\n${left.map(rulingText).join('\n\n')}`);
        usage.push(r.usage);
        for (const s of left) {
          const c = (r.value.rulings ?? []).find((x) => x.id === s.id);
          if (typeof c?.applies === 'boolean') compared.push({ id: s.id, applies: c.applies, why: String(c.why ?? '') });
        }
      }
      if (compared.length < standing.length) throw new Error(`The clerk did not compare every ruling for ${id}`);
      await this.step(ctx, 'clerk', query, compared.map((c) => `${c.id} ${c.applies ? 'applies' : 'does not apply'}: ${c.why}`).join('\n') || 'No past ruling was found.', ['search memory and policy', 'compare facts'], { query, sections, rulings, compared }, usage);
    }
    const { sections, rulings, compared } = ctx.steps.clerk;

    if (!ctx.steps.doubter) {
      const { value, usage } = await this.llm.json(PROMPT.doubter, `CLAIM\n${claim}\n\nPOLICY\n${sections.map((s) => `${s.id}. ${s.text}`).join('\n')}`);
      await this.step(ctx, 'doubter', claim, value.why, ['look for a gap in the policy'], { doubt: value }, usage);
    }
    const { doubt } = ctx.steps.doubter;

    if (!ctx.steps.judge) {
      const usable = rulings.filter((r) => compared.find((c) => c.id === r.id)?.applies);
      const brief = `CLAIM\n${claim}\n\nPOLICY\n${sections.map((s) => `${s.id}. ${s.text}`).join('\n')}\n\nPAST RULINGS THAT APPLY\n${usable.map((r) => `${rulingText(r)}\nWHY IT APPLIES: ${compared.find((c) => c.id === r.id).why}`).join('\n\n') || 'None.'}\n\nTHE DOUBTER\n${doubt.gap ? `Gap: ${doubt.fact} ${doubt.why}` : 'No gap found.'}`;
      const usage = [], failed = [];
      let decision;
      for (let i = 0; i < 2; i++) {
        const note = failed.length ? `\n\nYOUR LAST ANSWER WAS SENT BACK\n${failed.at(-1).join('\n')}` : '';
        const r = await this.llm.json(PROMPT.judge, brief + note);
        usage.push(r.usage);
        decision = r.value;
        const errors = check(decision, { sections, rulings: usable });
        if (!errors.length) break;
        failed.push(errors);
      }
      if (failed.length === 2) decision = { outcome: 'ask_human', reason: 'The desk could not back its answer with a real quote, so a person will decide.', policy: [], rulings: [] };
      await this.step(ctx, 'judge', brief, decision.reason, ['decide', 'check every quote'], { decision, sentBack: failed }, usage);
    }
    return { id, round, conversation, resumed, ...ctx.steps };
  }

  // A person's answer becomes a ruling that later claims can rely on.
  async rule({ id, round = 1, outcome, holding, facts, by = 'a person', overrules }) {
    const conversation = await this.open(id);
    const all = await this.rulings(conversation);
    const r = { id: `R-${String(all.length + 1).padStart(3, '0')}`, overrules: overrules ?? null, from: id, by, outcome, holding: holding.replace(/\s+/g, ' ').trim(), facts: facts.replace(/\s+/g, ' ').trim() };
    if (overrules && !all.some((x) => x.id === overrules)) throw new Error(`${overrules} does not exist`);
    // The person signed it, so it moves from private memory to the shared knowledge every agent on the datapack reads.
    const text = formatRuling(r);
    const added = await this.store.call('memory_add', { conversation_id: conversation, agent_id: 'desk', text, metadata: { app: 'precedent', ruling: r.id } });
    const memoryId = findId(added);
    if (!memoryId) throw new Error(`Meko did not return an id for ${r.id}`);
    await this.store.call('memory_promote', { conversation_id: conversation, agent_id: 'desk', memory_ids: [memoryId] });
    await this.step({ id, round, conversation, steps: {} }, `human-${r.id}`, 'A person was asked to decide.', holding, ['record ruling'], { ruling: r });
    return r;
  }
  async rulings(conversation) {
    conversation ??= await this.open('desk-book');
    const out = [];
    for (let page = 1, pages = 1; page <= pages; page++) {
      const r = await this.store.call('memory_get_all', { conversation_id: conversation, agent_id: 'desk', promoted: true, page, page_size: 100 });
      pages = r.total_pages ?? 1;
      out.push(...rulingsIn(r));
    }
    return withStatus(out.sort((a, b) => a.id.localeCompare(b.id)));
  }
}
// memory_add has answered with a bare object and with a results list; take the first id either way.
export function findId(v) {
  if (Array.isArray(v)) return v.map(findId).find(Boolean);
  if (!v || typeof v !== 'object') return undefined;
  return v.memory_id ?? v.id ?? Object.values(v).map(findId).find(Boolean);
}
export function stepsIn(conversation) {
  const out = [];
  for (const m of conversation.messages ?? conversation.conversation?.messages ?? []) {
    const text = m.output ?? m.assistant ?? m.content;
    try { const s = typeof text === 'string' ? JSON.parse(text) : text; if (s?.step) out.push({ ...s, at: m.created_at }); } catch { /* not one of our turns */ }
  }
  return out;
}
// Which decisions leaned on a ruling? These are reopened when it is overruled.
export const reliedOn = (records, ruling) => records.filter((r) => r.judge?.decision.rulings?.some((x) => x.id === ruling));
