# TraceBack — Entity Relationship Diagram

Source of truth: [`server/migrations/001_init.sql`](../server/migrations/001_init.sql).
Every table, column and constraint below is taken directly from that file.

## Conventions

| Convention | Detail |
|---|---|
| Primary keys | `UUID DEFAULT gen_random_uuid()` |
| Timestamps | `TIMESTAMPTZ` — always absolute, never local time |
| Public identifiers | short `TEXT` ids (`rep_…`, `clm_…`, `hnd_…`, `tk_…`) used in URLs so raw UUIDs are never enumerable |
| Soft deletion | `users.deleted_at`, `item_reports.archived_at` — audit-relevant rows are archived, not dropped |
| Illegal states | every status column has a `CHECK` constraint, so bad states are unrepresentable at the storage layer |
| Money/points | `reputation` is `INTEGER` bounded `-100 … 1000` and only ever written from `reputation_events` |
| Secrets | passwords are bcrypt; secret-signal answers are `HMAC(salt, answer)` — the plaintext never reaches the database |

## Diagram

```mermaid
erDiagram
    users ||--o{ user_sessions : "owns"
    users ||--o{ auth_tokens : "owns"
    users ||--o{ item_reports : "authors"
    users ||--o{ saved_reports : "saves"
    users ||--o{ claims : "files"
    users ||--o{ conversations : "participates in"
    users ||--o{ reputation_events : "earns"
    users ||--o{ qr_tags : "owns"
    users ||--o{ notifications : "receives"
    users ||--o{ audit_logs : "acts in"
    users ||--o{ abuse_reports : "files"
    users ||--o{ moderation_actions : "performs"

    categories ||--o{ item_reports : "classifies"
    places ||--o{ item_reports : "locates"

    item_reports ||--o{ report_images : "shows"
    item_reports ||--o{ report_status_history : "traverses"
    item_reports ||--o{ secret_signals : "verified by"
    item_reports ||--o{ matches : "lost side of"
    item_reports ||--o{ matches : "found side of"
    item_reports ||--o{ claims : "is claimed by"
    item_reports ||--o{ conversations : "discusses"
    item_reports ||--o{ handovers : "returned via"
    item_reports ||--o{ custody_records : "held in custody"
    item_reports ||--o{ qr_tags : "tagged by"

    claims ||--o{ claim_evidence : "supported by"
    claims ||--o{ verification_challenges : "verified through"
    claims ||--o{ conversations : "creates"
    claims ||--o{ handovers : "completed via"

    verification_challenges ||--o{ verification_attempts : "records"
    secret_signals ||--o{ verification_attempts : "tested by"

    matches ||--o{ match_feedback : "rated by"
    matches ||--o{ claims : "triggers"

    handovers ||--o{ handover_events : "logs"

    conversations ||--o{ messages : "contains"

    item_reports {
        uuid id PK
        text public_id UK
        uuid owner_user_id FK
        report_type type "lost | found"
        text title "3-120 chars"
        text description "10-4000 chars"
        uuid category_id FK "nullable"
        text category_slug "denormalised for search"
        text color
        text brand
        text distinctive
        uuid place_id FK "nullable"
        text place_label
        double latitude  "never public when precision=none"
        double longitude
        text location_precision "exact | approx | none"
        timestamptz occurred_at
        text occurred_precision "minute | hour | day | range"
        text contact_preference "platform | email"
        report_status status
        boolean is_public
        timestamptz expired_at
        int view_count
        int claim_count
        text search_text "tsvector source"
        timestamptz created_at
        timestamptz updated_at
        timestamptz archived_at
        timestamptz recovered_at
    }

    users {
        uuid id PK
        text email UK
        text email_normalized UK "lower(email)"
        text password_hash "bcrypt cost 12"
        text display_name "2-60 chars"
        user_role role "visitor|user|moderator|admin"
        user_status status "pending|active|suspended|deleted"
        text bio "max 300"
        text avatar_url
        text institution
        int reputation "-100..1000"
        text reputation_grade
        int login_count
        int failed_logins
        timestamptz locked_until
        timestamptz email_verified_at
        timestamptz last_seen_at
        timestamptz created_at
        timestamptz deleted_at
    }

    secret_signals {
        uuid id PK
        uuid report_id FK
        int position "unique per report"
        text question "3-200 chars"
        signal_kind kind "TEXT|CHOICE|NUMBER|DATE|PHOTO_HINT"
        text answer_hash "HMAC — never reversible"
        text answer_salt
        text hint "max 120"
        boolean is_required
    }

    claims {
        uuid id PK
        text public_id UK
        uuid report_id FK
        uuid match_id FK "nullable"
        uuid claimant_id FK
        claim_status status
        text evidence_text "max 4000"
        int risk_score "0-100, explainable"
        jsonb risk_reasons "array of {factor,points,detail}"
        int verification_score "0-100"
        text decision_reason
        uuid decided_by FK
        timestamptz decided_at
        timestamptz withdrawn_at
        timestamptz created_at
    }

    matches {
        uuid id PK
        uuid lost_report_id FK
        uuid found_report_id FK
        numeric score "0-100, 2dp"
        jsonb explanation "per-signal breakdown"
        text engine_version
        match_status status
    }

    handovers {
        uuid id PK
        text public_id UK
        uuid claim_id FK
        uuid report_id FK
        text code_hash "HMAC of the 8-char code"
        text code_salt
        handover_status status
        int attempts_used
        int attempts_allowed "max 5"
        timestamptz expires_at "24h"
        text meeting_place
        timestamptz claimant_confirmed_at
        timestamptz holder_confirmed_at
        timestamptz completed_at
    }

    custody_records {
        uuid id PK
        uuid report_id FK
        uuid holder_id FK "nullable"
        text holder_label
        custody_state state "RECEIVED|TRANSFERRED|STORED|RELEASED"
        text condition_note
        timestamptz received_at
        timestamptz released_at
    }

    qr_tags {
        uuid id PK
        text public_id UK "the QR payload"
        uuid report_id FK "nullable"
        uuid owner_user_id FK
        text purpose "label|claim|handover"
        text status "ACTIVE|BOUND|USED|REVOKED|EXPIRED"
        int scan_count
        timestamptz last_scanned_at
        timestamptz expires_at
    }

    report_images {
        uuid id PK
        uuid report_id FK
        text storage_key UK
        text public_url
        text mime
        int bytes "max 8 MB"
        boolean is_primary "unique per report"
        text ahash "64-bit perceptual hash"
        text dhash "64-bit perceptual hash"
        text dominant_color
        boolean is_sensitive
    }
```

## Data-flow notes

### Ownership verification never stores an answer
```
claimant types answer
   → HMAC_SHA256(answer, salt)   (salt is per-signal, random)
   → compare with secret_signals.answer_hash
   → submitted answer is DISCARDED; verification_attempts stores only `passed boolean`
```
No endpoint in the contract returns `answer_hash` or `answer_salt`.

### Reputation is derived, never hand-edited
```
reputation_events(user_id, kind, points, source_type, source_id)
        UNIQUE(user_id, kind, coalesce(source_type,''), coalesce(source_id,''))   ← idempotent
users.reputation = SUM(points)  recomputed after each event
```
Points are awarded **only** for: verified return (+50), useful report (+15), approved
good-faith claim (+10), withdrawn claim (+5), failed verification (−30), claim rejected
after dispute (−40), upheld abuse report (−20). Never for merely creating a report.

### Two independent state machines

**Reports** — `report_status` (see `server/src/modules/reports/lifecycle.ts`):
```
DRAFT → ACTIVE → MATCH_FOUND → CLAIM_PENDING → UNDER_VERIFICATION
      → CLAIM_APPROVED → HANDOVER_PENDING → RECOVERED
      → CLAIM_REJECTED  → back to ACTIVE
      → EXPIRED / ARCHIVED / DISPUTED
```

**Claims** — `claim_status` (see `server/src/modules/claims/claimLifecycle.ts`):
```
DRAFT → SUBMITTED → UNDER_REVIEW → VERIFICATION_PENDING → APPROVED → CLOSED
SUBMITTED → REJECTED | ESCALATED | WITHDRAWN
any (except APPROVED/CLOSED) → WITHDRAWN, when requested by the claimant
```

Both transitions are validated in application code under a `SELECT … FOR UPDATE`
row lock and re-checked by a database `CHECK` constraint.

### Why `search_text` is denormalised
Full-text ranking needs one column that concatenates title, description, colour,
brand, distinctive features and place name. It is rewritten on every create/update
and **deliberately excludes** secret-signal questions and answers.
