/**
 * Guest reporting (CHG-012): file a report without an account.
 *
 * A guest report is owned by a hidden "shadow" user row so every existing
 * ownership, claim, matching and audit path keeps working unchanged. The
 * shadow user:
 *   - can never log in (random unusable password, email at the reserved
 *     `.invalid` TLD which is non-routable by definition),
 *   - is marked `is_guest` so the UI can flag the report as unverified,
 *   - is displayed publicly as "Anonymous finder" — no identity is exposed.
 *
 * `guest_reporters` links the report to an optional contact email (never
 * exposed through any API) and stores only the HMAC of the one-time recovery
 * code the reporter must keep to manage the report later.
 */

ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS guest_reporters (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id          UUID NOT NULL UNIQUE REFERENCES item_reports (id) ON DELETE CASCADE,
  user_id            UUID NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  -- Optional; used only to email claim notifications. Never serialised.
  contact_email      TEXT,
  recovery_code_hash TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS guest_reporters_recovery_idx ON guest_reporters (recovery_code_hash);
