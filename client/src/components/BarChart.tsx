/**
 * Dependency-free chart primitives for the TraceBack admin console.
 *
 * No charting library: every visual is plain SVG so the bundle stays small and
 * every chart ships a text alternative (a visually hidden table, or a <title>
 * per mark) for screen readers.
 */

export interface BarDatum {
  /** Row label. Consecutive identical labels are grouped under one label. */
  label: string;
  value: number;
  /** Fill colour for this datum — defaults to the chart accent. */
  color?: string;
}

export interface BarChartProps {
  data: BarDatum[];
  /** Height of each bar in pixels. */
  height?: number;
  /** Formats the number shown next to each bar (and in the table fallback). */
  formatValue?: (value: number) => string;
  /** Default fill colour. */
  accent?: string;
  /** Accessible name for the chart and caption of the table fallback. */
  title?: string;
}

function safe(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/** Horizontal bar chart with a visually hidden table fallback. */
export function BarChart({
  data,
  height = 18,
  formatValue,
  accent = '#0B1220',
  title,
}: BarChartProps) {
  if (data.length === 0) {
    return <p className="hint">No data to chart yet.</p>;
  }

  const format = formatValue ?? ((value: number) => String(value));
  const max = data.reduce((peak, d) => Math.max(peak, safe(d.value)), 0);

  return (
    <div>
      <div aria-hidden="true">
        {data.map((d, i) => {
          const prev = i > 0 ? data[i - 1] : undefined;
          const showLabel = i === 0 || !prev || prev.label !== d.label;
          const value = safe(d.value);
          const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
          const fill = d.color ?? accent;
          return (
            <div key={`${d.label}-${i}`} className="flex items-center gap-3 py-1">
              <span className="w-24 shrink-0 truncate text-right text-xs text-haze-600 sm:w-36">
                {showLabel ? d.label : ''}
              </span>
              <span className="min-w-0 flex-1">
                <svg className="block w-full" width="100%" height={height} role="presentation">
                  <title>{`${d.label}: ${format(value)}`}</title>
                  <rect x="0" y="0" width="100%" height={height} rx={height / 2} fill="#E2E8F2" />
                  <rect x="0" y="0" width={`${pct}%`} height={height} rx={height / 2} fill={fill} />
                </svg>
              </span>
              <span className="w-16 shrink-0 text-right text-xs tabular-nums text-ink-800">
                {format(value)}
              </span>
            </div>
          );
        })}
      </div>

      <table className="sr-only">
        <caption>{title ?? 'Chart values'}</caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Value</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d, i) => (
            <tr key={`${d.label}-${i}`}>
              <th scope="row">{d.label}</th>
              <td>{format(safe(d.value))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Tiny trend line with a baseline — used for the last-30-days series. */
export function Sparkline({
  values,
  height = 44,
  title,
}: {
  values: number[];
  height?: number;
  title?: string;
}) {
  const points = values.filter((v) => Number.isFinite(v));
  if (points.length === 0) {
    return <p className="hint">No data to chart yet.</p>;
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min;
  const count = points.length;
  const coords = points
    .map((v, i) => {
      const x = count === 1 ? 50 : (i / (count - 1)) * 100;
      const y = span === 0 ? 50 : 100 - ((v - min) / span) * 100;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');

  return (
    <svg
      className="block w-full"
      width="100%"
      height={height}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      role="img"
    >
      <title>{title ?? 'Trend over time'}</title>
      <line
        x1="0"
        y1="100"
        x2="100"
        y2="100"
        stroke="#E2E8F2"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      <polyline
        points={coords}
        fill="none"
        stroke="#0B1220"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export interface HeatPoint {
  lat: number;
  lng: number;
  count: number;
}

/**
 * Schematic density plot: points are normalised onto a plain grid, radius grows
 * with √count and colour intensity scales with the busiest point. It is
 * deliberately *not* a map — no basemap, no projection claims.
 */
export function HeatGrid({ points, size = 300 }: { points: HeatPoint[]; size?: number }) {
  const valid = points.filter(
    (p) =>
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lng) &&
      Number.isFinite(p.count) &&
      p.count > 0,
  );
  if (valid.length === 0) {
    return <p className="hint">No coordinate data to plot yet.</p>;
  }

  const lats = valid.map((p) => p.lat);
  const lngs = valid.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const spanLat = maxLat - minLat;
  const spanLng = maxLng - minLng;
  const maxCount = valid.reduce((peak, p) => Math.max(peak, p.count), 1);
  const minCount = valid.reduce((floor, p) => Math.min(floor, p.count), maxCount);

  const pad = size * 0.12;
  const inner = size - pad * 2;
  const x = (lng: number) => pad + (spanLng === 0 ? 0.5 : (lng - minLng) / spanLng) * inner;
  const y = (lat: number) => pad + (spanLat === 0 ? 0.5 : 1 - (lat - minLat) / spanLat) * inner;
  const radius = (count: number) => size * 0.03 + size * 0.09 * Math.sqrt(count / maxCount);
  const opacity = (count: number) => 0.3 + 0.6 * (count / maxCount);

  return (
    <figure className="m-0">
      <svg
        className="block w-full max-w-[420px]"
        viewBox={`0 0 ${size} ${size}`}
        width="100%"
        height={size}
        role="img"
      >
        <title>Density of reports by coordinates</title>
        <rect
          x="0.5"
          y="0.5"
          width={size - 1}
          height={size - 1}
          rx="14"
          fill="#F7F9FC"
          stroke="#E2E8F2"
        />
        {valid.map((p, i) => (
          <circle
            key={`${p.lat}-${p.lng}-${i}`}
            cx={x(p.lng)}
            cy={y(p.lat)}
            r={radius(p.count)}
            fill="#F5A524"
            fillOpacity={opacity(p.count)}
            stroke="#E28C0B"
            strokeWidth="1"
          >
            <title>{`${p.count} reports near ${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`}</title>
          </circle>
        ))}
      </svg>

      <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-haze-500">
        <span className="flex items-center gap-1.5">
          <svg width="16" height="16" aria-hidden="true">
            <circle cx="8" cy="8" r={radius(minCount)} fill="#F5A524" fillOpacity={opacity(minCount)} />
          </svg>
          {`Fewer reports (${minCount})`}
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="16" height="16" aria-hidden="true">
            <circle cx="8" cy="8" r={radius(maxCount)} fill="#F5A524" fillOpacity={opacity(maxCount)} />
          </svg>
          {`More reports (${maxCount})`}
        </span>
      </div>
      <figcaption className="mt-1 text-[11px] text-haze-500">
        Density of reports by coordinates. Schematic plot, not a geographic basemap.
      </figcaption>
    </figure>
  );
}
