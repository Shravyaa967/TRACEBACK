# TraceBack — Security & Privacy Notes

This document describes what the code **actually does**, file by file. Anything
not implemented is marked as such rather than implied.

---

## 1. Threat model

| Asset | Who we defend against | What happens if it leaks |
|---|---|---|
| Account credentials | An attacker with a DB dump or a phished user | Full account takeover, forged claims |
| Secret-signal answers | The database itself, and any moderator | A fraudster could approve their own claim |
| Contact details (email, phone) | Strangers browsing reports | Spam, phishing, physical safety risk |
| Handover codes | A bystander over the shoulder | Someone else collects the item |
| Precise location + identity | Public scrapers | Stalking; targeting of people who lost things |
| Session cookies | XSS in any dependency | Session hijacking |

Explicitly **out of scope**: a fully compromised server (we assume the host is
trusted), and physical coercion of an owner to reveal an answer.

---

## 2. Authentication

**Implemented in** `server/src/modules/auth/`, `server/src/http/auth.ts`,
`server/src/modules/auth/sessions.ts`.

| Control | Detail |
|---|---|
| Password storage | `bcryptjs`, cost **12** (`BCRYPT_ROUNDS`), never reversible |
| Login enumeration | A wrong password and an unknown account return the *same* 401 message and the *same* work factor (a dummy bcrypt verify runs for missing accounts) |
| Account lockout | 8 consecutive failures → `locked_until = now() + 15 min`, surfaced as 429 `ACCOUNT_LOCKED` |
| Access token | JWT (HS256), 15 min, in **httpOnly, SameSite=Lax** cookie `tb_session` |
| Refresh token | Opaque 32-byte random token, 30 d, httpOnly cookie `tb_refresh`; only its SHA-256 is stored (`user_sessions.refresh_hash`) |
| Rotation | Every `/auth/refresh` replaces the stored hash and issues a new cookie |
| Reuse detection | Refreshing with an already-rotated hash fails → the session is unusable |
| Revocation | `POST /auth/logout`, `/auth/logout-all`, password change and admin suspension all set `user_sessions.revoked_at`, which `attachUser` checks on **every** request |
| Email verification | Single-use token, SHA-256 at rest, 24 h TTL, `used_at` guard prevents replay |
| Password reset | Single-use token, SHA-256 at rest, 30 min TTL; **always** returns 200 regardless of whether the address exists |
| Password change | Requires the current password; revokes every other session |

**JWT claims:** `sub` (user id), `role`, `sid` (session id), `iat`, `exp`.
Secrets come from `JWT_SECRET` / `JWT_REFRESH_SECRET`, which must be ≥ 32 chars
(env validation refuses to boot otherwise) and are checked for known-weak
placeholder values in production.

---

## 3. CSRF

**Implemented in** `server/src/http/guards.ts` → `requireClientHeader`.

Every unsafe method (`POST`, `PATCH`, `PUT`, `DELETE`) must carry
`X-Requested-With: traceback`. A cross-origin HTML form cannot set a custom
header, and `cors` does not allow that header from foreign origins, so a
classic CSRF request dies with `403 FORBIDDEN` before touching a route.

This sits *on top of* `SameSite=Lax` cookies and the CORS origin allow-list —
three independent layers, any one of which is sufficient alone.

---

## 4. Session and browser hardening

Set in `server/src/app.ts` via `helmet`:

| Header | Value |
|---|---|
| `Content-Security-Policy` | `default-src 'self'`; `script-src 'self'`; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob:`; `object-src 'none'`; `frame-ancestors 'none'`; `base-uri 'self'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `X-Frame-Options` / `frame-ancestors` | clickjacking blocked |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| CORS | explicit allow-list of `CLIENT_URL` + `API_BASE_URL`, `credentials: true` |
| Cookies | `httpOnly`, `sameSite: 'lax'`, `secure` **in production only** (local HTTP would otherwise break) |
| `x-powered-by` | removed |

`'unsafe-inline'` remains in `style-src` only because Tailwind emits an inline
critical-CSS block; no inline `<script>` is allowed anywhere.

---

## 5. Input validation & SQL injection

- **Every** request body and query string is parsed with a Zod schema through
  `parse()` (`server/src/http/http.ts`), which returns `422` with
  field-level `{path, message}` details. Handlers never read `req.body.x`
  directly.
- All SQL is parameterised through `db/pool.ts` (`query` / `queryOne` /
  `withTransaction`). There is no string concatenation of user input anywhere;
  identifiers are only ever interpolated from internal constant lists.
- `parse()` failures and body-parser failures produce controlled 4xx responses;
  malformed JSON → `400 MALFORMED_JSON`, oversized body → `413
  PAYLOAD_TOO_LARGE`. Neither can surface a stack trace (asserted in
  `app.integration.test.ts`).

---

## 6. Rate limiting

`server/src/http/guards.ts`, built on `express-rate-limit`:

| Limiter | Default | Applied to |
|---|---|---|
| `generalLimiter` | 300 / min | every request |
| `authLimiter` | 20 / min | register, login, refresh, reset, verify |
| `writeLimiter` | 60 / min | all mutating feature routes |

Keys are `hashIp(ipKeyGenerator(req.ip))`. `ipKeyGenerator` buckets IPv6 by
subnet so an attacker cannot rotate through their own `/64` to bypass the
limit, and the hash means **raw IP addresses never enter the limiter store**.

`TRUST_PROXY=true` must be set behind Render/nginx, otherwise every user shares
the proxy's IP for limiting purposes.

---

## 7. Ownership verification — secret signals

**Implemented in** `server/src/modules/reports/` (create/list/delete) and
`server/src/modules/claims/verification.ts` (challenge).

```
owner sets answer
  → normalise (lower-case, trim, collapse punctuation/whitespace)
  → HMAC-SHA256(pepper, answer)  with a fresh 16-byte random salt per signal
  → store {answer_hash, answer_salt}; discard the plaintext

claimant submits answer
  → same normalisation + HMAC with the stored salt
  → constant-time compare
  → record verification_attempts {signal_id, passed}  ← the answer is NOT stored
  → discard
```

**Hard guarantees:**
- No endpoint in `docs/CONTRACT.md` returns `answer_hash` or `answer_salt`.
- `GET /claims/:id/challenge` returns only `{id, questions:[{id, question,
  hint, kind}], attemptsLeft, status, expiresAt}`.
- Attempts are counted in the same transaction as the check, so concurrent
  requests cannot gain extra guesses.
- `attempts_allowed = 3`; reaching it sets the challenge to `LOCKED`.
- A claim is **never** auto-approved from a match score or a risk score. An
  APPROVED decision requires either a `PASSED` challenge or an explicit
  `adminOverride` with a non-empty reason.

**Trade-off, stated honestly:** a lost answer cannot be recovered. The owner
must delete and re-create the signal. The UI says this before they save one.

---

## 8. Claim risk score (fraud indicators)

`computeClaimRisk()` in `server/src/modules/claims/claims.service.ts` produces
`risk_score` (0–100) plus `risk_reasons: [{factor, points, detail}]`.

Indicators include: account younger than 3 days, ≥3 previously rejected claims,
a claim filed within 2 minutes of publication, empty evidence text, negative
reputation. The score **only orders the review queue**. It is shown to the
report holder with that caption, and it can never reject a claim by itself.

---

## 9. Privacy by default

| Surface | Behaviour |
|---|---|
| Report coordinates | Non-owners receive coordinates rounded to 3 decimals (~100 m) when `locationPrecision = 'approx'`, and `null` when `'none'`. Owners and admins get exact values. |
| Report owner identity | Non-owners receive a derived pseudonym (`u_` + first 8 hex of SHA-256 of the user id), never the raw UUID or the email. |
| Owner contact | `users.email` is never included in any report, match, claim or message payload. |
| Messages | Before the linked claim is `APPROVED`, bodies matching a phone number / email / URL pattern are stored with `requires_review = true` and the UI explains why it is held. |
| Notifications | Never contain a secret-signal question, an answer, a contact detail or a full message body. |
| Public stats | Aggregates only — no per-user breakdown. |
| Audit log | `ip_hash` only (HMAC with a server pepper). `audit_logs` never stores raw IPs. |
| Logger | `lib/logger.ts` redacts any key matching `password`, `token`, `secret`, `answer_*`, `code_*`, `authorization`, `cookie`, `jwt`… |
| QR tags | `/api/v1/qr/:publicId` (public) returns the tag purpose, status, a neutral message and the report's type/title — never the owner's identity or location. Revoked/expired → 404. |

---

## 10. Authorisation

Authorization is enforced **on the server, on every route**, never by hiding a
button:

- `requireAuth` — any signed-in user.
- `requireRole('admin')` / `requireAdmin` — moderation and settings routes.
- `assertOwner(...)` and inline `owner_user_id === req.user.id || role === 'admin'`
  checks for report, claim and handover operations.
- Conversation participants are re-derived from the database on each read/write;
  a non-participant gets `403`, not an empty list.
- `assertTransition()` additionally restricts which statuses a plain `user` may
  set (only `ACTIVE`, `ARCHIVED`, `EXPIRED`).

---

## 11. File uploads

`server/src/modules/reports/images.ts`

| Control | Detail |
|---|---|
| Size | 5 MB (`MAX_UPLOAD_BYTES`), enforced by multer **and** re-checked after decoding |
| MIME allow-list | `image/jpeg`, `image/png`, `image/webp`, `image/avif` — checked from the parsed header, not the filename |
| Real validation | `sharp` must successfully decode the buffer; a renamed `.exe` or a truncated file is rejected |
| Re-encoding | Every upload is re-encoded to WebP at ≤1600 px, so **metadata/EXIF is stripped** (location in photos cannot leak) |
| Filenames | Server-generated `<publicId>_<uuid>.webp`; the client never controls the path |
| Path traversal | `uploadsRouter` serves only `path.basename(filename)` and rejects anything containing `/`, `\` or `..` |
| Count | Max 6 images per report |

---

## 12. Error handling & information disclosure

- The response envelope is always `{ok:false, error:{code, message, details?}}`.
- In **production** the message for an unhandled exception is generic; the real
  message goes to the log only.
- Stack traces are never serialised (test-asserted).
- 401/403/404/409/422/429 all use stable machine-readable `code` values so the
  client can branch on them without parsing prose.

---

## 13. Audit trail

`server/src/lib/audit.ts` → `writeAudit()` writes to `audit_logs`
(**append-only**; there is no update or delete path in the codebase).

Audited actions include: authentication events, report create/update/publish/
status/delete/moderate, signal changes, match generation and feedback, claim
create/submit/decide/dispute/withdraw, verification attempts, handover lifecycle,
admin role/status/settings changes, flag and abuse resolution, custody records.

Audit metadata passes through a scrubber that replaces any key matching
`password|token|secret|answer|hash|salt|authorization|cookie` with `[redacted]`.
A failed audit write never breaks the business operation — it is logged loudly
instead, because availability matters and the audit log is supporting evidence,
not the source of truth.

---

## 14. Dependencies & supply chain

- `npm audit` reports **0 vulnerabilities** at the pinned versions in
  `package-lock.json`.
- Versions are pinned with care ranges; `package-lock.json` is committed.
- No dependency is loaded from a CDN at runtime. Fonts come from Google Fonts
  (a deliberate, disclosed exception in `index.html` — remove the `<link>` and
  the app falls back to system fonts if you need full offline isolation).
- No third-party analytics, trackers or beacons.

---

## 15. Known limitations (honest list)

1. **No 2FA / TOTP.** Password + email verification only.
2. **No password-breach corpus check** (e.g. Have I Been Pwned k-anonymity).
   Length/complexity rules are enforced instead.
3. **`'unsafe-inline'` remains in `style-src`.** Removing it requires moving
   Tailwind's critical CSS out of a `<style>` block.
4. **Local storage driver is single-node.** On ephemeral hosts use
   `STORAGE_DRIVER=cloudinary`.
5. **Rate-limit store is in-process.** Multi-instance deployments need a shared
   store (Redis) — not implemented.
6. **No full-text stemming across languages.** `to_tsvector('simple', …)` plus
   an ILIKE fallback; non-Latin scripts rely on substring matching.
7. **The matching engine is not a learned model.** This is a deliberate,
   documented trade (ADR-002) — not a claim of "AI" in the marketing sense.
8. **Email delivery defaults to `log`.** Nothing is actually sent unless
   `EMAIL_DRIVER=smtp` is configured with real credentials.
