import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTitle } from '@/lib/hooks';

/* Self-contained layout helpers — deliberately duplicated across the legal
   pages so no extra shared file is needed. */

function LegalLayout({
  title,
  updated,
  intro,
  children,
}: {
  title: string;
  updated: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <div className="container-page py-12">
      <article className="mx-auto max-w-3xl">
        <p className="badge badge-neutral">Legal</p>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2 text-sm text-haze-500">Last updated {updated}</p>
        <p className="mt-5 text-base leading-relaxed text-haze-600">{intro}</p>
        <hr className="my-8 border-haze-200" />
        <div className="space-y-9">{children}</div>

        <nav className="mt-12 flex flex-wrap gap-2 border-t border-haze-200 pt-6 text-sm" aria-label="Related pages">
          <Link to="/privacy" className="btn btn-ghost btn-sm" aria-current="page">
            Privacy policy
          </Link>
          <Link to="/terms" className="btn btn-ghost btn-sm">
            Terms of service
          </Link>
          <Link to="/faq" className="btn btn-ghost btn-sm">
            FAQ
          </Link>
          <Link to="/contact" className="btn btn-ghost btn-sm">
            Contact
          </Link>
        </nav>
      </article>
    </div>
  );
}

function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-display text-lg font-semibold text-ink-900">{title}</h2>
      <div className="mt-2 space-y-3 text-sm leading-relaxed text-haze-600">{children}</div>
    </section>
  );
}

function LegalBullets({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export default function PrivacyPage() {
  useTitle('Privacy policy');

  return (
    <LegalLayout
      title="Privacy policy"
      updated="November 2026"
      intro="TraceBack is built so that two people can return an item without either of them handing over a phone number. This page describes exactly what the application stores, what it never collects, and where the boundaries are. It is written against the code that actually runs, not against an aspiration."
    >
      <LegalSection title="What we store about your account">
        <p>When you register we keep:</p>
        <LegalBullets
          items={[
            'Your email address — used for sign-in, password resets and confirmation links. It is never shown on a report or in a conversation.',
            'Your display name, which is what other users see. You can change it at any time.',
            'An optional institution (school, company or venue) and an optional short bio, only if you fill them in.',
            'Your password as a bcrypt hash. It is one-way: even we cannot read it back, and it is useless if copied on its own.',
            'A reputation counter and grade, updated when recoveries and claims are completed.',
          ]}
        />
      </LegalSection>

      <LegalSection title="Sessions, cookies and device signals">
        <p>The application uses two cookies to keep you signed in:</p>
        <LegalBullets
          items={[
            'tb_session — the short-lived access cookie (about 15 minutes) that authenticates each request.',
            'tb_refresh — the longer-lived cookie that silently renews your session; it dies when you sign out or when your password changes.',
          ]}
        />
        <p>
          Both are httpOnly, so page scripts cannot read them. We also record a salted hash of your
          IP address and your browser's user-agent string on each session — the hash is used for
          rate limiting and abuse detection, not for tracking you across other sites. A small amount
          of local storage remembers interface preferences such as an open sidebar; it contains
          nothing sensitive.
        </p>
      </LegalSection>

      <LegalSection title="What we store about reports">
        <p>Every report you file is stored so that matching and verification can work:</p>
        <LegalBullets
          items={[
            'Title, description, category, colour, brand and distinctive features.',
            'The place label you chose, its coordinates, and the precision setting you picked (exact, approximate or none).',
            'When the item was lost or found, how precise that timestamp is, and the report status.',
            'The photos you upload. Report images are served from the application’s own storage and are visible to anyone who can see the report.',
            'View counts, claim counts and the full status history — including any reason you typed when changing status.',
          ]}
        />
        <p>
          Precise coordinates are only ever shown to you, the owner. Everyone else sees rounded
          values (roughly a 100-metre grid) or the named place alone.
        </p>
      </LegalSection>

      <LegalSection title="Secret signals">
        <p>
          When you set ownership verification questions, we store the questions, your hints, and a
          salted HMAC hash of each answer. The hash is a one-way fingerprint: it lets the server
          check whether a claimant typed the right answer, and nothing else. No API ever returns an
          answer or its hash — not to the claimant, not to you, not in any export. Administrators
          can see that signals exist and how many, never what they say.
        </p>
      </LegalSection>

      <LegalSection title="Claims, handovers and messages">
        <LegalBullets
          items={[
            'Claim evidence you write, the verification challenge attempts made against it, and every decision (approved, rejected, escalated) with its reason.',
            'Handover records: the one-time code (stored hashed), the meeting place if given, who confirmed when, and whether it completed.',
            'Relay conversations. Messages are exchanged inside TraceBack so neither side has to share contact details. While a claim is not approved, message bodies that look like a phone number, email address or URL are flagged for moderator review.',
            'Audit logs: state changes, moderation actions and administrative decisions are recorded so that disputes can be reconstructed.',
          ]}
        />
      </LegalSection>

      <LegalSection title="What we do not collect">
        <LegalBullets
          items={[
            'Phone numbers. There is no field for one, and no feature needs one.',
            'Payment details — TraceBack costs nothing and has no checkout.',
            'Precise device location, GPS traces or background location data.',
            'Advertising identifiers, tracking pixels or third-party analytics. There are none in this build.',
            'Social media profiles or contact lists from your device.',
            'Facial recognition or biometric data of any kind.',
          ]}
        />
        <p>
          Your report content is never sent to an external AI or language-model service. Matching
          runs as deterministic arithmetic on the server: the same two reports always produce the
          same score, with no API key and no third-party call.
        </p>
      </LegalSection>

      <LegalSection title="Who can see what">
        <LegalBullets
          items={[
            'Anyone on the internet can read a public report: its content, its photos, its status and the display name of its owner.',
            'Only you, as the owner, see precise coordinates, your own drafts, and the full status history with reasons.',
            'Only the two participants of a conversation can read it. Moderators can review messages that were flagged, and only in the course of handling a report about them.',
            'Your email address is never exposed by any public endpoint. Contact always goes through the relay.',
          ]}
        />
      </LegalSection>

      <LegalSection title="Retention and deletion">
        <p>
          Reports stay until you delete them, until they are archived, or until a moderator removes
          them. You can delete your own reports at any time. Sessions are revoked when you sign out
          or change your password. Audit logs are retained because they are the record that makes
          moderation accountable.
        </p>
        <p>
          This build does not yet include a self-serve “delete my account” button. If you want your
          account and its content removed, use the{' '}
          <Link to="/contact" className="font-medium text-signal-600 hover:text-signal-700">
            contact page
          </Link>{' '}
          and a maintainer will process the request.
        </p>
      </LegalSection>

      <LegalSection title="Changes to this policy">
        <p>
          When the application's behaviour changes, this page changes with it — the date at the top
          is updated whenever that happens. If a change materially affects what is stored, existing
          users will be told inside the application.
        </p>
      </LegalSection>

      <LegalSection title="Questions">
        <p>
          Anything unclear? Ask on the{' '}
          <Link to="/contact" className="font-medium text-signal-600 hover:text-signal-700">
            contact page
          </Link>
          , or read the{' '}
          <Link to="/faq" className="font-medium text-signal-600 hover:text-signal-700">
            FAQ
          </Link>
          , which answers the same questions in shorter form.
        </p>
      </LegalSection>
    </LegalLayout>
  );
}
