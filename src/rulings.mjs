// A ruling is one Meko memory with a fixed text form, so it survives any client that only returns text.
// Rulings are never edited. A later ruling that overrules an earlier one says so, and the status follows from that.
export const formatRuling = (r) =>
  `RULING ${r.id} | overrules ${r.overrules ?? 'none'} | from ${r.from} | decided by ${r.by} | outcome ${r.outcome}\nHOLDING: ${r.holding}\nFACTS: ${r.facts}`;

const RE = /RULING (R-\d+) \| overrules (none|R-\d+) \| from ([A-Z]+-\d+) \| decided by ([^|]+?) \| outcome (\w+)\s+HOLDING: ([^\n]+)\s+FACTS: ([^\n]+)/;
export function withStatus(rulings, book = rulings) {
  return rulings.map((r) => { const by = book.find((x) => x.overrules === r.id); return { ...r, status: by ? `overruled by ${by.id}` : 'standing' }; });
}
export function parseRuling(text) {
  const m = RE.exec(text);
  return m && { id: m[1], overrules: m[2] === 'none' ? null : m[2], from: m[3], by: m[4], outcome: m[5], holding: m[6].trim(), facts: m[7].trim() };
}

// Search replies differ in shape between tools and versions. Walk the reply and collect rulings, best first.
export function rulingsIn(reply) {
  const out = new Map();
  const walk = (v, id) => {
    if (typeof v === 'string') { const r = parseRuling(v); if (r && !out.has(r.id)) out.set(r.id, { ...r, memoryId: id }); }
    else if (Array.isArray(v)) v.forEach((x) => walk(x, id));
    else if (v && typeof v === 'object') { const own = v.memory_id ?? v.id ?? id; Object.values(v).forEach((x) => walk(x, own)); }
  };
  walk(reply);
  return [...out.values()];
}
// Policy sections are read the same way: any "S<number>. text" paragraph in the reply.
export function sectionsIn(reply) {
  const out = new Map();
  const walk = (v) => {
    if (typeof v === 'string') for (const m of v.matchAll(/(?:^|\n)\s*(S\d+)\. ([^\n]+)/g)) out.set(m[1], m[2].trim());
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(reply);
  return [...out].map(([id, text]) => ({ id, text })).sort((a, b) => a.id.localeCompare(b.id));
}
