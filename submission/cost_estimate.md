# Cost estimate

The AI is called once per product, when someone presses **Explain with AI**. Reading the files, the re-costing, the submissions and the approvals are code and cost nothing. A saved answer is shown again for free until the facts change.

## Prices

From OpenAI's pricing page, developers.openai.com/api/docs/pricing, read on 7 Dec 2026. The same prices are in `server/utils/llm.ts`.

| Model | Input, per million tokens | Output, per million tokens |
| --- | --- | --- |
| gpt-6-luna | 0.10 USD | 0.50 USD |
| gpt-5.6-luna | 0.20 USD | 1.20 USD |

## Tokens per question

The numbers come from `logs/eval_runs.jsonl`, the run log of the evaluation (`npm run eval`), and `eval/results.md` shows the averages per model. The facts sent for one product are about the same size as in Scenario 1, where gpt-6-luna used about 15,500 tokens in and 7,800 out per question (most of the output is the model's reasoning, which OpenAI counts as output).

## Cost of one question

With the Scenario 1 sizes: 15,500 x 0.10 / 1,000,000 = 0.0016 USD in, plus 7,800 x 0.50 / 1,000,000 = 0.0039 USD out, so **about 0.0055 USD per question** with gpt-6-luna. gpt-5.6-luna costs about 2.3 times as much for the same tokens.

Check this against `eval/results.md` after each evaluation run. If the cost per question there is more than about 20% away from this, update this page.

## A month

Procurement asks about a product when a customer or a manager asks why a price went up, and again when new prices are approved. Say 12 products, each asked about 3 times a week by a few buyers, about 150 questions a month, plus re-asks after approvals: call it 200. That's 200 x 0.0055 = **about 1.10 USD a month**. Even ten times that is about 11 USD.

The daily cap (`NUXT_AI_DAILY_CAP_USD`, default 1.00 USD) stops a runaway loop or a misuse from costing more than that per day, and each person is limited to 20 answers an hour.

## Other running costs

The server is one small container (or one PC with the installer) and SQLite, no paid database. No other paid services.
