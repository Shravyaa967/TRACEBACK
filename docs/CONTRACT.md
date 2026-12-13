# TraceBack — Internal Build Contract (v1)

> This file is **normative**. Every engineer (human or agent) codes against it.
> If you believe an endpoint must change, note it in `docs/CONTRACT_CHANGELOG.md`
> instead of silently diverging.

## 0. Ground rules

* **Language**: TypeScript, `"module": "NodeNext"`. **All relative imports MUST end in `.js`**
  (`import { x } from './foo.js'`) even though the source is `.ts`.
* **Typecheck**: `npm run typecheck -w server` must pass with **zero errors** before you finish.
* **SQL**: never concatenate user input into SQL. Always `$1, $2…` parameters via
  `query()` / `queryOne()` / `withTransaction()` from `src/db/pool.js`.
* **Validation**: every request body/query is parsed with a Zod schema via `parse(schema, req.body)`
  from `src/http/http.js`. Never read `req.body.foo` directly.
* **Errors**: throw the helpers from `src/lib/errors.js` (`notFound`, `forbidden`, `badRequest`,
  `conflict`, `unauthorized`, `AppError`). Never `res.status(500)`.
* **Responses**: always `ok(res, data)` / `created(res, data)` from `src/http/http.js`
  → `{ ok:true, data }`. Errors already produce `{ ok:false, error:{code,message,details?} }`.
* **Async routes**: wrap with `asyncHandler(...)`.
* **Auth**: `requireAuth`, `requireRole('admin'|'moderator')`, `requireAdmin`, `attachUser`
  from `src/http/auth.js`. `req.user` is `{ id, email, displayName, role, emailVerified }`.
* **Authorization is enforced server-side on every route.** Never assume the client hid a button.
* **Rate limits**: mutating public/auth routes use `writeLimiter` / `authLimiter`
  from `src/http/guards.js`.
* **Audit**: any state change that a moderator would care about writes an `audit_logs` row
  through `writeAudit(...)` from `src/lib/audit.ts`.
* **IDs in URLs are `public_id`** (e.g. `rep_Ab12Cd34Ef56`), never raw UUIDs — except admin
  routes which may take UUIDs.
* **No TODOs, no placeholder handlers, no dead code, no mock data.**
* Every file you create must be **owned by exactly one agent** (see section 7).

---

## 1. Domain model (authoritative)

Read `server/migrations/001_init.sql` for exact columns. Key tables:

`users`, `user_sessions`, `auth_tokens`, `categories`, `places`, `item_reports`,
`report_images`, `report_status_history`, `saved_reports`, `secret_signals`, `matches`,
`match_feedback`, `claims`, `claim_evidence`, `verification_challenges`, `verification_attempts`,
`conversations`, `messages`, `handovers`, `handover_events`, `custody_records`, `qr_tags`,
`reputation_events`, `abuse_reports`, `suspicion_flags`, `moderation_actions`, `audit_logs`,
`notifications`, `settings`.

### Report status lifecycle (`report_status` enum)

```
DRAFT → ACTIVE → MATCH_FOUND → CLAIM_PENDING → UNDER_VERIFICATION
      → CLAIM_APPROVED → HANDOVER_PENDING → RECOVERED
      → CLAIM_REJECTED  (back to ACTIVE)
      → EXPIRED / ARCHIVED / DISPUTED
```

The **only** legal transitions live in `src/modules/reports/lifecycle.ts`
(owned by Agent A). Everyone else imports `assertTransition()` from there.

### Claim status lifecycle (`claim_status` enum)

`DRAFT → SUBMITTED → UNDER_REVIEW → VERIFICATION_PENDING → APPROVED`
`SUBMITTED → REJECTED | ESCALATED | DISPUTED`
`APPROVED → DISPUTED | CLOSED`
any → `WITHDRAWN` (by claimant only, before APPROVED)

Legal transitions live in `src/modules/claims/claimLifecycle.ts` (owned by Agent B).

---

## 2. Endpoints (frozen)

Base: `/api/v1`. All responses use the envelope in §0.

### 2.1 Auth & profile — `src/modules/auth/auth.router.ts` ✅ DONE
```
POST   /auth/register          public   → { user, nextStep }
POST   /auth/login             public   → { user }
POST   /auth/refresh           public   → { user }
POST   /auth/logout            public   → { signedOut }
POST   /auth/logout-all        auth     → { signedOut }
GET    /auth/me                auth     → { user }
POST   /auth/verify-email      public   → { verified }
POST   /auth/forgot-password   public   → { sent }
POST   /auth/reset-password    public   → { reset }
POST   /auth/change-password   auth     → { changed }
POST   /auth/resend-verification auth   → { sent }
GET    /profile                auth     → { user }
PATCH  /profile                auth     → { user }
GET    /profile/sessions       auth     → { sessions }
```

### 2.2 Taxonomy — Agent A, `src/modules/taxonomy/taxonomy.router.ts` → `taxonomyRouter`
```
GET    /api/v1/categories       public  → { categories: [{id,slug,label,icon,sortOrder}] }
GET    /api/v1/places           public  → { places: [{id,slug,name,kind,latitude,longitude}] }
```

### 2.3 Reports — Agent A, `src/modules/reports/reports.router.ts` → `reportsRouter`
```
GET    /reports                 auth-optional
        query: type, category, q, placeId, status, from, to, lat, lng, radiusKm,
               sort (recent|relevance|soonest), page (1-based), limit (<=50), mine (bool)
        → { reports: [...], pagination: {page,limit,total,pages} }
POST   /reports                 auth, writeLimiter → { report }        (201)
GET    /reports/:publicId       auth-optional → { report, images, isOwner, saved }
PATCH  /reports/:publicId       auth(own|admin) → { report }
DELETE /reports/:publicId       auth(own|admin) → { deleted }
POST   /reports/:publicId/publish  auth(own|admin) → { report }   (DRAFT→ACTIVE, triggers matching)
POST   /reports/:publicId/status   auth(own|admin) → { report, history }
        body { status, reason? }   — validated by assertTransition()
POST   /reports/:publicId/images    auth(own|admin), multipart "image" → { images }
DELETE /reports/:publicId/images/:imageId auth(own|admin) → { images }
POST   /reports/:publicId/signals  auth(own) → { signals }        // create secret signals
GET    /reports/:publicId/signals  auth(own|admin) → { signals }   // metadata ONLY, never answers
DELETE /reports/:publicId/signals/:signalId auth(own) → { signals }
POST   /reports/:publicId/save     auth → { saved }
DELETE /reports/:publicId/save     auth → { saved }
GET    /reports/:publicId/history  auth(own|admin) → { history }
```

`report` public shape (this is what every list/detail returns):
```ts
{
  publicId, type: 'lost'|'found', title, description,
  categorySlug, categoryLabel, color, brand, distinctive,
  placeId, placeLabel, latitude, longitude, locationPrecision,
  latRounded, lngRounded,        // rounded to 3 decimals (~100 m) for non-owners
  occurredAt, occurredPrecision, status, isPublic,
  createdAt, updatedAt, expiredAt, recoveredAt,
  owner: { displayName, reputation, reputationGrade },  // `id` (the UUID) only for the owner/staff
  images: [{ id, publicUrl, isPrimary, dominantColor }],
  claimCount, viewCount, hasSecretSignals: boolean,
  saved: boolean, isOwner: boolean,
  isGuest: boolean   // filed without an account (CHG-012) — shown as "unverified reporter"
}
```
**Never** return `secret_signals.answer_hash`, raw `owner_user_id` email, or precise
coordinates to a non-owner when `locationPrecision = 'approx'`.

### 2.4 Search & geo — Agent A, `src/modules/search/search.router.ts` → `searchRouter`
```
GET    /search                 auth-optional  (alias of GET /reports with full-text ranking)
GET    /search/suggest         public         → { suggestions: [...] }
GET    /search/heatmap         public         → { points: [{lat,lng,count,kind}] }
```

### 2.5 Matching — Agent B, `src/modules/matching/matching.router.ts` → `matchingRouter`
```
GET    /matches                       auth → { matches: [MatchView] }
GET    /matches/:id                   auth → { match: MatchView, explanation }
POST   /matches/:id/feedback          auth → { match }
        body { verdict: 'DISMISSED'|'CONFIRMED'|'MISMATCH', note? }
POST   /matches/recompute/:publicId    auth(own|admin) → { created, matches }
```
```ts
MatchView = {
  id, score: number /*0..100*/, status,
  lost: { publicId, title, type, placeLabel, occurredAt, primaryImage },
  found: { publicId, title, type, placeLabel, occurredAt, primaryImage },
  explanation: Array<{ signal: string, weight: number, raw: number,
                       contribution: number, note: string }>,
  engineVersion: string, createdAt
}
```

### 2.6 Claims & verification — Agent B, `src/modules/claims/claims.router.ts` → `claimsRouter`
```
POST   /claims                       auth, writeLimiter → { claim }      (201)
GET    /claims                       auth  query: scope=mine|on_reports|all(admin)
GET    /claims/:publicId             auth(party|admin) → { claim, evidence, challenge, handover }
PATCH  /claims/:publicId             auth(claimant)  → { claim }   // update evidence pre-submit
POST   /claims/:publicId/submit      auth(claimant)   → { claim }
POST   /claims/:publicId/withdraw    auth(claimant)   → { claim }
POST   /claims/:publicId/decision    auth(report owner|admin) → { claim, notification }
        body { decision: 'APPROVED'|'REJECTED'|'ESCALATED'|'UNDER_REVIEW', reason? }
POST   /claims/:publicId/dispute     auth(claimant)   → { claim }
POST   /claims/:publicId/evidence   auth(claimant)   → { evidence }
GET    /claims/:publicId/challenge   auth(claimant)   → { challenge: { id, questions:[{id,question,hint,kind}], attemptsLeft, status } }
POST   /claims/:publicId/challenge/answer auth(claimant), writeLimiter
        body { answers: [{ signalId, answer }] }   → { challenge, result }
GET    /claims/:publicId/challenge/attempts auth(report owner|admin) → { attempts }
```
**Hard rules**
* The answer to a secret signal is **never** returned by any endpoint.
* `challenge` questions are shown to the claimant; answers are compared with `verifyAnswer()`.
* A failed attempt increments `attempts_used`; at `attempts_allowed` the challenge is `LOCKED`.
* Never auto-approve a claim from a match score. Approval requires an explicit decision
  (report owner or admin) **after** the challenge passes, or an explicit admin override with a reason.

### 2.7 Handover — Agent B, `src/modules/handover/handover.router.ts` → `handoverRouter`
```
POST   /handovers                    auth(claim APPROVED, party) → { handover }   (creates code)
GET    /handovers/:publicId          auth(party) → { handover }
POST   /handovers/:publicId/confirm   auth(party), writeLimiter
        body { code, meetingPlace? }  → { handover }   // BOTH parties must confirm
POST   /handovers/:publicId/dispute   auth(party) → { handover }
POST   /handovers/:publicId/cancel    auth(party|admin) → { handover }
```
Rules: code is 8 chars, hashed at rest, expires in 24 h, max 5 attempts, single-use per party,
replayed/expired codes → `400 BAD_REQUEST`. Completion of both confirmations moves the
report to `RECOVERED`, closes the claim, and writes reputation events for both parties.

### 2.8 Messaging — Agent C, `src/modules/messaging/messaging.router.ts` → `messagingRouter`
```
GET    /conversations                auth → { conversations }
POST   /conversations                auth → { conversation }   body { claimPublicId }
GET    /conversations/:id/messages   auth(participant) → { messages }
POST   /conversations/:id/messages   auth(participant), writeLimiter → { message }
POST   /conversations/:id/read       auth(participant) → { read }
GET    /conversations/unread-count   auth → { count }
```
Rules: only the two participants may read. Message body auto-flags phone/email/URL patterns
while the claim is not APPROVED (`requires_review`). 4000-char cap.

### 2.9 Notifications — Agent C, `src/modules/notifications/notifications.router.ts` → `notificationsRouter`
```
GET    /notifications                auth → { notifications, unread }
POST   /notifications/read           auth body { ids?: string[] } → { updated }
```
Server-side helper `notify(userId, kind, title, body, link?, payload?)` lives in
`src/modules/notifications/notify.ts` (Agent C) and is imported by A, B and C.
After the row is durable, `notify` publishes a `notification` event on the
realtime hub (§2.14); a closed stream never turns success into a failure.

### 2.10 QR return tags — Agent C, `src/modules/qr/qr.router.ts` → `qrRouter`
```
POST   /qr/tags                      auth, writeLimiter → { tag, url, pngDataUrl }
GET    /qr/tags                      auth → { tags }
POST   /qr/tags/:publicId/revoke     auth(owner) → { tag }
GET    /qr/:publicId                 public → { tag: { publicId, purpose, status, report? } }
POST   /qr/:publicId/scan            auth, writeLimiter → { conversationId?, report?, message }
```
Rules: the QR payload is a URL to `/t/:publicId` on the client. Scanning resolves the tag and
opens a relay conversation between finder and owner without exposing either party's email/phone.
Tags are `REVOKABLE` by their owner. `scan_count` increments; scanning a REVOKED tag → 404.

### 2.11 Admin — Agent C, `src/modules/admin/admin.router.ts` → `adminRouter`
All routes require `requireAdmin` (moderator level allowed where noted).
```
GET    /admin/overview              → { totals, queues }
GET    /admin/reports               query status,type,page    → { reports, pagination }
POST   /admin/reports/:publicId/moderate  body { action, reason }
        action ∈ hide|restore|archive|expire|feature|delete
GET    /admin/claims                → { claims, pagination }
POST   /admin/claims/:publicId/decision   (admin override, reason required)
GET    /admin/users                 query q,role,status       → { users, pagination }
POST   /admin/users/:id/role        body { role }
POST   /admin/users/:id/status      body { status, reason }
GET    /admin/flags                 → { flags }
POST   /admin/flags/:id/resolve     body { status, reason? }
GET    /admin/abuse                 → { reports }
POST   /admin/abuse/:id/resolve     body { status, resolution }
GET    /admin/disputes              → { disputes }
GET    /admin/custody               → { records }
POST   /admin/custody               body { reportPublicId, holderLabel, state, conditionNote? }
GET    /admin/audit                 query action,page         → { events, pagination }
GET    /admin/settings              → { settings }
PUT    /admin/settings              body { key, value }
GET    /admin/analytics             → { ... }   // see §3
```

### 2.12 Public — Agent C, `src/modules/public/public.router.ts` → `publicRouter`
```
GET    /public/stats                → real aggregates (no fabricated numbers)
GET    /public/featured             → { reports }  recent ACTIVE reports with images
GET    /public/how-it-works         → static content (optional)
```

### 2.13 Abuse & moderation (user-facing) — Agent C, `src/modules/admin/moderation.router.ts` → `moderationRouter`
```
POST   /abuse                        auth, writeLimiter → { abuse }   body { targetType, targetId, reason, details? }
GET    /me/flags                     auth → own account flags summary (honest, non-accusatory copy)
```

### 2.14 Realtime (Server-Sent Events) — `src/realtime/router.ts` → `realtimeRouter`
```
GET    /events/stream                auth → text/event-stream (never terminates)
```
Frame format is standard SSE: `id:`, `event:`, `data:` (single-line JSON), blank-line
terminated. The server sends `retry: 3000`, an immediate `event: ready` acknowledgement,
and a `: ping` comment every 25 s.

Event kinds (keep the list small and stable): `ready`, `notification`, `message`,
`presence`. Payloads carry **identifiers and already-safe display fields only** — never a
message body or notification body; the client refetches what it already has access to.

Rules: 8 concurrent streams per user (the 9th → `429 TOO_MANY_STREAMS`, checked before
headers flush). The hub (`src/realtime/hub.ts`) is in-process: a multi-instance deployment
only reaches the instance that handled the write (README limitation). `publish()` never
throws into the caller — a broken stream degrades to the pre-realtime refetch-on-focus
behaviour. `message` events are published by `sendMessage`; `notification` events by
`notify()`.

### 2.15 Guest reporting (no account) — `src/modules/reports/guest.router.ts` → `guestRouter` ✅ DONE

Added by CHG-012 (`docs/CONTRACT_CHANGELOG.md`). File and manage a report without
registering; the recovery code is the only credential.

```
POST   /reports/guest             writeLimiter → { report, recoveryCode }   (201)
        body: type? (default 'found'), title, description, placeLabel,
              placeId?, occurredAt?, occurredPrecision? (default 'day'),
              locationPrecision? (default 'approx'), categorySlug?,
              color?, brand?, distinctive?, contactEmail?
        → report is created ACTIVE immediately; owner is a hidden shadow user
          (display name "Anonymous finder", isGuest: true)
POST   /reports/guest/recover     authLimiter  → { report }   (code → status check, no login)
POST   /guest/session             authLimiter  → { token, report }   (201, code → Bearer token)
```

Rules (all enforced server-side):
* **Recovery code**: `trc_` + 72-bit base64url, displayed exactly once. Only its HMAC is
  stored (`guest_reporters.recovery_code_hash`). Wrong code → `401 UNAUTHENTICATED`.
* **Contact email** (`contactEmail`, optional): stored in `guest_reporters` and **never
  serialised by any endpoint**. Used only to email the recovery-code copy and claim
  notifications (`guestNotify.ts`, best-effort — delivery failure never fails the flow).
* **Session token**: a JWT (7-day TTL) with `gr` (report UUID) + `grp` (public id) claims,
  returned in the body — **never a cookie** — so it cannot collide with a real account
  session. The client sends it as `Authorization: Bearer`.
* **`guestGuard`** (`src/http/guards.ts`): default-deny allowlist applied to every guest
  token. Account-level routes (creating reports, profile, admin, QR, …) are denied with
  `403 FORBIDDEN` even when ownership checks would pass; resource ownership is still
  enforced inside each service on top of this.
* The shadow user can never log in: random unusable bcrypt password, email at the
  reserved `.invalid` TLD. Migration: `server/migrations/002_guest_reporting.sql`.

---

## 3. Analytics contract (`GET /admin/analytics`)

Every number must be computed from the database — no seeded constants.
```jsonc
{
  "totals":       { "lost", "found", "active", "recovered", "expired", "archived" },
  "claims":       { "pending", "approved", "rejected", "disputed", "total" },
  "matches":      { "suggested", "confirmed", "mismatch" },
  "rates":        { "recoveryRatePercent", "avgHoursToRecovery", "matchConversionPercent" },
  "byCategory":   [{ "slug", "label", "lost", "found" }],
  "byPlace":       [{ "slug", "label", "lost", "found" }],
  "byStatus":     [{ "status", "count" }],
  "overTime":     [{ "date": "YYYY-MM-DD", "lost", "found", "recovered" }],   // last 30 days
  "heatmap":      [{ "lat", "lng", "count" }],
  "queues":       { "openFlags", "openAbuse", "pendingClaims", "expiringSoon", "unclaimedOverdue" },
  "moderation":   { "actionsLast7Days", "openTickets" },
  "reputation":   { "totalPointsAwarded", "topUsers": [{ "displayName", "reputation" }] }
}
```

---

## 4. Matching engine contract (Agent B)

File: `src/modules/matching/engine.ts` + `engine.test.ts`.

**It must be deterministic, explainable, and require no API key.**

```ts
export interface ScoreInput {
  lost: ReportSignals; found: ReportSignals;
  config?: Partial<EngineConfig>;
}
export interface ScoreResult { score: number; breakdown: Explanation[]; engineVersion: string; }
export function scorePair(input: ScoreInput): ScoreResult;
```

Signals and default weights (must sum to 1.0, exported as `DEFAULT_WEIGHTS`):

| signal       | weight | how computed |
|--------------|-------:|-------------|
| `category`   | 0.18   | 1.0 exact slug, 0.5 same parent, 0 otherwise |
| `text`       | 0.26   | BM25-style lexical similarity over title+description+distinctive (implement your own tokenizer/IDF — no external index) |
| `keywords`   | 0.12   | token-set F1 (precision/recall over normalised tokens) |
| `semantic`   | 0.12   | cosine over caller-supplied embeddings (`ReportSignals.embedding`), clamped at 0; dropped when either side has none or widths disagree — added by CHG-010 |
| `color`      | 0.10   | exact 1.0 / synonym-group 0.7 (e.g. navy↔blue) / otherwise 0 |
| `brand`      | 0.09   | normalised equality or fuzzy (Levenshtein ratio ≥ 0.85) |
| `location`   | 0.15   | Haversine distance between the two reports: ≤1 km → 1.0, ≤5 km → 0.7, ≤20 km → 0.35, ≤100 km → 0.1, else 0 |
| `time`       | 0.10   | Gaussian decay over |Δdays| with σ = 7 days; same day → 1.0 |
| `image`      | 0.10   | mean of 1 − (Hamming(aHash)/64) and 1 − (Hamming(dHash)/64); 0 when either side has no image |

Weights must be **renormalised** if a signal is missing on both sides, and a report with no
image must not be penalised (its `image` contribution is dropped and weights renormalised).
`ScoreResult.breakdown[]` must list **every** signal with `{signal, weight, raw, contribution, note}`
where `contribution = weight × raw × 100` and `score = round(sum(contribution))`.
`score` must be reproducible: calling twice with the same input returns the same number.
`engineVersion` is a constant like `traceback-matcher/1.1.0`.

The table's raw weights total 1.22 and are divided by their own sum at load
time, so the exported `DEFAULT_WEIGHTS` sums to exactly 1.0 while every
relative importance is preserved. `scorePair` must stay synchronous and
deterministic: embeddings are produced by an `EmbeddingProvider`
(`embeddings.ts`, CHG-010) *before* scoring, never inside it.

Unit tests must cover: identical reports → ≥ 90; completely disjoint reports → ≤ 15;
missing fields; distance/time decay monotonicity; weights sum to 1; no NaN/undefined.

---

## 5. Shared files (edit ONLY if you own them)

| file | owner |
|---|---|
| `src/app.ts`, `src/index.ts` | integrator (lead) |
| `src/http/*`, `src/lib/*` (except audit/notifications) | lead |
| `src/modules/auth/**` | lead |
| `src/modules/reports/**`, `taxonomy/**`, `search/**` | Agent A |
| `src/modules/matching/**`, `claims/**`, `handover/**` | Agent B |
| `src/modules/messaging/**`, `notifications/**`, `qr/**`, `admin/**`, `public/**` | Agent C |
| `client/**` | Agent D |
| `docs/**` | lead / technical writer |

**If you need a change in a file you do not own, do not edit it — report it.**

## 6. Anti-regression checklist (run before you report done)

```bash
npm run typecheck -w server        # zero errors
npm run test -w server             # zero failures
npm run migrate -w server          # idempotent, no error
```

## 7. Route registration (already wired — do not modify)

`src/app.ts` mounts, in order:
`/api/v1/taxonomy` → taxonomyRouter, `/api/v1/categories`+`/api/v1/places` → taxonomyRouter,
`/api/v1` → reportsRouter, searchRouter, matchingRouter, claimsRouter, handoverRouter,
messagingRouter, notificationsRouter, qrRouter, publicRouter, moderationRouter,
realtimeRouter (SSE, §2.14), `/api/v1/admin` → adminRouter.

Each router file must exist and export the exact symbol named above.
