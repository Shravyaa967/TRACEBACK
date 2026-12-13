# TraceBack — API Reference (v1)

> Base path: `/api/v1`. All responses use the envelope
> `{ ok: true, data }` on success and `{ ok: false, error: { code, message, details? } }` on
> failure, where `code` is one of the machine-readable strings defined in
> `src/lib/errors.ts` (`VALIDATION_FAILED`, `UNAUTHENTICATED`, `UNAUTHORIZED`, `NOT_FOUND`,
> `CONFLICT`, `BAD_REQUEST`, `RATE_LIMITED`, `INTERNAL`).

## Conventions

* **IDs in URLs are `public_id`** — `rep_…`, `clm_…`, `hnd_…`, `tk_…` (base62 after the
  prefix, 16 chars where applicable). Admin routes may take raw UUIDs.
* **Unsafe methods require the custom header `X-Requested-With: traceback`.**
  `GET`, `HEAD`, `OPTIONS` and `/health` are exempt (CSRF defence). Violations return
  `403 UNAUTHORIZED` with code `FORBIDDEN`.
* **Zod first**: every body/query is parsed with a Zod schema through `parse()`. Failures
  return `422 VALIDATION_FAILED` with per-field `details`.
* **Rate limits** (per IP): `general` 300/min, `auth` 20/min, `write` 60/min.
* **Async handlers** are wrapped with `asyncHandler`.
* **Timestamps** are ISO-8601 UTC strings (`…Z`).

---

## 1. Auth & profile

| Method | Path | Auth | Success | Notes |
|---|---|---|---|---|
| POST | `/auth/register` | public | `201 { user, nextStep }` | `nextStep: 'sign-in'` — registration is deliberately session-less. |
| POST | `/auth/login` | public | `200 { user }` | Sets httpOnly cookies `tb_session` + rotating `tb_refresh`. No token in body. |
| POST | `/auth/refresh` | public | `200 { user }` | Rotates refresh token. |
| POST | `/auth/logout` | public | `200 { signedOut }` | Clears cookies. |
| POST | `/auth/logout-all` | auth | `200 { signedOut }` | Clears every session. |
| GET | `/auth/me` | auth | `200 { user }` | |
| POST | `/auth/verify-email` | public | `200 { verified }` | |
| POST | `/auth/forgot-password` | public | `200 { sent }` | |
| POST | `/auth/reset-password` | public | `200 { reset }` | |
| POST | `/auth/change-password` | auth | `200 { changed }` | |
| POST | `/auth/resend-verification` | public | `200 { sent }` | |
| GET | `/profile` | auth | `200 { user }` | |
| PATCH | `/profile` | auth | `200 { user }` | |
| GET | `/profile/sessions` | auth | `200 { sessions }` | |

`user` shape: `{ id, email, displayName, role, emailVerified, reputation, reputationGrade, createdAt }`.

---

## 2. Taxonomy

| Method | Path | Auth | Success |
|---|---|---|---|
| GET | `/api/v1/categories` | public | `200 { categories: [{ id, slug, label, icon, sortOrder }] }` |
| GET | `/api/v1/places` | public | `200 { places: [{ id, slug, name, kind, latitude, longitude }] }` |

Frozen seed contents: 16 categories, 12 places (see `server/src/db/taxonomySeed.ts`).

---

## 3. Reports

### 3.1 List / search / detail

```
GET  /reports              auth-optional
     query: type(lost|found), category, q, placeId, status, from, to, lat, lng, radiusKm,
            sort(recent|relevance|soonest), page(1), limit(<=50), mine(bool)
     → { reports, pagination }

GET  /reports/:publicId    auth-optional → { report, images, isOwner, saved }

GET  /search               auth-optional   (full-text ranking over /reports)
GET  /search/suggest       public          → { suggestions: [{ id, title, type }] }
GET  /search/heatmap       public          → { points: [{ lat, lng, count, kind }] }
```

`report` public shape:

```
{
  publicId, type, title, description, categorySlug, categoryLabel,
  color, brand, distinctive, placeId, placeLabel, latitude, longitude,
  latRounded, lngRounded, locationPrecision, locationNote,
  occurredAt, occurredPrecision, status, isPublic,
  createdAt, updatedAt, expiredAt, recoveredAt,
  owner: { displayName, reputation, reputationGrade },
  claimCount, viewCount, hasSecretSignals, saved, isOwner, allowedNext
}
```

Anonymous viewers get rounded coordinates and no precise location.

### 3.2 Mutations

| Method | Path | Auth | Success |
|---|---|---|---|
| POST | `/reports` | auth, writeLimiter | `201 { report }` (stored as `DRAFT`) |
| POST | `/reports/:publicId/publish` | auth(own\|admin) | `201 { report, duplicates }` |
| POST | `/reports/:publicId/status` | auth(own\|admin) | `200 { report, history }` body `{ status, reason? }` |
| POST | `/reports/:publicId/images` | auth(own\|admin) | `multipart/form-data` field `image` → `201 { images }` |
| DELETE | `/reports/:publicId/images/:imageId` | auth(own\|admin) | `200 { images }` |
| POST | `/reports/:publicId/save` | auth | `200 { saved }` |
| DELETE | `/reports/:publicId/save` | auth | `200 { saved }` |
| GET | `/reports/:publicId/history` | auth(own\|admin) | `200 { history }` |
| PATCH | `/reports/:publicId` | auth(own\|admin) | `200 { report }` |
| DELETE | `/reports/:publicId` | auth(own\|admin) | `200 { deleted }` |

### 3.3 Secret signals (ownership questions)

| Method | Path | Auth | Success |
|---|---|---|---|
| POST | `/reports/:publicId/signals` | auth(own) | `201 { signals }` |
| GET | `/reports/:publicId/signals` | auth(own\|admin) | `200 { signals }` — **metadata only, never answers** |
| DELETE | `/reports/:publicId/signals/:signalId` | auth(own) | `200 { signals }` |

### 3.4 Guest reporting — file a report with no account (CHG-012)

| Method | Path | Auth | Success |
|---|---|---|---|
| POST | `/reports/guest` | public, writeLimiter | `201 { report, recoveryCode }` — report goes live `ACTIVE` immediately; owner is a hidden shadow user ("Anonymous finder", `isGuest: true`) |
| POST | `/reports/guest/recover` | public, authLimiter | `200 { report }` body `{ code }` — status check without login; wrong code → `401` |
| POST | `/guest/session` | public, authLimiter | `201 { token, report }` body `{ code }` — 7-day report-scoped Bearer token (never a cookie) |

* **Recovery code** (`trc_…`, 72 bits) is shown once; only its HMAC is stored. Keep it — it is the only way to manage the report later.
* **`contactEmail`** (optional, on create) is stored privately and **never returned by any API**; it is used only to email the recovery-code copy and claim notifications.
* The Bearer token is confined by `guestGuard` to an allowlist of routes scoped to that one report — creating more reports, profile and admin routes return `403`.
* Public `report` payloads include `isGuest: boolean` so the UI can flag unverified reporters.

---

## 4. Matching

| Method | Path | Auth | Success |
|---|---|---|---|
| GET | `/matches` | auth | `200 { matches, pagination }` |
| GET | `/matches/:id` | auth(party) | `200 { match, explanation }` |
| POST | `/matches/:id/feedback` | auth | `200 { match }` body `{ outcome: 'CONFIRMED' \| 'MISMATCHED' }` |
| POST | `/matches/recompute/:publicId` | auth(own\|admin) | `200 { created, matches }` |

---

## 5. Claims, verification & handover

```
POST   /claims                       auth, writeLimiter → { claim }            (201, DRAFT)
GET    /claims                       auth  query: scope=mine|on_reports|all(admin)
GET    /claims/:publicId             auth(party|admin) → { claim, evidence, challenge, handover }
PATCH  /claims/:publicId             auth(claimant)  → { claim }            // edit evidence pre-submit
POST   /claims/:publicId/submit      auth(claimant)   → { claim }            // DRAFT→SUBMITTED, starts challenge
POST   /claims/:publicId/withdraw   auth(claimant)   → { claim }
POST   /claims/:publicId/decision   auth(report owner|admin) → { claim, notification }
POST   /claims/:publicId/dispute     auth(claimant)   → { claim }
POST   /claims/:publicId/evidence   auth(claimant)   → { evidence }

GET    /claims/:publicId/challenge             auth(claimant)  → { challenge }
POST   /claims/:publicId/challenge/answer     auth(claimant), writeLimiter → { challenge, result }
GET    /claims/:publicId/challenge/attempts   auth(report owner|admin) → { attempts }
```

`challenge` shape: `{ id, questions: [{ id, question, hint, kind }], attemptsLeft, attemptsAllowed, requiredPassed, requiredTotal, status, expiresAt }`.
`result` after an answer: `{ passed: boolean, status, attemptsLeft, distinctPassed, requiredPassed, requiredTotal }`.

Handover:

```
POST   /handovers            auth(party), writeLimiter → { handover }   (201; creates 8-char code)
GET    /handovers/:publicId  auth(party)                    → { handover }  // never returns the code
POST   /handovers/:publicId/confirm auth(party), writeLimiter → { handover, completed }
POST   /handovers/:publicId/dispute auth(party)             → { handover }
POST   /handovers/:publicId/cancel   auth(party|admin)      → { handover }
```

---

## 6. Messaging

| Method | Path | Auth | Success |
|---|---|---|---|
| GET | `/conversations` | auth | `200 { conversations }` |
| POST | `/conversations` | auth, writeLimiter | `201 { conversation, created }` body `{ claimPublicId }` |
| GET | `/conversations/:id/messages` | auth(participant) | `200 { messages }` |
| POST | `/conversations/:id/messages` | auth(participant), writeLimiter | `201 { message, contactSharingLocked }` body `{ body }` |
| POST | `/conversations/:id/read` | auth(participant) | `200 { read, updated }` |
| GET | `/conversations/unread-count` | auth | `200 { count }` |

---

## 7. Notifications & QR

```
GET    /notifications              auth  → { notifications, unread }
POST   /notifications/read         auth  body { ids?: string[] }  → { updated }

GET    /events/stream              auth  → text/event-stream (SSE, never terminates)

POST   /qr/tags                     auth, writeLimiter  → { tag, url, pngDataUrl }
GET    /qr/tags                     auth                → { tags }
POST   /qr/tags/:publicId/revoke   auth(owner)         → { tag }
GET    /qr/:publicId                public             → { tag }
POST   /qr/:publicId/scan          auth, writeLimiter  → { conversationId?, report?, message }
```

### `GET /events/stream` — Server-Sent Events

Auth via the normal session cookie (`EventSource` sends it with
`withCredentials`; no token ever appears in the URL). The response never
terminates:

```
retry: 3000

event: ready
data: {"type":"ready","userId":"…","at":"…"}

event: notification
data: {"type":"notification","id":"…","at":"…","data":{…}}

: ping            (comment heartbeat every 25 s)
```

Event kinds: `ready`, `notification`, `message`, `presence`. Payloads carry
identifiers and already-safe display fields **only** — never a message body
or notification body; the client refetches content over the normal API. Max 8
streams per user (the 9th returns `429 { code: "TOO_MANY_STREAMS" }`).
Single-node: the hub is in-process, so multi-instance fan-out is future work.

---

## 8. Admin

All `/admin/*` routes require `role` in `['admin', 'moderator']` (ladder: visitor < user <
moderator < admin).

| Method | Path | Success |
|---|---|---|
| GET | `/admin/overview` | `200 { totals, queues }` |
| GET | `/admin/analytics` | `200 { …analytics… }` — totals, claims, matches, rates, byCategory, byPlace, byStatus, overTime, heatmap, queues, moderation, reputation |
| GET | `/admin/reports` | `200 { reports, pagination }` |
| POST | `/admin/reports/:publicId/moderate` | `200 { report, action, featured? }` body `{ action: hide\|restore\|archive\|expire\|feature\|delete, reason? }` (hide/delete require reason) |
| GET | `/admin/claims` | `200 { claims, pagination }` |
| POST | `/admin/claims/:publicId/decision` | `200 { claim, otherClaimsRejected }` body `{ decision, reason?, adminOverride? }` |
| GET | `/admin/users` | `200 { users, pagination }` |
| POST | `/admin/users/:id/role` | `200 { user }` body `{ role }` |
| POST | `/admin/users/:id/status` | `200 { user }` body `{ status, reason }` |
| GET | `/admin/flags` | `200 { flags }` |
| POST | `/admin/flags/:id/resolve` | `200 { flag }` body `{ status, reason? }` |
| GET | `/admin/abuse` | `200 { reports }` |
| POST | `/admin/abuse/:id/resolve` | `200 { abuse }` body `{ status, resolution }` |
| GET | `/admin/disputes` | `200 { disputes }` |
| GET | `/admin/custody` | `200 { records }` |
| POST | `/admin/custody` | `201 { record }` body `{ reportPublicId, holderLabel, state, conditionNote? }` |
| PATCH | `/admin/custody/:id` | `200 { record }` body `{ state, conditionNote?, releasedAt? }` |
| GET | `/admin/audit` | `200 { events, pagination }` |
| GET | `/admin/settings` | `200 { settings }` |
| PUT | `/admin/settings` | `200 { setting, settings }` body `{ key, value }` — only the 5 whitelisted keys (`match_threshold`, `report_expiry_days`, `unclaimed_escalation_days`, `registration_open`, `announcement`) are accepted; unknown keys → `422` |

### Admin settings

| Key | Type | Default | Meaning |
|---|---|---|---|
| `match_threshold` | number (0–100) | 60 | Minimum similarity for a suggested match. |
| `report_expiry_days` | integer | 60 | Days before a report auto-expires. |
| `unclaimed_escalation_days` | integer | 45 | Days before an unclaimed item escalates. |
| `registration_open` | boolean | true | Global registration switch. |
| `announcement` | string | '' | Public banner text. |

---

## 9. Public

| Method | Path | Auth | Success |
|---|---|---|---|
| GET | `/public/stats` | public | `200 { lostCount, foundCount, recoveredCount, activeCount, matchCount, userCount, avgHoursToRecovery }` — `null` when no recoveries have happened yet. |
| GET | `/public/featured` | public | `200 { reports }` — up to 6 recent ACTIVE reports with images. |
| POST | `/abuse` | auth, writeLimiter | `201 { abuse }` body `{ targetType, targetId, reason, details? }` |

---

## Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_FAILED` | 422 | Zod parse failure; `details` lists field errors. |
| `UNAUTHENTICATED` | 401 | Missing/invalid session. |
| `UNAUTHORIZED` | 401/403 | Authenticated but not permitted (enforced server-side). |
| `NOT_FOUND` | 404 | Unknown resource. |
| `CONFLICT` | 409 | Duplicate/conflicting state (e.g. second open handover). |
| `BAD_REQUEST` | 400 | Malformed input (e.g. invalid QR tag id). |
| `RATE_LIMITED` | 429 | Rate limit exceeded. |
| `INTERNAL` | 500 | Unexpected. |

---

## Testing

```
npm run test -w server
```

The suite boots the real Express app against a real PostgreSQL database and covers auth,
reports, claims, handover, matching, messaging, notifications, realtime (SSE), QR, admin,
public and the full lifecycle integration tests.
