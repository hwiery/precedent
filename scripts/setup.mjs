// node scripts/setup.mjs : finds or creates the "precedent" datapack and indexes the policy in its knowledge base
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { openStore } from '../src/meko.mjs';
const NAME = process.env.DATAPACK_NAME ?? 'precedent';
const m = await openStore();
m.datapack = undefined;
const c = await m.call('conversation_create', { agent_id: 'setup', session_id: 'precedent-setup', title: 'Precedent setup' });
const conversation_id = c.id;
const found = await m.call('datapack_search', { conversation_id, name: NAME });
m.datapack = found.datapacks?.[0]?.datapack_id
  ?? (await m.call('datapack_create', { conversation_id, name: NAME, description: 'Rulings, policy and decision traces of the Precedent refund desk (synthetic data)' })).datapack_id;
const own = (await m.call('conversation_create', { agent_id: 'setup', session_id: 'precedent-setup-2', title: 'Policy upload' })).id;
const body = readFileSync('data/policy.md');
const up = await m.call('knowledgebase_upload_document', { conversation_id: own, filename: 'policy.md', size: body.length, content_hash: createHash('sha256').update(body).digest('hex'), content_head_base64: body.subarray(0, 3072).toString('base64') });
console.log('upload', Object.keys(up).join(), up.already_uploaded ? '(already there)' : '');
if (!up.already_uploaded) {
  const form = new FormData();
  const t = up.upload ?? up;
  for (const [k, v] of Object.entries(t.fields ?? {})) form.append(k, v);
  form.append('file', new Blob([body], { type: t.fields?.['Content-Type'] ?? 'text/markdown' }), 'policy.md');
  const res = await fetch(t.url ?? t.upload_url, { method: 'POST', body: form });
  console.log('sent', res.status, res.ok ? '' : (await res.text()).slice(0, 400));
  for (let i = 0; i < 30; i++) {
    const s = await m.call('knowledgebase_document_status', { conversation_id: own, document_key: up.key ?? up.document_key });
    console.log(s.state, s.message ?? '');
    if (!['awaiting_upload', 'indexing'].includes(s.state)) break;
    await new Promise((r) => setTimeout(r, 5000));
  }
}
mkdirSync('out', { recursive: true });
writeFileSync('.datapack', m.datapack);
console.log('Datapack ready. The id is in .datapack');
