import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api';

export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string;
  reload: () => void;
  setData: (updater: T | ((prev: T | null) => T | null)) => void;
}

/**
 * Fetch-on-mount hook with abort, reload and error normalisation.
 * `deps` behaves like a React dependency list.
 */
export function useAsync<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  deps: React.DependencyList = [],
): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  // Reset loading/error when a new fetch starts: reload() bumps the nonce, or
  // the caller changes the dependency list. Comparing against the previous key
  // during render is React's documented alternative to a synchronous setState
  // inside the effect (which would cost an extra committed render per fetch).
  const [lastKey, setLastKey] = useState({ nonce, deps });
  if (
    nonce !== lastKey.nonce ||
    deps.length !== lastKey.deps.length ||
    deps.some((d, i) => !Object.is(d, lastKey.deps[i]))
  ) {
    setLastKey({ nonce, deps });
    setLoading(true);
    setError('');
  }

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;

    fetcherRef
      .current(controller.signal)
      .then((res) => {
        if (!alive) return;
        setData(res);
        setError('');
      })
      .catch((err) => {
        if (!alive || controller.signal.aborted) return;
        const msg = errorMessage(err);
        if (msg) setError(msg);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  const update = useCallback((updater: T | ((prev: T | null) => T | null)) => {
    setData((prev) => (typeof updater === 'function' ? (updater as (p: T | null) => T | null)(prev) : updater));
  }, []);

  return { data, loading, error, reload, setData: update };
}

/** Imperative action wrapper: tracks pending/error and returns a typed result. */
export function useAction<Args extends unknown[], R>(
  fn: (...args: Args) => Promise<R>,
): { run: (...args: Args) => Promise<R | undefined>; pending: boolean; error: string; clear: () => void } {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  const run = useCallback(async (...args: Args) => {
    setPending(true);
    setError('');
    try {
      return await fnRef.current(...args);
    } catch (err) {
      setError(errorMessage(err));
      return undefined;
    } finally {
      setPending(false);
    }
  }, []);

  return { run, pending, error, clear: () => setError('') };
}

/** Debounce a rapidly changing value (search inputs). */
export function useDebounced<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

/** Document title helper. */
export function useTitle(title: string): void {
  useEffect(() => {
    const prev = document.title;
    document.title = title ? `${title} · TraceBack` : 'TraceBack';
    return () => {
      document.title = prev;
    };
  }, [title]);
}

/** Persisted UI preference (e.g. sidebar state) — never used for sensitive data. */
export function useLocalFlag(key: string, fallback = false): [boolean, (v: boolean) => void] {
  const [value, setValue] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw === null ? fallback : raw === '1';
    } catch {
      return fallback;
    }
  });
  const set = useCallback(
    (v: boolean) => {
      setValue(v);
      try {
        window.localStorage.setItem(key, v ? '1' : '0');
      } catch {
        /* storage unavailable — non-critical */
      }
    },
    [key],
  );
  return [value, set];
}
