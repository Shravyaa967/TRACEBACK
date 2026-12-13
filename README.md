<div align="center">

<img src="client/public/favicon.svg" width="76" alt="TraceBack logo" />

# TraceBack

### A Privacy-First, AI-Matched Lost & Found Platform<br/>with Secure Ownership Verification and QR Return Tags

**Lost something? Trace it back.** Prove what is yours — without exposing who you are — and get it back through a verified, auditable handover.

**▶ Live demo: [traceback-vlkw.onrender.com](https://traceback-vlkw.onrender.com)** — hosted on Render (free tier: the service spins down after inactivity, so allow ~50 s for the first load.)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%E2%89%A520.11-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)](https://expressjs.com)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-13%2B-336791?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9%20strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tests](https://img.shields.io/badge/tests-192%20passing-brightgreen)](#testing)
[![E2E](https://img.shields.io/badge/E2E-160%20checks-2ea44f)](#testing)

**192** unit &amp; integration tests &nbsp;•&nbsp; **160** end-to-end checks &nbsp;•&nbsp; **100+** cited research sources &nbsp;•&nbsp; **8** novelty systems

</div>

---

## Table of contents

1. [The problem](#the-problem)
2. [Existing solutions vs TraceBack](#existing-solutions-vs-traceback)
3. [Novelty — what makes TraceBack stand out](#novelty--what-stands-out)
4. [Features](#features)
5. [How it works — user journeys](#how-it-works--user-journeys)
6. [Architecture](#architecture)
7. [Tech stack](#tech-stack)
8. [Screenshots](#screenshots)
9. [Quick start](#quick-start)
10. [Demo accounts](#demo-accounts)
11. [Environment variables](#environment-variables)
12. [Testing](#testing)
13. [API surface](#api-surface)
14. [Project structure](#project-structure)
15. [Deployment](#deployment)
16. [Documentation](#documentation)
17. [Limitations](#limitations--honest-notes)
18. [Future scope](#future-scope)
19. [Research & references](#research--references)
20. [License](#license)

---

## The problem

Every year, millions of items — phones, keys, wallets, IDs, laptops, bags — are lost on campuses,
offices and transport hubs, and most never come home. The reasons are structural:

| # | Why recovery fails today |
|---|---|
| 1 | **Fragmented reporting** — notices live on paper boards, chat groups and lost-property desks that never talk to each other. |
| 2 | **Blind matching** — a found black iPhone and a lost black iPhone look identical in a keyword list; nobody can tell they are the same item. |
| 3 | **No way to prove ownership** — claiming an item means either revealing sensitive details publicly or trusting a first-come-first-served shout. |
| 4 | **No trusted handover** — even when finder and owner connect, there is no auditable protocol for the physical exchange. |
| 5 | **No accountability** — fake claims, duplicate posts and abuse go untracked; institutions cannot see what is piling up in their custody. |

**TraceBack closes all five gaps in one integrated, working system.**

---

## Existing solutions vs TraceBack

| Solution / category | Key limitation | How TraceBack overcomes it |
|---|---|---|
| **AirTag / Tile / Find Hub** (hardware trackers) | The owner must have tagged the item *before* losing it; useless for found items with no tag | Covers every **found** item community-wide — including untagged ones — and pairs with QR tags you can attach yourself |
| **Generic lost & found web apps** | Centralised warehouse model, keyword-only search, no ownership proof | Community-driven + similarity matching + **secret-signal verification** with hashed answers |
| **Pet lost & found services** | Species-specific, not general merchandise | General taxonomy — **16 categories, 12 places**, extensible by admins |
| **University notice boards** | Anonymous, unverified, no handover protocol | Verified accounts, private evidence, **dual-confirmation OTP handover** |
| **Paper flyers & social groups** | No persistence, no search, no trust or audit trail | Full database, ranked search, reputation, **immutable audit log** |
| **Prior art (papers / GitHub projects)** | Narrow scope — one item type or one verification mode | Full lifecycle coverage: report → match → claim → verify → handover → recover |

The full competitive analysis (31 solutions compared feature-by-feature), gap mapping and novelty justification live in
[`docs/research/RESEARCH.md`](docs/research/RESEARCH.md), with **100+ cited sources** in
[`docs/research/REFERENCES.md`](docs/research/REFERENCES.md).

---

## Novelty — what stands out

Eight systems that a typical lost & found app does not have:

| # | Novelty system | What it does |
|---|---|---|
| 1 | **Explainable recovery match engine** | Deterministic, weighted **nine-signal** scoring (category, text, keywords, semantic embedding, colour, brand, location, time window, perceptual image) — every score ships with a human-readable explanation. No random numbers, no fake "AI". The `semantic` signal runs cosine similarity over vectors from a pluggable `EmbeddingProvider`; the built-in `feature-hash` embedder is deterministic and dependency-free, and a CLIP/pgvector backend can be selected with `EMBEDDING_PROVIDER` without touching the engine. |
| 2 | **Secret-signal ownership verification** | The finder records confidential identifying details that are **never shown publicly**; claimants answer verification questions against HMAC-SHA256-hashed answers, with attempt limits, a 72-hour window, fraud scoring and review fallback. |
| 3 | **QR Return Tags** | Printable tags with a short code: a finder scans and starts the return process **without an app, without seeing the owner's identity or phone number**. |
| 4 | **Anonymous masked chat** | Finder and claimant communicate privately; contact details stay locked until the handover completes. |
| 5 | **OTP handover with chain of custody** | An 8-character, 24-hour, single-use code that **both parties confirm independently** — completion is idempotent, replay-proof and fully logged. |
| 6 | **Campus custody log** | Security offices record intake, transfer and release of physical items with condition notes — an institutional chain of custody. |
| 7 | **Hotspot heatmap analytics** | Real location-frequency analytics built from actual report records — where losses actually happen. |
| 8 | **Auto-escalation of unclaimed items** | Configurable ageing rules automatically escalate dormant reports to moderators instead of letting them rot. |

---

## Features

**Accounts & access**
Visitor → user → moderator → admin role ladder · JWT sessions in httpOnly cookies with **rotating refresh tokens** · CSRF defence via a required `X-Requested-With` header · email verification, password reset, session management · server-side authorization on **every** route (never button-hiding).

**Reporting**
Guided lost/found wizard (structured questions, beginner-friendly) · **report in ~30 seconds with no account** (one-time recovery code, guest reports flagged as unverified) · draft → active lifecycle · photos resized to WebP with **perceptual hashes** (aHash/dHash) and dominant-colour extraction via `sharp` · category, place, time and location precision.

**Search & discovery**
Ranked full-text search · filters (category, place, date, status, sort, pagination) · suggestions · public browse for signed-out visitors · **recovery heatmap**.

**Matching**
Multi-signal weighted engine with per-factor contributions and explanations · configurable threshold (`MATCH_THRESHOLD`) and top-K · match feedback (dismiss / report mismatch) · notifications for new suggestions.

**Claims & integrity**
Separate claim records with their own state machine · multiple claimants supported — **never first-come-first-served** · evidence upload · risk scoring · holder decision + admin override · rejection reasons · dispute and appeal flow · full audit trail.

**Verification**
Private secret signals · HMAC-hashed answers (never stored in plain text, never leaked via API, logs or client source) · attempt limits (3 per 72 h) · pass rule requiring distinct answers · manual-review fallback.

**Handover**
8-character OTP · 24 h TTL · both parties confirm independently · idempotent completion · one open handover per claim · rate-limited confirm attempts.

**Communication & awareness**
Claim-linked private conversations · unread state · in-app notifications (match, claim, message, handover, status changes) · abuse reporting.

**Admin console**
Overview · moderation (feature/hide with reasons) · report, claim and user management · disputes · flags · abuse cases · **custody log** · analytics from real database records (recovery rate, average time to recovery, category/location breakdowns, moderation workload) · audit log · settings.

**Platform**
Responsive from 360 px to desktop · PWA (manifest + service worker) · auto-expiry of stale reports · rate limiting · structured JSON logging · strict TypeScript across server and client.

---

## How it works — user journeys

```text
① REPORT & MATCH
   Owner posts LOST ─┐                      Finder posts FOUND ─┐
                     ├─► Match engine compares signals ──► explainable match %
                     └──► suggestion + notification ──► owner reviews explanation

② CLAIM & VERIFY
   Claim submitted ──► risk score ──► finder/admin review
        └──► secret-signal challenge (hashed answers, 3 attempts / 72 h)
                ├── pass ──► claim approved
                └── fail ──► reject / escalate to review (item stays available)

③ HANDOVER (dual confirmation)
   8-char OTP, 24 h TTL ──► both parties confirm independently
        └──► idempotent completion ──► RECOVERED + audit + reputation event

④ QR RETURN TAG (no app needed)
   Finder scans tag ──► anonymous landing ──► masked chat ──► contact unlocked only after handover
```

Every report moves through a **validated state machine** — illegal transitions are rejected at the
service layer and every change is written to a status history:

```
DRAFT → ACTIVE → MATCH_FOUND → CLAIM_PENDING → UNDER_VERIFICATION
      → APPROVED → HANDOVER_PENDING → RECOVERED
      ↘ REJECTED / EXPIRED / ARCHIVED / DISPUTED
```

---

## Architecture

```
┌────────────────────────────── Browser ──────────────────────────────┐
│  client/  React 19 + Vite 7 + Tailwind 3 + react-router-dom 7        │
│  src/pages/*  src/components/*  src/lib/api.ts  (httpOnly cookies)   │
└──────────────────────────────┬──────────────────────────────────────┘
                               │  /api/v1/*  + uploads at /uploads/*
                               ▼
┌──────────────────────────────────────────────────────────────────┐
│ server/  Node 24 + Express 5 + TypeScript (strict) + Zod 4 + pg    │
│   src/app.ts   src/http/   src/modules/   src/lib/   src/db/       │
│   ┌ auth ┐ ┌ reports ┐ ┌ matching ┐ ┌ claims ┐ ┌ handover ┐ ...     │
└──────────────────────────────┬───────────────────────────────────┘
                               │  SQL (pg)
                               ▼
┌──────────────────────────────────────────────────────────────────┐
│ PostgreSQL 18  (databases: traceback / traceback_test)             │
└──────────────────────────────────────────────────────────────────┘
```

**Design rules** (from `docs/CONTRACT.md`): one module owns its state machine and its service ·
routers are thin · services do the SQL · Zod validates at the boundary · every state change is
audited. Full detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md),
[`docs/ER_DIAGRAM.md`](docs/ER_DIAGRAM.md),
[`docs/DECISIONS.md`](docs/DECISIONS.md) (9 ADRs).

---

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| Client | **React 19**, **Vite 7**, **TypeScript 5.9 (strict)**, **Tailwind 3.4**, react-router-dom 7, lucide-react, PWA | Fast dev loop, tiny bundle, accessible component patterns |
| Server | **Node 20.11+** (built on 24), **Express 5**, **Zod 4**, `pg`, `sharp`, `bcryptjs`, `jsonwebtoken`, `helmet`, `express-rate-limit`, `nodemailer`, `qrcode` | Mature, boring, dependable — no framework lock-in |
| Database | **PostgreSQL 13+** (tested on 18) | Relational integrity, full-text search, JSON where useful |
| Storage | Local disk by default, **Cloudinary** optional (`STORAGE_DRIVER`) | Works with zero external accounts |
| Email | Console `log` driver by default, **SMTP** optional (`EMAIL_DRIVER`) | Runs with no external accounts |
| Tests | **Vitest 5** + **supertest** against a real PostgreSQL test database | Tests exercise real SQL, not mocks |

---

## Screenshots

<details open>
<summary><b>Landing, discovery & matching</b></summary>

| | |
|---|---|
| <img src="docs/screenshots/01-landing.png" alt="TraceBack landing page" width="420"/> | <img src="docs/screenshots/07-dashboard.png" alt="User dashboard" width="420"/> |
| *Landing page* | *Personal dashboard* |
| <img src="docs/screenshots/11-matches.png" alt="Match suggestions with explanations" width="420"/> | <img src="docs/screenshots/20-search-results.png" alt="Search results with filters" width="420"/> |
| *Explainable match suggestions* | *Search with filters* |

</details>

<details open>
<summary><b>Ownership verification & handover</b></summary>

| | |
|---|---|
| <img src="docs/screenshots/28-claim-detail.png" alt="Claim detail view" width="420"/> | <img src="docs/screenshots/29-challenge-answers.png" alt="Secret-signal challenge" width="420"/> |
| *Claim lifecycle* | *Secret-signal verification challenge* |
| <img src="docs/screenshots/34-claim-approved.png" alt="Claim approved" width="420"/> | <img src="docs/screenshots/36-report-recovered.png" alt="Item recovered" width="420"/> |
| *Claim approved* | *Handover complete — RECOVERED* |

</details>

<details open>
<summary><b>QR tags, mobile & admin</b></summary>

| | |
|---|---|
| <img src="docs/screenshots/16-qr-tags.png" alt="QR return tags" width="420"/> | <img src="docs/screenshots/24-qr-landing.png" alt="QR landing page" width="420"/> |
| *QR return tags* | *No-app QR landing* |
| <img src="docs/screenshots/22-mobile-landing.png" alt="Mobile layout" width="420"/> | <img src="docs/screenshots/47-admin-analytics.png" alt="Admin analytics" width="420"/> |
| *Responsive mobile layout* | *Admin analytics (real data)* |

</details>

> **57 screenshots** in total live in [`docs/screenshots/`](docs/screenshots/).

---

## Quick start

### Prerequisites

- **Node.js ≥ 20.11** (`node -v`)
- **PostgreSQL 13+** running locally (tested on 18)

### 1. Clone & install

```bash
git clone https://github.com/Shravyaa967/TRACEBACK.git
cd TRACEBACK
npm install
```

### 2. Create the databases

```bash
psql -U postgres
```

```sql
CREATE ROLE traceback LOGIN PASSWORD 'traceback_dev_pw';
CREATE DATABASE traceback     OWNER traceback;
CREATE DATABASE traceback_test OWNER traceback;
\q
```

> Using different credentials or a hosted database (Neon, Render…)? Just point
> `DATABASE_URL` at it — the defaults in `.env.example` match the commands above.

### 3. Configure environment

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```
```bash
# macOS / Linux
cp .env.example .env
```

Minimum required values: `DATABASE_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`
(see [Environment variables](#environment-variables)).

### 4. Migrate, seed and run

```bash
npm run migrate   # apply schema migrations
npm run seed      # optional: demo users, reports, matches, claims
npm run dev       # API → http://127.0.0.1:4000   ·   Client → http://localhost:5173
```

Open **http://localhost:5173**, register an account, and post your first report.

<details>
<summary>Run the two workspaces separately (instead of <code>npm run dev</code>)</summary>

```bash
npm run dev -w server   # terminal 1
npm run dev -w client   # terminal 2
```
</details>

---

## Demo accounts

`npm run seed` creates six **development-only** accounts, all with password
**`Traceback!Demo1`**:

| Email | Role | Try this |
|---|---|---|
| `admin@traceback.dev` | Admin | Admin console, analytics, custody log, audit |
| `moderator@traceback.dev` | Moderator | Moderation queue and flags |
| `ada@traceback.dev` | User | Matches, claims, a completed recovery |
| `grace@traceback.dev` | User | The finder side of that recovery |
| `linus@traceback.dev` | User | An open claim awaiting verification |
| `margaret@traceback.dev` | User | The claimant side of the open claim |

> ⚠️ Seed data is for development and screenshots only — **never seed a production database**.
> The seed script prints no credentials to logs.

---

## Environment variables

All configuration is validated at boot with Zod (the process refuses to start on bad config).
Full annotated list: [`.env.example`](.env.example). Key values:

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | local `traceback` DB | PostgreSQL connection string |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | *(must change)* | 64+ hex chars each — sign access & refresh tokens |
| `API_BASE_URL` / `CLIENT_URL` | `localhost:4000` / `localhost:5173` | CORS allow-list, absolute links |
| `STORAGE_DRIVER` | `local` | `local` disk or `cloudinary` |
| `EMAIL_DRIVER` | `log` | `log` (console) or `smtp` |
| `MATCH_THRESHOLD` / `MATCH_TOP_K` | `55` / `20` | Match proposal tuning |
| `RATE_LIMIT_*` | `300/20/60` per min | general / auth / write limits |
| `REPORT_EXPIRY_DAYS` / `UNCLAIMED_ESCALATION_DAYS` | `90` / `30` | Auto-expiry & escalation |

---

## Testing

```bash
npm run typecheck          # strict TypeScript - server + client
npm run lint               # ESLint - unused code, unsafe patterns, React hooks
npm run test               # 192 unit & integration tests (Vitest + real PostgreSQL)
node server/scripts/smoke.mjs   # 160-check end-to-end suite against the running API
```

The E2E suite drives the **real HTTP API** exactly as a browser would — cookie jars, not stubbed
auth — covering the full journey:

> register → post lost → post found → secret signals → image upload → match → claim →
> verification → messaging → QR → decision → handover OTP → both confirmations → RECOVERED →
> admin moderation → rate limiting

Latest local run: **192/192 unit+integration passed**, **ALL PASS — 160 E2E checks**.

---

## API surface

REST under `/api/v1`, JSON errors with stable machine-readable codes, cookie-based auth.

| Family | Highlights |
|---|---|
| Auth & profile | register, verify email, login, refresh, logout, sessions, password reset |
| Taxonomy | categories, places |
| Reports | CRUD, lifecycle transitions, images, duplicates, status history |
| Guest reporting | file a report without an account, recover by one-time code, report-scoped session |
| Matching | suggestions, explainable scores, dismiss / feedback |
| Claims | submit, review, secret-signal challenge, disputes, decisions |
| Handover | create code, confirm (both parties), complete, expire |
| Messaging | claim-linked conversations, messages, unread counts |
| Notifications & QR | list/mark-read, tag generation, scan, public landing |
| Admin | moderation, users, disputes, flags, abuse, custody, analytics, audit, settings |
| Public | stats, featured, how-it-works |

Full endpoint reference, parameters and error codes: **[`docs/API.md`](docs/API.md)**.

---

## Project structure

```
traceback/
├── client/                  # React 19 SPA (Vite + Tailwind)
│   ├── src/pages/           #   public · app · admin · auth · legal
│   ├── src/components/      #   cards, charts, wizard, chrome
│   └── src/lib/             #   api client, auth context, hooks, types
├── server/                  # Express 5 API (TypeScript, strict)
│   ├── migrations/          #   SQL migrations
│   ├── scripts/             #   engine-check · smoke (E2E)
│   └── src/
│       ├── http/            #   auth guards, rate limits, helpers
│       ├── lib/             #   crypto, audit, logger, mailer, errors
│       └── modules/         #   auth · reports · search · matching · claims
│                            #   handover · messaging · notifications · qr
│                            #   admin · public · abuse · taxonomy
├── docs/                    # contract, API, architecture, ER, security,
│   └── screenshots/         #   research, judge review, resume, 57 shots
├── .env.example             # every knob, annotated
└── package.json             # npm workspaces: server + client
```

---

## Deployment

**Live:** [**traceback-vlkw.onrender.com**](https://traceback-vlkw.onrender.com) — a single Render web service (Node) serving both the API and the built client, backed by Neon Postgres (free tier). Build: `npm install && npm run build`; start: migrate → taxonomy seed → serve (`server/dist/index.js`); health check: `GET /health`.

> Free-tier caveats, stated honestly: the web service **spins down after inactivity** (~50 s cold start on the first request). The database is on Neon's free plan, which has **no expiry and no inactivity deletion** — compute scales to zero when idle and wakes on the next query (1 GB storage / 100 CU-hours per month is far above this demo's footprint).

Step-by-step commands (Windows PowerShell + POSIX) for **Vercel** (client),
**Render** (API) and **Neon** (PostgreSQL), including environment variables, migrations and
post-deploy verification: **[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)**.

---

## Documentation

| Document | Contents |
|---|---|
| [`docs/CONTRACT.md`](docs/CONTRACT.md) | Normative API + state-machine contract |
| [`docs/API.md`](docs/API.md) | Endpoint reference, parameters, error codes |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System design, module ownership rules |
| [`docs/ER_DIAGRAM.md`](docs/ER_DIAGRAM.md) | Database schema & relationships |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Threat model, protections, honest residual risks |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | 9 architecture decision records |
| [`docs/JUDGE_REVIEW.md`](docs/JUDGE_REVIEW.md) | Strict-judge critique and every fix applied |
| [`docs/research/RESEARCH.md`](docs/research/RESEARCH.md) | Competitive analysis, gaps, novelty |
| [`docs/research/REFERENCES.md`](docs/research/REFERENCES.md) | 100+ cited sources |
| [`docs/RESUME.md`](docs/RESUME.md) | Resume bullets and 2-minute pitch |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Git, GitHub and hosting guide |

---

## Limitations — honest notes

Being straight about what is and is not there today:

1. **Matching is a deterministic baseline, not deep learning.** It scores structured signals and
   explains every point. The `semantic` signal uses a real, tested `EmbeddingProvider`
   (`server/src/modules/matching/embeddings.ts`): the shipped `feature-hash` implementation turns
   word tokens and character n-grams into a signed, L2-normalised vector — no model weights, no
   API key, no randomness. A CLIP or sentence-transformers backend can be dropped in via
   `EMBEDDING_PROVIDER` without changing the engine. Nothing in the UI pretends otherwise.
2. **The demo runs on free tier.** The live URL is a single Render instance (0.1 CPU / 512 MB)
   that spins down when idle, and its database is on Neon's free plan (no expiry; compute scales
   to zero when idle) — fine for a demo, not a production SLA. Email still defaults to the
   console driver there.
3. **Email defaults to the console driver.** SMTP is supported and configured via env, but the
   default setup prints emails to the server log.
4. **Realtime is single-node.** Chat and notifications stream live over Server-Sent Events
   (`GET /events/stream`), but the hub lives in process memory — a multi-instance deployment
   would only reach the instance that handled the write. There is no WebSocket or mobile push.
5. **Storage defaults to local disk.** Cloudinary is supported but optional; a single-node
   deployment does not share uploads across instances.
6. **Single-tenant by design.** One institution per deployment today; multi-org is future work.

---

## Future scope

- Native mobile app + push notifications (the PWA is already installable)
- Real embeddings via **pgvector + CLIP / sentence-transformers** behind the existing provider interface
- Multi-organisation / cross-campus network with federated search
- Multi-node realtime (a shared pub/sub backend behind the existing `publish()` hub) and WebSocket transport
- Multilingual search and descriptions
- Offline-tolerant report drafting
- Institution identity verification (SSO / campus ID)
- A labelled evaluation dataset for match-quality benchmarking
- Accessibility audit against WCAG 2.2 AA

---

## Research & references

TraceBack is grounded in a documented literature and competitive review — search queries,
sources, inclusion criteria and limitations are recorded honestly (including what was *not*
found):

- [`docs/research/RESEARCH.md`](docs/research/RESEARCH.md) — competitive analysis, feature matrix, gap analysis, novelty justification
- [`docs/research/PAPERS.md`](docs/research/PAPERS.md) — literature review
- [`docs/research/REFERENCES.md`](docs/research/REFERENCES.md) — 100+ references with links

No source, statistic or citation in this repository is invented.

---

## License

[MIT](LICENSE) © SHRAVYA

Built by **SHRAVYA** — if this helps you recover something or land an interview, ⭐ the repo.
