# Contract change log

Append-only record of every deviation from `docs/CONTRACT.md`.
The contract itself stays frozen; resolved ambiguities land here.

---

## 2026-11-30 — CHG-001 · `occurredPrecision` enum corrected

**Raised by:** Agent E (frontend) · **Resolved by:** lead · **Applies to:** Agent A

The contract and the UI brief said `exact | approx | day`. That cannot be
persisted — `001_init.sql` line 131 CHECKs:

```sql
occurred_precision TEXT NOT NULL DEFAULT 'day'
  CHECK (occurred_precision IN ('minute','hour','day','range'))
```

**Resolution:** the DB enum wins. Zod accepts `minute | hour | day | range`,
labelled "To the minute / To the hour / To the day / A range of days".

---

## 2026-11-30 — CHG-002 · `GET /reports` gains `saved` and multi-status `status`

**Raised by:** Agent E (frontend) · **Resolved by:** lead · **Applies to:** Agent A

Two real gaps:

1. No endpoint listed a user's saved reports, so `/saved` had nothing to call.
2. `status` accepted a single value, so the "Active" tab could only show literal
   `ACTIVE` and hid live reports in `MATCH_FOUND`, `CLAIM_PENDING`,
   `UNDER_VERIFICATION`, `CLAIM_APPROVED`, `HANDOVER_PENDING` and `DISPUTED`.

**Resolution:**
- `saved=true` — restricts to rows in `saved_reports` for the signed-in caller.
  A visitor gets an empty page (`total = 0`), not a 401.
- `status` accepts a **comma-separated list**, each member validated against
  `report_status`; an unknown member is a 422.

---

## 2026-11-30 — CHG-003 · `POST /claims/:id/decision` accepts `VERIFICATION_PENDING`

**Raised by:** Agent E (frontend) · **Resolved by:** lead · **Applies to:** Agent B

The contract froze four decisions but the claim lifecycle defines
`VERIFICATION_PENDING`, and a holder legitimately needs a "ask for more proof"
action that lands there.

**Resolution:** the enum is now
`APPROVED | REJECTED | ESCALATED | UNDER_REVIEW | VERIFICATION_PENDING`.
`UNDER_REVIEW` and `VERIFICATION_PENDING` both mean the holder wants more
proof; they differ only in the state the claim rests in. Both are legal moves
from `SUBMITTED` / `UNDER_REVIEW` per `claimLifecycle.ts`.

---

## 2026-11-30 — CHG-004 · Unspecified request bodies frozen

**Raised by:** Agent E (frontend) · **Resolved by:** lead · **Applies to:** Agents A and B

`docs/CONTRACT.md` specified responses for several routes but not their request
bodies, leaving each side to guess. Frozen as:

```jsonc
// POST /reports/:publicId/signals
{ "signals": [ { "question": "3..200", "kind": "TEXT|CHOICE|NUMBER|DATE|PHOTO_HINT",
                 "answer": "1..200", "hint?: <=120", "isRequired?: bool = true" } ] }   // 1..6

// POST /claims
{ "reportPublicId", "matchId?", "evidenceText?",
  "evidence?": [ { "kind": "TEXT|IMAGE|RECEIPT|SERIAL", "body?: <=2000", "imageId?" } ] }

// POST /claims/:publicId/evidence
{ "kind": "TEXT|IMAGE|RECEIPT|SERIAL", "body?: <=2000", "imageId?" }

// POST /claims/:publicId/dispute
{ "reason?: <=1000" }

// POST /claims/:publicId/decision
{ "decision": "APPROVED|REJECTED|ESCALATED|UNDER_REVIEW|VERIFICATION_PENDING",
  "reason?: <=1000", "adminOverride?: bool" }

// POST /claims/:publicId/challenge/answer
{ "answers": [ { "signalId": "uuid", "answer": "string" } ] }

// POST /handovers                -> { "claimPublicId" }
// POST /handovers/:id/confirm    -> { "code": "8 chars", "meetingPlace?" }
// POST /matches/:id/feedback     -> { "verdict": "DISMISSED|CONFIRMED|MISMATCH", "note?: <=500" }
```

---

## 2026-11-30 — CHG-005 · `POST /reports/:publicId/publish` returns `duplicates`

**Raised by:** Agent E (frontend) · **Resolved by:** lead · **Applies to:** Agent A

The contract listed only `{ report }`. The duplicate detector needs somewhere to
surface its findings.

**Resolution:**
```jsonc
{ "report": { … }, "duplicates": [ { "publicId", "title", "score": 0..1, "reason" } ] }
```
`duplicates` is **always present** (possibly `[]`). It is a moderator-review
signal only — it never deletes, hides or accuses.

---

## 2026-11-30 — CHG-006 · Handover code exposure rules

**Raised by:** Agent E (frontend) · **Resolved by:** lead · **Applies to:** Agent B

The contract said the code is "returned exactly once in the creation response"
but did not name the field.

**Resolution:** the field is `handover.code`.
- Present in `POST /handovers` (claimant) — the only place it is shown to the
  claimant.
- Present in `GET /handovers/:publicId` **only** for the holder, while unexpired
  and unspent.
- **Absent** from `GET /claims/:publicId`, from every list endpoint, and from
  every notification. `HandoverView.code` is therefore optional in
  `client/src/lib/types.ts`.

---

## 2026-11-30 — CHG-007 · `GET /reports/:id/signals` response shape

**Raised by:** Agent E (frontend) · **Resolved by:** lead · **Applies to:** Agent A

```jsonc
{ "signals": [ { "id", "position", "question", "kind", "hint", "isRequired", "createdAt" } ] }
```
Owner or admin only. `answer_hash` and `answer_salt` are never in the response —
there is nothing to leak even if authorization were bypassed.

---

## 2026-11-30 — CHG-008 · `uploadsRouter` mount point

**Raised by:** Agent A · **Resolved by:** lead

`server/src/app.ts` will mount `uploadsRouter` (exported from
`server/src/modules/reports/uploads.ts`) at `/` so that `report_images.public_url`
values of the form `${API_BASE_URL}/uploads/<file>` resolve. This is a
lead-owned edit; Agent A must not modify `app.ts`.

---

## 2026-12-03 — CHG-009 · `report.owner.publicId` removed

**Raised by:** end-to-end smoke test · **Resolved by:** lead

`REPORT_SELECT` joined `u.public_id AS owner_public_id`, but the `users` table
has no `public_id` column (`migrations/001_init.sql` is the schema of record and
only `item_reports`, `claims`, `handovers` and `qr_tags` carry one). Every
`GET /reports`, `GET /reports/:id` and `POST /reports` therefore failed with
`500 column u.public_id does not exist`. The column was never populated, never
read by the client, and no endpoint resolves a user by public id.

```jsonc
// before
owner: { id?, publicId, displayName, reputation, reputationGrade }
// after
owner: { id?, displayName, reputation, reputationGrade }
```

`id` (the raw UUID) remains owner/staff-only, exactly as before. Privacy-wise
this is a small improvement: an anonymous viewer sees only a display name.
`client/src/lib/types.ts` `ReportOwner` drops the field to match.

---

## 2026-12-09 — CHG-010 · `semantic` signal + real `EmbeddingProvider`

**Raised by:** documentation audit · **Resolved by:** lead · **Applies to:** Agent B

`README.md` claimed the `EmbeddingProvider` interface "is implemented and
tested", but no such symbol existed anywhere in `server/src`. The claim was
false and had to become true rather than be softened.

**Resolution:**

1. New file `server/src/modules/matching/embeddings.ts` exports
   ```ts
   interface EmbeddingProvider {
     readonly name: string;
     readonly dimension: number;
     embed(text: string): Promise<number[]>;
     embedBatch(texts: string[]): Promise<number[][]>;
   }
   ```
   plus `cosineSimilarity`, `createEmbeddingProvider(name?)`, and the shipped
   `FeatureHashEmbeddingProvider` — a deterministic feature-hashing embedder
   (stemmed word tokens + character n-grams 3–5, signed buckets, L2
   normalised). No model weights, no API key, no randomness.

2. `ReportSignals` gains `embedding?: number[] | null`. The engine never
   calls a provider: `scorePair` stays synchronous and deterministic, and
   scores the pre-computed vector it is handed.

3. `SIGNAL_ORDER` and `DEFAULT_WEIGHTS` gain a ninth signal, `semantic`:
   ```md
   | signal     | weight | how computed |
   |------------|-------:|-------------|
   | `semantic` | 0.12   | cosine over the supplied embeddings, clamped at 0; dropped when either side lacks one |
   ```
   Raw contract weights therefore total 1.22 and are normalised exactly as
   before, so `DEFAULT_WEIGHTS` still sums to 1.0. `image` remains last
   because it absorbs the floating-point residual.

4. **Availability rules match the engine's existing convention:** both sides
   missing → dropped; one side missing → `available`, `raw = 0`; widths
   disagree → dropped (incomparable is not the same as dissimilar).

5. `ENGINE_VERSION` bumps to `traceback-matcher/1.1.0`. Existing
   `matches.engine_version` rows are untouched and still render.

6. `EMBEDDING_PROVIDER` added to env (default `feature-hash`). An unknown
   value falls back to the default instead of failing startup.

No stored score changes unless an embedding is supplied; a report with no
embedding behaves exactly as it did under 1.0.0.

---

## 2026-12-10 — CHG-011 · Realtime over Server-Sent Events

**Raised by:** completeness review (README limitation #4) · **Resolved by:** lead · **Applies to:** Agent B and C

The README stated that "chat and notifications update on refresh — there is
no WebSocket/push channel yet." Rather than leave a known gap, the gap was
closed honestly with the lightest transport that fits.

**Resolution:**

1. New section **§2.14** documents `GET /events/stream` (SSE) and its frame
   format, event kinds and limits. Router: `src/realtime/router.ts`.

2. New files `src/realtime/hub.ts` (in-process pub/sub keyed by user id) and
   `src/realtime/stream.ts` (the endpoint). `publish()` never throws into a
   caller; a broken stream degrades to the previous refetch-on-focus
   behaviour, so nothing becomes load-bearing.

3. Two existing call sites gain a publish:
   - `notify()` → `notification` event **after** the row is durable, carrying
     `{id, kind, title, link}` only — never the body.
   - `sendMessage()` → `message` event carrying `{conversationId}` only —
     never the message body, mirroring the notification rule.

4. Rules: auth via the existing cookie session (no token in a URL); 8 streams
   per user, the 9th → `429` **checked before headers flush**; `retry: 3000`,
   `event: ready`, `: ping` heartbeat every 25 s.

5. Client: `client/src/lib/realtime.ts` exposes `useRealtime(handlers)`.
   `AppLayout` refetches the unread badge on `notification`; `MessagesPage`
   refetches the inbox and only the open thread on `message`. The focus
   listener remains as the fallback — with no stream, behaviour is unchanged.

**Scope limit (stated in README §Limitations):** the hub is single-node
process memory. Multi-instance fan-out (shared pub/sub behind the same
`publish()` signature) is future work, not a claim.

---

## 2026-12-10 — CHG-011 · Realtime endpoint `GET /events/stream`

**Raised by:** limitation #4 ("updates on refresh") · **Resolved by:** lead · **Applies to:** Agent C

Chat and notifications previously reached the user only on window focus or a
manual refresh. This adds a live channel without changing any existing route.

**Resolution:**

1. New section **CONTRACT §2.14**:
   ```
   GET /events/stream   auth → text/event-stream (never terminates)
   ```
   Standard SSE framing (`id:`/`event:`/`data:`, blank-line terminated) with
   `retry: 3000`, an immediate `event: ready`, and a `: ping` comment every
   25 s. Event kinds: `ready`, `notification`, `message`, `presence`.

2. **Payloads carry identifiers and already-safe display fields only** — never
   a message body or notification body. The client refetches content it
   already has access to; the stream is a wake-up signal, not a data plane.

3. Rules: 8 concurrent streams per user (9th → `429 TOO_MANY_STREAMS`,
   checked **before** headers flush). The hub (`src/realtime/hub.ts`) is
   in-process; a multi-instance deployment only reaches the instance that
   handled the write. `publish()` never throws into a caller mid-request —
   a broken stream degrades to the previous refetch-on-focus behaviour.

4. Publish points: `notify()` (after the row is durable) and `sendMessage`
   (both parties). No feature module talks to the hub directly except
   through these two call sites.

5. Client: `client/src/lib/realtime.ts` exposes `useRealtime(handlers)`;
   `EventSource` with `withCredentials`, closed on unmount. If the stream
   cannot open, behaviour is exactly what it was before this change.

No existing endpoint, payload or auth rule changed; `docs/API.md` and the
README limitations section are updated to match.

---

## 2026-12-12 — CHG-012 · Guest reporting (file a report without an account)

**Raised by:** product feedback ("report without login") · **Resolved by:** lead · **Applies to:** Agent A and the client

A finder standing over a found item will not stop to register. The report had
to be fileable in ~30 seconds with no account, without weakening any
ownership, claim, matching or audit guarantee.

**Resolution:**

1. New section **CONTRACT §2.15** documents three endpoints in
   `src/modules/reports/guest.router.ts`:
   ```
   POST /reports/guest          writeLimiter → { report, recoveryCode }   (201)
   POST /reports/guest/recover  authLimiter  → { report }    (code → status, no login)
   POST /guest/session          authLimiter  → { token, report }  (201, code → Bearer)
   ```

2. **Shadow user, not a parallel ownership model** (migration
   `002_guest_reporting.sql`): the report is owned by a hidden `users` row with
   `is_guest = true`, a random unusable bcrypt password and an email at the
   reserved `.invalid` TLD (non-routable by definition), displayed publicly as
   "Anonymous finder". Every existing ownership, claim, matching and audit path
   therefore works unchanged; the view adds `report.isGuest` so the UI can flag
   the reporter as unverified.

3. **Recovery code is the credential**: `trc_` + 72-bit base64url, shown once.
   Only `HMAC(code)` is stored (`guest_reporters.recovery_code_hash`); the raw
   code never touches the database or logs. Wrong code → `401`.

4. **Contact email is opt-in and never serialised** (`guest_reporters.contact_email`).
   It exists for exactly two best-effort emails: a copy of the recovery code at
   filing time, and a claim notification (`guestNotify.ts`) — a guest has no
   dashboard, so without the email a claim against their report would dead-end.
   Delivery failure is logged and never fails the calling flow.

5. **Bearer token, not a cookie** (`signGuestToken`, 7-day TTL, claims `gr` +
   `grp`): returned in the response body, kept in `sessionStorage`, sent as
   `Authorization: Bearer`. It can never collide with — or be overridden by —
   the signed-in account's session cookie.

6. **`guestGuard`** (`src/http/guards.ts`): a default-deny allowlist applied
   after `attachUser` and before every router. It denies account-level routes
   (creating more reports, profile, admin, QR, …) with `403` even though the
   token resolves to a real user id; ownership checks inside each service remain
   the second, independent layer.

7. Client: `/quick-report` (public CTA target) and `/track` (code entry → the
   guest's report, claims, approve/reject with reason). Signed-in users hitting
   `/quick-report` are redirected to the full wizard. The public report card and
   detail page show an "Unverified reporter" badge when `isGuest` is true.

8. Tests: `src/modules/reports/guest.test.ts` covers filing, HMAC-at-rest,
   validation, public flagging, wrong/right code recovery, the token's scope
   boundaries (own report yes; create/admin/foreign-report no) and the claim →
   guest-email path including the no-address no-op.

No existing endpoint or payload changed; `report` gains the additive
`isGuest: boolean` field only.
