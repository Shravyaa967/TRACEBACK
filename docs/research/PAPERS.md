# TraceBack — 10 Most Relevant Academic Papers

**Compiled:** 2026-11-30 · Sources: DuckDuckGo HTML search, Crossref REST API, arXiv (API + abs pages), direct page fetches.
Verification tags match [`REFERENCES.md`](REFERENCES.md). No paper below was invented — each was seen in a search/API result during the original research session.

---

1. **"AirTag-Facilitated Stalking Protection: Evaluating Unwanted Tracking Notifications and Tracker Locating Features"**
   - **Authors:** Dañiel Gerhardt, Matthias Fassl, Carolyn Guthoff, Adrian Dabrowski, Katharina Krombholz
   - **Year / Venue:** 2025 · USENIX Security Symposium (USENIX Security '25)
   - **URL:** https://www.usenix.org/system/files/usenixsecurity25-gerhardt.pdf (record page, **[verified-fetched]**: https://cispa.de/en/research/publications/84791-airtag-facilitated-stalking-protection-evaluating-unwanted-tracking-notifications-and-tracker-locating-features)
   - **Relevance:** Empirical proof that crowd-tracker anti-abuse designs fail unevenly (notifications significantly more reliable/timely on iOS than Android, N=50; deception study N=19; many users ignored warnings) — the privacy threat model TraceBack's tags and relay must avoid.

2. **"Lost and Found: Detecting Small Road Hazards for Self-Driving Vehicles"**
   - **Authors:** Peter Pinggera, Sebastian Ramos, Stefan Gehrig, Uwe Franke, Carsten Rother, Rudolf Mester
   - **Year / Venue:** 2016 · IROS 2016 (IEEE/RSJ International Conference on Intelligent Robots and Systems), arXiv:1609.04653
   - **URL:** https://arxiv.org/abs/1609.04653 **[verified-fetched]**
   - **Relevance:** The origin of the "Lost and Found" dataset — a **road-obstacle/anomaly dataset, unrelated to person-item lost & found**; clarifies the disambiguation so TraceBack's literature review does not conflate the two.

3. **"Learning Transferable Visual Models From Natural Language Supervision" (CLIP)**
   - **Authors:** Alec Radford, Jong Wook Kim, Chris Hallacy, Aditya Ramesh, Gabriel Goh, Sandhini Agarwal, Girish Sastry, Amanda Askell, Pamela Mishkin, Jack Clark, Gretchen Krueger, Ilya Sutskever
   - **Year / Venue:** 2021 · arXiv:2103.00020
   - **URL:** https://arxiv.org/abs/2103.00020 **[verified-fetched]**
   - **Relevance:** Zero-shot image–text matching backbone for matching a user's description/photo of an untagged lost item against found-item records without per-category training data.

4. **"Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks"**
   - **Authors:** Nils Reimers, Iryna Gurevych
   - **Year / Venue:** 2019 · EMNLP-IJCNLP 2019 · DOI 10.18653/v1/d19-1410 (10,792 citations per Crossref)
   - **URL:** https://doi.org/10.18653/v1/d19-1410 [Crossref API; search-result-only]
   - **Relevance:** Efficient bi-encoder semantic similarity for lost/found descriptions — the text-side retriever in TraceBack's dual-tower (embedding + BM25) fusion.

5. **"The Probabilistic Relevance Framework: BM25 and Beyond"**
   - **Authors:** Stephen Robertson, Hugo Zaragoza
   - **Year / Venue:** 2009 · Foundations and Trends in Information Retrieval · DOI 10.1561/1500000019 (2,947 citations)
   - **URL:** Crossref record (DOI above) [search-result-only]
   - **Relevance:** The lexical baseline every TraceBack matching benchmark must beat; anchors the BM25 half of the hybrid retrieval pipeline.

6. **"Billion-Scale Similarity Search with GPUs" (FAISS)**
   - **Authors:** Jeff Johnson, Matthijs Douze, Hervé Jégou
   - **Year / Venue:** 2019/2021 · IEEE Transactions on Big Data · DOI 10.1109/TBDATA.2019.2921572; arXiv:1901.00275
   - **URL:** https://arxiv.org/abs/1901.00275 [Crossref + arXiv API; search-result-only]
   - **Relevance:** Approximate nearest-neighbour index that makes embedding-based matching of thousands of lost/found reports feasible at interactive latency (TraceBack would use FAISS or pgvector).

7. **"FaceNet: A Unified Embedding for Face Recognition and Clustering"**
   - **Authors:** Florian Schroff, Dmitry Kalenichenko, James Philbin
   - **Year / Venue:** 2015 · CVPR 2015 · arXiv:1503.03832
   - **URL:** https://arxiv.org/abs/1503.03832 [search-result-only]
   - **Relevance:** Origin of **triplet loss** — the training objective behind metric-learning embeddings for item matching (person re-ID as the closest analogous problem class).

8. **"A Theory for Record Linkage"**
   - **Authors:** Ivan P. Fellegi, Alan B. Sunter
   - **Year / Venue:** 1969 · Journal of the American Statistical Association (JASA)
   - **URL:** PDF https://www.cs.cornell.edu/~shmat/courses/cs6434/fellegi-sunter.pdf and https://www2.stat.duke.edu/~rcs46/linkage/presentations/01-baiLi_FelleigSunter1969.pdf [search-result-only]
   - **Relevance:** Probabilistic framework for deciding whether two records refer to the same entity — the theory behind merging duplicate lost reports and linking a lost claim to a found record.

9. **"On the Resemblance and Containment of Documents"**
   - **Authors:** Andrei Broder
   - **Year / Venue:** 1997 · Compression and Complexity of Sequences 1997 (ACM DL 10.5555/829502.830043)
   - **URL:** PDF https://www.cs.princeton.edu/courses/archive/spring13/cos598C/broder97resemblance.pdf ; ACM https://dl.acm.org/doi/10.5555/829502.830043 [search-result-only]
   - **Relevance:** Foundation of **MinHash** — used by TraceBack for near-duplicate detection of repeated lost/found posts before matching.

10. **"Fast near-duplicate detection from image streams on online social media during disaster events"**
    - **Authors:** Ashish Kumar Layek, Akash Gupta, Saptarshi Ghosh
    - **Year / Venue:** 2016 · IEEE INDICON 2016 · DOI 10.1109/indicon.2016.7839137 (13 citations)
    - **URL:** Crossref record (DOI above) [search-result-only]
    - **Relevance:** Closest prior art for **duplicate report detection** on user-submitted posts — the domain closest to TraceBack's lost/found deduplication requirement.

---

### Honourable mentions (also seen in results, domain-specific)

- SmartFind: "AI Based Lost Item Finder in College/Office Campuses" — SSRN — https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6483219 [search-result-only]
- Dhanawardhana et al., "Enhancing Lost and Found Systems with Multi-Modal Deep Learning: Integrating SBERT and Siamese Networks for Improved Semantic Matching" — ResearchGate — https://www.researchgate.net/publication/392011971_Enhancing_Lost_and_Found_Systems_with_Multi-Modal_Deep_Learning_Integrating_SBERT_and_Siamese_Networks_for_Improved_Semantic_Matching [search-result-only; authors beyond first UNVERIFIED]
- Sinha et al., "A Novel Approach to Enhance Campus Lost and Found Services through Integration of QR Code with Personalized Item Registration" — IEEE Xplore — https://ieeexplore.ieee.org/document/10545109 [search-result-only]
- "An Intelligent Campus Lost-and-Found System Using QR-Based Tagging and…" (SecuFind) — IJRSI — https://rsisinternational.org/journals/ijrsi/uploads/vol13-iss11-pg616-627-202611_pdf.pdf [search-result-only]
- "Smart Lost and Found Ecosystem for Educational Campuses: Design and…" — IEEE Xplore — https://ieeexplore.ieee.org/abstract/document/11604653 [search-result-only; authors UNVERIFIED]
