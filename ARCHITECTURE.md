# Architecture

One Nuxt 4 app does the pages and the server routes. SQLite is the database. The SAP exports and the company Excel files are only ever read.

![Architecture and data flow](docs/architecture.png)

The diagram's source is `docs/architecture.svg`. After changing it, render it again with Edge: `msedge --headless=new --window-size=1600,1010 --screenshot=docs\architecture.png docs\architecture.svg`.

## What comes from the legacy system and what is new

| From the legacy system (read only) | New in this system |
| --- | --- |
| Vendors, materials, exchange rates (`SE16_LFA1.txt`, `SE16_MARA.txt`, `SE16_TCURR.txt`) | Accounts and roles |
| BOM, costed BOM and price conditions (`SAP_EXPORT_*.csv`) | Price submissions with a reason, and the approval queue |
| Last year's BOM per product (`OldBOM_FY2025_*.xlsx`) | The re-costing with approved prices as of any date |
| Price lists with the suppliers' 2026 remarks (`PriceList_*.xlsx`) | The audit log, the AI answer and the SAP file of approved prices |

The legacy SQL Server is never connected to. Approved prices go back to SAP as a file that the SAP team loads, never by writing into SAP.

## The flow

```
SAP exports + company files ──(read-only import, can run again)──► SQLite
                                                                     │
Supplier ──► submission form ──► pending ──► item manager approves ──┤──► SAP file (semicolon CSV)
                                                                     │
Procurement ──► product page ──► compareProduct() in code ──► facts ──► AI (wording only) ──► checker ──► answer
```

1. **Import** (`server/utils/import.ts`, readers in `server/legacy/`). Each file goes through a safety check (size, zip, macros), then its reader. The readers find the header row themselves, because the files are distorted on purpose: moved headers, merged cells, hidden and yellow rows, four price list layouts, dates as text or Excel numbers. Every price list row keeps its file, sheet and row number. The import then rebuilds every SAP unit cost from the price data and reports any it can't match.
2. **Submission** (`server/utils/submissions.ts`). zod checks the input, then code checks the supplier supplies the item, the date is not in the past, and there is no other pending or approved price for that item and date. It looks up the price in use on that date, works out the change and adds the flags.
3. **Approval**. Only an item manager, only while pending, in one guarded update so two managers can't both decide. An approval writes two audit entries: the decision, and the price change with old and new value.
4. **Re-costing** (`server/utils/compare.ts`, rule in `server/legacy/costing.ts`). For each item and supplier on a date: an approved submission that has started wins, then a price list row that agrees with SAP, then SAP's own price. The unit cost is the average over the suppliers in MYR at the latest rate, the same rule SAP uses. Everything is decimal.js, never floating point.
5. **Answer** (`server/utils/explain.ts`, `server/utils/ai.ts`). Code turns the comparison into facts with evidence IDs (E1, E2, ...). The AI gets the prompt and the facts and must answer in a fixed JSON shape. The checker then drops any evidence ID that isn't in the facts, any blank, pending or later row cited as a reason, any row the AI itself flagged as vague or as an instruction, and any sentence with a number that isn't in the facts. Gaps are filled with text from code. If the AI fails, times out or is switched off, the whole answer comes from code with the reason.

## Where the AI is called

Only from the server route `POST /api/products/:product/explain`, after these checks in order: signed in as procurement, item manager or admin; a key is set; the user is under the hourly limit; today's spend is under the daily cap. The call has a 90 second deadline and one retry on a rate limit or server error. Every call is recorded in `ai_calls` with tokens and cost, and in `logs/ai-runs.jsonl` with the facts sent and the answer. Answers are saved by a hash of the facts, so opening a product again shows the saved answer until something changes.

The facts hold item numbers, prices, supplier company names and their reasons. No names or emails of people.

## The two layouts

**Server (Docker).** One container from the `Dockerfile`, production build, port 3000. The database is `/data/app.sqlite` on the `app-data` volume. The import folders are mounted read only at `/import/exports` and `/import/company_files`. Settings come from `.env`. Logs go to the console as JSON. The health check calls `/api/health`.

**Windows installer.** The same production build with a Node runtime, installed per user. A small launcher starts it on 127.0.0.1 on a free port and opens the browser. The database and settings live in `%APPDATA%\PriceChangeExplainerExtended`, not in the install folder. On the first run the setup page asks for the API key, the two folders or the sample data, and the first administrator. Nothing is reachable from other computers in this layout.

## Pages and endpoints

| Page | Who | Endpoints |
| --- | --- | --- |
| `/login` | anyone | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` |
| `/supplier` | supplier | `GET /api/supplier/items`, `GET/POST /api/supplier/submissions` |
| `/manager` | item manager | `GET /api/manager/submissions`, `POST /api/manager/submissions/:id/decision`, `GET /api/manager/export`, `GET /api/notifications` |
| `/procurement`, `/procurement/:product` | procurement, item manager, admin | `GET /api/products`, `GET /api/products/:product`, `POST /api/products/:product/explain` |
| `/admin` | admin | `GET/POST /api/admin/users`, `PATCH /api/admin/users/:id`, `GET/POST /api/admin/import`, `GET /api/audit` |
| none | anyone | `GET /api/health` |

## Protection points

- **Every route** calls `requireUser(event, roles)` first. Supplier routes only query with the vendor ID from the session, never from the request.
- **Sessions**: a random token in an `httpOnly`, `sameSite=strict` cookie, stored only as a SHA-256 hash, 8 hours. Disabling an account deletes its sessions.
- **Changes from other sites**: any POST, PATCH or DELETE with an `Origin` from another host is refused.
- **Input**: zod on the server for every body and query, the same schema in the page. Requests over 100 kB refused.
- **Output**: Vue escapes everything, there is no `v-html`. The SAP file guards cells that start with `=`, `+`, `-` or `@`.
- **Headers**: content security policy with nonces, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`.
- **Limits**: 1200 requests a minute per IP, 100 sign-ins per 15 minutes per IP, and an account lock after 5 wrong passwords.
- **Audit**: append only, enforced by database triggers.
- **Supplier text** never changes what the code does. It is a quoted value in the facts, flagged when it reads like an instruction, and the checker stops the AI from using it to invent numbers or reasons.
