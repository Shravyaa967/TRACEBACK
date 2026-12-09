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
