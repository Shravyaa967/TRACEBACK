# TraceBack Research Report: Existing Lost & Found Solutions

**Project:** TraceBack — A Privacy-First, AI-Matched Lost & Found Platform with Secure Ownership Verification and QR Return Tags

**Search date:** 2026-11-30
**Search engine used:** DuckDuckGo HTML endpoint (via fetch), Crossref REST API, arXiv API/abs pages, GitHub Search API, Semantic Scholar API (rate-limited → largely unusable), direct page fetches.
**Note:** The built-in `websearch` tool returned HTTP 402 for every request; all searching was done through the fallback path described above. Google Scholar returned a bot-verification page and could not be used. Details in **Section G**.

> **Full reference list:** see [`REFERENCES.md`](REFERENCES.md) (all ~102 sources with URLs and `[verified-fetched]` / `[search-result-only]` tags, the honest fetch-failure note, and the full search-query log).
> **Academic papers:** see [`PAPERS.md`](PAPERS.md) (the 10 most relevant papers).

---

## A. Comparison Table

| # | Solution | Type | Core Features | Matching method | Verification method | Privacy approach | Drawbacks |
|---|---|---|---|---|---|---|---|
| 1 | **Ring Neighbors / Search Party** (ring.com/neighbors) | Consumer app (crowd camera network) | Lost-pet/lost-item posts, neighbor alerts, AI scan of nearby Ring camera footage for matches | AI computer-vision similarity over enrolled cameras' recordings | None (no ownership proof; identity = account) | Opt-in for camera owners; alerts limited to local users | Requires Ring hardware density; no item-level claim workflow; camera-based matching raises surveillance concerns; no found→lost linkage across platforms |
| 2 | **Nextdoor Lost & Found** | Hyperlocal social network | Feed posts for lost/found items and pets, lost-pet reports, shelter links | Keyword/feed browsing only; human-to-human | None | Posts visible to neighborhood; you can set audience | Geographic silos, no search index or dedup, no verification, posts scroll away quickly |
| 3 | **Apple Find My / AirTag** | Item-tracker + crowd network | Map, play sound, Precision Finding (UWB), offline finding via ~1B Apple devices | Radio/BLE proximity — **not** content matching | Device pairing (owner of the tag), not human claim verification | End-to-end encrypted crowd relay; unwanted-tracker alerts (DULT) | Only works if a tag was pre-attached; no "someone found my untagged phone/wallet" flow; device ≠ item semantics |
| 4 | **Google Find Hub (ex-Find My Device)** | Android crowd network | Locate/ring/wipe phones, earbuds, tags; satellite/QR features in newer rollouts | Radio proximity via Android crowd network | Google account/device ownership | Encrypted device location; cross-platform DULT alerts since 2024 | Same pre-attachment requirement; historically fragmented vendor support; no descriptive matching |
| 5 | **Tile (Life360)** | Consumer tracker | Bluetooth tags, crowd find network, membership tiers | Radio proximity | Tag pairing | Network effects; historical criticism for weaker anti-stalking design | Paid premium features; class-action over stalking-victim protections (2023); no untagged-item support |
| 6 | **Samsung SmartThings Find / Galaxy Find** | Consumer tracker | Offline finding (phone acts as "Find Node"), SmartTag locate, radar-style find | Radio proximity (BLE/UWB + crowd nodes) | Samsung account | Anonymous relay of tag locations by nearby Galaxy phones | Samsung-only hardware for full features; no item-description matching; no claim verification |
| 7 | **Chipolo / Pixie-style third-party tags** | Consumer tracker (cross-network) | Some Chipolo models join Apple's Find My; others Android/Samsung networks | Radio proximity | Tag pairing | Cross-platform availability varies by model | Split ecosystem; battery replacement lifecycle; no textual/visual claim layer |
| 8 | **Life360 family locator + Tile** | Family safety app | Location sharing, Tile integration since 2021 acquisition | Location sharing; tile proximity | Family account | Location sharing is intentional but sensitive | Group/family scope; not a lost-and-found claim system; privacy lawsuits around location data |
| 9 | **Uber Lost Item** | Ride-hailing in-app flow | Report item from trip history, callback number, driver contact, return fee (~$20/€6) | Manual — trip ID narrows the search, human description | Trip receipt + fee; phone relays through support | Number masking options; fee paid to driver | Single-ride scope; relies on driver honesty; no cross-merchant coverage; no item fingerprinting |
| 10 | **Lyft Lost & Found** | Ride-hailing in-app flow | Report via app/email receipt, driver recontact | Manual matching on description | Trip receipt; no fee mechanism at platform level (policy states no reimbursement) | Contact through app | Explicitly disclaims liability; slower; no verification of the actual object |
| 11 | **Delta lost baggage / AirTag link (mytracking.delta.com)** | Airline | File lost report (NetTracer), track bag, **paste an AirTag/Find My link to your bag's location** | Bag-tag + passenger record; owner-supplied tracker link | Bag tag/confirmation/file reference number | Location link shared with airline for handling | Only for the airline's own passenger data; reactive; other carriers' equivalents not integrated |
| 12 | **Amtrak Reporting Lost Items** | Rail (US) | Online lost-item report, report ID, follow-up | Staff-assisted search against onboard found inventory | Report number + description | PII retained by Amtrak | Batch/periodic sweeps, human latency, no public found-item index, no matching model |
| 13 | **Trainline / rail operators' lost property (via LostProperty.org, MissingX)** | Rail aggregation | Register lost item, operators search their found DB, claim workflow | Exact/keyword search by operator database | Form + staff confirmation | Contact details shared with the relevant LPO | Siloed per operator/region; you must know the operator; no cross-city dedup |
| 14 | **LNER lost property (powered by MissingX)** | Rail operator | Report/search LNER lost property via MissingX database | Keyword search of found inventory | Staff confirmation | Data held by LPO/MissingX | Covers only LNER scope; matching depends on free-text quality |
| 15 | **Airbnb (host-side lost & found)** | Short-term rental | Contact host post-stay, arrange shipping/storage; host best-practice policies | Human messaging between host and guest | Booking record (strong: stay proven) | Chat keeps contacts private until booking context exists | Post-stay only, no standard item format, hosts improvise, third-party policy guides are unofficial |
| 16 | **PetHub (QR pet tags)** | Pet QR tag + hotline | QR scan → secure pet profile, 24/7 hotline, shelter integration, no-app lookup | Tag ID lookup (1:1) | Tag possession + profile claim flow | Owner contact shown selectively via lookup; privacy-first messaging claimed | Only works on pre-registered tagged pets; pet-only; no untagged item support |
| 17 | **PawBoost / LostBoost** | Lost-pet social syndication | Publish lost/found pet, syndicate to Facebook groups (800k+ members), flyers, "Rescue Squad" alerts | Social amplification + manual review | None | Public posting of pet images (location blurring varies) | Pet-only; relies on virality; no ownership verification; spam/scam exposure |
| 18 | **PawMaw** | Lost-pet registry | Featured posts, alerts to thousands nearby, ZIP-based search | ZIP/area + text search | None | Public posts | Pet-only, no matching algorithm, unverified claims |
| 19 | **Michelson Found Animals / PetLink registries** | Microchip registry | Free microchip registration, found-pet report, shelter search | Microchip ID lookup (exact) | Microchip read at vet/shelter = strong physical proof | Owner info released to scanner/vet | Requires chip hardware; registration gaps; species/pet scope only |
| 20 | **MissingX** (B2B platform, Oslo) | Institutional SaaS | Register found items, public search, claim workflow, legal/regulatory handling, "proof of ownership" as a corporate benefit, disposal of unclaimed items | Free-text one-word/keyword search of LPO inventories | LPO staff confirm; claimant details sent to LPO | Data shared with the responsible LPO | Matching is keyword-only (no AI/visual), no bidirectional lost+found semantic engine, per-operator silos |
| 21 | **Boomerang (Thanks Boomerang)** | Venue SaaS (airports, campuses, stadiums) | One link/QR claim in <45 s, no app, staff log by location, **AI matching 24/7**, staff confirm every match, pickup/authorized person/shipping, SSO, AES-256 at rest | Proprietary AI matching (details not published; no paper) | Staff confirmation + signature on pickup; SSO roles | "Private inventory for guests until a match is confirmed" | Venue-paid B2B model; matching internals not peer-reviewed; no public API/cross-venue claim portability; consumer cannot self-serve across venues |
| 22 | **NotLost / ReclaimHub / RepoApp / ChargerBack** | Venue/enterprise SaaS | Item logging, claim forms, reports, retention policy tracking | Mostly keyword/form matching (no published ML) | Staff verification | Business-hosted data | Paid, siloed per organisation, no cross-organisation network effects |
| 23 | **Foundly (foundlyhq.com / foundly.online)** | L&F SaaS (aviation, schools, gyms) | Report a loss, "check possible matches", claim, digital inventory | Similarity check against partner inventory | Staff claim process | Standard business processing | Matching approach unpublished; separate aviation vs general products; closed system |
| 24 | **TfL Lost Property Office (London)** | Public transport LPO | Online enquiry, in-person collection, fee, 3-month retention; ~130k items/yr | Staff manual search | ID + description + fee | Statutory retention/deletion rules | Manual, appointment-based, cost, backlog |
| 25 | **ReturnMe (return.me)** | Global tag+recovery service | Tag with unique code, finder reports via hotline/web, shipping return, 150+ countries | Human-mediated routing by tag ID | Tag registration ownership | Owner contact withheld until finder reports | Physical tag dependency, paid, no descriptive matching of untagged goods |
| 26 | **Return (getreturn.app) / Returnity L&F Software** | Reward-based returns app / facility L&F software | Rewards for returns; facility item management | Marketplace-style browsing | Reputation/reward mechanics | Varies | Sparse public technical detail; unverified matching claims |
| 27 | **University portals (Penn State, MIT, Stanford, UIUC)** | Institutional (manual + forms) | Report lost/found to campus police/department; distributed repositories; policy-based retention | Manual inquiry at nearest repository | In-person claim + ID for campus members | FERPA/PII handled by police dept | Fragmented across buildings/departments (Wikipedia/Illinois Alumni note distinct unit policies), no index, no matching, long latency |
| 28 | **r/LostAndFound, Facebook lost/found groups, Craigslist lost & found, campus bulletin boards (shb-lostandfound.app, Noticeboard apps)** | Social/notice board | Public posts, comments, DMs, local groups, mail-relay emails | Human browsing; no machine matching | None (self-attested posts) | Craigslist mail-relay obfuscates personal email per post; social platforms require accounts | No dedup, scams, no ownership proof, ephemeral, geo-fenced, personal contact exposure |
| 29 | **QR tag consumer products (ReFound, CloakTag, NotifyOwner, AliasQR, TrackSticker, ScanKeep, FindR, QRitagya, iFound.sg, LostReturned)** | QR/NFC tag + web relay | Scan → anonymous message to owner, no app for finder, sometimes AI (LostReturned claims AI image recognition) | Tag ID lookup (1:1) + platform messaging | Ownership of tag (registration) | Anonymous messaging without exposing phone/email; some have private inventory until claim | Tag must be affixed beforehand; no untagged-item matching; no cross-platform standard; vendor lock-in; no claim adjudication |
| 30 | **Open-source GitHub projects** (JJLi0427/MQTT_LostFind_WXAPP 253★, yangxuechen/LostAndFound 99★, AvinashAnand02 92★ PHP, gongsir0630/LostAndFoundOnCampus 74★ w/ OCR, eswarupkumar MERN, 01xnikhil Django+chat, zeegma/bark, MusaibShabir/Found_It Kotlin+Firebase, ClaimIT React Native+Node) | Open source | CRUD reports, image upload, chat, OCR of ID cards (one repo), subscriptions, admin dashboards | Text filter + (occasionally) MobileNet/OCR; no standard retrieval layer | Simple login/claim approval | Self-hosted (data under owner's control) | Student-grade, rarely maintained, no dedup, no vector/CLIP matching, no privacy-preserving relay, no ownership proof, almost no tests/docs |
| 31 | **FindMyFlipper (MatthewKuKanich, 2,245★)** | Open-source tracker research tool | Turns Flipper Zero into AirTag/SmartTag-compatible tracker | Radio proximity | Hardware flashing | Shows the threat model of crowd networks | Research/adversarial tool — demonstrates why tag-only designs need anti-abuse controls |

---

## B. Gaps Found

1. **No cross-venue/cross-platform claim portability** — a loss reported to an airline, an LPO, a campus, and a neighbourhood app produces four disconnected records; there is no single claim that can match across inventories.
2. **Matching is either radio-proximity (trackers) or keyword/manual (LPOs)** — no mainstream system uses semantic/visual similarity (CLIP/SBERT-style) to match a *description* of an untagged item against found-item records at scale.
3. **No published, evaluated matching algorithm in commercial L&F SaaS** — Boomerang advertises "AI matching 24/7" but publishes no accuracy figures, benchmark, or peer-reviewed evaluation; MissingX/NotLost/ReclaimHub show none.
4. **Ownership verification is weak or absent in consumer/social channels** — Facebook/Reddit/Craigslist/WhatsApp claims are self-attested; "first describer wins" invites both fraud and false claims.
5. **Finder–owner contact exchange is exposed** — in most portals and social groups, one party's phone/email becomes visible; anonymous-relay approaches (Craigslist mail relay, QR platforms) exist but are not combined with matching.
6. **Tag-dependent designs exclude untagged items** — AirTag/Tile/QR tags only help items that were labelled in advance; the majority of losses (documents, bags, keys found by strangers) are untagged.
7. **Duplicate/near-duplicate report handling is missing** — the same lost iPhone described 12 times, or the same found phone posted by 3 finders, is never deduplicated (MinHash/LSH, record linkage are unused).
8. **Institutional fragmentation inside single organisations** — universities run per-building/per-department repositories with different retention policies (documented for UIUC; Penn State/MIT/Stanford all run police-station-based manual systems).
9. **No privacy-preserving, staged disclosure** — systems reveal inventory publicly (enabling "claim fishing"/scam baiting) or reveal contacts immediately; no "private until a confirmed match" default exists outside Boomerang's venue-scoped inventory.
10. **Tracker networks have documented anti-stalking failures** — USENIX Security 2025 found Android alerts far less reliable than iOS and users ignoring warnings; DULT cross-platform alerts only shipped in 2024.
11. **No double-blind or escrow-style handoff for item returns** — reward-based services (ReturnMe, getreturn.app) do not provide cryptographic/escrowed verification of "I own X" before revealing identity.
12. **Open-source projects are pedagogic** — GitHub's most-starred L&F repos are 74–253★ campus CRUD apps (WeChat mini-programs, Django/Flutter/Firebase), with no retrieval index, dedup, or privacy layer.
13. **No provenance/chain-of-custody record** — found items rarely carry a tamper-evident log (who found it, where, when, who claimed, what proof was shown), which matters for disputes and institutional audit.
14. **Lost-side data is perishable and unstructured** — descriptions live in free text with no ontology (color × category × brand × location × time), so recall collapses as reports age.
15. **No interoperability/standards layer** — aside from the DULT Bluetooth spec, there is no open interchange format for lost/found records or claim proofs between platforms.

---

## C. How TraceBack Overcomes Each Gap

1. **Cross-platform portability** → TraceBack uses a single open claim/report schema (item ontology + vector embedding) with a public API and import adapters for LPO/VMS exports (MissingX-style CSVs, campus forms), so one claim matches across imported inventories.
2. **Semantic matching** → dual-tower retrieval: CLIP text/image embeddings + SBERT descriptions + BM25/TF-IDF lexical recall, fused (RRF) with Levenshtein/TheFuzz reranking on structured attributes; FAISS/pgvector ANN index.
3. **Evaluated matching** → TraceBack ships a labelled query–candidate benchmark (lost↔found pairs), reports precision@k/recall@k, and releases baselines (BM25-only, embedding-only, fused) — closing the "black-box AI matching" gap.
4. **Ownership verification** → staged proof: pre-registered secret details (owner-only "private attributes" hashed at report time), photo/serial-number challenge questions, receipt/box/macro-photo evidence, plus human adjudication score; claim attempts logged to prevent claim fishing.
5. **Private contact exchange** → in-platform relay with blinded identifiers (inspired by Craigslist mail relay and QR platforms like CloakTag/ReFound/NotifyOwner) — no phone/email exchange until both parties consent or a relay handshake completes.
6. **Untagged items first** → matching works on photos + free text alone; QR return tags are an *optional accelerator* (dead drop pointing to an anonymous relay), not a precondition.
7. **Dedup** → MinHash/LSH + SimHash near-duplicate detection on report text, image perceptual hashing and embedding similarity, plus Fellegi–Sunter-style probabilistic record linkage for merging duplicate lost reports and multiple finder posts.
8. **Fragmented institutions** → TraceBack gives each org a scoped workspace (per-building locations, roles, retention clocks — Boomerang-like) *plus* a shared city/campus-wide index that staff opt into, so a claim in the library matches a found item logged in the rec centre.
9. **Staged disclosure** → default "private inventory": found-item records expose only a coarse embedding/slot until a match score + ownership proof clears a threshold; then a blinded channel opens (mirrors Boomerang's private-until-confirmed, generalized to consumers).
10. **Anti-stalking** → TraceBack's tags implement the DULT "Detecting Unwanted Location Trackers" behaviour, rotation, and moving alerts; TraceBack is a return network, not a location tracker, and publishes its threat model.
11. **Blind/escrow handoff** → optional double-blind rendezvous: neither party sees the other's identity/venue until a shared secret (derived from a meeting code) is confirmed; reward/escrow held until receipt confirmation.
12. **Beyond student CRUD** → TraceBack is a real system: ANN retrieval, dedup pipeline, staged privacy, audit log, evaluation — explicitly addressing what GitHub repos lack (they are listed as related work with honest star/language notes).
13. **Chain of custody** → append-only custody log (found → logged → matched → claimed → closed) with hash-chained entries and exportable audit reports for institutions/insurers.
14. **Structured lost-side data** → guided ontology form (category, brand, colour, distinctive marks, last-seen geo/time) that generates both the lexical document and the embedding query; free text is optional enrichment.
15. **Interoperability** → open record format + REST API + CLI importer; TraceBack positions itself as the matching/verification layer others plug into rather than a walled garden.

---

## D. Novelty Justification

Comparing TraceBack against every verified solution above:

- **No existing system combines (a) untagged-item AI matching, (b) privacy-first blinded contact exchange, and (c) explicit ownership verification in one platform.** Radio trackers (Apple/Google/Tile/Samsung) do only proximity and require pre-attached hardware. QR platforms (CloakTag, ReFound, NotifyOwner, TrackSticker, QRitagya, ScanKeep, FindR, iFound.sg) do anonymous contact but only 1:1 tag lookup — no semantic matching of untagged goods. LPO software (MissingX, Boomerang, NotLost, ReclaimHub, Foundly) does claim workflows but no published semantic retrieval and is venue-scoped B2B. Social channels (Reddit/Facebook/Craigslist/WhatsApp) do none of the three.
- **Bidirectional, cross-venue matching with an evaluated benchmark is absent.** Boomerang's "AI matching" is unpublished and institution-locked; MissingX is keyword-only; academic prototypes (SmartFind, Uni Find, SecuFind, SBERT+Siamese paper) demonstrate components but are single-campus prototypes with no privacy or verification layer and rarely report deployment-grade metrics.
- **TraceBack's staged disclosure protocol** ("private inventory until match score ∧ ownership proof") exists only as a venue feature in Boomerang; no consumer platform implements it, and no one ties disclosure to a *proof* stage.
- **Dedup + record linkage** (MinHash/LSH, Fellegi–Sunter) has not been reported in any L&F system we found; the closest literature is disaster social-media near-duplicate detection (Layek et al., 2016), which is a different domain.
- **TraceBack is network-agnostic**: it can consume AirTag/Find Hub links (as Delta does), QR tags (as PetHub/ReturnMe do), and free text/photos — a single claim schema spanning trackers, tags, and untagged items.

*Honest caveat:* individual components are not novel; the novelty is the composition, the benchmarked evaluation, and the privacy/verification staging. The nearest prior art to watch is **SecuFind** (QR + AI multimodal matching + secure claim verification, IJRSI 2026) and **Boomerang's** AI matching — TraceBack's differentiators are cross-venue portability, published metrics, blinded contact, and dedup.

---

## E. Future Scope

1. **Federated matching across institutions** — an open L&F federation protocol so a campus claim matches an airline's imported found inventory without sharing raw records (federated ANN / private set intersection).
2. **Multi-modal retrieval upgrade** — image→image and sketch→image retrieval with fine-grained re-ranking (brand/logo/OCR of serial numbers in photos) using open CLIP-class models.
3. **On-device/edge matching** — quantized embedding models in the mobile app so descriptions are matched offline and only anonymized vectors sync.
4. **Ledger-backed custody log** — hash-chained (optionally notarized) chain-of-custody for disputed or high-value items.
5. **Integration with crowd trackers as sensors** — import Apple Find Hub / Samsung / Tile "last seen" links (Delta-style) as evidence in a claim dossier, without becoming a tracking network.
6. **DULT-compliant TraceBack return tags** — NFC + QR combo tags with rotating identifiers, compliant with the Apple/Google "Detecting Unwanted Location Trackers" specification.
7. **Multilingual matching** — cross-lingual sentence embeddings for cities/tourist hubs (description written in one language, found record in another).
8. **Institutional analytics dashboard** — retention-policy clocks, donation/disposal workflows, audit exports (MissingX/Boomerang parity) with open reporting.
9. **Reputation & fraud scoring** — per-account claim/return history, structured scam signals, optional KYC for high-value claims (drawing on marketplace identity-verification literature).
10. **Transit-authority pilot** — deploy with a rail/metro operator or airport using MissingX-compatible import, measuring recovery rate vs. baseline keyword search.
11. **Campus deployment study** — controlled trial comparing BM25-only vs. embedding vs. fused matching on real reports; publish the benchmark as a public dataset.
12. **Privacy audit / formal review** — third-party review of the staged-disclosure protocol; possible PSI (private set intersection) for "does my lost description exist?" without revealing either side.
13. **Accessibility** — voice-first reporting (speech-to-description), screen-reader-first claim flow, low-literacy pictogram ontology.
14. **Abuse-resistant messaging** — rate limits, report handoff to trusted intermediaries (shelters, campus police), and escalation for harassment in relay channels.
15. **Reward/escrow module** — optional escrowed finder rewards with release confirmed by receipt, generalizing Return/getreturn.app mechanics.

---

## F. Project Weightage

> **Provenance:** this section was authored separately by the project lead on
> 2026-11-30, after the research report was written. It is a *proposed*
> breakdown for evaluation and effort planning — it is not research output and
> contains no sourced claims. Percentages are a planning allocation, not
> measured effort.

### F.1 Feature weightage (what a reviewer should score)

| # | Module | Weight | Why it carries that weight |
|---|---|---:|---|
| 1 | Matching engine (explainable, deterministic scoring) | **18 %** | The core differentiator. Requires a real algorithm with published weights, a per-signal explanation, unit tests for monotonicity/determinism, and persistence of the breakdown. |
| 2 | Ownership verification (secret signals + challenge + risk score) | **15 %** | The security centrepiece: salted-HMAC answers, attempts/lockout, no answer ever returned by any endpoint, explainable risk indicators that never auto-reject. |
| 3 | Claims → handover → chain of custody | **14 %** | The full lifecycle: two independent state machines, dual-confirmation OTP, custody records, reputation events. Proves end-to-end functionality. |
| 4 | Backend correctness, security & validation | **12 %** | Parameterised SQL, Zod validation, rate limits, bcrypt, CSRF header, cookie flags, error envelope, audit log, authorization on every route. |
| 5 | Frontend completeness (public + app + admin) | **12 %** | All routes reachable, loading/empty/error states, responsive, accessible, no dead buttons. |
| 6 | Data model & migrations | **6 %** | 27 tables, CHECK-constrained enums, indexes, idempotent migration runner with checksum guard. |
| 7 | QR return tags + anonymous relay messaging | **6 %** | Two headline novelty features; requires real QR generation, revocation, relay conversation and contact-detail withholding. |
| 8 | Admin console + analytics | **5 %** | Moderation queue, users/roles, settings, audit viewer, and analytics computed **only** from SQL aggregates. |
| 9 | Testing | **5 %** | Unit + integration coverage of the security and lifecycle rules, run and reported honestly. |
| 10 | Documentation (README, architecture, API, security, research) | **4 %** | Must match the code exactly; research must cite only real sources. |
| 11 | DevOps / deployability | **3 %** | `.env.example`, build scripts, deploy instructions, health check, graceful shutdown. |
| | **Total** | **100 %** | |

### F.2 Phase weightage (where the engineering effort goes)

| Phase | Weight | Notes |
|---|---:|---|
| Research & competitive analysis | 8 % | Comparison table, gaps, novelty, references |
| Architecture & data model | 10 % | ER diagram, schema, API contract, folder structure |
| Backend implementation | 30 % | The largest single block — auth, reports, matching, claims, handover, messaging, admin |
| Frontend implementation | 22 % | Public, authenticated and admin surfaces |
| Verification (tests + strict-judge review) | 12 % | Automated tests plus a numbered defects list and fixes |
| Documentation & deployment | 10 % | README, docs, git history, deploy instructions |
| Career material (résumé bullets, pitch) | 8 % | Deliverables derived from the finished work |
| **Total** | **100 %** | |

### F.3 Novelty weightage (what makes this not-a-clone)

| Novelty | Weight within novelty | Evidence it is really implemented |
|---|---:|---|
| Explainable match score with published per-signal contributions | 30 % | `engine.test.ts` asserts determinism, monotonic decay and that contributions sum to the score |
| Secret-signal ownership verification | 25 % | answers stored only as salted HMACs; no endpoint returns them |
| Dual-confirmation handover OTP + chain of custody | 20 % | both parties must confirm; custody rows record state and condition |
| QR return tags with anonymous relay | 15 % | real QR PNG generation, revocation, scan counting, no contact details exposed |
| Privacy-by-default location and identity redaction | 10 % | rounded coordinates for non-owners, derived pseudonyms, no raw UUIDs in URLs |

---

## G. Research Limitations (honest)

- **Search date:** 2026-11-30. All results reflect that date.
- **Tool failure:** the harness `websearch` tool returned **HTTP 402** for every query; I fell back to fetching the DuckDuckGo HTML endpoint, Crossref REST API, arXiv API/abs pages, and the GitHub Search API. Consequences:
  - **Google Scholar was blocked** (bot-verification interstitial) — I could not run Scholar queries or read citation counts there.
  - **Semantic Scholar API returned "Too Many Requests"** for all 5 parallel queries — I switched to Crossref (partial metadata only: title, authors (first 3), venue, DOI, year, citation count).
  - DuckDuckGo occasionally returned **zero results** (likely rate-limiting) for: `"lost and found" SaaS platform for business Foundly ClaimIt`, `university "lost and found" portal online claim campus police`, `Craigslist anonymous email relay marketplace privacy safety`, `eBay anonymous email proxy buyer seller privacy`. I re-ran equivalents of two of them with different wording; **the eBay anonymous-email feature and a direct "university portal" survey were therefore not systematically covered.**
- **Fetch depth:** only **four pages were fully fetched** (Wikipedia "Lost and found", MissingX, Boomerang universities page, CISPA/USENIX AirTag record) plus two arXiv abs pages. Everything else is **[search-result-only]** — titles and snippets seen in results, page contents not read. Snippet-level claims (e.g., Nextdoor's exact feature set, Airbnb's policy) should be re-checked before publication.
- **Not verified / unverified items (explicit list):**
  - "**Ros et al.** Lost and Found dataset" — I verified **Pinggera et al. 2016** as the dataset source; the Ros attribution is **UNVERIFIED**.
  - "**MetScale**" (Johnson et al. 2019) — I verified the FAISS paper (Johnson, Douze, Jégou, IEEE Trans. Big Data 2019); the name "MetScale" did not appear in any result → **UNVERIFIED**.
  - **OfficeLostProperty** as a distinct product — searches surfaced lostproperty.org and ReclaimHub instead → **UNVERIFIED as a product name**.
  - **"Yardia"/"SnapLost"** — SnapLost exists only as a student GitHub repo (siqiang-ng/snaplost); "Yardia" → **not found, UNVERIFIED**.
  - **"We Return"**, **"Returnity"** (as L&F software), **"ClaimIt"** (as a commercial product), **"LostItems.org"** — only partial/ambiguous hits; ClaimIt found as campus/student projects; LostItems.org **not retrieved → UNVERIFIED**.
  - **Boomerang's "AI matching"** is a marketing claim; no technical detail or evaluation was found.
  - **Airbnb's official lost-and-found policy page** — not located (third-party host guides only).
  - Star counts come from the **GitHub Search API at query time** and change continuously.
  - Author lists for several Crossref-returned papers were truncated to 3 authors; some venue strings are Crossref's raw `container-title`.
- **Full query log:** reproduced in [`REFERENCES.md`](REFERENCES.md) (Section: Search-query log).
