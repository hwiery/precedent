// Minimal MCP client for Meko (streamable HTTP). One method: call(tool, args).
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { LocalStore } from './local-store.mjs';

export class Meko {
  constructor({ url, key, datapack, fetchImpl = fetch }) {
    Object.assign(this, { url, key, datapack, fetchImpl, id: 0, session: null });
    this.kind = 'meko';
  }
  async rpc(method, params, notify = false) {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${this.key}`,
      'user-agent': 'precedent/0.1',
    };
    if (this.session) headers['mcp-session-id'] = this.session;
    const body = { jsonrpc: '2.0', method, params };
    if (!notify) body.id = ++this.id;
    const res = await this.fetchImpl(this.url, { method: 'POST', headers, body: JSON.stringify(body) });
    this.session = res.headers.get('mcp-session-id') ?? this.session;
    const text = await res.text();
    if (!res.ok) throw new Error(`Meko answered ${res.status}: ${text.slice(0, 300)}`);
    if (notify) return null;
    const msg = parseReply(text, body.id);
    if (msg.error) throw new Error(`Meko error: ${msg.error.message}`);
    return msg.result;
  }
  async connect() {
    await this.rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'precedent', version: '0.1.0' },
    });
    await this.rpc('notifications/initialized', {}, true);
    return this;
  }
  // A conversation can take a moment to become readable after it is created, so a read that misses is tried again.
  async call(tool, args = {}) {
    for (let i = 0; ; i++) {
      try { return await this.once(tool, args); } catch (e) {
        if (tool !== 'conversation_get' || i === 4 || !/"not_found"/.test(e.message)) throw e;
        await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      }
    }
  }
  async once(tool, args) {
    if (this.datapack && args.datapack_id === undefined) args = { ...args, datapack_id: this.datapack };
    // Meko takes metadata as a JSON string.
    if (args.metadata && typeof args.metadata === 'object') args = { ...args, metadata: JSON.stringify(args.metadata) };
    const r = await this.rpc('tools/call', { name: tool, arguments: args });
    const text = (r.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    let value = r.structuredContent;
    if (!value) { try { value = JSON.parse(text); } catch { value = { text }; } }
    if (r.isError || value?.error) throw new Error(`${tool} failed: ${JSON.stringify(value).slice(0, 400)}`);
    return value;
  }
}

// A reply is either plain JSON or a server-sent event stream; take the message with our id.
export function parseReply(text, id) {
  const t = text.trim();
  if (t.startsWith('{')) return JSON.parse(t);
  for (const event of t.split(/\r?\n\r?\n/)) {
    const data = event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
    if (!data) continue;
    const m = JSON.parse(data);
    if (m.id === id) return m;
  }
  throw new Error('No reply with the expected id');
}

// MEKO_API_KEY or the key file selects Meko. PRECEDENT_STORE=local selects the stand-in on purpose.
export async function openStore(env = process.env) {
  if (env.PRECEDENT_STORE === 'local') {
    const s = new LocalStore(env.PRECEDENT_LOCAL_FILE ?? 'out/local-store.json');
    if (!s.d.knowledge.length) s.addKnowledge(readFileSync('data/policy.md', 'utf8'));
    return s;
  }
  const file = env.MEKO_KEY_FILE ?? join(homedir(), '.config/meko/key');
  const key = env.MEKO_API_KEY ?? (existsSync(file) ? readFileSync(file, 'utf8').trim() : null);
  if (!key) throw new Error('No Meko key. Set MEKO_API_KEY, or PRECEDENT_STORE=local to try the desk offline.');
  return new Meko({ url: env.MEKO_URL ?? 'https://mcp.mekodata.ai/mcp', key, datapack: env.MEKO_DATAPACK ?? (existsSync('.datapack') ? readFileSync('.datapack', 'utf8').trim() : undefined) }).connect();
}
