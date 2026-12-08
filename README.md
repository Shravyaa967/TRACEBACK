# TraceBack — A Privacy-First, AI-Matched Lost & Found Platform with Secure Ownership Verification and QR Return Tags

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![Node](https://img.shields.io/badge/Node-24.x-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-336791?logo=postgresql&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Tests](https://img.shields.io/badge/tests-135%20passing-brightgreen)

**TraceBack** is a real, working lost & found platform: privacy-first anonymous posting, explainable
AI-style matching, secret-signal ownership verification, and a dual-confirmation OTP handover with
QR return tags.

---

## The problem

Every year millions of items — phones, keys, bags, documents — are lost on campuses and never
recovered, because:

1. Generic lost & found boards are centralised and blind to similarity ("is this the same phone I
   lost?").
2. Nobody can prove ownership without revealing identity.
3. There is no trusted handover protocol between finder and claimant.

## Existing solutions vs TraceBack

| # | Existing solution / category | Key limitation | How TraceBack overcomes it |
|---|---|---|---|
| 1 | AirTag / Tile / Find Hub (hardware trackers) | Requires the owner to carry the item before it is lost | Handles *lost* items that are already equipped; TraceBack covers all found items |
| 2 | Generic lost & found web apps | Centralised warehouse model; keyword-only search; no ownership proof | Community-driven, similarity + secret signals, hashed answers |
| 3 | Pet lost & found services | Species-specific; not general merchandise | General taxonomy (16 categories, 12 places) |
| 4 | University notice boards | Anonymous, unverified, no handover | Verified, private, QR handover |
| 5 | Paper flyers / social groups | No persistence, no search, no trust | Full DB + search + reputation |
| 6 | Prior art (papers / GitHub) | Narrow scope (one item type, one verification mode) | Full lifecycle coverage |

See `docs/research/RESEARCH.md` (31-row competitive table, 15 gaps, 15 mappings, novelty) and
`docs/research/REFERENCES.md` (102 references) for sources.

## Features

- **Accounts & roles** — visitor → user → moderator → admin ladder, JWT sessions in httpOnly
  cookies with rotating refresh, CSRF defence via required `X-Requested-With` header, rate limits.
- **Lost & found posting** — DRAFT → ACTIVE with title/description/category/place/time/location
  precision, photos (resize + WebP + perceptual hash + dominant colour via `sharp`).
- **Search & discovery** — filters, full-text ranking, suggestions, recovery heatmap.
- **AI-style matching** — pluggable embedding provider interface, deterministic baseline with
  structured signals; explainable scores; feedback loop.
- **Secret-signal ownership verification** — secret questions with hashed answers, 3 attempts /
  72 h window, ≥50 % distinct answers to pass.
- **Claims & decisions** — risk scoring, holder decision, admin override, dispute flow.
- **OTP handover** — 8-char code, both parties confirm, 24 h TTL, idempotent completion.
- **QR return tags** — generate / scan / revoke, terminal state for unknown/inactive tags.
- **Anonymous masked chat** — contact sharing locked until handover completes.
- **Notifications, reputation, admin console** (moderation, analytics, custody log, audit,
  settings).

## Novelty

1. AI image + text matching with explainable match %.
2. Hidden-detail ownership verification with fraud score.
3. QR Return Tags.
4. Anonymous masked chat.
5. OTP handover with chain of custody.
6. Campus custody log.
7. Hotspot heatmap analytics.
8. Auto-escalation of unclaimed items.

## Architecture

See `docs/ARCHITECTURE.md`, `docs/ER_DIAGRAM.md`, `docs/CONTRACT.md`, `docs/SECURITY.md`,
`docs/DECISIONS.md`.

## Tech stack

| Layer | Choice |
|---|---|
| Client | React 19, Vite 7, TypeScript, Tailwind 3.4, react-router-dom 7, lucide-react, PWA |
| Server | Node 24, Express 5, TypeScript (strict), Zod 4, `pg`, `sharp`, `nodemailer`, JWT |
| DB | PostgreSQL 18, pgvector deferred (baseline engine) |
| Tests | Vitest 5, supertest, real DB |

## Getting started

```bash
git clone <repo>
cd traceback-lost-and-found
cp .env.example .env        # then fill values
npm install
npm run migrate -w server
npm run seed -w server
npm run dev -w server       # http://127.0.0.1:4000
npm run dev -w client       # http://localhost:5173
```

### Environment variables

See `.env.example`. Required: `DATABASE_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`.

## API

See `docs/API.md`.

## Testing

```bash
npm run typecheck
npm run test -w server
```

End-to-end smoke: `node C:\Users\shrav\AppData\Local\Temp\opencode\smoke.mjs` (153 checks).

## Deployment

See `docs/DEPLOYMENT.md`.

## Documentation

- `docs/CONTRACT.md` — normative endpoint/state contract
- `docs/CONTRACT_CHANGELOG.md` — contract changes
- `docs/DECISIONS.md` — ADRs
- `docs/SECURITY.md` — security notes
- `docs/ER_DIAGRAM.md` — entity relationship
- `docs/API.md` — endpoint reference
- `docs/ARCHITECTURE.md` — architecture
- `docs/JUDGE_REVIEW.md` — judge review & fixes
- `docs/RESUME.md` — resume & pitch
- `docs/research/` — research & competitive analysis

## Screenshots

See `docs/screenshots/`.

## License

MIT — see `LICENSE`.
