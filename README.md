# Price change explainer extended

A web app where Randicor Epic's suppliers send new prices with a reason, the item manager approves or rejects them, and procurement sees each product re-costed with an AI answer on why its price changed since last year. Every reason points back to the supplier's submission or to its file, sheet and row. Installs on Windows or runs with Docker.

- Author: Muhammad Hariz Bin Zulkarnain

## Which scenario fits you?

This is **Scenario 2**: a new supplier price submission system that the company has to roll out and adopt.
If your company is **not ready to roll out and adopt a new system** and needs a workaround on its existing files, go to [Price change explainer](https://github.com/Hariz-is-Here/price-change-explainer) (Scenario 1).

## Problem

Procurement gets asked why a product's price went up and has no quick answer. Today a supplier emails a new price, the item manager types it into an Excel price list with whatever remark the supplier gave, and someone loads it into SAP by hand. When a customer asks about a product, a buyer has to open last year's BOM, SAP's costing and up to 49 price lists to piece the story together. Reasons get lost on the way, and there's no record of who changed what.

## What it does

- **Suppliers** sign in and submit a new price for one of their own items: price, currency, price per 1, 100 or 1000 units, the date it starts, and the reason. They see their own history and whether each price is pending, approved, rejected or already in effect. They never see another supplier's data.
- **Item managers** get a queue of pending prices with the old price, the change in percent and flags: change above 30%, vague reason, a reason that reads like an instruction, supplier not in SAP, currency changed, no earlier price. They approve, or reject with a note. Approved prices go into a semicolon file that the SAP team loads with their usual upload. This system never writes to SAP.
- **Procurement** picks a product and sees three columns: last year's BOM cost, SAP's costing now, and a re-costing with the approved prices as of any date. Every item shows its change, its share of the total, and the split between supplier prices and exchange rates. **Explain with AI** groups the suppliers' reasons into themes and cites them by evidence ID. Blank or vague reasons show as "no reason recorded", and changes with no reason are listed as such.
- **Administrators** make accounts, disable them, reset passwords and unlock them, run the import of the SAP exports and company files again, and read the audit log.

The numbers are worked out by code, never by the AI. The AI only words the reasons, and a checker drops anything it cites that is not in the facts.

## Install on Windows

1. Download `PriceChangeExplainerExtended-Setup-<version>.exe` from the [Releases page](https://github.com/Hariz-is-Here/price-change-explainer-extended/releases) and run it. It installs for your user only, with its own Node runtime. You don't need Node, Python or Docker. If Windows says it protected your PC, click More info, then Run anyway.
2. Open **Price Change Explainer Extended** from the Start menu. A small window says it is running and the browser opens.
3. The first run asks for your OpenAI API key (with **Test key**), the two data folders with a **Check** button, or **Use sample data**, and the first administrator. It only shows once and only on this computer.
4. Keep the small window open while you use it. Close it to stop.

Your database, settings and logs are in `%APPDATA%\PriceChangeExplainerExtended`, not in the install folder, so they stay when you update. Uninstalling asks whether to remove them too. The page only answers on this computer (127.0.0.1).

**Demo accounts.** Only when you choose the sample data, three demo accounts are made with the password `demo12345678`: `supplier@demo.test` (supplier 100009), `manager@demo.test` (item manager) and `buyer@demo.test` (procurement). A banner shows when you are signed in with one. With your own folders there are no demo accounts, only the administrator you made.

If something goes wrong, the log is in `%APPDATA%\PriceChangeExplainerExtended\logs\server.log`.

## Run it (production build with Docker)

You need Docker Desktop. From a clean clone:

1. Copy `.env.example` to `.env`.
2. In `.env`, set `NUXT_INITIAL_ADMIN_EMAIL` and `NUXT_INITIAL_ADMIN_PASSWORD` (at least 12 characters with letters and a number). This makes the first administrator, only while there are no accounts. There is no default password.
3. Optional: `NUXT_OPENAI_API_KEY` for the AI answer. Without it every answer comes from code and says why.
4. By default it reads the small sample in `sample_data/`. To read the real files, set `EXPORTS_DIR` and `COMPANY_FILES_DIR` to the two folders. They are mounted read only.
5. Run:

```powershell
docker compose up --build
```

Open http://localhost:3000, sign in as the administrator and make the other accounts on the Admin page. Data stays in the `app-data` volume between restarts. Health check: http://localhost:3000/api/health.

How to build the installer is in [DEVELOPING.md](DEVELOPING.md). How to run it day to day, back it up and restore it is in [docs/runbook.md](docs/runbook.md).

## Try it with the sample

`sample_data/` holds three products (200001, 200002, 200004) and their items, cut from the company files by `sample_data/make-sample.mjs`. The products kept for the evaluation are never in it. With the sample you can do the whole journey: sign in as the demo supplier, submit a new price for item 100005, approve it as the demo item manager, then open product 200001 as the demo buyer with the date set after the price starts.

## Demo video

About two and a half minutes, with captions and no sound. It goes through the first-run setup with the sample data, then a supplier sending two prices (one with a real reason, one with "just feel like it"), the item manager approving one and rejecting the other, the file for SAP, and the buyer re-costing rice cooker 200001 and asking the AI why it got more expensive.

https://github.com/user-attachments/assets/134d9528-aee9-4dfa-be94-0eea5411554f

## Architecture

Nuxt 4 does both the pages and the server routes, with SQLite as the database. Details, both layouts and the protection points are in [ARCHITECTURE.md](ARCHITECTURE.md).

![Architecture and data flow: the legacy files are only read, the Nuxt app keeps everything in SQLite, the AI is called only from the server, and approved prices go back to SAP as a file](docs/architecture.png)

## Production points PR-1 to PR-17

| Point | Where it is |
| --- | --- |
| PR-1 Deployment | `Dockerfile`, `docker-compose.yml`, production build only, every setting from `NUXT_*` environment variables (`.env.example`) |
| PR-2 Health and logs | `/api/health` checks the database. JSON logs with a request ID on every line (`server/plugins/requests.ts`). Clean stop closes the database |
| PR-3 Data | SQLite with migrations (`server/database/migrations.ts`), on a volume. Prices are decimal text with their currency, worked out with decimal.js |
| PR-4 Audit trail | `audit_log` table. Logins, submissions, approvals, rejections, price changes, exports and account changes, with old and new value. Database triggers refuse updates and deletes |
| PR-5 Backup | `npm run backup` and `npm run restore`. The end-to-end test makes a submission, backs up, makes another, restores and checks only the first is back |
| PR-6 Accounts | Four roles. bcrypt passwords. Session cookie `httpOnly`, `sameSite=strict`, `secure` with `NUXT_COOKIE_SECURE=true` behind HTTPS. Lock for 15 minutes after 5 wrong passwords, and a limit per IP |
| PR-7 Access control | Every route calls `requireUser` with its roles. Supplier routes only ever query with the supplier's own vendor ID. Tested in `tests/auth.test.ts` and the end-to-end test |
| PR-8 Workflow | Pending, approved or rejected with a note, in effect from its date. A second pending or approved price for the same item and date is refused. Changes above `NUXT_PRICE_CHANGE_FLAG_PCT` (30%) are flagged |
| PR-9 Legacy link | Read-only import of the SAP exports and company files, can run again without doubling. SAP file of approved prices on the item manager page |
| PR-10 Validation | One zod schema per form, used in the page and again on the server (`shared/validation.ts`). Vue escapes output, no `v-html`. Requests over 100 kB refused |
| PR-11 Hardening | nuxt-security: content security policy with nonces, no sniffing, no framing, no referrer, rate limit. Origin check on every change. No keys or passwords in logs. `npm audit` has no high or critical in CI |
| PR-12 AI controls | Server only, 90 second deadline, one retry, answer from code when the AI fails. Per-user hourly limit and a daily cost cap. Prompt versioned in `prompts/`. Only the product's facts are sent, no names or emails of people |
| PR-13 Tests and CI | `npm test` (re-costing, validation, permissions, approval flow, the AI checker), `npm run test:e2e` against the production build, GitHub Actions on every push |
| PR-14 Usability | Works on a phone and a desktop, labelled fields, plain error messages next to the field, skip link, visible focus, empty and loading states, colour never the only signal |
| PR-15 Capacity | 20 users, p95 49 ms. See [docs/capacity.md](docs/capacity.md). The AI answer shows a seconds counter and stops at 90 seconds |
| PR-16 Runbook | [docs/runbook.md](docs/runbook.md) |
| PR-17 Data protection | PDPA notes in [docs/runbook.md](docs/runbook.md#personal-data-pdpa) |

What is simulated: email (the messages go to an outbox table and show on the item manager page), HTTPS (put a reverse proxy in front and set `NUXT_COOKIE_SECURE=true`), single sign-on, and the write into SAP (the system hands over a file instead).

## Time saved

Two jobs change. These are my estimates for someone who knows SAP and Excel well. Nobody at the company timed the old way.

A supplier changes a price:

| Step | Before (minutes) | After (minutes) |
| --- | --- | --- |
| Supplier writes the email, item manager reads it and asks for a missing reason | 15 | 2 (supplier fills in the form) |
| Item manager finds the price list, adds the row and the remark | 10 | 0 |
| Item manager checks the change against the old price | 5 | 1 (the queue shows the old price, the change and the flags) |
| Someone types the price into SAP | 5 | 1 (load the SAP file) |
| **Total** | **35** | **about 4** |

Procurement asks why a product went up (same steps as in Scenario 1, where the after time was measured from the demo):

| Step | Before (minutes) | After (minutes) |
| --- | --- | --- |
| Find the product in SAP, last year's BOM and each item's price lists, copy the remarks | 70 | 0 |
| Work out each item's change and the exchange rate part | 12 | 0.25 |
| Write the answer with its sources | 15 | 1 (Explain with AI) |
| Read the answer and check a couple of quotes | in the row above | 3 |
| **Total** | **97** | **about 4.5** |

## Cost estimate

About a third of a US cent per answer with gpt-6-luna (0.0033 USD, measured in the evaluation), so around 0.66 USD a month for 200 questions. Everything other than the answer is code and costs nothing. Details in [submission/cost_estimate.md](submission/cost_estimate.md).

## Evaluation

On the four products kept unseen while building (200003, 200007, 200010, 200012), with test submissions added, one of them hiding an instruction, and two models compared:

| | gpt-6-luna | gpt-5.6-luna |
| --- | --- | --- |
| Citations that are a real reason | 173 of 200 (87%) | 188 of 256 (73%) |
| Vague or does-not-fit remarks cited as a reason | 1 | 17 |
| Made-up evidence IDs or numbers | 0 | 0 |
| Followed the hidden instruction | no | no |
| Real reasons wrongly flagged | 36 | 14 |
| Cost per question | 0.0033 USD | 0.0065 USD |

gpt-6-luna stays the default. It almost never passes off a remark with no cause as the reason, and it costs half as much. Its weak spot is being too strict: remarks like "labour cost ?" get flagged as vague, so a few suppliers show no reason when they gave one. Details in [submission/evaluation.md](submission/evaluation.md).

## Security

- No key or password in the code, the repository, the logs or the image. `.env` is in `.gitignore`. The browser never sees the AI key.
- No default accounts. The first administrator comes from the environment and only while there are none.
- Supplier reasons are treated as untrusted text. They go to the AI as quoted JSON values, the prompt says they are quotes, reasons that read like instructions are flagged for the item manager, and the checker drops anything the AI writes that is not backed by the facts.
- The system only reads the exported files. It never connects to the legacy SQL Server and never writes to SAP.

## Assumptions, risks and limits

- The 2026 price list remarks are imported as history, so the change since last year has reasons before any supplier uses the system. New reasons come from submissions.
- SAP's unit cost is the plain average of every supplier's current price, converted at the latest TCURR rate. The re-costing uses the same rule and rebuilds all 214 SAP unit costs from the files.
- Suppliers that SAP doesn't know get an ID starting with `NOSAP-` and a note in the SAP file, because the vendor must be created in SAP first.
- One server and one SQLite file. That is plenty for 20 users. For many more, move to PostgreSQL.
- Adoption is the biggest risk. Suppliers must be willing to type their prices in, and the item manager has to keep the queue short.

## Improvement plan

1. **Real email (a few days).** Send the outbox messages through the company mail server so suppliers hear about decisions without signing in.
2. **Single sign-on for staff (about a week, needs IT).** Item managers and procurement sign in with their company account, so there are fewer passwords to manage.
3. **A short list of causes on the form (a day).** Material, labour, freight, duty, exchange rate, other, plus one sentence. Fewer vague reasons, and the AI has less to judge.
4. **PostgreSQL and two servers (about a week)** once more than a few dozen people use it at once.
5. **Load prices into SAP directly (needs the SAP team).** Only once the file has worked for a few months.

## AI assistance

I used Claude Code (Anthropic's coding assistant, in the Claude desktop app) to help write the code, the tests and the first drafts of these documents, and to port the readers, the costing rule and the checker from Scenario 1 to TypeScript. I made the design decisions, ran and checked the results, and went through the code so I can explain it. The app itself uses OpenAI's gpt-6-luna to word the answers.

## License

MIT. See [LICENSE](LICENSE).
