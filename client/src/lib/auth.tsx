import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, api, errorMessage } from './api';
import type { User } from './types';

interface AuthState {
  user: User | null;
  /** true until the initial session probe finishes */
  loading: boolean;
  signIn: (email: string, password: string) => Promise<User>;
  register: (input: {
    email: string;
    password: string;
    displayName: string;
    institution?: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<User | null>;
  setUser: (u: User | null) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const probe = useCallback(async () => {
    try {
      const data = await api.get<{ user: User }>('/api/v1/auth/me', { retryOn401: true });
      if (mounted.current) setUser(data.user);
      return data.user;
    } catch {
      if (mounted.current) setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    // probe() awaits /auth/me before it touches state, so nothing from it runs
    // during this effect itself — the rule cannot see through the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void probe().finally(() => {
      if (mounted.current) setLoading(false);
    });
  }, [probe]);

  const signIn = useCallback(async (email: string, password: string) => {
    const data = await api.post<{ user: User }>('/api/v1/auth/login', { email, password });
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(
    async (input: { email: string; password: string; displayName: string; institution?: string }) => {
      await api.post('/api/v1/auth/register', input);
    },
    [],
  );

  const signOut = useCallback(async () => {
    try {
      await api.post('/api/v1/auth/logout');
    } catch (err) {
      // A failed logout must still clear local state — the cookie may already be gone.
      if (!(err instanceof ApiError)) throw new Error(errorMessage(err), { cause: err });
    } finally {
      setUser(null);
    }
  }, []);

  const refreshUser = useCallback(async () => probe(), [probe]);

  const value = useMemo<AuthState>(
    () => ({ user, loading, signIn, register, signOut, refreshUser, setUser }),
    [user, loading, signIn, register, signOut, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
