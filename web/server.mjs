// node web/server.mjs : serves the audit page and lets a person put a new claim to the desk
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { openStore } from '../src/meko.mjs';
import { LLM } from '../src/llm.mjs';
import { Desk } from '../src/desk.mjs';
const root = new URL('./', import.meta.url);
const FILES = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'], '/data.json': ['data.json', 'application/json'] };
const desk = new Desk({ store: await openStore(), llm: LLM.fromEnv(), run: 'counter' });
const facts = new Map(); // claims decided here, so a person can rule on them
let n = Date.now() % 100000;
async function read(req) {
  let body = '';
  for await (const c of req) { body += c; if (body.length > 4000) return {}; }
  return JSON.parse(body);
}
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
createServer(async (req, res) => {
  const send = (code, type, body) => { res.writeHead(code, { 'content-type': `${type}; charset=utf-8` }); res.end(body); };
  try {
    if (req.method === 'GET' && FILES[req.url]) return send(200, FILES[req.url][1], await readFile(new URL(FILES[req.url][0], root)));
    if (req.method === 'GET' && req.url === '/api/live') return send(200, 'application/json', '{"live":true}');
    const post = req.method === 'POST' && req.headers['content-type']?.startsWith('application/json');
    if (post && req.url === '/api/claim') {
      const claim = oneLine((await read(req)).claim);
      if (!claim) return send(400, 'text/plain', 'Write a claim of up to 1,500 characters.');
      const { intake, clerk, doubter, judge, id } = await desk.decide({ id: `L-${++n}`, claim });
      facts.set(id, intake.facts.summary);
      return send(200, 'application/json', JSON.stringify({ id, steps: [intake, clerk, doubter, judge] }));
    }
    if (post && req.url === '/api/rule') {
      const { id, outcome, holding } = await read(req);
      if (!facts.has(id) || !['refund', 'credit', 'replace', 'refuse'].includes(outcome) || !oneLine(holding)) return send(400, 'text/plain', 'Choose an outcome and write the rule.');
      const ruling = await desk.rule({ id, outcome, holding, facts: facts.get(id) });
      facts.delete(id); // one ruling per claim
      return send(200, 'application/json', JSON.stringify({ ...ruling, status: 'standing' }));
    }
    send(404, 'text/plain', 'Not found');
  } catch (e) { console.error(e); send(500, 'text/plain', 'The desk could not finish this claim. See the server log.'); }
}).listen(process.env.PORT ?? 4173, '127.0.0.1', function () { console.log(`http://localhost:${this.address().port}`); });
