# TraceBack — Git, GitHub & Deployment

Exact commands, in order. Every one of these is copy-paste ready for
**Windows PowerShell** (the shell this project was built on) and notes the
macOS/Linux equivalent where it differs.

> Nothing in this file has been run against your accounts — you must be signed
> in to `git` and to your GitHub/Vercel/Render/Neon accounts yourself. That is
> deliberate: pushing to or creating a repository under your identity requires
> your credentials.

---

## 1. Create the repository and make the first commits

Run from the project root (`C:\Users\shrav\OneDrive\Documents\project`).

```powershell
# 1. Initialise (skip if .git already exists)
git init -b main

# 2. Tell git who you are — use YOUR name and email
git config user.name  "Your Name"
git config user.email "you@example.com"

# 3. Sanity check what is about to be committed
git status --short
```

Confirm `.env`, `node_modules/`, `storage/`, `dist/` and `.pgdata/` are **not**
listed. `.gitignore` already excludes them; if any appear, stop and fix
`.gitignore` before committing.

```powershell
# 4. Stage everything and commit in logical chunks
git add .gitignore package.json package-lock.json LICENSE .editorconfig
git commit -m "chore: initialise monorepo, tooling and licence"

git add .env.example docs/CONTRACT.md docs/ER_DIAGRAM.md docs/DECISIONS.md
git add docs/research
git commit -m "docs: add build contract, ER diagram, ADRs and competitive research"

git add server/migrations
git add server/src/config server/src/db server/src/http server/src/lib
git add server/package.json server/tsconfig.json server/vitest.config.ts
git commit -m "feat(server): schema, migration runner, HTTP core and auth"

git add server/src/modules server/src/test server/src/app.ts server/src/index.ts
git add server/src/app.integration.test.ts
git commit -m "feat(server): reports, matching, claims, handover, messaging, QR and admin"

git add client
git commit -m "feat(client): React client with public, app and admin surfaces"

git add README.md docs
git commit -m "docs: README, API reference, security notes and judge review"
```

> Commit messages are written this way so `git log --oneline` reads as a story.
> If a chunk feels too large while you work, split it further — smaller,
> truthful commits are always better than one giant one.

```powershell
# 5. Verify the history
git log --oneline
git status          # should report "nothing to commit"
```

---

## 2. Create the GitHub repository and push

### Option A — GitHub CLI (fastest, if you have it)

```powershell
gh auth login                       # follow the prompts once
gh repo create traceback-lost-and-found --public --source=. --remote=origin --push
```

### Option B — plain git + a new empty repo

1. Create the repository in the browser: <https://github.com/new>
   - **Repository name:** `traceback-lost-and-found`
   - **Visibility:** Public (needed for the free Vercel/Render tiers)
   - **Do NOT** initialise with README, .gitignore or licence — the local repo
     already has history, and merging unrelated histories is avoidable work.

2. Then push:

```powershell
git remote add origin https://github.com/<your-username>/traceback-lost-and-found.git
git branch -M main
git push -u origin main
```

If you use the SSH remote instead:

```powershell
git remote add origin git@github.com:<your-username>/traceback-lost-and-found.git
git push -u origin main
```

### Repository polish (browser)

| Field | Value |
|---|---|
| **Description** | `Privacy-first lost & found — explainable AI matching, secret-signal ownership verification, QR return tags and a dual-confirmation handover protocol.` |
| **Website** | your Vercel URL (after step 3) |
| **Topics** | `lost-and-found` `lost-property` `react` `typescript` `express` `postgresql` `privacy` `xai` `explainable-ai` `qr-code` `pwa` `fullstack` |
| **About** | tick **Packages** off, keep **Sponsors** off |
| **Releases** | create `v1.0.0` once the demo is up |
| **README** | the root `README.md` renders automatically — check badges resolve |

Add a `screenshots/` folder to the repo root with real captured images
(see §6) and reference them from the README.

---

## 3. Database — Neon (production PostgreSQL)

Neon gives you a free serverless PostgreSQL with `pgvector` available if you
ever enable it.

1. Sign up at <https://neon.tech> → **New project**.
   - Region closest to your Render region (e.g. `us-east-2` if Render is `Ohio`).
   - PostgreSQL 16+ (the schema needs `gen_random_uuid()`, built in since PG 13).
2. On the project **Dashboard → Connection string**, copy the **Pooled**
   connection string. It looks like:
   ```
   postgresql://neondb_owner@ep-xxx-xyz.us-east-2.aws.neon.tech/neondb?sslmode=require
   ```
3. Set it as `DATABASE_URL` in Render (step 4). **Do not put it in git.**
4. Run migrations once from your machine against Neon:

```powershell
$env:DATABASE_URL = "postgresql://...the neon connection string...;sslmode=require"
$env:JWT_SECRET          = "paste the same value you use in Render"
$env:JWT_REFRESH_SECRET  = "paste the same value you use in Render"
npm.cmd run migrate -w server
```

`npm run migrate` is idempotent and checksum-guarded — running it again is
safe and applies only new files.

> **Optional:** if you later want vector search, add `CREATE EXTENSION IF NOT
> EXISTS vector;` in a new migration. The current matching engine does not need
> it — see `docs/DECISIONS.md` ADR-001/ADR-002 for why.

---

## 4. Backend — Render

1. Sign up at <https://render.com> → **New → Web Service**.
2. **Connect a repository** → pick `traceback-lost-and-found`.
3. Fill in:

| Field | Value |
|---|---|
| **Name** | `traceback-api` |
| **Runtime** | `Node` |
| **Root Directory** | `server` |
| **Build Command** | `cd .. && npm ci && npm run build -w server` |
| **Start Command** | `npm run start -w server` |
| **Instance Type** | Free (upgrade for production traffic) |

4. **Environment → Add Environment Variables** (all of these are required):

| Key | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `Render sets this automatically — do not hardcode it; the app reads `process.env.PORT` via `env.ts` |
| `DATABASE_URL` | the Neon pooled connection string from step 3 |
| `DATABASE_SSL` | `true` |
| `JWT_SECRET` | `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_REFRESH_SECRET` | run the same command again for a *different* value |
| `API_BASE_URL` | `https://traceback-api.onrender.com` |
| `CLIENT_URL` | `https://<your-vercel-app>.vercel.app` |
| `TRUST_PROXY` | `true` |
| `EMAIL_DRIVER` | `log` (or `smtp` + `SMTP_*` if you have a relay) |
| `STORAGE_DRIVER` | `local` for a demo; `cloudinary` for anything long-lived |
| `LOG_LEVEL` | `info` |
| `MATCH_THRESHOLD` | `55` |

> Render's free instance sleeps after inactivity. The first request after a
> cold start takes ~30 s — mention this in your demo rather than pretending it
> is instant.

5. **Health Check Path:** `/health`
6. Deploy. Note the URL, e.g. `https://traceback-api.onrender.com`.

### Fixing the classic CORS failure

After the first deploy, open the Vercel site and check the browser console. If
you see a CORS error, the value of `CLIENT_URL` in Render does not match the
origin shown in the error **exactly** (scheme + host, no trailing slash). Update
it and Render restarts the service.

---

## 5. Frontend — Vercel

1. Sign up at <https://vercel.com> with the same GitHub account.
2. **Add New → Project** → import `traceback-lost-and-found`.
3. Vercel detects a monorepo; set:

| Field | Value |
|---|---|
| **Root Directory** | `client` |
| **Framework Preset** | `Vite` |
| **Build Command** | `cd .. && npm ci && npm run build -w client` |
| **Output Directory** | `client/dist` |
| **Install Command** | `npm ci` |

4. **Environment Variables:**

| Key | Value |
|---|---|
| `VITE_API_URL` | `https://traceback-api.onrender.com` |

> The client sends cookies, so the API must be reachable with
> `credentials: 'include'`. Render sets `Access-Control-Allow-Credentials: true`
> for the exact origin in `CLIENT_URL` — that is why the two values must match.

5. **SPA rewrite** (Vercel): add `client/vercel.json` so deep links such as
   `/reports/rep_Ab12` resolve instead of 404ing:

```json
{
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
}
```

6. Deploy. Note the URL.

### Local production check (do this before you call it done)

```powershell
npm.cmd run build
npm.cmd run preview -w client      # http://localhost:4173
npm.cmd run start -w server        # http://localhost:4000
```

Then set `VITE_API_PROXY=http://127.0.0.1:4000` if you want the preview server
to proxy API calls.

---

## 6. Screenshots

Capture these from the real running app (browser dev tools → command menu →
"Capture screenshot" or `Ctrl+Shift+S` in Firefox), save into `screenshots/`
and commit them:

| File | Page |
|---|---|
| `01-landing.png` | `/` |
| `02-browse.png` | `/browse` with filters applied |
| `03-match-explanation.png` | `/matches/:id` showing the per-signal breakdown |
| `04-verification-challenge.png` | a claim's secret-signal challenge |
| `05-handover-code.png` | the one-time handover code |
| `06-qr-tag.png` | `/qr-tags` with a generated PNG |
| `07-dashboard.png` | `/dashboard` |
| `08-admin-analytics.png` | `/admin/analytics` |

Reference them in the README as `![Browse](screenshots/02-browse.png)`.

---

## 7. Post-deploy verification checklist

Run these against the **deployed** URLs, not localhost.

- [ ] `GET https://traceback-api.onrender.com/health` → `{"ok":true,...}`
- [ ] Landing page renders and the stat cards show **real** numbers
- [ ] Register → sign in → create a report → upload a photo
- [ ] Second account claims the report → challenge passes → approval
- [ ] Handover code confirm from both sides → report becomes `RECOVERED`
- [ ] QR tag downloads and the `/t/:publicId` page opens on a phone
- [ ] Admin console: analytics figures move when you add a report
- [ ] Browser dev tools → Network: every API response carries
      `Set-Cookie: ... HttpOnly`
- [ ] No `console.error` in the browser console
- [ ] `npm run typecheck` and `npm test` both pass locally after your changes

---

## 8. Routine maintenance commands

```powershell
# Update after pulling
npm.cmd ci
npm.cmd run migrate
npm.cmd run typecheck
npm.cmd test

# Push
git add -A
git commit -m "fix: describe the change"
git push
```

Render and Vercel redeploy automatically on push to `main`.
