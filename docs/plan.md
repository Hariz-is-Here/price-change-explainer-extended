# Build plan

Written on 8 Dec 2026, before building. Everything is due on Sunday 13 Dec, and a new capstone lands every day this week, so the whole thing is built in one go, as fast as it can be done, with no day targets. Marks come first.

## Decisions

- Nuxt 4 for the pages and the back end (`server/api`), Node.js 24 LTS. The Nuxt project sits at the root of the repo, so `docker compose up` and `npm test` both run from a clean checkout without a `cd`.
- SQLite through better-sqlite3: one file on a Docker volume, and the same embedded file in the installer. Schema and migrations in `server/database/migrations.ts`.
- Prices are stored as decimal text with their currency and worked out with decimal.js, never as floating point numbers.
- zod checks every input, in the page and again on the server, with one shared schema.
- Passwords hashed with bcrypt. Sessions are random tokens in an `httpOnly` cookie, kept as a hash in the database, so disabling an account ends its sessions at once.
- nuxt-security sets the security headers, the content security policy, the rate limit and the request size limit.
- The AI is OpenAI, called from the server with plain `fetch`. Default model gpt-6-luna, compared with gpt-5.6-luna in the evaluation.
- The 2026 price list remarks are imported as read-only history with their file, sheet and row, so the change since last year has reasons too. New reasons come from submissions and are cited by supplier and date.
- Demo accounts exist only when the sample data is chosen, with one demo password stated in the README (SUBMISSION.md 3.6). A normal install and Docker have no accounts until the first administrator is made.
- First administrator: the first-run pop-up in the installer. In Docker, `NUXT_INITIAL_ADMIN_EMAIL` and `NUXT_INITIAL_ADMIN_PASSWORD`, used only while there are no users.
- The end-to-end test runs the whole journey through the API against the production build, without a browser.
- No Python in this repo. What Scenario 1 does in Python (the file readers, the costing rule, the prompt and the checker) is written again in TypeScript.

## Phases, in order of marks

| Phase | What | Done when |
| --- | --- | --- |
| 0 Skeleton | Nuxt project, database and migrations, health check, logs with a request ID, Dockerfile, compose, CI, README start | `docker compose up` answers `/api/health` and CI is green |
| 1 Core flow | Read-only import of the SAP exports and company files, re-costing that reproduces all 214 SAP unit costs, sign-in and roles, admin page, supplier form and history, item manager queue with flags and the SAP export file, procurement page with the comparison and the checked AI answer, audit trail | A supplier submits, the item manager approves, procurement sees the re-costed product and an answer traced to the submission, and the audit entry is there |
| 2 Hardening and tests | Rate limits, lockout, AI controls (timeout, retries, per-user limit, daily cost cap, run log), backup and restore test, tests for re-costing, validation, permissions and approval, one end-to-end test, capacity measurement, accessibility pass | CI green with all of it, `npm audit` clean |
| 3 Installer | Node runtime and the production build in one Windows installer, launcher on 127.0.0.1, first-run pop-up with the key, folders or sample, and first administrator, `sample_data/` cut by a script, `release.yml` | Installs and runs the journey on a PC with no Node |
| 4 Evidence | Evaluation on the unseen products with two models, cost estimate, time saved, README, ARCHITECTURE.md and diagram, runbook, DEVELOPING.md, PDPA notes | SUBMISSION.md section 7 ticked, apart from the video and the tag |

If time runs out, the cuts come from the end of phase 2, never from the core flow.

## Unseen products

The same four as Scenario 1, so the evaluation is fair: 200003, 200007, 200010 and 200012. They stay out of `sample_data/` and are used only in the evaluation.
