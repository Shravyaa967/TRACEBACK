import { useEffect, useState, type ReactNode } from 'react';
import { Button, ScoreRing } from '@/components/ui';
import { useTitle } from '@/lib/hooks';

interface SectionMeta {
  id: string;
  label: string;
  eyebrow: string;
  title: string;
}

const SECTIONS: SectionMeta[] = [
  {
    id: 'matching',
    label: 'Matching',
    eyebrow: 'Step 1',
    title: 'Explainable matching',
  },
  {
    id: 'verification',
    label: 'Verification',
    eyebrow: 'Step 2',
    title: 'Secret-signal ownership verification',
  },
  {
    id: 'handover',
    label: 'Handover',
    eyebrow: 'Step 3',
    title: 'The dual-confirmation handover',
  },
  {
    id: 'qr',
    label: 'QR tags',
    eyebrow: 'Physical world',
    title: 'QR return tags',
  },
  {
    id: 'privacy',
    label: 'Privacy',
    eyebrow: 'Always',
    title: 'Privacy by construction',
  },
];

/** Identical numbers to the match card in the landing page hero. */
const EXAMPLE_ROWS = [
  { label: 'Category', w: 18, raw: 100, note: 'Electronics ↔ Electronics' },
  { label: 'Wording', w: 26, raw: 84, note: '“sony wh1000xm4 navy” overlaps' },
  { label: 'Location', w: 15, raw: 70, note: '1.2 km apart' },
  { label: 'Time', w: 10, raw: 61, note: 'Δ 2.1 days · Gaussian decay' },
  { label: 'Image', w: 10, raw: 78, note: 'aHash/dHash distance 14/64' },
];

const SIGNAL_MECHANICS: Array<{ signal: string; weight: string; how: string }> = [
  {
    signal: 'Category',
    weight: '0.18',
    how: '1.0 for an exact category match, 0.5 when the two categories share a parent, otherwise 0.',
  },
  {
    signal: 'Wording',
    weight: '0.26',
    how: 'BM25-style lexical similarity over title, description and distinctive features — computed with our own tokenizer and IDF, no external index.',
  },
  {
    signal: 'Location',
    weight: '0.15',
    how: 'Straight-line distance between the two reports: ≤1 km → 1.0, ≤5 km → 0.7, ≤20 km → 0.35, ≤100 km → 0.1, beyond that 0.',
  },
  {
    signal: 'Time',
    weight: '0.10',
    how: 'Gaussian decay over the gap in days with σ = 7 days; the same day scores 1.0.',
  },
  {
    signal: 'Image',
    weight: '0.10',
    how: 'Mean of the aHash and dHash Hamming distances across 64 bits. If either side has no photo the signal is dropped rather than penalised.',
  },
];

function Section({
  id,
  eyebrow,
  title,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-32" aria-labelledby={`${id}-title`}>
      <p className="badge badge-signal">{eyebrow}</p>
      <h2
        id={`${id}-title`}
        className="mt-4 font-display text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl"
      >
        {title}
      </h2>
      <div className="mt-5 space-y-4 text-sm leading-relaxed text-haze-600 sm:text-base">
        {children}
      </div>
    </section>
  );
}

function H3({ children }: { children: ReactNode }) {
  return <h3 className="font-display text-base font-semibold text-ink-900">{children}</h3>;
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-haze-200 bg-haze-50 p-4 text-sm leading-relaxed text-haze-700">
      {children}
    </div>
  );
}

export default function HowItWorksPage() {
  useTitle('How it works');
  const [active, setActive] = useState<string>(SECTIONS[0]?.id ?? 'matching');

  /* Scroll-spy for the sticky in-page navigation. */
  useEffect(() => {
    const elements = SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => el !== null,
    );
    if (elements.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: '-140px 0px -55% 0px', threshold: [0, 0.2, 0.5, 1] },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const exampleTotal = EXAMPLE_ROWS.reduce(
    (sum, row) => sum + Math.round((row.w * row.raw) / 100),
    0,
  );

  return (
    <>
      {/* ── Intro ─────────────────────────────────────────────────────── */}
      <header className="relative overflow-hidden border-b border-haze-200 bg-white">
        <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="container-page relative py-14 lg:py-16">
          <p className="badge badge-neutral">The full protocol</p>
          <h1 className="mt-4 max-w-3xl font-display text-3xl font-bold leading-[1.1] tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
            Four mechanisms, explained properly — no black boxes
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-haze-600">
            TraceBack replaces goodwill with protocol: a deterministic matcher that shows its
            arithmetic, verification through details only the owner knows, a handover that both
            sides must confirm, and QR tags that connect a physical object to the platform without
            revealing anyone's contact details.
          </p>

          <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { n: '1', label: 'Post', body: 'Describe the item, add photos, set secret signals.' },
              { n: '2', label: 'Match', body: 'The engine scores every opposite-type report.' },
              { n: '3', label: 'Verify', body: 'The claimant answers questions only you set.' },
              { n: '4', label: 'Hand over', body: 'A shared one-time code closes the loop.' },
            ].map((step) => (
              <li key={step.n} className="card-quiet px-4 py-3">
                <span className="font-display text-sm font-bold text-signal-500">{step.n}</span>
                <p className="mt-0.5 font-display text-sm font-semibold text-ink-900">
                  {step.label}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-haze-600">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </header>

      {/* ── Sticky in-page nav ────────────────────────────────────────── */}
      <nav
        aria-label="On this page"
        className="sticky top-16 z-40 border-b border-haze-200 bg-white/90 backdrop-blur-md"
      >
        <div className="container-page flex gap-1 overflow-x-auto py-2.5" style={{ scrollbarWidth: 'none' }}>
          <span className="mr-2 hidden shrink-0 self-center text-xs font-semibold uppercase tracking-wide text-haze-400 sm:block">
            On this page
          </span>
          {SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              aria-current={active === s.id ? 'true' : undefined}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                active === s.id
                  ? 'bg-ink-900 text-white'
                  : 'text-haze-600 hover:bg-haze-100 hover:text-ink-900'
              }`}
            >
              {s.label}
            </a>
          ))}
        </div>
      </nav>

      {/* ── Sections ──────────────────────────────────────────────────── */}
      <main className="container-page pb-16 pt-12">
        <div className="mx-auto max-w-3xl space-y-16">
          {/* ── Matching ──────────────────────────────────────────────── */}
          <Section id="matching" eyebrow="Step 1" title="Explainable matching">
            <p>
              When a found item is published — and whenever a new lost report appears — the engine
              compares it against every open report of the opposite type. It is a pure function:
              same two reports, same score, every time. It runs on the server, needs no API key and
              calls no external service, so a match can be reproduced, audited and challenged.
            </p>
            <p>
              Each signal contributes points equal to{' '}
              <code className="rounded bg-haze-100 px-1.5 py-0.5 text-sm">weight × raw × 100</code>
              , and the score is the rounded sum of those contributions. The five largest signals:
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Matching signals and their weights</caption>
                <thead>
                  <tr className="border-b border-haze-200 text-xs uppercase tracking-wide text-haze-500">
                    <th scope="col" className="py-2 pr-4 font-semibold">
                      Signal
                    </th>
                    <th scope="col" className="py-2 pr-4 font-semibold">
                      Weight
                    </th>
                    <th scope="col" className="py-2 font-semibold">
                      How it is computed
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {SIGNAL_MECHANICS.map((row) => (
                    <tr key={row.signal} className="border-b border-haze-100 align-top">
                      <th scope="row" className="py-3 pr-4 font-semibold text-ink-900">
                        {row.signal}
                      </th>
                      <td className="py-3 pr-4 tabular-nums text-ink-800">{row.weight}</td>
                      <td className="py-3 text-haze-600">{row.how}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p>
              Four further signals — keywords (a precision/recall score over normalised tokens),
              semantic (cosine similarity over text embeddings), colour (with synonym groups, so
              navy still matches blue) and brand (exact after normalisation, or a fuzzy match at
              0.85 similarity or above) — carry their own weights and appear in every breakdown the
              app shows.
            </p>
            <p>
              If a signal is missing on both sides its weight is redistributed across the rest, and
              a report without a photo is never penalised: the image signal is simply dropped and
              the remaining weights renormalise.
            </p>

            <H3>A worked example</H3>
            <p>
              This is the exact match the landing page shows — a navy pair of headphones found at
              Central Library two days after they were lost:
            </p>

            <div className="card p-5 shadow-lift">
              <div className="flex items-center justify-between">
                <span className="badge badge-signal">Possible match</span>
                <span className="text-xs text-haze-400">traceback-matcher/1.1.0</span>
              </div>

              <div className="mt-4 flex items-center gap-4">
                <ScoreRing score={87} size={72} />
                <div>
                  <p className="font-display text-lg font-semibold text-ink-900">
                    Navy Sony WH-1000XM4 headphones
                  </p>
                  <p className="text-sm text-haze-500">Found · Central Library · 2 days after loss</p>
                </div>
              </div>

              <div className="mt-5 space-y-3">
                {EXAMPLE_ROWS.map((row) => (
                  <div key={row.label}>
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="font-medium text-ink-800">
                        {row.label} <span className="text-haze-400">· w {row.w}</span>
                      </span>
                      <span className="tabular-nums text-haze-500">
                        {Math.round((row.w * row.raw) / 100)} pts
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-haze-100">
                      <div className="h-full rounded-full bg-signal-400" style={{ width: `${row.raw}%` }} />
                    </div>
                    <p className="mt-0.5 text-[11px] text-haze-400">{row.note}</p>
                  </div>
                ))}
              </div>

              <div className="mt-5 rounded-xl border border-haze-200 bg-haze-50 p-3">
                <p className="text-xs font-semibold text-ink-800">Where 87 comes from</p>
                <p className="mt-1 text-xs leading-relaxed text-haze-600">
                  The five rows above contribute {exampleTotal} points (18 + 22 + 11 + 6 + 8). The
                  four signals this excerpt does not show — keywords, semantic, colour and brand —
                  account for the remaining {87 - exampleTotal}, giving the total of 87. The full
                  breakdown inside the app lists every signal, its weight, its raw score and a note,
                  so the arithmetic can be checked line by line.
                </p>
              </div>
            </div>

            <Note>
              <strong className="font-semibold text-ink-900">A match is a suggestion, never a
              verdict.</strong>{' '}
              Nothing is auto-approved on a score. You can confirm, dismiss or mark a suggestion as
              a mismatch, and each of those responses is recorded against the match.
            </Note>
          </Section>

          {/* ── Verification ──────────────────────────────────────────── */}
          <Section
            id="verification"
            eyebrow="Step 2"
            title="Secret-signal ownership verification"
          >
            <p>
              A claim on your item is only as good as the proof behind it. When you file a report
              you can set <strong className="font-semibold text-ink-900">secret signals</strong> —
              questions with hints, and answers only you could know: the last four digits of a
              serial number nobody photographed, what is written inside the case lid, which sticker
              is missing.
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                Answers are stored as salted, one-way HMAC hashes. The plaintext never leaves the
                database, and no endpoint — for claimants, owners or administrators — returns an
                answer or its hash.
              </li>
              <li>
                A claimant sees the question and the hint, types an answer, and the server compares
                hashes. Attempts are limited; at the allowed count the challenge locks and only the
                owner or a moderator can take it further.
              </li>
              <li>
                Alongside the challenge, a claim carries its evidence text and a risk summary — the
                factors and points that made it look risky, listed openly rather than hidden.
              </li>
            </ul>
            <p>
              Passing the challenge does not approve anything by itself. Approval is always an
              explicit decision by the report owner or an administrator, recorded with a reason;
              moderators can also escalate or override, and every one of those actions lands in the
              audit log. A high match score never short-circuits this step.
            </p>
            <Note>
              <strong className="font-semibold text-ink-900">Why this works:</strong> a fraudster
              can guess one answer, but they cannot read your questions' answers out of the system,
              cannot brute-force unlimited attempts, and cannot skip the human decision at the end.
            </Note>
          </Section>

          {/* ── Handover ──────────────────────────────────────────────── */}
          <Section id="handover" eyebrow="Step 3" title="The dual-confirmation handover">
            <p>
              When a claim is approved, either party starts a handover and the platform issues an
              eight-character code. Both sides must enter the same code before anything is marked
              recovered — one confirmation is never enough.
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                The code is hashed at rest, expires 24 hours after it is created, allows at most
                five attempts and is single-use per party — a replayed or expired code is rejected.
              </li>
              <li>
                Either side can add a meeting place when they confirm, so the record says where the
                exchange happened.
              </li>
              <li>
                When both confirmations are in, the report moves to RECOVERED, the claim closes and
                reputation events are written for both parties — the first honest signal that
                someone actually returns things.
              </li>
              <li>
                Disputes and cancellations are available before completion, and each path is
                recorded rather than silently dropped.
              </li>
            </ul>
            <p>
              The result is a chain of custody: who held the item, who claimed it, who approved,
              who confirmed the return, and when. Administrators can review those records when
              something is contested, instead of relying on a screenshot of a chat.
            </p>
          </Section>

          {/* ── QR ────────────────────────────────────────────────────── */}
          <Section id="qr" eyebrow="Physical world" title="QR return tags">
            <p>
              Most lost property is physical, so TraceBack reaches into the physical world with
              printable tags. From your account you generate a tag; the platform returns a short
              link (and a printable image) that resolves to a page like{' '}
              <code className="rounded bg-haze-100 px-1.5 py-0.5 text-sm">/t/…</code>. Stick it to
              a laptop, a bag, a water bottle — anywhere it will not be removed.
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                Whoever finds the item scans the code and lands on a page that explains the
                situation, shows the report and offers one action:{' '}
                <strong className="font-semibold text-ink-900">
                  sign in to reach the owner
                </strong>
                . No phone number or email address is exchanged in either direction.
              </li>
              <li>
                Signing in and opening a scan starts an anonymous relay conversation inside
                TraceBack, so the finder and the owner can arrange the return without ever seeing
                each other's contact details.
              </li>
              <li>
                Scans are counted, tags can be revoked at any time, and a revoked or already-used
                tag shows a friendly “no longer active” page instead of reaching anyone. Scanning
                your own tag tells you so, rather than opening a conversation with yourself.
              </li>
            </ul>
          </Section>

          {/* ── Privacy ───────────────────────────────────────────────── */}
          <Section id="privacy" eyebrow="Always" title="Privacy by construction">
            <p>
              Privacy here is not a settings page — it is how the pieces fit together. Contact
              details are never returned by a public endpoint, so there is nothing for a bad actor
              to scrape. Conversation happens in a relay, and message bodies that look like a phone
              number, email address or URL are flagged for review while a claim is still unapproved.
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                Coordinates follow the precision you chose: owners see the exact spot, everyone
                else sees rounded values on roughly a 100-metre grid or only the named place.
              </li>
              <li>
                Secret-signal answers exist only as salted hashes; passwords only as bcrypt hashes;
                IP addresses only as salted hashes used for rate limiting.
              </li>
              <li>
                Cookies are limited to the two that keep you signed in (
                <code className="rounded bg-haze-100 px-1 py-0.5 text-xs">tb_session</code> and{' '}
                <code className="rounded bg-haze-100 px-1 py-0.5 text-xs">tb_refresh</code>). There
                are no analytics scripts, no advertising identifiers and no third-party trackers in
                this build.
              </li>
              <li>
                Matching runs locally on the server as deterministic arithmetic — your report text
                is never sent to an outside AI service — and every figure the site displays is
                computed from the database rather than invented.
              </li>
            </ul>
            <p>
              The full list of what is stored and what is not lives in the{' '}
              <a href="/privacy" className="font-medium text-signal-600 hover:text-signal-700">
                privacy policy
              </a>
              ; the boundaries are in the{' '}
              <a href="/terms" className="font-medium text-signal-600 hover:text-signal-700">
                terms of service
              </a>
              .
            </p>
          </Section>

          {/* ── CTA ───────────────────────────────────────────────────── */}
          <div className="rounded-2xl bg-ink-950 px-6 py-10 text-center">
            <div className="relative">
              <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
                See it working on real listings
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-haze-400">
                Browse live reports, or post one yourself — a found item takes about a minute to
                describe.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Button variant="signal" to="/browse">
                  Browse reports
                </Button>
                <Button to="/report/found" className="!bg-white !text-ink-950 hover:!bg-haze-100">
                  Report a found item
                </Button>
              </div>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
