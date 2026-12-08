# Developing

How to run it from source, test it and carry on the work.

## What you need

- Node.js 24 LTS and npm
- Git
- Docker Desktop, only for the container build

## Run from source

```powershell
git clone https://github.com/Hariz-is-Here/price-change-explainer-extended.git
cd price-change-explainer-extended
npm ci
copy .env.example .env
```

Fill in `NUXT_INITIAL_ADMIN_EMAIL` and `NUXT_INITIAL_ADMIN_PASSWORD` in `.env`, and `NUXT_USE_SAMPLE_DATA=true` or the two folders. Then:

```powershell
npm run dev
```

The development server runs on http://localhost:3000. The database goes to `.data/app.sqlite`.

Production build, the way it is shipped:

```powershell
npm run build
npm start
```

## Tests

```powershell
npm test
```

Runs the unit tests in `tests/`: the import and re-costing on the sample, validation, sign-in and lockout, roles, the approval flow and the SAP file, and the AI checker with a fake model. To also check the readers on the real files (12 old BOMs, 49 price lists, 214 of 214 unit costs rebuilt):

```powershell
$env:PCE_REAL_DATA = "C:\path\to\Capstone1"; npm test
```

After `npm run build`:

```powershell
npm run test:e2e
npm run test:load
```

The end-to-end test starts the production build on a free port with a fresh data folder and goes through the whole journey by API: first administrator, accounts, a submission, a refused double, the approval, the SAP file, the re-costing and the answer, the audit entries, then backup and restore. The load test is the PR-15 measurement.

`npm run lint` and `npm run typecheck` must be clean too. GitHub Actions runs all of these on every push, plus `npm audit` and a Docker build.

## Run the evaluation

It calls OpenAI, so it needs a key and costs a few cents. It never runs in CI.

```powershell
$env:PCE_REAL_DATA = "C:\path\to\Capstone1"; $env:NUXT_OPENAI_API_KEY = "<your key>"; npm run eval
```

It writes `eval/results.md` and adds the runs to `logs/eval_runs.jsonl`. Those two files are the evidence for `submission/evaluation.md` and `submission/cost_estimate.md`. Clear the key from the shell afterwards (`Remove-Item Env:NUXT_OPENAI_API_KEY`).

## Build the Windows installer

The installer is the production build, the sample data, `installer/launcher.mjs` and a copy of `node.exe`, packed with Inno Setup 6.

```powershell
npm run build
node installer/prepare.mjs
& "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" installer\setup.iss
```

`installer/prepare.mjs` puts everything in `installer/build` and stops if it finds a `.env`, something that looks like a key, or an Excel file outside the sample. The installer lands in `dist/`.

The launcher sets `NUXT_INSTALLED=true`, puts the data in `%APPDATA%\PriceChangeExplainerExtended` (or `PCE_DATA_DIR`), starts the server on 127.0.0.1 port 3517 (or a free port), waits for the health check and opens the browser. `--no-browser` skips the browser. With `NUXT_INSTALLED=true` and no accounts, every page goes to `/setup`. The setup routes only answer on 127.0.0.1 and only until the first administrator exists. They save the key, model and folders in `settings.json` in the data folder.

Releases are built by `.github/workflows/release.yml` when a tag like `v0.1.0` is pushed. It runs the tests, builds, checks the folder, makes the installer, installs it silently, checks the setup page answers, uninstalls it and attaches the `.exe` to the release. The tag must match the version in `package.json`.

## The sample data

`node sample_data/make-sample.mjs <Capstone1 folder>` cuts `sample_data/` from the real files. It refuses to copy the evaluation products.

## Where things are

| Folder | What |
| --- | --- |
| `app/` | Vue pages, layout, the route guard |
| `server/api/` | One file per route. Each calls `requireUser` first |
| `server/legacy/` | Readers for the SAP exports and the Excel files, and the costing rule. Pure functions, no database |
| `server/utils/` | Database, auth, submissions, comparison, the AI call and the checker |
| `server/database/migrations.ts` | Schema. Add a new migration at the end, never change an old one |
| `shared/` | zod schemas and row types used by both sides |
| `prompts/` | The prompt, one file per version |
| `scripts/` | Backup, restore, end-to-end and load tests |
| `eval/` | The evaluation and its labels |

## Changing things

- A new setting: add it to `SETTINGS` in `server/utils/settings.ts` and to `.env.example`.
- A new prompt: add `prompts/explain_v2.md`, change `PROMPT_VERSION` in `server/utils/explain.ts`, run the evaluation again.
- A new table or column: a new migration in `server/database/migrations.ts`.
- No comments in the code. Names and small functions should say what it does.
