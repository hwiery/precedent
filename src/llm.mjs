// Any OpenAI-compatible chat endpoint. The default is a local Ollama model, so a run costs nothing.
export class LLM {
  constructor({ url, model, key, fetchImpl = fetch }) { Object.assign(this, { url, model, key, fetchImpl }); }
  static fromEnv(env = process.env) {
    return new LLM({ url: env.LLM_URL ?? 'http://localhost:11434/v1', model: env.LLM_MODEL ?? 'gemma4:26b', key: env.LLM_KEY ?? 'none' });
  }
  async json(system, user) {
    const t0 = Date.now();
    const res = await this.fetchImpl(`${this.url}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.key}` },
      body: JSON.stringify({
        model: this.model, temperature: 0, seed: 7, reasoning_effort: 'none',
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
    });
    if (!res.ok) throw new Error(`Model answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const r = await res.json();
    const u = r.usage ?? {};
    return { value: readJson(r.choices[0].message.content), usage: { model: this.model, input: u.prompt_tokens ?? 0, output: u.completion_tokens ?? 0, ms: Date.now() - t0 } };
  }
}
export function readJson(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('The model did not return JSON');
  return JSON.parse(text.slice(a, b + 1));
}
