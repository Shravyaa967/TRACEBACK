import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { Avatar, Button } from '@/components/ui';

const NAV = [
  { to: '/browse', label: 'Browse' },
  { to: '/how-it-works', label: 'How it works' },
  { to: '/report/found', label: 'Report found' },
];

export function Logo({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <span className={`relative inline-flex items-center justify-center ${className}`} aria-hidden="true">
      <svg viewBox="0 0 40 40" className="h-full w-full">
        <rect width="40" height="40" rx="11" fill="#0B1220" />
        <circle cx="20" cy="20" r="9" fill="none" stroke="#F5A524" strokeWidth="2.4" />
        <circle cx="20" cy="20" r="3.4" fill="#F5A524" />
        <path d="M20 4.5v4M20 31.5v4M4.5 20h4M31.5 20h4" stroke="#F5A524" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function Brand({ to = '/', compact = false }: { to?: string; compact?: boolean }) {
  return (
    <Link to={to} className="flex items-center gap-2.5" aria-label="TraceBack home">
      <Logo />
      {!compact ? (
        <span className="font-display text-lg font-bold tracking-tight text-ink-900">
          Trace<span className="text-signal-500">Back</span>
        </span>
      ) : null}
    </Link>
  );
}

export function PublicHeader() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-haze-200 bg-white/85 backdrop-blur-md">
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <Brand />

        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive ? 'bg-haze-100 text-ink-900' : 'text-haze-600 hover:bg-haze-50 hover:text-ink-900'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          {user ? (
            <Link to="/dashboard" className="flex items-center gap-2 rounded-xl border border-haze-200 py-1 pl-1 pr-3 hover:bg-haze-50">
              <Avatar name={user.displayName} size={30} />
              <span className="hidden text-sm font-medium text-ink-800 sm:block">
                {user.displayName.split(' ')[0]}
              </span>
            </Link>
          ) : (
            <>
              <Link to="/signin" className="btn btn-ghost btn-sm hidden sm:inline-flex">
                Sign in
              </Link>
              <Link to="/register" className="btn btn-signal btn-sm">
                Get started
              </Link>
            </>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm md:hidden"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label="Toggle navigation menu"
          >
            {open ? 'Close' : 'Menu'}
          </button>
        </div>
      </div>

      {open ? (
        <div className="border-t border-haze-200 bg-white px-4 py-3 md:hidden">
          <nav className="flex flex-col gap-1" aria-label="Mobile">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2.5 text-sm font-medium text-ink-800 hover:bg-haze-50"
              >
                {item.label}
              </NavLink>
            ))}
            {user ? (
              <NavLink to="/dashboard" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-sm font-medium text-ink-800 hover:bg-haze-50">
                Dashboard
              </NavLink>
            ) : (
              <NavLink to="/signin" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-sm font-medium text-ink-800 hover:bg-haze-50">
                Sign in
              </NavLink>
            )}
          </nav>
        </div>
      ) : null}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-haze-200 bg-white">
      <div className="container-page grid gap-8 py-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Brand />
          <p className="mt-3 max-w-xs text-sm text-haze-500">
            A privacy-first lost & found network with explainable matching, secret-signal ownership
            verification and a dual-confirmation handover protocol.
          </p>
        </div>
        <FooterColumn
          title="Product"
          links={[
            { to: '/browse', label: 'Browse reports' },
            { to: '/report/lost', label: 'Report a lost item' },
            { to: '/report/found', label: 'Report a found item' },
            { to: '/how-it-works', label: 'How it works' },
          ]}
        />
        <FooterColumn
          title="Trust"
          links={[
            { to: '/how-it-works#verification', label: 'Ownership verification' },
            { to: '/how-it-works#handover', label: 'Handover protocol' },
            { to: '/privacy', label: 'Privacy policy' },
            { to: '/terms', label: 'Terms of service' },
          ]}
        />
        <FooterColumn
          title="Support"
          links={[
            { to: '/contact', label: 'Contact & support' },
            { to: '/faq', label: 'FAQ' },
          ]}
        />
      </div>
      <div className="border-t border-haze-200 py-5">
        <div className="container-page flex flex-col gap-2 text-xs text-haze-500 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} TraceBack. Built for real recoveries, not demos.</p>
          <p>
            Privacy by design · No contact details exposed · No fabricated statistics
          </p>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({ title, links }: { title: string; links: Array<{ to: string; label: string }> }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">{title}</p>
      <ul className="mt-3 space-y-2">
        {links.map((l) => (
          <li key={l.to + l.label}>
            <Link to={l.to} className="text-sm text-haze-600 hover:text-ink-900">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function NotFoundBlock() {
  const navigate = useNavigate();
  return (
    <div className="container-page flex flex-col items-center gap-4 py-24 text-center">
      <p className="font-display text-6xl font-bold text-ink-900">404</p>
      <p className="max-w-md text-haze-600">
        That page could not be found. It may have been moved, archived, or the link is out of date.
      </p>
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => navigate('/')}>
          Back home
        </Button>
        <Button to="/browse">Browse reports</Button>
      </div>
    </div>
  );
}
