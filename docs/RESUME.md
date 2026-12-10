# TraceBack — Resume & Pitch Material

## 1. Short description

**TraceBack** is a privacy-first, AI-matched lost & found platform with secure ownership
verification and QR return tags. It combines anonymous posting, explainable similarity matching,
secret-signal ownership challenges, dual-confirmation OTP handover and a chain-of-custody log —
all in one product.

## 2. Resume bullets (measurable, honest)

1. **Built a full-stack lost & found platform (React 19 + Vite + Express 5 + PostgreSQL 18) with
   end-to-end ownership verification:** real JWT session handling, secret-signal challenges
   (3 attempts / 72 h, ≥50 % distinct answers to pass), risk scoring, holder decision,
   admin override and dispute flow — 191 integration tests + 160 end-to-end checks passing.
2. **Implemented a deterministic matching engine** with pluggable embedding provider interface and
   perceptual image hashing (aHash/DHash via `sharp`), producing explainable match scores and
   feedback loops — recovering the full publish → match → claim → handover journey in tests.
3. **Designed a dual-confirmation OTP handover protocol** (8-char code, both parties must
   confirm, 24 h TTL, idempotent completion) that transitions a report to `RECOVERED` and awards
   reputation (`verified_return` +50, `useful_report` +15).

## 3. Two-minute pitch script

> "Every year, millions of items — phones, keys, bags — are lost on campuses and never recovered
> because nobody knows where to hand them over. Existing lost & found apps put the burden on a
> single centralised warehouse, and generic 'search by keyword' tools can't prove ownership.
>
> TraceBack is a privacy-first lost & found network. A finder posts a found item with secret
> ownership questions. A claimant files a claim with evidence; the finder answers through a
> challenge that only a genuine owner can pass. The claim is then approved, and both parties
> complete a dual-confirmation OTP handover before the item is marked recovered — with a
> chain-of-custody record.
>
> On top of that we built an explainable AI-matched discovery layer: finds the most similar lost
> report using image perceptual hashing and structured signals, with human feedback to improve
> the ranking. Anonymous browsing, masked chat, reputation and admin moderation complete the loop.
>
> The backend is Node/Express with PostgreSQL, the matching engine is pluggable, and the whole
> lifecycle is covered by 191 tests and a 160-check end-to-end suite. The goal: make lost items
> findable, verifiable and returned — without exposing who you are while you're looking."

## 4. Keywords for the resume

Lost & Found, React, TypeScript, Node.js, Express, PostgreSQL, Zod, JWT, OAuth-style sessions,
Tailwind, Vite, REST API, test-driven development, end-to-end testing, security, privacy.
