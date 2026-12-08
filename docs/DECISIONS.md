# TraceBack — Architecture Decision Records

Short, honest records of *why* the code looks the way it does. Each entry states
the context, the decision, and what it costs us.

---

## ADR-001 — One repository, two workspaces, no microservice

**Status:** Accepted · 2026-11-30

**Context.** The brief asked for a React/Vite client, a Node/Express REST API and
a separate FastAPI matching service with `pgvector`. The machine has no Docker,
no Python ML runtime, and no API keys for a hosted embedding model.

**Decision.** Ship a single npm-workspaces monorepo:

```
project/
  server/   Node 24 · Express 5 · TypeScript (NodeNext) · pg
  client/   React 19 · Vite 7 · Tailwind 3.4 · react-router 7
```

The matching engine lives in `server/src/modules/matching/` behind an
`EmbeddingProvider`-shaped interface so a real embedding backend can be dropped
in later without touching call sites.

**Consequences.**
- ✅ One `npm install`, one `npm run dev`, one typecheck gate, no network hop
  between API and matcher, no second deployment.
- ✅ The matcher can be unit-tested with plain `vitest` and no model download.
- ❌ We do not ship CLIP/sentence-transformers inference. This is stated
  plainly in the README and in `docs/research/` — it is **not** described as AI.

---

## ADR-002 — Explainable weighted scoring instead of a black-box model

**Status:** Accepted · 2026-11-30

**Context.** Lost-and-found matching is a small-data problem: a campus has
hundreds of reports, not millions. A deep model would be unverifiable, would
need training data we do not have, and could not explain itself to a claimant
who disputes a suggestion.

**Decision.** A deterministic scorer over eight signals with fixed, published
weights:

| signal | weight |
|---|---:|
| text (BM25 over the pair) | 0.26 |
| category | 0.18 |
| location (Haversine bands) | 0.15 |
| keywords (token-set F1) | 0.12 |
| colour (synonym groups) | 0.10 |
| time (Gaussian decay, σ = 7 d) | 0.10 |
| image (aHash + dHash distance) | 0.10 |
| brand (normalised / fuzzy) | 0.09 |

Weights are renormalised when a signal is absent on both sides, so a report
with no photo is never penalised. `scorePair()` is a pure function: same input,
same output, always.

**Consequences.**
- ✅ The API can return `explanation[]` with `{signal, weight, raw, contribution,
  note}` and the contributions provably sum to the score.
- ✅ `engine.test.ts` can assert determinism, monotonic decay and bounds without
  mocking anything.
- ❌ Recall is lower than a learned model would be on a large corpus. Mitigated
  by a configurable `MATCH_THRESHOLD` and by never auto-approving anything.

---

## ADR-003 — HttpOnly cookie sessions, not a bearer token in localStorage

**Status:** Accepted · 2026-11-30

**Context.** A lost-and-found account controls claims, handovers and messages.
An XSS bug must not be able to exfiltrate a long-lived credential.

**Decision.**
- Short-lived JWT access token in an **httpOnly, SameSite=Lax** cookie
  (`tb_session`, 15 min).
- Opaque, rotating refresh token in a second httpOnly cookie (`tb_refresh`,
  30 d). Rotation is server-side: the row's `refresh_hash` is replaced and a
  reuse of the old value revokes the family.
- Unsafe methods additionally require a custom header `X-Requested-With:
  traceback`. A cross-site form post cannot set a custom header, so classic
  CSRF is structurally blocked even before SameSite is considered.

**Consequences.**
- ✅ No credential is readable from JavaScript.
- ✅ `logout-all` and password changes revoke `user_sessions` rows, so the server
  can invalidate every device immediately.
- ❌ The API cannot be called from a bare `fetch` without the header —
  documented in `API.md`, and the client's `lib/api.ts` always sets it.

---

## ADR-004 — Secret signals are HMACs, never encrypted

**Status:** Accepted · 2026-11-30

**Context.** Ownership verification needs to compare an answer the claimant
gives against something the owner set — without the server ever being able to
read the answer back.

**Decision.** `answer_hash = HMAC_SHA256(server_pepper, normalize(answer))`,
stored with a per-signal random `salt`. The submitted answer is compared
in-process and then **discarded**; `verification_attempts` records only
`passed boolean`. No endpoint in the contract returns `answer_hash` or
`answer_salt`.

**Consequences.**
- ✅ A database dump cannot reveal what the answers are.
- ✅ Answers are normalised (case, whitespace, punctuation) so "WH-1000XM4"
  and "wh 1000xm4" both match — real users do not type exactly.
- ❌ A lost answer cannot be recovered; the owner must delete and re-create the
  signal. This is the correct trade — the UI says so explicitly.

---

## ADR-005 — Local file storage with an `sharp` pipeline instead of Cloudinary

**Status:** Accepted (Cloudinary retained as a config option) · 2026-11-30

**Context.** The brief listed Cloudinary. No account, no credentials, and no
network guarantee during development.

**Decision.** `STORAGE_DRIVER=local|cloudinary`. The local driver re-encodes
every upload with `sharp` to WebP (max 1600 px) and computes a 64-bit **aHash**
and **dHash** plus a dominant colour at upload time. `CLOUDINARY_*` variables
exist in `.env.example` for anyone who wants to switch.

**Consequences.**
- ✅ Perceptual hashes are available to the image-similarity signal with zero
  external services and no API key.
- ✅ Uploads are validated by actually decoding them — a renamed `.exe` is
  rejected by `sharp`, not by its file extension.
- ❌ Files live on the app's disk, which does not survive a fresh deploy on
  ephemeral hosts. Documented in the deployment notes; use `cloudinary` there.

---

## ADR-006 — Express 5 + Zod + `pg`, not an ORM

**Status:** Accepted · 2026-11-30

**Context.** 27 tables with heavy JSONB, partial unique indexes and `FOR UPDATE`
locking. An ORM would either hide or fight all three.

**Decision.** Parameterised SQL through a single `db/pool.ts` that exports
`query` / `queryOne` / `withTransaction`. Every request body is parsed with a
Zod schema through `parse()`, which throws a 422 with field-level details.

**Consequences.**
- ✅ One choke point for logging, redaction and transactions.
- ✅ Partial unique indexes (one primary image per report, one active handover
  per claim, idempotent reputation events) are enforced where they belong.
- ❌ More SQL to write and review. Mitigated by `docs/ER_DIAGRAM.md` and by
  keeping every statement parameterised.

---

## ADR-007 — Status transitions are data, enforced in three places

**Status:** Accepted · 2026-11-30

**Context.** Reports and claims each move through a lifecycle. Scattering
`if (status === …)` through routers produces both dead ends and silent bugs.

**Decision.** One transition table per domain
(`REPORT_TRANSITIONS`, `CLAIM_TRANSITIONS`), one `assertTransition()` that also
checks *who* may make the move, applied inside a transaction after
`SELECT … FOR UPDATE`, with a database `CHECK` on the enum as the final backstop.

**Consequences.**
- ✅ Illegal states are rejected by policy, by row lock, and by the schema.
- ✅ The UI can ask the server for `allowedNext` and render only buttons that
  will actually succeed.
- ❌ Adding a state means editing three places. That is intentional friction.

---

## ADR-008 — Analytics must be computed, never stored as headline numbers

**Status:** Accepted · 2026-11-30

**Context.** Portfolio projects frequently ship dashboards full of invented
figures. That is the fastest way to fail an honest review.

**Decision.** Every number in `/admin/analytics`, `/public/stats` and the
landing page is produced by a SQL aggregate at request time. Empty database →
zeros and empty arrays, guarded against division by zero and `NaN`.

**Consequences.**
- ✅ A reviewer can truncate the database and watch every figure fall to zero.
- ❌ Analytics queries are O(table). Acceptable at this scale; indexes on
  `(type, status)`, `(created_at)` and `(occurred_at)` are in place.

---

## ADR-009 — Tests run against a real database, not a mock

**Status:** Accepted · 2026-11-30

**Context.** The interesting failures in this system are in SQL constraints,
transaction boundaries and cookie handling. Mocking `pg` would test nothing.

**Decision.** `vitest` + `supertest` against the real Express app and a
dedicated `traceback_test` database, with migrations applied in `beforeAll`
via `src/test/harness.ts`. Rate limits and bcrypt cost are lowered through
`vitest.config.ts` env so the suite is fast but still exercises the real code
paths.

**Consequences.**
- ✅ A green suite means the endpoints genuinely work.
- ❌ The suite needs a running PostgreSQL. Documented in the README, and
  `waitForDatabase()` exists for CI.
