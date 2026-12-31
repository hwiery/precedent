// node scripts/tools.mjs : lists the tools and datapacks this key can reach
import { openStore } from '../src/meko.mjs';
const m = await openStore();
const { tools } = await m.rpc('tools/list', {});
for (const t of tools) console.log(t.name, Object.keys(t.inputSchema?.properties ?? {}).join(' '), '| required', (t.inputSchema?.required ?? []).join(' '));
console.log(JSON.stringify(await m.call('datapack_list', {}), null, 1).slice(0, 2500));
