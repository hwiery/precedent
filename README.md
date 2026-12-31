# Precedent

A refund desk run by agents. It can only decide on a rule or a past ruling that it can quote.

Shop policies never cover everything. A lamp comes back from someone who got it as a gift; a parcel sat with a neighbour for a month. An agent that guesses gives two customers two answers, and nobody can say why. Precedent asks a person once. The answer becomes a ruling in [Meko](https://mekodata.ai/), every agent on the desk can rely on it, and every decision shows the words it rests on.

[Audit page](https://hwiery.github.io/precedent/) · [Demo video, 1:51](https://hwiery.github.io/precedent/demo/)

Built for ContextCon, challenge 07, *Show Your Work*. The shop, its customers and all claims are invented.

## One claim, step by step

1. **Intake clerk** writes down the facts and judges nothing.
2. **Records clerk** searches Meko for the policy and past rulings, then compares the facts of each ruling with the claim.
3. **Doubter** looks for a fact the policy does not foresee.
4. **Judge** decides, quoting the policy or a ruling. With a gap and no ruling, it asks a person.
5. **Checker** is plain code. It throws out a quote that is not in the source word for word, a ruling the desk never looked up, and a ruling that has been overruled. The judge gets one more try, then a person decides.

A person's answer is a ruling. In the page you can sign one yourself: put in a claim that the policy does not cover, answer the question, then put in a similar claim. A later ruling can overrule an earlier one, and then every decision that leaned on the old one is reopened and decided again.

## How it uses Meko

| Meko | Used for |
|---|---|
| Knowledge base | The shop policy, and the signed rulings |
| `memory_add`, then `memory_promote` | A ruling starts private and moves to shared knowledge once a person has signed it |
| Conversations | One per claim, one stored turn per agent, with its reasoning, plan and JSON output |
| `track_token_usage` | Tokens of every model call, on the claim's own trace |
| Conversations again | A stopped claim resumes from its last stored turn (`node scripts/resume.mjs`). The audit page is built from the stored turns, not from a separate log |

One thing we learned: Meko extracts memories from every saved turn, which is useful for assistants but buried the rulings. In a two-claim test, notes about the two claims outranked the ruling in the memory search. Promoting signed rulings to the knowledge base fixed it.

## Results

55 claims, the same model (`gemma4:26b` on one Mac Studio, no paid API) and the same prompts. One run keeps rulings in Meko. The other has the policy and no rulings.

| | With rulings | Without rulings |
|---|---:|---:|
| Right answers | **50 of 55** | 31 of 55 |
| Later claims, after a person has ruled on a similar one | **28 of 30** | 10 of 30 |
| Times a person was asked | **19** | 36 |
| Wrong without asking anyone | **1** | 3 |
| Tokens per claim | 1,770 | 1,364 |
| Model seconds per claim | 24.2 | 11.4 |

Later claims come in two kinds: some should follow the ruling, and some look alike but should not. The memory costs about 30% more tokens per claim and halves the questions to people.

**How the claims were split.** The prompts were tuned while looking at the first 33 claims (31 right with rulings, 21 without). The other 22 were written after the prompts were settled, on four kinds of problem the desk had not seen (19 right with rulings, 10 without).

**What we changed after that.** Two bugs showed up while running the second set. The records clerk copied an example id from its own prompt, so rulings were marked as compared when they were not. And a Meko read straight after a write can answer "not found". We fixed both, added a test for the first, and ran all 55 again in a new datapack. The table is that run.

**What it still gets wrong.** C-008 is refused without noticing that a neighbour had held the parcel. In the other four misses the desk asks a person when it did not have to.

## Run it

You need Node 20 or newer, a free Meko account, and any OpenAI-compatible model. The default is a local [Ollama](https://ollama.com/) model, so a run costs nothing.

```sh
export MEKO_API_KEY=...            # Settings > API Keys in Meko Cloud
node scripts/setup.mjs             # makes a datapack and indexes data/policy.md
node scripts/run.mjs --set cases,heldout
node scripts/export.mjs --run cases-heldout-memory
npm start                          # http://localhost:4173, where you can put in claims and sign rulings
```

`LLM_URL`, `LLM_MODEL` and `LLM_KEY` choose another model. There are no packages to install.

To try it without an account, run `PRECEDENT_STORE=local npm start`. That uses a small offline stand-in with plain word matching, not Meko. The run without rulings used it too, since that run needs only the policy. `npm test` needs neither an account nor a model.

Overrule a ruling and reopen what leaned on it:

```sh
node scripts/overrule.mjs --run cases-heldout-memory --ruling R-002 --case C-024 --outcome replace \
  --holding "A living plant that dies within 30 days of delivery is replaced once, if the customer followed the care card."
```

## Limits

The claims are short, invented and in English. The expected answers and the person's rulings were written by the author before the runs. The results come from one run of one small model. The checker proves that a quote is real, not that it is the right one.

MIT licence.
