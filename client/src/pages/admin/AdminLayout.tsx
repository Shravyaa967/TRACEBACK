import { NavLink } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import './admin.css';

interface AdminTab {
  to: string;
  label: string;
  /** Exact-match the root overview route. */
  end?: boolean;
  /** Hidden unless the signed-in user is a full admin. */
  adminOnly?: boolean;
}

export const ADMIN_TABS: AdminTab[] = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/reports', label: 'Reports' },
  { to: '/admin/claims', label: 'Claims' },
  { to: '/admin/users', label: 'Users', adminOnly: true },
  { to: '/admin/moderation', label: 'Moderation' },
  { to: '/admin/custody', label: 'Custody' },
  { to: '/admin/analytics', label: 'Analytics' },
  { to: '/admin/audit', label: 'Audit', adminOnly: true },
  { to: '/admin/settings', label: 'Settings', adminOnly: true },
];

/** `pendingClaims` → `Pending claims` — for server-provided keys only. */
export function humanize(key: string): string {
  const spaced = key.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim();
  if (!spaced) return '—';
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

/** Renders `—` for anything the server did not send. Never invents a value. */
export function dash(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number' && !Number.isFinite(value)) return '—';
  return String(value);
}

/**
 * Wrapper every admin page renders itself inside: it adds the admin
 * sub-navigation and the content region for the page.
 */
export function AdminLayout({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const tabs = ADMIN_TABS.filter((tab) => !tab.adminOnly || isAdmin);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <nav
        aria-label="Admin sections"
        className="flex gap-1 overflow-x-auto border-b border-haze-200 print:hidden"
      >
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              [
                'shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
                isActive
                  ? 'border-signal-500 text-ink-900'
                  : 'border-transparent text-haze-500 hover:border-haze-300 hover:text-ink-900',
              ].join(' ')
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>

      <main className="min-w-0">{children}</main>
    </div>
  );
}
