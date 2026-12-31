const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NAMES = { refund: 'Refund', credit: 'Store credit', replace: 'Replace', refuse: 'Refuse', ask_human: 'Ask a person' };
const HEAD = { refund: 'The desk gave the money back', credit: 'The desk gave store credit', replace: 'The desk sent a replacement', refuse: 'The desk said no', ask_human: 'The desk asked a person' };
const RUNS = { 'cases-heldout-memory': 'With rulings', 'cases-heldout-baseline': 'Without rulings' };
const data = await (await fetch('data.json')).json();
const live = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && await fetch('api/live').then((r) => r.ok, () => false);
const claims = data.claims.map(shape);
function shape({ id, steps }) {
  const rounds = [...new Set(steps.filter((s) => s.step === 'judge').map((s) => s.round))].sort();
  const get = (n, r) => steps.find((s) => s.step === n && s.round === r);
  return { id, claim: get('intake', 1).claim, human: steps.filter((s) => s.ruling).map((s) => s.ruling),
    rounds: rounds.map((r) => ({ r, intake: get('intake', r), clerk: get('clerk', r), doubter: get('doubter', r), judge: get('judge', r) })) };
}
const last = (c) => c.rounds.at(-1);
const cites = (c) => c.rounds.flatMap((x) => (x.judge.decision.rulings ?? []).map((y) => y.id));
const link = (id) => (/^R/.test(id) ? `<a href="#rulings/${id}">${id}</a>` : `<a href="#${id}">${id}</a>`);
const linkAll = (s) => esc(s).replace(/\b([RCH]-\d+)\b/g, (m) => link(m));
const sentence = (s) => { const t = esc(s).trim(); return t && t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.'); };
// Show the quote in place, inside the rule it came from.
function inPlace(text, quote) {
  const q = String(quote).trim().replace(/[ .]+$/, ''), i = text.toLowerCase().indexOf(q.toLowerCase());
  return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
}
function list(current) {
  $('#list').innerHTML = (live ? `<form><label for="new">Put a claim to the desk</label><textarea id="new" rows="3" maxlength="1500" required></textarea><button>Decide</button> <span id="msg" role="status"></span></form>` : '')
    + claims.map((c) => { const o = last(c).judge.decision.outcome; return `<a class="row" href="#${c.id}" ${c.id === current ? 'aria-current="page"' : ''}><span>${c.id}</span><span class="t">${esc(c.claim)}</span><span class="o ${o}">${NAMES[o]}</span></a>`; }).join('');
  $('#list form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('#list button'); b.disabled = true; $('#msg').textContent = 'The desk is working on it.';
    const r = await fetch('api/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ claim: $('#new').value }) });
    if (!r.ok) { $('#msg').textContent = await r.text(); b.disabled = false; return; }
    const c = shape(await r.json()); c.open = last(c).judge.decision.outcome === 'ask_human'; claims.unshift(c); location.hash = c.id;
  });
}
function round(c, x) {
  const d = x.judge.decision, k = x.clerk, set = k.compared.filter((y) => !d.rulings?.some((z) => z.id === y.id));
  const steps = [['Intake clerk', 'wrote down the facts', x.intake], ['Records clerk', `looked up ${k.sections.length} policy sections and ${k.rulings.length} past ruling${k.rulings.length === 1 ? '' : 's'}`, k], ['Doubter', x.doubter.doubt.gap ? 'found a gap in the policy' : 'found no gap in the policy', x.doubter], ['Judge', x.judge.sentBack.length ? 'decided after an answer was sent back' : 'decided', x.judge]];
  const use = (s) => [s.usage].flat().filter(Boolean);
  return `<p class="reason">${linkAll(d.reason)}</p>
  <h3>What it rests on</h3>
  ${(d.rulings ?? []).map((y) => { const r = k.rulings.find((z) => z.id === y.id); return `<div class="basis"><b>${link(y.id)}</b>${inPlace(r.holding, y.quote)}<div class="quiet">Set in ${link(r.from)}, decided by ${esc(r.by)}. ${linkAll(k.compared.find((z) => z.id === y.id).why)}</div></div>`; }).join('')}
  ${(d.policy ?? []).map((y) => `<div class="basis"><b>${y.id}</b>${inPlace(k.sections.find((z) => z.id === y.id).text, y.quote)}</div>`).join('')}
  ${!(d.rulings?.length || d.policy?.length) ? '<p>Nothing the desk could quote settles this claim, so it did not decide.</p>' : ''}
  ${x.doubter.doubt.gap ? `<h3>What the policy did not foresee</h3><p class="reason">${sentence(x.doubter.doubt.fact)} ${sentence(x.doubter.doubt.why)}</p>` : ''}
  ${set.length ? `<h3>Past rulings it set aside</h3><div class="quiet">${set.map((y) => `<p>${link(y.id)}: ${linkAll(y.why)}</p>`).join('')}</div>` : ''}
  ${x.judge.sentBack.length ? `<h3>Sent back by the checker</h3><div class="quiet">${x.judge.sentBack.flat().map((e) => `<p>${linkAll(e)}</p>`).join('')}</div>` : ''}
  <h3>Who did what</h3><div class="wrap"><table><tr><th>Agent<th>Step<th class="n">Tokens<th class="n">Seconds</tr>${steps.map(([a, b, s]) => `<tr><td>${a}<td>${b}<td class="n">${use(s).reduce((t, u) => t + u.input + u.output, 0).toLocaleString('en') || 'none'}<td class="n">${(use(s).reduce((t, u) => t + u.ms, 0) / 1000).toFixed(1)}</tr>`).join('')}</table></div>`;
}
function claim(c) {
  const x = last(c), first = c.rounds[0];
  return `<h2>${HEAD[x.judge.decision.outcome]}</h2><div class="quiet">Claim ${c.id}</div><blockquote>${esc(c.claim)}</blockquote>
  ${c.human.map((r) => `<div class="over"><b>A person then ruled: ${NAMES[r.outcome]}.</b> ${esc(r.holding)} This became ${link(r.id)}${r.overrules ? ` and overruled ${link(r.overrules)}` : ''}.</div>`).join('')}
  ${c.rounds.length > 1 ? `<div class="over"><b>Decided again.</b> The first answer was ${NAMES[first.judge.decision.outcome]}. It leaned on ${cites({ rounds: [first] }).map(link).join(', ')}, which was overruled later.</div>` : ''}
  ${c.open ? `<form id="rule" class="over"><b>Your answer becomes a ruling</b><p class="quiet">Every later claim like this one can rely on it.</p>
    <label for="outcome">Outcome</label> <select id="outcome">${['refund', 'credit', 'replace', 'refuse'].map((o) => `<option value="${o}">${NAMES[o]}</option>`).join('')}</select>
    <label for="holding">The rule, in one or two sentences</label><textarea id="holding" rows="3" maxlength="600" required></textarea><button>Sign the ruling</button> <span role="status"></span></form>` : ''}
  ${round(c, x)}`;
}
// A person answers the question the desk could not.
async function sign(e, c) {
  e.preventDefault();
  const f = e.target, b = f.querySelector('button'), msg = f.querySelector('[role=status]'); b.disabled = true; msg.textContent = 'Storing it in Meko.';
  const r = await fetch('api/rule', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: c.id, outcome: f.querySelector('select').value, holding: f.querySelector('textarea').value }) });
  if (!r.ok) { msg.textContent = await r.text(); b.disabled = false; return; }
  const ruling = await r.json(); data.rulings.push(ruling); c.human.push(ruling); c.open = false; show(true);
}
function rulings() {
  return `<h2>The rulings</h2><p class="reason">When the policy is silent, a person answers once. The answer is stored in Meko and every agent on the desk can rely on it.</p>` + data.rulings.map((r) => {
    const by = claims.filter((c) => cites(c).includes(r.id));
    return `<div class="basis" id="${r.id}"><b>${r.id}</b>${esc(r.holding)}<div class="quiet">${r.status === 'standing' ? 'Standing' : linkAll(r.status[0].toUpperCase() + r.status.slice(1))}. Outcome: ${NAMES[r.outcome]}. Set in ${link(r.from)}. ${by.length ? `Relied on in ${by.map((c) => link(c.id)).join(', ')}.` : 'Not relied on yet.'}</div></div>`;
  }).join('');
}
function results() {
  const cols = data.score.length ? Object.keys(data.score[0]).filter((k) => !['run', 'store', 'model'].includes(k)) : [];
  return `<h2>With and without memory</h2><p class="reason">The same claims, model and prompts. One run has the rulings in Meko, the other has the policy only. “Later claims” are the 30 that come after a person has ruled on a similar one.</p><div class="wrap"><table><tr><th>${data.score.map((x) => `<th class="n">${esc(RUNS[x.run] ?? x.run)}`).join('')}</tr>${cols.map((k) => `<tr><td>${esc(k[0].toUpperCase() + k.slice(1))}${data.score.map((x) => `<td class="n">${esc(typeof x[k] === 'number' ? x[k].toLocaleString('en') : x[k])}`).join('')}</tr>`).join('')}</table></div>`;
}
function show(move) {
  const [h, sub] = location.hash.slice(1).split('/'), c = claims.find((x) => x.id === h);
  const pick = c ?? (h ? null : claims.find((x) => cites(x).length) ?? claims[0]);
  list(pick?.id);
  $('#sheet').innerHTML = h === 'rulings' ? rulings() : h === 'results' ? results() : claim(pick ?? claims[0]);
  $('#rule')?.addEventListener('submit', (e) => sign(e, c));
  if (move) { $('#sheet').focus({ preventScroll: true }); (sub && document.getElementById(sub) || $('#sheet')).scrollIntoView({ block: sub ? 'center' : 'nearest' }); }
  const row = $('[aria-current]'), box = $('#list'); // scroll the list only, not the page
  if (row) box.scrollTop = row.offsetTop - box.offsetTop - box.clientHeight / 2;
}
addEventListener('hashchange', () => show(true));
show(false);
