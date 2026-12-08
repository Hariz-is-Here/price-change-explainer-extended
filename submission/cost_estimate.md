# Cost estimate

The AI is called once per product, when someone presses **Explain with AI**. Reading the files, the re-costing, the submissions and the approvals are code and cost nothing. A saved answer is shown again for free until the facts change.

## Prices

From OpenAI's pricing page, developers.openai.com/api/docs/pricing, read on 7 Dec 2026. The same prices are in `server/utils/llm.ts`.

| Model | Input, per million tokens | Output, per million tokens |
| --- | --- | --- |
| gpt-6-luna | 0.10 USD | 0.50 USD |
| gpt-5.6-luna | 0.20 USD | 1.20 USD |

## Tokens per question

The numbers come from `logs/eval_runs.jsonl`, the run log of the evaluation on 8 Dec 2026 (`npm run eval`), and `eval/results.md` shows the averages per model. Over the four unseen products gpt-6-luna used on average 15,541 tokens in and 3,494 out per question. Most of the output is the model's reasoning, which OpenAI counts as output. gpt-5.6-luna got the same facts and used 2,829 out.

## Cost of one question

gpt-6-luna: 15,541 x 0.10 / 1,000,000 = 0.0016 USD in, plus 3,494 x 0.50 / 1,000,000 = 0.0017 USD out, so **about 0.0033 USD per question**.

gpt-5.6-luna: 15,541 x 0.20 / 1,000,000 = 0.0031 USD in, plus 2,829 x 1.20 / 1,000,000 = 0.0034 USD out, about 0.0065 USD, twice as much.

The cost for each call in the log matches these prices. The whole evaluation, 8 answers, cost 0.039 USD.

Before the run this page guessed 0.0055 USD a question from Scenario 1's token counts. The real output was less than half of that guess, so the page now uses the measured numbers. Check it again after each evaluation run, and update it if the cost per question in `eval/results.md` moves by more than about 20%.

## A month

Procurement asks about a product when a customer or a manager asks why a price went up, and again when new prices are approved. Say 12 products, each asked about 3 times a week by a few buyers, about 150 questions a month, plus re-asks after approvals: call it 200. That's 200 x 0.0033 = **about 0.66 USD a month**. Even ten times that is under 7 USD.

The daily cap (`NUXT_AI_DAILY_CAP_USD`, default 1.00 USD) stops a runaway loop or a misuse from costing more than that per day, and each person is limited to 20 answers an hour.

## Other running costs

The server is one small container (or one PC with the installer) and SQLite, no paid database. No other paid services.
