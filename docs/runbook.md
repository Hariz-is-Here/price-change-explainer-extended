# Runbook

For whoever keeps the system running. Commands are for the Docker setup unless it says otherwise.

## Install

1. Install Docker Desktop.
2. Clone the repository and copy `.env.example` to `.env`.
3. Fill in `.env` (see Configuration below). At least `NUXT_INITIAL_ADMIN_EMAIL` and `NUXT_INITIAL_ADMIN_PASSWORD`.
4. `docker compose up --build -d`
5. Check http://localhost:3000/api/health says `"status":"ok"`.

## Configuration

Everything comes from environment variables in `.env`. The app reads them at start, so restart after a change.

| Variable | What it does |
| --- | --- |
| `NUXT_OPENAI_API_KEY` | OpenAI key for the AI answer. Empty means answers from code only |
| `NUXT_OPENAI_MODEL` | Model, default `gpt-6-luna` |
| `NUXT_AI_DAILY_CAP_USD` | Stop calling the AI once today's spend reaches this, default 1.00 |
| `NUXT_AI_CALLS_PER_USER_PER_HOUR` | AI answers one person may ask for in an hour, default 20 |
| `NUXT_PRICE_CHANGE_FLAG_PCT` | Flag a submitted price that moves more than this percent, default 30 |
| `NUXT_COOKIE_SECURE` | Set to `true` when the site is served over HTTPS |
| `NUXT_INITIAL_ADMIN_NAME`, `_EMAIL`, `_PASSWORD` | First administrator, used only when there are no accounts. Clear the password from `.env` once you have signed in |
| `EXPORTS_DIR`, `COMPANY_FILES_DIR` | Folders with the SAP exports and the company Excel files on the host. Mounted read only. Default is the sample |

## Start and stop

- Start: `docker compose up -d`
- Stop: `docker compose down`. The app gets 20 seconds to finish requests and close the database.
- Restart after a change in `.env`: `docker compose up -d --force-recreate`

The data is in the Docker volume `app-data` and stays when the container is removed. `docker compose down -v` deletes it, so don't use `-v` unless you mean it.

## Accounts

The administrator makes every account on the Admin page: name, email, role, a first password, and for a supplier the supplier it belongs to. Give the password to the person by phone or in person, never by email. The same page disables an account (it is signed out at once), sets a new password and unlocks an account locked after 5 wrong passwords.

If the only administrator is locked out, wait 15 minutes. If the password is lost, stop the app, restore a backup or set a new password with a short script against the database, and write down why in the incident notes.

## Import of the SAP exports

The import runs by itself the first time the app starts with an empty database. Run it again from the Admin page after new export files arrive. It only reads the files and can run any number of times without doubling anything. Issues (a supplier not in SAP, an item it doesn't know, a unit cost it can't rebuild) are listed under the run.

## Backup and restore

Back up every night and before any upgrade.

```powershell
docker compose exec app node scripts/backup.mjs /data/backups/app-latest.sqlite
```

The backup is taken while the app runs and is checked with SQLite's integrity check. Copy the file off the server.

To restore:

1. `docker compose stop app`
2. Put the backup file in the volume, then `docker compose run --rm app node scripts/restore.mjs /data/backups/app-latest.sqlite`. The current database is kept as `app.sqlite.before-restore`.
3. `docker compose start app` and check the health page.

Outside Docker the same scripts work with `npm run backup` and `npm run restore <file>`, using `NUXT_DATA_DIR`.

Tested on every push by `npm run test:e2e`: a submission made before the backup is back after the restore, and one made after it is gone.

## Rotating secrets

- AI key: make a new key in the OpenAI dashboard, put it in `.env`, restart, then delete the old key in the dashboard.
- A user password: Admin page, New password. Their sessions end at once.
- All sessions: restart is not enough, they live in the database. Disable and enable the account, or delete rows from `sessions` in a maintenance window.

## Reading logs

`docker compose logs -f app`. Each line is JSON with `time`, `level`, `message` and a `requestId`. The same request ID comes back in the `x-request-id` response header, so a user can quote it. Requests that were refused (wrong role, bad input) are `warn`, real faults are `error`. Logs never hold passwords, keys or session tokens.

AI answers are also written to `/data/logs/ai-runs.jsonl` with the facts sent, the answer, tokens, cost and what the checker removed.

## When the AI is down

Nothing else stops. The product page shows the answer from code with the reason (no key, timeout, quota, refused). Check the OpenAI status page and your quota. If the daily cap is reached, the AI comes back after midnight Malaysia time, or raise `NUXT_AI_DAILY_CAP_USD`.

## When the database is down

The health page answers 503 and the Docker health check marks the container unhealthy. Usual causes: the disk is full, or the volume was removed. Free space or restore the latest backup as above. SQLite runs inside the app, so there is no separate database server to restart.

## Personal data (PDPA)

- **What is kept:** for staff and supplier contacts, a name, a work email and the role. Supplier records keep the company name, country, city and currency from SAP. No IC numbers, phone numbers or home addresses.
- **Why:** to sign people in, to record who submitted and who approved each price, and to show suppliers their own history. Nothing is used for marketing.
- **Who sees it:** a supplier sees only their own account and submissions. Staff see supplier company names. Only administrators see the list of accounts.
- **How long:** accounts are disabled when a person leaves and deleted after 2 years. Submissions and the audit log are kept for 7 years because they are price records the company needs for audits. Logs on the server are kept 90 days.
- **Sent outside:** the AI gets only the product's facts (item numbers, prices, supplier company names and their reasons). No person's name or email is sent. OpenAI is asked not to store the request (`store: false`).
- **Access and correction:** a person can ask the administrator what is held about them and have it corrected.
- **Breach:** tell the company's data protection officer the same day, rotate the secrets and check the audit log for what was touched.
