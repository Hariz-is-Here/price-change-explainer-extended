# Run logs

`logs/eval_runs.jsonl` is written by `npm run eval`, one JSON line per AI call: when, which product, the prompt version, the model asked and the model that answered, whether the AI answer was used or why not, tokens in and out, cost, seconds, what the checker removed, the scoring notes, and the full input and output.

It holds item numbers, prices, supplier company names and their remarks. No keys, no names or emails of people.

The running app writes its own log of AI answers to `<data folder>/logs/ai-runs.jsonl`, not here.
