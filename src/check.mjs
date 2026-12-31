// The checker is code, not a model. A decision passes only if everything it leans on is real.
export const OUTCOMES = ['refund', 'credit', 'replace', 'refuse', 'ask_human'];
const flat = (s) => String(s ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').replace(/[ .]+$/, '').trim();

export function check(decision, { sections, rulings }) {
  const e = [];
  if (!OUTCOMES.includes(decision.outcome)) e.push(`"${decision.outcome}" is not an allowed outcome.`);
  const policy = decision.policy ?? [], cited = decision.rulings ?? [];
  for (const p of policy) {
    const s = sections.find((x) => x.id === p.id);
    if (!s) e.push(`${p.id} is not a section the desk looked up.`);
    else if (!flat(p.quote) || !flat(s.text).includes(flat(p.quote))) e.push(`The quote from ${p.id} is not in that section word for word.`);
  }
  for (const c of cited) {
    const r = rulings.find((x) => x.id === c.id);
    if (!r) e.push(`${c.id} is not a ruling the desk looked up.`);
    else if (r.status !== 'standing') e.push(`${c.id} was ${r.status}, so it cannot be relied on.`);
    else if (!flat(c.quote) || !flat(r.holding).includes(flat(c.quote))) e.push(`The quote from ${c.id} is not in its holding word for word.`);
  }
  if (decision.outcome !== 'ask_human' && policy.length + cited.length === 0) e.push('A decision needs at least one policy section or ruling behind it.');
  if (!flat(decision.reason)) e.push('The decision has no reason.');
  return e;
}
