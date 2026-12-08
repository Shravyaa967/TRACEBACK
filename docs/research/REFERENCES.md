# TraceBack — Full Reference List

**Search date:** 2026-11-30
Tags: **[verified-fetched]** = I fetched the page and saw its content; **[search-result-only]** = it appeared as a DuckDuckGo/Crossref/arXiv/GitHub result with title+snippet I did not open.

**Companion files:** [`RESEARCH.md`](RESEARCH.md) (full report) · [`PAPERS.md`](PAPERS.md) (10 academic papers)

---

## Honest note on sources that could not be fetched

- The harness **`websearch` tool returned HTTP 402** for every query. All searching was performed via fallbacks: DuckDuckGo HTML endpoint (fetch), Crossref REST API, arXiv API/abs pages, GitHub Search API.
- **Google Scholar could not be used** — https://scholar.google.com returned a "Verifying your request..." bot-verification interstitial. No Scholar results or citation counts were obtained.
- **Semantic Scholar API could not be used** — `api.semanticscholar.org/graph/v1/paper/search` returned `"Too Many Requests. Please wait and try again or apply for a key for higher rate limits"` for all 5 parallel queries. Crossref was used instead (metadata limited to title, first 3 authors, container-title, DOI, year, citation count).
- **Only these pages were fully fetched:** Wikipedia "Lost and found", MissingX home, Boomerang (universities/schools/camps) page, CISPA publication record for the USENIX AirTag paper, plus arXiv abs pages 2103.00020 and 1609.04653. **Everything else is `[search-result-only]`** — title + snippet only; page contents were not read. Snippet-level claims should be re-checked before publication.
- **Queries that returned zero results** (likely DuckDuckGo rate-limiting): `"lost and found" SaaS platform for business Foundly ClaimIt`; `university "lost and found" portal online claim campus police`; `Craigslist anonymous email relay marketplace privacy safety`; `eBay anonymous email proxy buyer seller privacy`. Two were re-run with different wording. **The eBay anonymous-email feature and a direct university-portal survey were not systematically covered.**

---

## Consumer / mobile apps & trackers

1. Ring Neighbors — https://ring.com/neighbors [search-result-only] (official product page; snippet: real-time alerts, connect with neighbors and police). Confidence: high.
2. Ring Search Party (pet profiles / lost pet posts) — https://ring.com/us/en/support/articles/hoqg6/How-to-Create-a-Pet-Profile-Lost-Pet-Post-or-Lost-Pet-Flyer [search-result-only]. High.
3. TechCrunch (2026-02-02), "Ring brings its 'Search Party' feature for finding lost dogs to non-Ring camera owners" — https://techcrunch.com/2026/02/02/ring-brings-its-search-party-feature-for-finding-lost-dogs-to-non-ring-camera-owners/ [search-result-only]. High.
4. Nextdoor Lost & Found — https://nextdoor.com/lost_and_found/ [search-result-only]; posting FAQ https://help.nextdoor.com/s/article/FAQ-Posting-on-Nextdoor [search-result-only]. Medium-high.
5. Apple, Find My — https://www.apple.com/icloud/find-my/ [search-result-only] (snippet: map, play sound, Precision Finding). High.
6. Google, Find Hub about — https://www.google.com/android/find/about [search-result-only]; Android Authority rollout article — https://www.androidauthority.com/google-find-hub-rollout-features-3560235/ [search-result-only]. High.
7. Samsung SmartThings Find — https://smartthingsfind.samsung.com/ and Galaxy Find/Offline finding support — https://www.samsung.com/ae/support/mobile-devices/how-can-i-join-the-galaxy-find-network/ [search-result-only]. High.
8. Life360, "Tile Joins Life360 After Acquisition" — https://www.life360.com/blog/tile-joins-life360 [search-result-only]. High.
9. PCMag, AirTag vs Tile — https://www.pcmag.com/comparisons/airtag-vs-tile-whats-the-best-bluetooth-tracker [search-result-only]. Medium-high.
10. Chipolo/AirTag comparisons (third-party) — https://www.eufy.com/blogs/smart-tracker/chipolo-vs-airtag, https://www.alphonsolabs.com/airtag-vs-tile-vs-chipolo-2026/ [search-result-only]. Medium (vendor blogs).
11. Uber, "Contact driver about a lost item" — https://help.uber.com/en/riders/article/contact-driver-about-a-lost-item [search-result-only]; "Lost item return fee" — https://help.uber.com/riders/article/lost-item-return-fee- [search-result-only]. High.
12. Lyft, "Lost & found for riders" — https://help.lyft.com/hc/en-us/rider/articles/115012922987-Lost-found [search-result-only]. High.
13. Delta Bag Tag Tracking (share AirTag/Find My link) — https://mytracking.delta.com/ [search-result-only]; Delta Lost Report (NetTracer) — https://app.nettracer.aero/lf-pax/delta/report [search-result-only]. High.
14. Amtrak, "Reporting Lost Items" — https://www.amtrak.com/reporting-lost-items [search-result-only]. High.
15. Trainline contact / lost property — https://www.thetrainline.com/about-us/contact-us [search-result-only]; Rail Europe "Train lost property" help — https://help.raileurope.com/article/43659-train-lost-property-lost-found-contacts [search-result-only]; LostProperty.org register — https://www.lostproperty.org/ [search-result-only]. Medium-high.
16. LNER lost property (MissingX-powered) — https://www.lner.co.uk/support/lost-property/ [search-result-only]. High.
17. Airbnb lost-and-found guidance (unofficial, third-party) — https://hosttools.com/blog/short-term-rental-tips/airbnb-lost-and-found/ [search-result-only]. **Airbnb's own policy page not located → UNVERIFIED.** Low-medium.
18. PetHub — https://www.pethub.com/ and tag lookup https://www.pethub.com/tag [search-result-only]. High.
19. PawBoost — https://www.pawboost.com/ [search-result-only]. High.
20. PawMaw — https://www.pawmaw.com/pet [search-result-only]. Medium-high.
21. Michelson Found Animals (free microchip registry) — https://www.foundanimals.org/ and https://www.foundanimals.org/i-lost-my-pet [search-result-only]; PetLink found-pet registry — https://www.petlink.net/lost-pet-gallery/report-found-pet/ [search-result-only]. High.

## Institutional / campus / B2B platforms

22. **MissingX** — https://www.missingx.com/en/ **[verified-fetched]** (world's largest online lost-and-found platform; "Matching service that connects you to Lost & Found Property Offices"; corporate benefits list explicitly includes "**Proof of ownership**"; clients incl. GWR, LNER, Avinor, TransPennine, British Transport Police). High.
23. **Boomerang (Thanks Boomerang)** — https://thanksboomerang.com/industries/camps-and-schools/ **[verified-fetched]** (claim in <45 s from link/QR, no app; staff log per building; **"AI matching runs 24/7"**; staff confirm every match; SSO via SAML/OIDC; AES-256 at rest, TLS; **"private inventory for guests until a match is confirmed"**; signed pickup, authorized person, shipping; holding period + recorded outcomes). High.
24. NotLost — https://notlost.com/ [search-result-only]. High.
25. ReclaimHub — https://reclaimhub.com/ [search-result-only]. High.
26. RepoApp — https://www.repoapp.com/ [search-result-only]. Medium-high.
27. Foundly (aviation) — https://foundlyhq.com/ ; Foundly (schools/gyms) — https://foundly.online/ [search-result-only]. Medium-high.
28. 8-platform comparison (Guideflow) — https://www.guideflow.com/blog/lost-and-found-software [search-result-only]. Medium (listicle).
29. TfL lost property — https://tfl.gov.uk/help-and-contact/lost-property [search-result-only]. High.
30. Penn State University Police Lost and Found — https://www.police.psu.edu/lost-and-found ; policy AD13 — https://policy.psu.edu/policies/ad13 [search-result-only]. High.
31. MIT Police Lost and Found — https://police.mit.edu/lost-and-found ; MIT News — https://news.mit.edu/2009/lost-found-0323 [search-result-only]. High.
32. Stanford Department of Public Safety Lost & Found — http://police.stanford.edu/lost-found.html [search-result-only]. High.
33. ReturnMe — https://www.return.me/site/ ; report-a-lost-item — https://returnme.zendesk.com/hc/en-us/articles/201291895-Report-a-lost-item [search-result-only]. High.
34. Return (rewards app) — https://www.getreturn.app/ [search-result-only]. Medium.
35. Returnity Lost & Found Software (Facebook page exists) — https://www.facebook.com/ReturnityLF/ [search-result-only]. **Note:** returnity.co is a *reusable-packaging* company, unrelated. Low confidence — treat as **UNVERIFIED / likely defunct**.
36. ClaimIt (campus registry) — https://claim.lovestoblog.com/ ; https://claimit-campus.vercel.app/ [search-result-only]. Medium (student project).
37. Wikipedia, "Lost and found" — https://en.wikipedia.org/wiki/Lost_and_found **[verified-fetched]** (history: Paris 1805; TfL handles >130,000 items/yr; Tokyo >4M items/yr citing CityLab; **University of Illinois distributed per-unit offices with different policies**, cross-unit office at Campus Police; source: Forest, "Mom, Where's My Shoe?", *Illinois Alumni* 2006). High for facts stated; Wikipedia itself flags citation gaps.

## Social / notice-board behaviour

38. Reddit r/LostAndFound — https://www.reddit.com/r/LostAndFound/ [search-result-only]. High.
39. Craigslist lost & found — https://www.craigslist.org/about/lost-and-found [search-result-only]. High.
40. Craigslist **mail relay** (randomized per-post email) — https://www.craigslist.org/about/help/posting/features/contact-info/email/mail-relay [search-result-only] and https://www.craigslist.org/about/help/posting/features/contact-info/email/ [search-result-only]. High.
41. Facebook lost/found groups — https://www.facebook.com/groups/lostnfound/ , https://www.facebook.com/groups/733392643415780/ [search-result-only]. Medium-high.
42. Campus digital bulletin boards — https://shb-lostandfound.app/ ; https://lost-and-found-demo.vercel.app/ [search-result-only]. Medium.
43. lostandfound.io how-it-works — https://lostandfound.io/how-it-works [search-result-only]. Medium.

## GitHub (GitHub Search API results; star counts from API, 2026-11-30)

44. JJLi0427/MQTT_LostFind_WXAPP — 253★, JavaScript (WeChat mini-program + MQTT client, BJTU) — https://github.com/JJLi0427/MQTT_LostFind_WXAPP [verified-fetched via API]. High.
45. yangxuechen/LostAndFound — 99★, Java (WeChat mini-program + cloud dev) — https://github.com/yangxuechen/LostAndFound [API]. High.
46. AvinashAnand02/Lost-And-Found — 92★, PHP/MySQL "Lost and Found Information System" — https://github.com/AvinashAnand02/Lost-And-Found [API]. High.
47. gongsir0630/LostAndFoundOnCampus — 74★, Java (WeChat mini-program, **OCR ID recognition**, subscription notifications, admin analytics) — https://github.com/gongsir0630/LostAndFoundOnCampus [API]. High.
48. rohitmichael-alt/lostandfound — 53★, TypeScript — https://github.com/rohitmichael-alt/lostandfound [API]. High.
49. eswarupkumar/lfs-frontend + lfs-backend-server (MERN campus app) — https://github.com/eswarupkumar/lfs-frontend [API]. High.
50. upes-open/OSoC-Lost-And-Found-WebApp (JavaScript) — https://github.com/upes-open/OSoC-Lost-And-Found-WebApp [API]. High.
51. 01xnikhil/lost-found-portal (Django, listings + integrated chat) — https://github.com/01xnikhil/lost-found-portal [API]. High.
52. AswathyyM/lost_and_found_portal (Django, image upload, claim management) — https://github.com/AswathyyM/lost_and_found_portal [API]. High.
53. zeegma/bark (Svelte + Django, Polytechnic Univ. of the Philippines) — https://github.com/zeegma/bark [API]. High.
54. Firuol/… (Flutter + Django, Jimma University) — https://github.com/Firuol/Lost-and-found-mobile-application-for-jimma-university-students-using-Flutter-and-Django [API]. High.
55. MusaibShabir/Found_It (Kotlin, Jetpack Compose, Firebase) — https://github.com/MusaibShabir/Found_It [API]; mohamedmmc/LostAndFound-Android (Kotlin, published on Google Play/Huawei) — https://github.com/mohamedmmc/LostAndFound-Android [API]. High.
56. RudraxDave/LostNFound (image uploads + image recognition) — https://github.com/RudraxDave/LostNFound [API]. High.
57. ClaimIT (React Native + Node) — https://github.com/PerLanDo/ClaimIT ; claimit (MERN) — https://github.com/goyal-nandini/claimit [API/search]. High.
58. Waltzz62/Campus-Lost-Found-Digital-Bulletin-Board (Flutter, Seeker/Founder posts) — https://github.com/Waltzz62/Campus-Lost-Found-Digital-Bulletin-Board [search-result-only]. High.
59. MatthewKuKanich/FindMyFlipper — 2,245★, Python (Flipper Zero as AirTag/SmartTag-compatible tracker) — https://github.com/MatthewKuKanich/FindMyFlipper [API]. High.

## QR / tag-based systems

60. ReFound — "Privacy-first QR recovery", finder can notify/message/share location without seeing owner contact — https://joinrefound.com/ [search-result-only]. Medium.
61. CloakTag — private QR **and NFC** tags, no finder app/account — https://cloaktag.com/ [search-result-only]. Medium.
62. NotifyOwner — anonymous QR messaging without phone/email — https://notifyowner.ai/ [search-result-only]. Medium.
63. AliasQR — private QR stickers for laptops/luggage/pets/keys — https://www.aliasqr.com/ [search-result-only]. Medium.
64. TrackSticker — battery-free privacy QR tags — https://tracksticker.com/ [search-result-only]. Medium.
65. ScanKeep — L&F QR recovery labels/stickers/tags (B2B lead capture) — https://scankeep.com/ [search-result-only]. Medium.
66. FindR — "first QR code network dedicated to Lost & Found", QR wallet + app — https://www.findr.io/ [search-result-only]. Medium.
67. QRitagya — ultra-low-cost QR tags; finder scans → connects via WhatsApp Business, no app — https://www.qritagya.com/ [search-result-only]. Medium.
68. iFound (Singapore) — QR scan with phone camera, no app, SMS/email/push alerts, custom QR — https://www.ifound.sg/ [search-result-only]. Medium.
69. LostReturned — cloud L&F service claiming **AI image recognition to identify and log items** — https://lostreturned.com/ [search-result-only]. Low-medium (marketing claim, unverified).
70. QRCodeChimp pet-ID tag article (role of QR tags for dogs) — https://www.qrcodechimp.com/pet-id-tags/lost-and-found-the-role-of-qr-code-tags-for-dogs/ [search-result-only]. Medium.

## Privacy & security literature / tracker abuse

71. **Gerhardt, Fassl, Guthoff, Dabrowski, Krombholz (2025), "AirTag-Facilitated Stalking Protection: Evaluating Unwanted Tracking Notifications and Tracker Locating Features", USENIX Security Symposium 2025** — https://cispa.de/en/research/publications/84791-airtag-facilitated-stalking-protection-evaluating-unwanted-tracking-notifications-and-tracker-locating-features **[verified-fetched]**; PDF: https://www.usenix.org/system/files/usenixsecurity25-gerhardt.pdf. Key findings: notifications **significantly more reliable/timely on iOS than Android** (N=50 informed participants); deception study N=19; many participants disregarded the warning; Find My's UI made locating the tracker hard. High.
72. Apple Newsroom (2024-05), "Apple and Google deliver support for unwanted tracking alerts in iOS and Android" — https://www.apple.com/newsroom/2024/05/apple-and-google-deliver-support-for-unwanted-tracking-alerts-in-ios-and-android/ [search-result-only]; Google Security Blog mirror — https://security.googleblog.com/2024/05/google-and-apple-deliver-support-for.html [search-result-only]. High.
73. Apple Support, "Detect unwanted trackers" — https://support.apple.com/guide/personal-safety/detect-unwanted-trackers-ips139b15fd9/web [search-result-only]; Android "Find unknown trackers" — https://support.google.com/android/answer/13658562 [search-result-only]. High.
74. "Track You: A Deep Dive into Safety Alerts for Apple AirTags" (NSF PAR PDF) — https://par.nsf.gov/servlets/purl/10426149 [search-result-only]. Medium-high (authors/venue not opened → treat authors as UNVERIFIED).
75. Class action re: Tile & stalking (2023) — https://www.classaction.org/news/companies-behind-tile-trackers-hit-with-class-action-over-alleged-failure-to-protect-stalking-victims ; business-humanrights summary — https://www.business-humanrights.org/en/latest-news/usa-class-action-lawsuit-accuses-life360s-tile-tracking-device-of-violating-privacy-and-enabling-stalking/ [search-result-only]. Medium-high.
76. RFC 9449, "OAuth 2.0 Demonstrating Proof of Possession (DPoP)" — https://datatracker.ietf.org/doc/rfc9449/ [search-result-only]. High (IETF RFC).
77. ACM conference paper, "Trust, Privacy, and Safety Factors Associated with Decision Making in P2P Marketplaces" — https://dl.acm.org/doi/10.1145/3613904.3641966 [search-result-only] (authors not opened → UNVERIFIED). Medium-high.
78. "Using Data-Driven Identity Verification to Fight Fraud in Online Marketplaces" — https://www.ijirmps.org/papers/2022/5/231394.pdf [search-result-only]. Medium (low-tier venue).

## Matching / ML / IR references

79. **Radford, Kim, Hallacy, Ramesh, Goh, Agarwal, Sastry, Askell, Mishkin, Clark, Krueger, Sutskever (2021), "Learning Transferable Visual Models From Natural Language Supervision", arXiv:2103.00020** — https://arxiv.org/abs/2103.00020 **[verified-fetched]**. High.
80. **Reimers & Gurevych (2019), "Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks", EMNLP-IJCNLP 2019, DOI 10.18653/v1/d19-1410** — https://doi.org/10.18653/v1/d19-1410 [Crossref API result; citation count 10,792]. High.
81. **Robertson & Zaragoza (2009), "The Probabilistic Relevance Framework: BM25 and Beyond", Foundations and Trends in Information Retrieval, DOI 10.1561/1500000019** [Crossref]. High.
82. **Johnson, Douze, Jégou (2019/2021), "Billion-Scale Similarity Search with GPUs", IEEE Trans. Big Data, DOI 10.1109/TBDATA.2019.2921572; arXiv:1901.00275** — https://arxiv.org/abs/1901.00275 [Crossref + arXiv API]. High. (Note: this is the FAISS paper; the query term "MetScale" in the brief was **not verified** — UNVERIFIED.)
83. **Schroff, Kalenichenko, Philbin (2015), "FaceNet: A Unified Embedding for Face Recognition and Clustering", CVPR 2015, arXiv:1503.03832** — https://arxiv.org/abs/1503.03832 [search-result-only; CVF open-access PDF also surfaced]. High.
84. **Fellegi & Sunter (1969), "A Theory for Record Linkage", JASA** — PDF https://www.cs.cornell.edu/~shmat/courses/cs6434/fellegi-sunter.pdf and https://www2.stat.duke.edu/~rcs46/linkage/presentations/01-baiLi_FelleigSunter1969.pdf [search-result-only]. High.
85. **Broder (1997), "On the Resemblance and Containment of Documents", Compression and Complexity of Sequences 1997** — PDF https://www.cs.princeton.edu/courses/archive/spring13/cos598C/broder97resemblance.pdf ; ACM DL https://dl.acm.org/doi/10.5555/829502.830043 [search-result-only]. High.
86. pgvector (vector similarity search for Postgres) — https://github.com/pgvector/pgvector [search-result-only]. High.
87. TheFuzz (SeatGeek) — "Fuzzy String Matching in Python… uses Levenshtein Distance" — https://github.com/seatgeek/thefuzz [search-result-only]. High.
88. "Sectional MinHash for near-duplicate detection", Expert Systems with Applications, DOI 10.1016/j.eswa.2018.01.014 — https://www.sciencedirect.com/science/article/abs/pii/S0957417418300149 [search-result-only]. Medium-high (authors not opened).
89. **Layek, Gupta, Ghosh (2016), "Fast near-duplicate detection from image streams on online social media during disaster events", IEEE INDICON, DOI 10.1109/indicon.2016.7839137** [Crossref]. High.

## Domain (lost-and-found) academic literature

90. **Pinggera, Ramos, Gehrig, Franke, Rother, Mester (2016), "Lost and Found: Detecting Small Road Hazards for Self-Driving Vehicles", IROS 2016, arXiv:1609.04653** — https://arxiv.org/abs/1609.04653 **[verified-fetched]**. ⚠️ **This — not Ros et al. — is the origin of the "Lost and Found" dataset** (2,000+ frames, pixel-wise annotations, 13 street scenarios). It is a **road-obstacle/anomaly dataset and is unrelated to person-item lost & found**. The attribution "**Ros et al.**" appears in the brief but **I could not verify a Ros-authored Lost-and-Found dataset** → **UNVERIFIED**; the dataset I verified is Pinggera et al.
91. Survey: "Perception Datasets for Anomaly Detection in Autonomous Driving: A Survey" — https://arxiv.org/pdf/2302.02790v2 [search-result-only], explicitly states the Lost and Found dataset was introduced 2016 by **Pinggera et al.** Medium-high.
92. SmartFind: "AI Based Lost Item Finder in College/Office Campuses" (SSRN) — https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6483219 [search-result-only]: lightweight AI L&F system using **image-based and text-based similarity matching** on real-time cloud architecture. Medium (SSRN preprint).
93. Dhanawardhana et al., "Enhancing Lost and Found Systems with Multi-Modal Deep Learning: Integrating SBERT and Siamese Networks for Improved Semantic Matching" — https://www.researchgate.net/publication/392011971_Enhancing_Lost_and_Found_Systems_with_Multi-Modal_Deep_Learning_Integrating_SBERT_and_Siamese_Networks_for_Improved_Semantic_Matching [search-result-only]. Medium (ResearchGate; full author list/venue UNVERIFIED).
94. "Web-Based Lost and Found System with Object Matching Using Machine Learning" (MobileNetV2 embeddings) — https://ijsred.com/volume9/issue4/IJSRED-V9I4P83.pdf [search-result-only]. Medium (low-tier journal).
95. Sinha et al. (2024), "A Novel Approach to Enhance Campus Lost and Found Services through Integration of QR Code with Personalized Item Registration" — IEEE Xplore document 10545109 — https://ieeexplore.ieee.org/document/10545109 [search-result-only]. Medium-high.
96. "Smart Lost and Found Ecosystem for Educational Campuses: Design and…" (TensorFlow.js / MobileNet embeddings) — https://ieeexplore.ieee.org/abstract/document/11604653 [search-result-only]. Medium (IEEE Xplore ID present; authors not opened → UNVERIFIED).
97. "An Intelligent Campus Lost-and-Found System Using QR-Based Tagging and…" (SecuFind: **QR-based identification, AI-driven multimodal matching, secure claim verification**) — https://rsisinternational.org/journals/ijrsi/uploads/vol13-iss11-pg616-627-202611_pdf.pdf [search-result-only]. Medium (low-tier journal, but closest prior art).
98. "IoT Enhanced Lost and Found System in FTKEK Using QR Code Technology" — https://rsisinternational.org/journals/ijriss/uploads/vol10-iss3-pg3882-3893-202604_pdf.pdf [search-result-only]. Medium (low-tier).
99. "Uni Find: Lost and Found Objects Management System for Campus using AI Cloud Services" — https://www.researchgate.net/publication/397076181_Uni_Find_Lost_and_Found_Objects_Management_System_for_Campus_using_AI_Cloud_Services [search-result-only]. Medium.
100. "Smart Lost and Found System for Campus" — https://zenodo.org/records/18246844 [search-result-only] (explicitly frames **unclaimed items, delayed recovery, ownership disputes** as the gaps). Medium-high (Zenodo record).
101. "USTP Panaon Lost and Found Management System" (QR-based) — https://www.researchgate.net/publication/390756567 [search-result-only]. Low-medium.
102. "Generalized Zero-Shot Cross-Modal Retrieval", Dutta & Biswas, IEEE TIP 2019, DOI 10.1109/tip.2019.2923287 [Crossref]. High (venue/DOI verified; authors/venue via Crossref).

---

## Search-query log (2026-11-30)

### DuckDuckGo HTML queries (exact strings used)
- `Ring Neighbors app lost and found feature`
- `Ring Search Party Explained` (via helper query: `Ring Neighbors app lost and found feature` returned the Search Party articles)
- `Nextdoor lost and found found items feature`
- `Apple Find My network how it works precision finding`
- `Google Find Hub Android Find My Device network rollout`
- `Tile vs Apple AirTag network size comparison`
- `Samsung SmartThings Find offline finding network`
- `Uber lost item driver contact lost item fee`
- `Delta Air Tags baggage tracking lost and found`
- `Trainline lost property report item`
- `Amtrak lost and found process`
- `Airbnb lost and found policy hosts`
- `PetHub found pet QR tag shelter`
- `Pawboost lost pet recovery network`
- `Chipolo vs AirTag cross-platform tracker compatibility`
- `LNER lost property report left item train`
- `Pawmaw lost found pets platform`
- `Lost Property Office London TfL online claim system`
- `MissingX lost property system airport`
- `ReturnMe lost item return service label`
- `Boomerang lost and found app school`
- `OfficeLostProperty lost property software`
- `Penn State lost and found campus`
- `MIT lost property office how to claim`
- `Stanford lost and found card office`
- `We Return app lost items`
- `SnapLost app lost property`
- `Returnity lost item return service`
- `"lost and found" SaaS platform for business Foundly ClaimIt` → **zero results (rate-limited)**
- `university "lost and found" portal online claim campus police` → **zero results (rate-limited)**
- `"lost and found" system paper smart using machine learning`
- `Ros "Lost and Found" dataset anomaly detection road scenes paper 2017 IEEE`
- `unknown tracker alerts Apple Google detect unwanted tracking research`
- `AirTag stalking abuse research paper`
- `triplet loss face verification Schroff 2015 paper`
- `record linkage fuzzy matching Fellegi Sunter paper`
- `MinHash LSH near-duplicate detection Broder paper`
- `"smart lost and found" IoT system paper`
- `QR code lost and found system research paper`
- `Reddit r/lostandfound community rules how it works`
- `Craigslist lost and found forum found items`
- `Facebook group lost and found local community group effectiveness`
- `Craigslist anonymous email relay marketplace privacy safety` → **zero results (rate-limited)**
- `eBay anonymous email proxy buyer seller privacy` → **zero results (rate-limited)**
- `QR code lost and found sticker tag service QRCodeChimp`
- `privacy-preserving contact exchange anonymous communication research`
- `marketplace scam prevention identity verification research paper`
- `peer-to-peer marketplace safety blind escrow study`
- `pgvector open source vector search PostgreSQL GitHub`
- `TheFuzz python fuzzy string matching library GitHub Levenshtein`
- `Broder resemblance containment of documents MinHash 1997`
- `Found Animals microchip registry adopter lost pet`
- `campus bulletin board lost and found noticeboard app students`
- `craigslist email relay how it works privacy`
- `false claims stolen item resale fraud lost property`
- `secret sharing based ownership verification access control scheme`
- `Lyft lost item found item process fee`
- `"ClaimIt" lost and found app`
- `Tile network privacy stalking criticism lawsuit`
- `Life360 Tile acquisition tracker`
- `"Foundly" lost property app`
- `lost and found platform privacy qr code` (initial DDG test query)

### GitHub Search API queries
- `lost and found in:name,description web app`
- `lost-and-found django`
- `lost and found firebase`
- `lost found android app kotlin`
- `"lost and found" stars:>50`
- `lost and found machine learning image recognition stars:>20`
- `airtag OR "find my" clone app stars:>10`
- `pet lost found app stars:>30`

### Crossref REST API queries (query.bibliographic)
- `Learning Transferable Visual Models From Natural Language Supervision Radford`
- `Sentence-BERT Sentence Embeddings using Siamese BERT-Networks Reimers Gurevych`
- `The Probabilistic Relevance Framework BM25 and Beyond Robertson Zaragoza`
- `Billion-scale similarity search with GPUs Johnson Loganathan`
- `Lost and Found dataset road anomaly detection Ros`
- `Deep Learning for Person Re-identification Survey Ye Gong`
- `duplicate report detection social media disaster events`
- `image text cross-modal retrieval survey zero-shot`
- `Siamese network image retrieval`

### arXiv API queries
- `CLIP contrastive language image pre-training zero-shot`
- `lost and found object detection`
- `ti:"Learning Transferable Visual Models From Natural Language Supervision"` (returned empty; abs page fetched directly instead)
- `ti:"Lost and Found Detecting Small Road Hazards for Self-Driving Vehicles"` (returned empty; abs page fetched directly instead)
- `Billion-Scale Similarity Search with GPUs` → arXiv:1901.00275

### Semantic Scholar API (all failed)
- `lost and found system object matching deep learning`
- `CLIP contrastive language image pre-training zero-shot image retrieval`
- `Siamese networks one-shot image matching`
- `person re-identification survey deep learning`
- `near-duplicate detection MinHash LSH web`
→ **all returned: "Too Many Requests. Please wait and try again or apply for a key for higher rate limits."**

### Blocked
- Google Scholar (`scholar.google.com/scholar?q=...`) → bot-verification interstitial, no results obtained.
