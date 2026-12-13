import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Eye,
  Handshake,
  MapPin,
  QrCode,
  ScanLine,
  Sparkles,
  Target,
  Workflow,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Button, ScoreRing, SmartImage } from '@/components/ui';
import { useTitle } from '@/lib/hooks';

interface PublicStats {
  lostCount: number;
  foundCount: number;
  recoveredCount: number;
  activeCount: number;
  matchCount: number;
  userCount: number;
  avgHoursToRecovery: number | null;
}

interface Featured {
  publicId: string;
  title: string;
  type: 'lost' | 'found';
  placeLabel: string;
  primaryImage: string | null;
  categoryLabel: string | null;
}

const PROBLEM_POINTS = [
  'Notice boards are fragmented, physical and invisible to anyone outside the building.',
  'Group chats and social posts are noisy — one scroll and your post is gone forever.',
  'Existing apps are simple listing boards with no matching, no verification and no trust.',
  'Handing an item to a stranger involves exchanging a phone number you would rather not share.',
  'There is no record of who held an item, when, or what condition it was in.',
];

const STEPS = [
  {
    icon: Target,
    title: 'Post in 60 seconds',
    body: 'Describe what you lost or found — photos, category, place and time. A QR tag can be printed for the physical item.',
  },
  {
    icon: Sparkles,
    title: 'Get matched, not searched',
    body: 'The matcher scores every opposite-type report on category, text, colour, brand, place, time and image — and shows you exactly why.',
  },
  {
    icon: BadgeCheck,
    title: 'Prove you own it',
    body: 'The owner sets secret signals only they know. The claimant answers privately — no answer is ever stored or shown back.',
  },
  {
    icon: Handshake,
    title: 'Hand it over safely',
    body: 'A shared one-time code, confirmed by both sides, records the return with full chain of custody.',
  },
];

const NOVELTIES = [
  {
    icon: Sparkles,
    title: 'Explainable matching',
    body: 'Every suggestion carries a per-signal breakdown — you can see that 26% came from wording, 15% from proximity, 10% from time.',
  },
  {
    icon: Eye,
    title: 'Secret signals',
    body: 'Ownership verification through details only the real owner could know. Answers are HMAC-hashed and never returned by any API.',
  },
  {
    icon: QrCode,
    title: 'QR return tags',
    body: 'Print a tag, attach it to the item. A finder scans it and reaches the owner anonymously — no phone numbers exchanged.',
  },
  {
    icon: ScanLine,
    title: 'Anonymous relay chat',
    body: 'Contact details stay hidden until both sides agree. Patterns that look like a phone number or email are held back for review.',
  },
  {
    icon: Workflow,
    title: 'Dual-confirmation handover',
    body: 'Both parties enter the same one-time code. Only then does the report move to RECOVERED and the chain of custody close.',
  },
  {
    icon: MapPin,
    title: 'Hotspot analytics',
    body: 'Administrators see where items actually disappear, computed from real report aggregates — no invented numbers.',
  },
];

export default function LandingPage() {
  useTitle('');
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [featured, setFeatured] = useState<Featured[]>([]);

  useEffect(() => {
    let alive = true;
    api
      .get<{ stats: PublicStats }>('/api/v1/public/stats')
      .then((d) => {
        if (alive) setStats(d.stats);
      })
      .catch(() => undefined);
    api
      .get<{ reports: Featured[] }>('/api/v1/public/featured')
      .then((d) => {
        if (alive) setFeatured(d.reports ?? []);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const statItems = stats
    ? [
        { label: 'Lost reports', value: stats.lostCount },
        { label: 'Found reports', value: stats.foundCount },
        { label: 'Recovered', value: stats.recoveredCount, tone: 'good' as const },
        { label: 'Active listings', value: stats.activeCount },
      ]
    : null;

  return (
    <>
      {/* ── Hero ───────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden border-b border-haze-200 bg-white">
        <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-signal-100 blur-3xl opacity-70" aria-hidden="true" />
        <div className="pointer-events-none absolute -left-24 top-40 h-72 w-72 rounded-full bg-recover-100 blur-3xl opacity-60" aria-hidden="true" />

        <div className="container-page relative grid items-center gap-10 py-16 lg:grid-cols-2 lg:py-24">
          <div className="animate-rise">
            <span className="badge badge-signal">
              <span className="h-1.5 w-1.5 rounded-full bg-signal-500" /> Privacy-first · Explainable · Real
            </span>
            <h1 className="mt-5 font-display text-4xl font-bold leading-[1.06] tracking-tight text-ink-950 sm:text-5xl lg:text-6xl">
              Lost in the world.
              <br />
              <span className="text-signal-500">Found</span> through connection.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-haze-600 sm:text-lg">
              TraceBack matches what you lost with what someone else found — using an explainable
              scoring engine, secret-signal ownership verification, QR return tags and a
              dual-confirmation handover protocol. Your contact details never leave your control.
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Button variant="signal" to="/quick-report" size="md">
                I found something <ArrowRight size={16} />
              </Button>
              <Button variant="primary" to="/quick-report?type=lost">
                I lost something
              </Button>
              <Button to="/browse">Browse reports</Button>
            </div>

            {statItems ? (
              <dl className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {statItems.map((s) => (
                  <div key={s.label} className="rounded-xl border border-haze-200 bg-white/70 px-3 py-3 backdrop-blur">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-haze-500">{s.label}</dt>
                    <dd className={`font-display text-xl font-bold ${s.tone === 'good' ? 'text-recover-600' : 'text-ink-900'}`}>
                      {s.value}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="mt-10 text-sm text-haze-400">Loading live figures…</p>
            )}
            <p className="mt-3 text-xs text-haze-400">
              Live aggregates from the database — never fabricated.
              {stats?.avgHoursToRecovery != null && stats.avgHoursToRecovery > 0
                ? stats.avgHoursToRecovery < 1
                  ? ` Average time to recovery: under ${Math.max(1, Math.round(stats.avgHoursToRecovery * 60))} minute(s).`
                  : ` Average time to recovery: ${Math.round(stats.avgHoursToRecovery)} hours.`
                : ''}
            </p>
          </div>

          {/* Hero visual — a real match card mock */}
          <div className="relative animate-rise">
            <div className="card mx-auto max-w-md p-5 shadow-lift">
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
                  <p className="text-sm text-haze-500">
                    Found · Central Library · 2 days after loss
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-3">
                {[
                  { label: 'Category', w: 18, raw: 100, note: 'Electronics ↔ Electronics' },
                  { label: 'Wording', w: 26, raw: 84, note: '“sony wh1000xm4 navy” overlaps' },
                  { label: 'Location', w: 15, raw: 70, note: '1.2 km apart' },
                  { label: 'Time', w: 10, raw: 61, note: 'Δ 2.1 days · Gaussian decay' },
                  { label: 'Image', w: 10, raw: 78, note: 'aHash/dHash distance 14/64' },
                ].map((row) => (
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
                <p className="text-xs font-semibold text-ink-800">Why we are showing this</p>
                <p className="mt-1 text-xs leading-relaxed text-haze-600">
                  No black box. Each signal's weight and raw score is published so a claimant can
                  challenge a suggestion and an administrator can audit it.
                </p>
              </div>
            </div>

            <div className="absolute -bottom-6 -left-4 hidden rotate-[-4deg] rounded-xl border border-haze-200 bg-white px-3 py-2 shadow-card sm:block">
              <p className="text-[11px] font-semibold text-ink-800">Owner sets 5 secret signals</p>
              <p className="text-[11px] text-haze-500">Answers hashed · never returned by the API</p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Problem ───────────────────────────────────────────────────── */}
      <section className="container-page py-16">
        <div className="max-w-2xl">
          <p className="badge badge-neutral">The problem</p>
          <h2 className="mt-4 font-display text-3xl font-bold tracking-tight text-ink-950">
            Losing something is bad. Not getting it back is worse.
          </h2>
          <p className="mt-4 text-haze-600">
            Lost & found today runs on fragmented notice boards, dying group-chat messages and
            goodwill. There is no matching, no proof of ownership and no record of the handover.
          </p>
        </div>

        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PROBLEM_POINTS.map((p, i) => (
            <li key={p} className="card p-5">
              <span className="font-display text-2xl font-bold text-signal-500">{String(i + 1).padStart(2, '0')}</span>
              <p className="mt-2 text-sm leading-relaxed text-haze-600">{p}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* ── How it works ───────────────────────────────────────────────── */}
      <section className="border-y border-haze-200 bg-white">
        <div className="container-page py-16">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-xl">
              <p className="badge badge-signal">How it works</p>
              <h2 className="mt-4 font-display text-3xl font-bold tracking-tight text-ink-950">
                Four steps from lost to returned
              </h2>
            </div>
            <Link to="/how-it-works" className="btn btn-ghost btn-sm">
              Read the full protocol <ArrowRight size={15} />
            </Link>
          </div>

          <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="card relative p-5">
                <span className="absolute right-4 top-4 font-display text-sm font-bold text-haze-300">
                  {i + 1}
                </span>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink-900 text-signal-400">
                  <s.icon size={19} />
                </div>
                <h3 className="mt-4 font-display font-semibold text-ink-900">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-haze-600">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── Novelty ────────────────────────────────────────────────────── */}
      <section className="container-page py-16">
        <div className="max-w-2xl">
          <p className="badge badge-neutral">What makes this different</p>
          <h2 className="mt-4 font-display text-3xl font-bold tracking-tight text-ink-950">
            Six mechanisms other platforms do not ship
          </h2>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {NOVELTIES.map((n) => (
            <div key={n.title} className="card p-5 transition-shadow hover:shadow-lift">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-signal-100 text-signal-600">
                <n.icon size={19} />
              </div>
              <h3 className="mt-4 font-display font-semibold text-ink-900">{n.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-haze-600">{n.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Featured ───────────────────────────────────────────────────── */}
      {featured.length > 0 ? (
        <section className="border-t border-haze-200 bg-white">
          <div className="container-page py-16">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="badge badge-signal">Live now</p>
                <h2 className="mt-3 font-display text-2xl font-bold text-ink-950">
                  Recently reported
                </h2>
              </div>
              <Link to="/browse" className="btn btn-ghost btn-sm">
                View all <ArrowRight size={15} />
              </Link>
            </div>
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {featured.slice(0, 6).map((r) => (
                <Link key={r.publicId} to={`/reports/${r.publicId}`} className="card group overflow-hidden">
                  <SmartImage src={r.primaryImage} alt={r.title} className="transition-transform duration-300 group-hover:scale-[1.03]" />
                  <div className="p-4">
                    <div className="flex items-center gap-2">
                      <span className={r.type === 'lost' ? 'badge bg-ink-900 text-white' : 'badge bg-recover-100 text-recover-700'}>
                        {r.type === 'lost' ? 'Lost' : 'Found'}
                      </span>
                      {r.categoryLabel ? <span className="badge badge-neutral">{r.categoryLabel}</span> : null}
                    </div>
                    <p className="mt-2 line-clamp-2 font-medium text-ink-900">{r.title}</p>
                    <p className="mt-1 flex items-center gap-1 text-xs text-haze-500">
                      <MapPin size={12} /> {r.placeLabel}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* ── CTA ───────────────────────────────────────────────────────── */}
      <section className="container-page pb-4 pt-4">
        <div className="relative overflow-hidden rounded-2xl bg-ink-950 px-6 py-12 text-center sm:px-12">
          <div className="grid-bg absolute inset-0 opacity-40" aria-hidden="true" />
          <div className="relative">
            <h2 className="font-display text-3xl font-bold text-white">
              Someone is looking for exactly what you are holding.
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-haze-400">
              Post it in under a minute. TraceBack does the searching, verifies the claimant and
              records the return — while your contact details stay yours.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Button variant="signal" to="/register">
                Create a free account
              </Button>
              <Button to="/quick-report" className="!bg-white !text-ink-950 hover:!bg-haze-100">
                Report a found item
              </Button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
