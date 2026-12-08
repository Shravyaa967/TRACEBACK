export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export const clampPage = (raw: unknown): number => {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
};

export const clampLimit = (raw: unknown, fallback = 20, max = 50): number => {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), max);
};

export const offset = (page: number, limit: number): number => (page - 1) * limit;

export function buildPagination(page: number, limit: number, total: number): Pagination {
  return { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) };
}

/** ISO date only (YYYY-MM-DD) for time-bucketed analytics. */
export const isoDay = (d: Date | string): string => new Date(d).toISOString().slice(0, 10);
