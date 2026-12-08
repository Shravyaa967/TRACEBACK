import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTitle } from '@/lib/hooks';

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
          <Link to="/terms" className="btn btn-ghost btn-sm" aria-current="page">
            Terms of service
          </Link>
          <Link to="/privacy" className="btn btn-ghost btn-sm">
            Privacy policy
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

export default function TermsPage() {
  useTitle('Terms of service');

  return (
    <LegalLayout
      title="Terms of service"
      updated="November 2026"
      intro="These terms govern your use of TraceBack. They are written plainly, without invented company details: TraceBack is a software project maintained by its authors, not a registered corporation, and nothing here claims otherwise."
    >
      <LegalSection title="1. Who you are agreeing with">
        <p>
          By using TraceBack you agree to these terms with the maintainers of the TraceBack
          project. The project does not incorporate a company, does not charge for the service, and
          does not display a company registration number because none exists. If you do not accept
          these terms, do not use the service.
        </p>
      </LegalSection>

      <LegalSection title="2. Your account">
        <LegalBullets
          items={[
            'Provide an email address you control. You are responsible for everything that happens under your account.',
            'Keep your password to yourself. If you believe your account has been compromised, change your password immediately — doing so signs out every other session.',
            'Use a display name that does not impersonate someone else or mislead other users about who you are.',
            'Tell us if you discover a security problem rather than exploiting it.',
          ]}
        />
      </LegalSection>

      <LegalSection title="3. Acceptable use">
        <p>You must not use TraceBack to:</p>
        <LegalBullets
          items={[
            'Post content that is unlawful, stolen property listings, or that describes an item you do not hold or have not lost.',
            'File false claims against other people’s reports, or harvest information about items to target their owners.',
            'Harass, threaten or deceive other users, or post someone else’s personal information.',
            'Spam, advertise, or flood the service with junk reports.',
            'Probe, scan or overload the service, or attempt to access data that is not yours.',
            'Automate interactions through the public interface without permission.',
          ]}
        />
        <p>
          Moderators may hide, archive or remove content, restrict accounts, and record those
          actions in an audit log. Serious abuse results in suspension.
        </p>
      </LegalSection>

      <LegalSection title="4. Content you post">
        <p>
          Reports, photos, evidence and messages remain yours. You grant TraceBack a licence to
          store, display and transmit them for the sole purpose of running the service — matching,
          verification, messaging and handover records. You confirm that you have the right to post
          what you post, including photos of items you own or hold.
        </p>
        <p>
          Be accurate. A report that deliberately misstates what was lost or found undermines the
          people relying on it.
        </p>
      </LegalSection>

      <LegalSection title="5. Matching, verification and handovers">
        <LegalBullets
          items={[
            'Match scores are produced by a deterministic, published algorithm. They are suggestions, not verdicts — nothing is ever auto-approved because two reports scored well together.',
            'Secret-signal verification checks that a claimant knows details only the owner set. It reduces fraud; it does not prove legal title to an item. You remain the judge of whether to hand something over.',
            'Handover codes are single-use, expire after 24 hours and require both parties to confirm. The completion record (who confirmed, when, where) is kept as the account of the exchange.',
            'If a handover is disputed, moderators review the recorded evidence and may escalate. Their decision is recorded with a reason.',
          ]}
        />
      </LegalSection>

      <LegalSection title="6. No warranty">
        <p>
          TraceBack is provided “as is”, without warranties of any kind. We do not promise that the
          service will be uninterrupted, that listings are accurate, that a match will be correct,
          or that you will recover a lost item. You use the service at your own risk and remain
          responsible for your decisions — including meeting strangers, which we recommend you do
          in a public place during daylight.
        </p>
      </LegalSection>

      <LegalSection title="7. Limitation of liability">
        <p>
          To the maximum extent permitted by law, the maintainers of TraceBack are not liable for
          indirect, incidental or consequential losses arising from your use of the service,
          including lost items, missed matches, or disputes between users. Because the service is
          free, there are no fees for us to return. Nothing in these terms limits liability that
          cannot be limited by law.
        </p>
      </LegalSection>

      <LegalSection title="8. Suspension and termination">
        <p>
          You can stop using TraceBack at any time and ask for your account to be removed via the{' '}
          <Link to="/contact" className="font-medium text-signal-600 hover:text-signal-700">
            contact page
          </Link>
          . We may suspend or close accounts that break these terms, with the reason recorded. Audit
          logs of moderation actions are kept so that decisions remain accountable after an account
          is closed.
        </p>
      </LegalSection>

      <LegalSection title="9. Intellectual property">
        <p>
          The TraceBack name, logo and interface belong to the project. Your reports and messages
          belong to you. These terms grant no licence to copy or rebrand the service itself.
        </p>
      </LegalSection>

      <LegalSection title="10. Privacy and changes">
        <p>
          How your data is handled is described in the{' '}
          <Link to="/privacy" className="font-medium text-signal-600 hover:text-signal-700">
            privacy policy
          </Link>
          , which forms part of these terms. We will update the date at the top of this page when
          the terms change; continuing to use the service after a change means you accept it.
        </p>
      </LegalSection>

      <LegalSection title="11. Questions">
        <p>
          Anything here that does not make sense, ask us on the{' '}
          <Link to="/contact" className="font-medium text-signal-600 hover:text-signal-700">
            contact page
          </Link>
          . We would rather explain than hide behind wording.
        </p>
      </LegalSection>
    </LegalLayout>
  );
}
