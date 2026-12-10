import { NavLink, Outlet, Link, useNavigate } from 'react-router-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  FileText,
  HeartHandshake,
  Inbox,
  LayoutDashboard,
  LogOut,
  MapPin,
  QrCode,
  Settings,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Brand } from '@/components/chrome';
import { Avatar, Button, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';

const PRIMARY = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/my-reports', label: 'My reports', icon: FileText },
  { to: '/matches', label: 'Matches', icon: MapPin },
  { to: '/claims', label: 'Claims', icon: Inbox },
  { to: '/messages', label: 'Messages', icon: HeartHandshake },
  { to: '/saved', label: 'Saved', icon: ShieldCheck },
  { to: '/qr-tags', label: 'QR tags', icon: QrCode },
];

const SECONDARY = [
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/profile', label: 'Profile', icon: UserIcon },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppLayout({ requireAdmin = false }: { requireAdmin?: boolean }) {
  const { user, loading, signOut } = useAuth();
  const navigate = useNavigate();
  const [unread, setUnread] = useState(0);
  const [navOpen, setNavOpen] = useState(false);
  const loadUnreadRef = useRef<() => void>(() => undefined);

  const loadUnread = useCallback(() => {
    api
      .get<{ unread: number }>('/api/v1/notifications', { query: { unread: true, limit: 1 } })
      .then((d) => setUnread(d.unread ?? 0))
      .catch(() => undefined);
  }, []);
  loadUnreadRef.current = loadUnread;

  useEffect(() => {
    if (!user) return;
    loadUnread();
    window.addEventListener('focus', loadUnread);
    return () => window.removeEventListener('focus', loadUnread);
  }, [user, loadUnread]);

  // Live badge updates. The focus listener above stays as the fallback: if
  // the stream is unavailable (old browser, proxy, offline), behaviour is
  // exactly what it was before realtime existed.
  useRealtime({
    notification: () => loadUnreadRef.current(),
  });

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-8 w-8 text-signal-500" />
      </div>
    );
  }

  if (!user) {
    // `RequireAuth` normally prevents this; this is a belt-and-braces guard.
    return (
      <div className="container-page flex flex-col items-center gap-4 py-24 text-center">
        <p className="font-display text-xl font-semibold">Please sign in to continue</p>
        <Button variant="primary" onClick={() => navigate('/signin')}>
          Go to sign in
        </Button>
      </div>
    );
  }

  const nav = requireAdmin ? PRIMARY : PRIMARY;
  const navItem = (item: { to: string; label: string; icon: typeof LayoutDashboard }) => (
    <NavLink
      key={item.to}
      to={item.to}
      onClick={() => setNavOpen(false)}
      className={({ isActive }) =>
        `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
          isActive ? 'bg-white text-ink-900 shadow-card' : 'text-haze-500 hover:bg-white/60 hover:text-ink-900'
        }`
      }
    >
      <item.icon size={17} strokeWidth={2} />
      <span className="flex-1">{item.label}</span>
      {item.to === '/notifications' && unread > 0 ? (
        <span className="rounded-full bg-signal-400 px-1.5 py-0.5 text-[10px] font-bold text-ink-950">
          {unread > 99 ? '99+' : unread}
        </span>
      ) : null}
    </NavLink>
  );

  return (
    <div className="min-h-screen bg-haze-50">
      <header className="sticky top-0 z-40 border-b border-haze-200 bg-white/90 backdrop-blur-md">
        <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn btn-ghost btn-sm lg:hidden"
              onClick={() => setNavOpen((v) => !v)}
              aria-expanded={navOpen}
              aria-label="Toggle sidebar"
            >
              Menu
            </button>
            <Brand />
            {requireAdmin ? <span className="badge badge-alert hidden sm:inline-flex">Admin console</span> : null}
          </div>

          <div className="flex items-center gap-2">
            <Link to="/report/lost" className="btn btn-ghost btn-sm hidden sm:inline-flex">
              Report lost
            </Link>
            <Link to="/report/found" className="btn btn-signal btn-sm">
              Report found
            </Link>
            <div className="ml-1 hidden items-center gap-2 border-l border-haze-200 pl-3 sm:flex">
              <Link to="/profile" className="flex items-center gap-2" aria-label="Your profile">
                <Avatar name={user.displayName} size={32} />
                <span className="text-sm font-medium text-ink-800">{user.displayName}</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  void signOut().then(() => navigate('/'));
                }}
                className="rounded-lg p-2 text-haze-500 hover:bg-haze-100 hover:text-ink-900"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1500px]">
        <aside
          className={`${
            navOpen ? 'block' : 'hidden'
          } fixed inset-x-0 top-16 z-30 h-[calc(100vh-4rem)] overflow-y-auto border-r border-haze-200 bg-haze-100 p-3 lg:sticky lg:top-16 lg:block lg:h-[calc(100vh-4rem)] lg:w-64 lg:shrink-0 lg:bg-transparent`}
        >
          <nav className="flex flex-col gap-1" aria-label="Application">
            <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-haze-400">
              Recover
            </p>
            {nav.map(navItem)}
            <p className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-haze-400">
              Account
            </p>
            {SECONDARY.map(navItem)}
            {user.role === 'admin' || user.role === 'moderator' ? (
              <>
                <p className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-haze-400">
                  Administration
                </p>
                {navItem({ to: '/admin', label: 'Admin console', icon: ShieldCheck })}
              </>
            ) : null}
          </nav>

          <div className="mt-6 rounded-2xl border border-haze-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">Reputation</p>
            <p className="mt-1 font-display text-lg font-bold text-ink-900">{user.reputation}</p>
            <p className="badge badge-signal mt-1">{user.reputationGrade}</p>
            <p className="mt-2 text-xs leading-relaxed text-haze-500">
              Earned only from verified returns and moderated outcomes — never for posting.
            </p>
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
