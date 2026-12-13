/**
 * TraceBack API client.
 *
 * - Sends cookies (httpOnly session) on every request.
 * - Always attaches the `X-Requested-With` header the server requires (CSRF defence).
 * - Understands the `{ok:true,data}` / `{ok:false,error:{code,message,details}}` envelope.
 * - Transparently refreshes the access token once on 401 and retries.
 * - Never throws raw network errors: callers always get a typed `ApiError`.
 */

export interface ApiErrorShape {
  code: string;
  message: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, shape: ApiErrorShape) {
    super(shape.message);
    this.name = 'ApiError';
    this.status = status;
    this.code = shape.code;
    this.details = shape.details;
  }

  /** Field-level validation messages keyed by form field name, when present. */
  get fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const item of this.details as Array<{ path?: string; message?: string }>) {
      if (item?.path && item.message) out[item.path] = item.message;
    }
    return out;
  }
}

export class NetworkError extends Error {
  constructor(message = 'We could not reach the TraceBack server. Check your connection and try again.') {
    super(message);
    this.name = 'NetworkError';
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

interface RequestOptions {
  method?: Method;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
  /** Set false to avoid the automatic refresh+retry (used by the auth layer itself). */
  retryOn401?: boolean;
  /** Send a multipart FormData body instead of JSON. */
  formData?: FormData;
  /** Extra request headers — used for the guest Bearer token (CHG-012). */
  headers?: Record<string, string>;
}

const BASE = (import.meta.env['VITE_API_URL'] as string | undefined) ?? '';

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const url = path.startsWith('/') ? path : `/${path}`;
  if (!query) return `${BASE}${url}`;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${BASE}${url}?${qs}` : `${BASE}${url}`;
}

let refreshing: Promise<boolean> | null = null;

async function attemptRefresh(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${BASE}/api/v1/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-Requested-With': 'traceback', 'Content-Type': 'application/json' },
          body: '{}',
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        // release the shared promise on the next tick so concurrent callers can await it
        setTimeout(() => {
          refreshing = null;
        }, 0);
      }
    })();
  }
  return refreshing;
}

export async function request<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, signal, retryOn401 = true } = options;

  const headers: Record<string, string> = { 'X-Requested-With': 'traceback', ...options.headers };
  let payload: BodyInit | undefined;

  if (options.formData) {
    payload = options.formData;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const doFetch = () =>
    fetch(buildUrl(path, query), {
      method,
      credentials: 'include',
      headers,
      ...(payload !== undefined ? { body: payload } : {}),
      ...(signal ? { signal } : {}),
    });

  let res: Response;
  try {
    res = await doFetch();
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new NetworkError();
  }

  if (res.status === 401 && retryOn401 && path !== '/api/v1/auth/refresh') {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      try {
        res = await doFetch();
      } catch {
        throw new NetworkError();
      }
    }
  }

  if (res.status === 204) return undefined as T;

  let json: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  const envelope = json as
    | { ok: true; data: T }
    | { ok: false; error?: ApiErrorShape }
    | null;

  if (!res.ok || !envelope || envelope.ok !== true) {
    const shape: ApiErrorShape =
      envelope && envelope.ok === false && envelope.error
        ? envelope.error
        : { code: `HTTP_${res.status}`, message: defaultMessageFor(res.status) };
    throw new ApiError(res.status, shape);
  }

  return envelope.data;
}

function defaultMessageFor(status: number): string {
  if (status === 401) return 'Please sign in to continue.';
  if (status === 403) return 'You do not have permission to do that.';
  if (status === 404) return 'We could not find what you were looking for.';
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  if (status >= 500) return 'Something went wrong on our side. Please try again.';
  return 'The request could not be completed.';
}

export const api = {
  get: <T>(path: string, opts: Omit<RequestOptions, 'method' | 'body'> = {}) =>
    request<T>(path, { ...opts, method: 'GET' }),
  post: <T>(path: string, body?: unknown, opts: Omit<RequestOptions, 'method' | 'body'> = {}) =>
    request<T>(path, { ...opts, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, opts: Omit<RequestOptions, 'method' | 'body'> = {}) =>
    request<T>(path, { ...opts, method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown, opts: Omit<RequestOptions, 'method' | 'body'> = {}) =>
    request<T>(path, { ...opts, method: 'PUT', body }),
  del: <T>(path: string, opts: Omit<RequestOptions, 'method' | 'body'> = {}) =>
    request<T>(path, { ...opts, method: 'DELETE' }),
  upload: <T>(path: string, formData: FormData, opts: Omit<RequestOptions, 'method' | 'body'> = {}) =>
    request<T>(path, { ...opts, method: 'POST', formData }),
};

/** Turn any thrown value into a user-readable message. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError || err instanceof NetworkError) return err.message;
  if (err instanceof Error && err.name === 'AbortError') return '';
  return 'Something went wrong. Please try again.';
}
