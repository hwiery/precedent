// Offline stand-in for the Meko tools this project uses, for tests and for trying the desk without
// an account. It ranks by shared words only. It is not Meko. Of the published
// runs, only the one without rulings used it, and that run needs nothing but the six policy sections.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

const STOP = new Set('the a an and or of to in on is it i my was with for that this not no be by at as are have has you your from but'.split(' '));
const words = (s) => (s.toLowerCase().match(/[a-z]{3,}/g) ?? []).map((w) => w.replace(/(ing|ed|es|s)$/, '')).filter((w) => !STOP.has(w));
function rank(query, rows, limit) {
  const q = new Set(words(query));
  return rows
    .map((r) => ({ ...r, score: words(r.text).filter((w) => q.has(w)).length / Math.sqrt(words(r.text).length || 1) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export class LocalStore {
  constructor(file) {
    this.kind = 'local';
    this.file = file;
    this.d = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { conversations: [], memories: [], knowledge: [], usage: [] };
  }
  save() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(this.d, null, 1));
  }
  addKnowledge(text) { this.d.knowledge.push({ id: randomUUID(), text }); this.save(); }
  async call(tool, a = {}) {
    const d = this.d;
    const conv = () => {
      const c = d.conversations.find((x) => x.conversation_id === a.conversation_id);
      if (!c) throw new Error('conversation not found');
      return c;
    };
    const done = (v) => { this.save(); return v; };
    switch (tool) {
      case 'conversation_create': {
        let c = d.conversations.find((x) => x.session_id === a.session_id);
        if (!c) d.conversations.push((c = { conversation_id: randomUUID(), session_id: a.session_id, title: a.title, agent_id: a.agent_id, metadata: a.metadata ?? {}, messages: [] }));
        return done({ conversation_id: c.conversation_id });
      }
      case 'conversation_add_message': {
        const c = conv();
        const old = a.seed && c.messages.find((m) => m.seed === a.seed);
        if (old) return { message_id: old.message_id };
        const m = { message_id: randomUUID(), created_at: new Date().toISOString(), input: a.input, output: a.output, reasoning: a.reasoning, plan: a.plan, metadata: a.metadata, seed: a.seed };
        c.messages.push(m);
        return done({ message_id: m.message_id });
      }
      case 'conversation_get': return structuredClone(conv());
      case 'conversation_list': return { conversations: d.conversations.map(({ messages, ...c }) => c) };
      case 'track_token_usage': d.usage.push(a); return done({ ok: true });
      case 'memory_add': {
        const m = { id: randomUUID(), text: a.text, metadata: a.metadata ?? {} };
        d.memories.push(m);
        return done({ id: m.id });
      }
      case 'memory_promote': {
        for (const m of d.memories) if (a.memory_ids.includes(m.id)) m.promoted = true;
        return done({ inserted_ids: a.memory_ids });
      }
      case 'memory_get_all': return { results: structuredClone(d.memories.filter((m) => !!m.promoted === !!a.promoted)), total_pages: 1 };
      case 'memory_search': return { results: rank(a.query, d.memories.filter((m) => !m.promoted), a.limit ?? 10) };
      case 'knowledgebase_search': return { results: rank(a.query, [...d.knowledge, ...d.memories.filter((m) => m.promoted)], a.limit ?? 10) };
      default: throw new Error(`The offline stand-in has no ${tool}`);
    }
  }
}
