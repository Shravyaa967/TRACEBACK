# TraceBack — Architecture

## 1. Overview

TraceBack is a monorepo with a REST API and a React SPA. The system is built around a
**single normative contract** (`docs/CONTRACT.md`) and a **single source of truth** for state
(`src/modules/*/lifecycle.ts`).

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
└──────────────────────────────┬──────────────────────────────────────┘
                               │  SQL (pg)
                               ▼
┌──────────────────────────────────────────────────────────────────┐
│ PostgreSQL 18  (database: traceback / traceback_test)              │
└──────────────────────────────────────────────────────────────────┘
```

There is **no** separate service mesh or message broker at this stage — notifications, audit
and reputation writes happen inline inside the request handlers that own the state change
(the same pattern the contract prescribes).

---

## 2. Layered layout

```
server/src/
├── app.ts            Express app: mounts, middleware, uploads, error handler
├── index.ts          Bootstrap, scheduled maintenance
├── config/env.ts     Validated env (Zod)
├── db/
│   ├── pool.ts       pg Pool singleton
│   ├── migrate.ts    run migrations
│   ├── migrate-cli.ts
│   ├── taxonomySeed.ts, seed.ts
├── http/
│   ├── http.ts       ok/created/error helpers, asyncHandler, pathParam
│   ├── auth.ts       requireAuth, requireRole, requireAdmin, attachUser
│   └── guards.ts     rate limiters, requireClientHeader, ipKeyGenerator
├── lib/
│   ├── errors.ts     typed error helpers + AppError + error codes
│   ├── logger.ts     structured JSON logger
│   ├── crypto.ts     HMAC-SHA256 answer hashes, public_id minting, tokens
│   ├── mailer.ts     nodemailer transport
│   ├── audit.ts      writeAudit
│   └── pagination.ts clamp + build
├── realtime/
│   ├── hub.ts        in-process pub/sub keyed by user id (publish/subscribe)
│   ├── stream.ts     GET /events/stream SSE endpoint (heartbeat, 429 cap)
│   └── router.ts     realtimeRouter
└── modules/
    ├── auth/        register/login/refresh/logout/profile/sessions
    ├── taxonomy/    categories + places
    ├── reports/     lifecycle.ts + service + router + schemas + images + duplicates
    ├── search/      /search, /search/suggest, /search/heatmap
    ├── matching/    src/modules/matching/
    ├── claims/      claimLifecycle.ts + service + router + verification + schemas
    ├── handover/    handover.service.ts
    ├── messaging/   conversations + messages
    ├── notifications/ notify.ts
    ├── qr/          tags + scan + landing
    ├── admin/       overview/analytics/reports/claims/users/flags/abuse/disputes/custody/audit/settings
    ├── public/      stats/featured/how-it-works
    └── abuse/       self-service abuse reporting
```

Ownership rule (from the contract): **one module owns its state machine and its service**.
Routers are thin; services do the SQL; routers map errors → HTTP.

---

## 3. State machines

| Machine | File | Transitions |
|---|---|---|
| Report | `server/src/modules/reports/lifecycle.ts` | `REPORT_TRANSITIONS`, `canTransition`, `assertTransition`, `applyTransition` |
| Claim | `server/src/modules/claims/claimLifecycle.ts` | `CLAIM_TRANSITIONS`, `REQUIRES`, `canClaimTransition`, `allowedClaimNextFor`, `assertClaimTransition` |

The report lifecycle drives: `DRAFT → ACTIVE → MATCH_FOUND → CLAIM_PENDING → UNDER_VERIFICATION → APPROVED → HANDOVER_PENDING → RECOVERED`.

Every transition writes an `audit_logs` row and bumps `updated_at` via the
`touch_updated_at` trigger.

---

## 4. Key flows

### 4.1 Publish → search → match → claim → verify → handover → recover

1. **Publish** — `POST /reports` (DRAFT) → optional secret signals (`POST /reports/:id/signals`)
   → `POST /reports/:id/publish` → `ACTIVE` + `recomputeMatchesForReport`.
2. **Search** — `GET /reports` (with filters) or `GET /search`. Anonymous users get rounded
   coordinates; authenticated owners get precise ones.
3. **Match** — `GET /matches` + `POST /matches/recompute/:publicId`. The engine returns a
   score + explanation; parties confirm via `POST /matches/:id/feedback`.
4. **Claim** — `POST /claims` (DRAFT) → `POST /claims/:id/submit` (DRAFT→SUBMITTED, creates a
   `VERIFICATION_CHALLENGE`) → `GET /claims/:id/challenge` → answer → `PASSED|FAILED|LOCKED`.
5. **Decision** — holder (`APPROVED`) or admin (`adminOverride`) → report `CLAIM_APPROVED`.
6. **Handover** — `POST /handovers` mints an 8-char code → both parties confirm →
   `AWAITING_CONFIRMATION → COMPLETED` → report `RECOVERED`.
7. **Recovered** — reputation awards `verified_return` (+50 each party) and `useful_report`
   (+15 to the holder).

### 4.2 Scheduled maintenance

`server/src/index.ts` runs at boot, then hourly (interval is `unref()`'d):

* `runMaintenance()` — expired reports, escalating unclaimed items, notifications.
* `expireStaleHandovers()` — TTL 24 h on pending handovers.

---

## 5. Data store

See `docs/ER_DIAGRAM.md` for the ER diagram and `server/migrations/001_init.sql` for the
schema of record (29 tables, enums, constraints, indexes, triggers).

---

## 6. Frontend structure

```
client/src/
├── main.tsx, App.tsx, index.css, index.html
├── lib/       api.ts, types.ts, auth.ts, toast.ts, hooks.ts
├── components/ui.tsx, chrome.tsx
├── layouts/AppLayout.tsx
├── pages/
│   ├── LandingPage.tsx, HowItWorksPage.tsx, BrowsePage.tsx, ReportDetailPage.tsx, QrLandingPage.tsx
│   ├── auth/    SignInPage, RegisterPage, ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage
│   ├── legal/   PrivacyPage, TermsPage, ContactPage, FaqPage
│   └── app/     DashboardPage, NewReportPage, MyReportsPage, EditReportPage, MatchesPage,
│                MatchDetailPage, ClaimsPage, ClaimDetailPage, MessagesPage, NotificationsPage,
│                RecoveryPage, SavedPage, QrTagsPage, ProfilePage, SettingsPage
└── pages/admin/ AdminHome, AdminReports, AdminClaims, AdminUsers, AdminModeration, AdminCustody,
                 AdminAnalytics, AdminAudit, AdminSettings
└── App.tsx       lazy route table + admin role gates
```

Page modules: 39 lazy-loaded route targets (marketing/auth/legal, app-scoped signed-in, admin).

Charts (admin analytics) are hand-rolled SVG — no chart library. The caption is honest: it is a
schematic plot, not a geographic basemap.

---

## 7. API versioning

All routes live under `/api/v1`. Breaking changes must be recorded in
`docs/CONTRACT_CHANGELOG.md` (CHG-001 … CHG-009 so far) before implementation.
