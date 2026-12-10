import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Filter as FilterIcon, LayoutGrid, Map as MapIcon, Search, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAsync, useDebounced, useTitle } from '@/lib/hooks';
import {
  Button,
  EmptyState,
  ErrorState,
  PaginationBar,
  Skeleton,
  formatDate,
} from '@/components/ui';
import { ReportCard } from '@/components/ReportCard';
import type { Category, Pagination, Place, Report, ReportStatus } from '@/lib/types';

/* ── Filter option tables ──────────────────────────────────────────────── */

const PAGE_SIZE = 24;

const TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Lost and found' },
  { value: 'lost', label: 'Lost only' },
  { value: 'found', label: 'Found only' },
];

const STATUS_LABELS: Record<ReportStatus, string> = {
  DRAFT: 'Draft',
  ACTIVE: 'Active',
  MATCH_FOUND: 'Possible match',
  CLAIM_PENDING: 'Claim in review',
  UNDER_VERIFICATION: 'Verifying ownership',
  CLAIM_APPROVED: 'Claim approved',
  CLAIM_REJECTED: 'Claim declined',
  HANDOVER_PENDING: 'Handover pending',
  RECOVERED: 'Recovered',
  EXPIRED: 'Expired',
  ARCHIVED: 'Archived',
  DISPUTED: 'Disputed',
};

const STATUS_VALUES: ReportStatus[] = [
  'ACTIVE',
  'MATCH_FOUND',
  'CLAIM_PENDING',
  'UNDER_VERIFICATION',
  'CLAIM_APPROVED',
  'CLAIM_REJECTED',
  'HANDOVER_PENDING',
  'RECOVERED',
  'DISPUTED',
  'EXPIRED',
  'ARCHIVED',
];

const SORT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'recent', label: 'Newest first' },
  { value: 'relevance', label: 'Most relevant' },
  { value: 'soonest', label: 'Soonest occurred' },
];

interface Taxonomy {
  categories: Category[];
  places: Place[];
}

interface ListResponse {
  reports: Report[];
  pagination: Pagination;
}

interface Chip {
  key: string;
  label: string;
  clear: () => void;
}

/* ── Small local controls ──────────────────────────────────────────────── */

function FilterSelect({
  id,
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="select"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function ReportSkeleton() {
  return (
    <div className="card overflow-hidden" aria-hidden="true">
      <Skeleton className="aspect-[4/3] w-full rounded-none" />
      <div className="space-y-2.5 p-4">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-3/4" />
      </div>
    </div>
  );
}

/* ── Hand-rolled schematic map (no map library, no external tiles) ────── */

function CoordinatePlot({ reports, onSwitchToGrid }: { reports: Report[]; onSwitchToGrid: () => void }) {
  const coords: Array<{ report: Report; lat: number; lng: number }> = [];
  for (const report of reports) {
    const lat = report.latitude ?? report.latRounded;
    const lng = report.longitude ?? report.lngRounded;
    if (lat != null && lng != null) coords.push({ report, lat, lng });
  }

  if (coords.length === 0) {
    return (
      <EmptyState
        title="No coordinates to plot"
        description="None of the reports on this page include coordinates. The grid view shows every result regardless."
        action={
          <Button variant="primary" onClick={onSwitchToGrid}>
            Switch to grid
          </Button>
        }
        icon={<MapIcon size={22} />}
      />
    );
  }

  const W = 640;
  const H = 400;
  const PAD = 40;
  const lats = coords.map((c) => c.lat);
  const lngs = coords.map((c) => c.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const spanLat = maxLat - minLat || 1;
  const spanLng = maxLng - minLng || 1;

  const points = coords.map((c) => ({
    ...c,
    x: PAD + ((c.lng - minLng) / spanLng) * (W - PAD * 2),
    y: PAD + (1 - (c.lat - minLat) / spanLat) * (H - PAD * 2),
  }));

  const lostCount = points.filter((p) => p.report.type === 'lost').length;
  const foundCount = points.length - lostCount;

  return (
    <figure className="card p-4">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Schematic plot of ${points.length} report${
          points.length === 1 ? '' : 's'
        } with coordinates on this page: ${lostCount} lost, ${foundCount} found.`}
        className="w-full"
      >
        <defs>
          <pattern id="tb-plot-grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M40 0H0V40" fill="none" stroke="#E2E8F2" strokeWidth="1" />
          </pattern>
        </defs>
        <rect x="6" y="6" width={W - 12} height={H - 12} rx="18" fill="#F7F9FC" stroke="#E2E8F2" strokeWidth="2" />
        <rect x="6" y="6" width={W - 12} height={H - 12} rx="18" fill="url(#tb-plot-grid)" />
        {points.map((p) => (
          <circle
            key={p.report.publicId}
            cx={p.x}
            cy={p.y}
            r="7"
            fill={p.report.type === 'lost' ? '#0B1220' : '#10B981'}
            stroke="#FFFFFF"
            strokeWidth="2"
          >
            <title>{`${p.report.type === 'lost' ? 'Lost' : 'Found'}: ${p.report.title} — ${p.report.placeLabel}`}</title>
          </circle>
        ))}
      </svg>

      <figcaption className="mt-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-haze-600">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-ink-900" aria-hidden="true" /> Lost ({lostCount})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-recover-500" aria-hidden="true" /> Found ({foundCount})
          </span>
          <span>
            {points.length} of {reports.length} report{reports.length === 1 ? '' : 's'} on this page have coordinates
          </span>
        </div>
        <p className="mt-2 text-xs text-haze-400">
          Schematic plot of report coordinates. Not a geographic basemap.
        </p>
      </figcaption>
    </figure>
  );
}

/* ── Page ──────────────────────────────────────────────────────────────── */

export default function BrowsePage() {
  useTitle('Browse reports');
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();

  const type = searchParams.get('type') ?? '';
  const category = searchParams.get('category') ?? '';
  const placeId = searchParams.get('placeId') ?? '';
  const status = searchParams.get('status') ?? '';
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const sort = searchParams.get('sort') ?? 'recent';
  const rawPage = Number.parseInt(searchParams.get('page') ?? '1', 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const q = searchParams.get('q') ?? '';
  const mineActive = searchParams.get('mine') === 'true' && user !== null;

  const [queryInput, setQueryInput] = useState(q);
  // When a chip or a back/forward navigation changes the URL's q, the box
  // follows. Comparing during render is React's documented alternative to a
  // synchronous setState inside an effect.
  const [lastQ, setLastQ] = useState(q);
  if (q !== lastQ) {
    setLastQ(q);
    setQueryInput(q);
  }
  const debouncedQuery = useDebounced(queryInput, 400);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState<'grid' | 'map'>('grid');

  const updateParams = useCallback(
    (patch: Record<string, string | null>, options?: { replace?: boolean }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            if (value === null || value === '') next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: options?.replace ?? false },
      );
    },
    [setSearchParams],
  );

  /* Debounced search box → URL (shareable, and the URL stays the source of truth). */
  useEffect(() => {
    if (debouncedQuery === q) return;
    updateParams({ q: debouncedQuery || null, page: null }, { replace: true });
  }, [debouncedQuery, q, updateParams]);

  const list = useAsync<ListResponse>(
    (signal) =>
      api.get('/api/v1/reports', {
        query: {
          type: type || undefined,
          category: category || undefined,
          q: q || undefined,
          placeId: placeId || undefined,
          status: status || undefined,
          from: from || undefined,
          to: to || undefined,
          sort,
          page,
          limit: PAGE_SIZE,
          mine: mineActive ? true : undefined,
        },
        signal,
      }),
    [type, category, q, placeId, status, from, to, sort, page, mineActive],
  );

  const taxonomy = useAsync<Taxonomy>(async (signal) => {
    const [cats, pls] = await Promise.all([
      api.get<{ categories: Category[] }>('/api/v1/categories', { signal }),
      api.get<{ places: Place[] }>('/api/v1/places', { signal }),
    ]);
    return { categories: cats.categories ?? [], places: pls.places ?? [] };
  }, []);

  const { data, loading, error, reload } = list;
  const pagination = data?.pagination;
  const reports = data?.reports ?? [];

  const clearAll = useCallback(() => {
    setQueryInput('');
    setSearchParams(new URLSearchParams());
  }, [setSearchParams]);

  const chips = useMemo<Chip[]>(() => {
    const out: Chip[] = [];
    if (type) {
      out.push({
        key: 'type',
        label: type === 'lost' ? 'Lost only' : 'Found only',
        clear: () => updateParams({ type: null, page: null }),
      });
    }
    if (category) {
      const label =
        taxonomy.data?.categories.find((c) => c.slug === category)?.label ?? category;
      out.push({
        key: 'category',
        label: `Category: ${label}`,
        clear: () => updateParams({ category: null, page: null }),
      });
    }
    if (q) {
      out.push({
        key: 'q',
        label: `Search: “${q}”`,
        clear: () => {
          setQueryInput('');
          updateParams({ q: null, page: null });
        },
      });
    }
    if (placeId) {
      const label = taxonomy.data?.places.find((p) => p.id === placeId)?.name ?? placeId;
      out.push({
        key: 'placeId',
        label: `Place: ${label}`,
        clear: () => updateParams({ placeId: null, page: null }),
      });
    }
    if (status) {
      const label = STATUS_LABELS[status as ReportStatus] ?? status;
      out.push({
        key: 'status',
        label: `Status: ${label}`,
        clear: () => updateParams({ status: null, page: null }),
      });
    }
    if (from) {
      out.push({
        key: 'from',
        label: `From ${formatDate(from)}`,
        clear: () => updateParams({ from: null, page: null }),
      });
    }
    if (to) {
      out.push({
        key: 'to',
        label: `Until ${formatDate(to)}`,
        clear: () => updateParams({ to: null, page: null }),
      });
    }
    if (mineActive) {
      out.push({ key: 'mine', label: 'Only my reports', clear: () => updateParams({ mine: null, page: null }) });
    }
    if (sort !== 'recent') {
      const label = SORT_OPTIONS.find((s) => s.value === sort)?.label ?? sort;
      out.push({ key: 'sort', label: `Sorted by ${label.toLowerCase()}`, clear: () => updateParams({ sort: null, page: null }) });
    }
    return out;
  }, [type, category, q, placeId, status, from, to, mineActive, sort, taxonomy.data, updateParams]);

  const summary = loading
    ? 'Loading reports…'
    : error
      ? 'Reports could not be loaded'
      : pagination
        ? `${pagination.total} report${pagination.total === 1 ? '' : 's'}${
            pagination.pages > 1 ? ` · page ${page} of ${pagination.pages}` : ''
          }`
        : '';

  const goToPage = (next: number) => {
    updateParams({ page: String(next) });
    document.getElementById('browse-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const categoryOptions = [
    { value: '', label: 'Any category' },
    ...(taxonomy.data?.categories ?? []).map((c) => ({ value: c.slug, label: c.label })),
  ];
  const placeOptions = [
    { value: '', label: 'Any place' },
    ...(taxonomy.data?.places ?? []).map((p) => ({ value: p.id, label: p.name })),
  ];
  const statusOptions = [
    { value: '', label: 'Any status' },
    ...STATUS_VALUES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
  ];

  return (
    <div className="container-page py-8 lg:py-10">
      {/* ── Page header ─────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="badge badge-signal">
            <span className="h-1.5 w-1.5 rounded-full bg-signal-500" aria-hidden="true" /> Public listings
          </p>
          <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl">
            Browse reports
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-haze-600">
            Every lost and found report on TraceBack. Filters live in the URL — copy the address
            bar to share exactly what you are seeing.
          </p>
        </div>
        <Button variant="signal" to="/report/found">
          Report a found item
        </Button>
      </div>

      {/* ── Body ────────────────────────────────────────────────────── */}
      <div className="mt-8 grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* Filter rail */}
        <div>
          <div className="mb-3 lg:hidden">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-expanded={filtersOpen}
              aria-controls="browse-filters"
              onClick={() => setFiltersOpen((v) => !v)}
            >
              <FilterIcon size={14} aria-hidden="true" />
              {filtersOpen ? 'Hide filters' : 'Filters'}
              {chips.length > 0 ? ` (${chips.length})` : ''}
            </button>
          </div>

          <aside
            id="browse-filters"
            className={`${filtersOpen ? 'block' : 'hidden'} lg:block`}
            aria-label="Report filters"
          >
            <div className="card-quiet space-y-4 p-4 lg:sticky lg:top-20">
              <div className="flex items-center justify-between gap-2">
                <p className="panel-title">Filters</p>
                {chips.length > 0 ? (
                  <button
                    type="button"
                    className="text-xs font-semibold text-signal-600 hover:text-signal-700"
                    onClick={clearAll}
                  >
                    Clear all
                  </button>
                ) : null}
              </div>

              <div className="field">
                <label className="label" htmlFor="browse-q">
                  Search
                </label>
                <div className="relative">
                  <Search
                    size={15}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-haze-400"
                  />
                  <input
                    id="browse-q"
                    type="search"
                    className="input !pl-9"
                    placeholder="Title, description, brand…"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                  />
                </div>
              </div>

              <FilterSelect
                id="browse-type"
                label="Looking for"
                value={type}
                options={TYPE_OPTIONS}
                onChange={(v) => updateParams({ type: v || null, page: null })}
              />

              <FilterSelect
                id="browse-category"
                label="Category"
                value={category}
                options={categoryOptions}
                disabled={taxonomy.loading}
                onChange={(v) => updateParams({ category: v || null, page: null })}
              />

              <FilterSelect
                id="browse-place"
                label="Place"
                value={placeId}
                options={placeOptions}
                disabled={taxonomy.loading}
                onChange={(v) => updateParams({ placeId: v || null, page: null })}
              />

              <FilterSelect
                id="browse-status"
                label="Status"
                value={status}
                options={statusOptions}
                onChange={(v) => updateParams({ status: v || null, page: null })}
              />

              <div className="grid grid-cols-2 gap-3">
                <div className="field">
                  <label className="label" htmlFor="browse-from">
                    From
                  </label>
                  <input
                    id="browse-from"
                    type="date"
                    className="input"
                    value={from}
                    onChange={(e) => updateParams({ from: e.target.value || null, page: null })}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="browse-to">
                    Until
                  </label>
                  <input
                    id="browse-to"
                    type="date"
                    className="input"
                    value={to}
                    onChange={(e) => updateParams({ to: e.target.value || null, page: null })}
                  />
                </div>
              </div>

              {user ? (
                <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-800">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-haze-300 accent-signal-500"
                    checked={mineActive}
                    onChange={(e) => updateParams({ mine: e.target.checked ? 'true' : null, page: null })}
                  />
                  Only my reports
                </label>
              ) : (
                <p className="hint">Sign in to filter down to your own reports.</p>
              )}

              {taxonomy.error ? (
                <p className="error-text" role="alert">
                  Filter lists could not be loaded. {taxonomy.error}
                </p>
              ) : null}
            </div>
          </aside>
        </div>

        {/* Results */}
        <section id="browse-results" className="scroll-mt-24" aria-label="Search results">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="panel-title">Results</h2>
              <p className="mt-1 text-sm text-haze-600" aria-live="polite">
                {summary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="browse-sort" className="text-xs font-medium text-haze-500">
                  Sort
                </label>
                <select
                  id="browse-sort"
                  className="select w-auto"
                  value={sort}
                  onChange={(e) =>
                    updateParams({ sort: e.target.value === 'recent' ? null : e.target.value, page: null })
                  }
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div
                className="flex overflow-hidden rounded-xl border border-haze-200"
                role="group"
                aria-label="Result view"
              >
                <button
                  type="button"
                  aria-pressed={view === 'grid'}
                  onClick={() => setView('grid')}
                  className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors ${
                    view === 'grid' ? 'bg-ink-900 text-white' : 'bg-white text-haze-600 hover:bg-haze-50'
                  }`}
                >
                  <LayoutGrid size={14} aria-hidden="true" /> Grid
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'map'}
                  onClick={() => setView('map')}
                  className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors ${
                    view === 'map' ? 'bg-ink-900 text-white' : 'bg-white text-haze-600 hover:bg-haze-50'
                  }`}
                >
                  <MapIcon size={14} aria-hidden="true" /> Map
                </button>
              </div>
            </div>
          </div>

          {chips.length > 0 ? (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Active filters">
              {chips.map((chip) => (
                <li key={chip.key}>
                  <button
                    type="button"
                    className="badge badge-signal gap-1.5 opacity-90 hover:opacity-100"
                    onClick={chip.clear}
                    aria-label={`Remove filter: ${chip.label}`}
                  >
                    {chip.label}
                    <X size={11} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mt-5">
            {loading ? (
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <ReportSkeleton key={i} />
                ))}
              </div>
            ) : error ? (
              <ErrorState title="We could not load these reports" message={error} onRetry={reload} />
            ) : reports.length === 0 ? (
              <EmptyState
                icon={<Search size={22} />}
                title="No reports match these filters"
                description="Try removing a filter or searching for a broader term. New reports appear here the moment they are posted."
                action={
                  <Button variant="primary" onClick={clearAll}>
                    Clear filters
                  </Button>
                }
              />
            ) : view === 'grid' ? (
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {reports.map((report) => (
                  <ReportCard key={report.publicId} report={report} />
                ))}
              </div>
            ) : (
              <CoordinatePlot reports={reports} onSwitchToGrid={() => setView('grid')} />
            )}
          </div>

          {!loading && !error && pagination ? (
            <div className="mt-6">
              <PaginationBar
                page={pagination.page}
                pages={pagination.pages}
                total={pagination.total}
                onChange={goToPage}
              />
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
