import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTitle } from '@/lib/hooks';

function LegalLayout({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <div className="container-page py-12">
      <article className="mx-auto max-w-3xl">
        <p className="badge badge-signal">Help</p>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl">
          {title}
        </h1>
        <p className="mt-5 text-base leading-relaxed text-haze-600">{intro}</p>
        <hr className="my-8 border-haze-200" />
        <div className="space-y-5">{children}</div>

        <div className="mt-10 rounded-2xl border border-haze-200 bg-haze-50 p-5 text-center">
          <p className="font-display font-semibold text-ink-900">Still stuck?</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-haze-600">
            The contact page opens your own mail application with a message already written —
            nothing is sent behind your back.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <ButtonLike to="/contact">Contact & support</ButtonLike>
            <ButtonLike to="/how-it-works">Read how it works</ButtonLike>
          </div>
        </div>

        <nav
          className="mt-10 flex flex-wrap gap-2 border-t border-haze-200 pt-6 text-sm"
          aria-label="Related pages"
        >
          <Link to="/faq" className="btn btn-ghost btn-sm" aria-current="page">
            FAQ
          </Link>
          <Link to="/privacy" className="btn btn-ghost btn-sm">
            Privacy policy
          </Link>
          <Link to="/terms" className="btn btn-ghost btn-sm">
            Terms of service
          </Link>
          <Link to="/contact" className="btn btn-ghost btn-sm">
            Contact
          </Link>
        </nav>
      </article>
    </div>
  );
}

function ButtonLike({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="btn btn-primary btn-sm">
      {children}
    </Link>
  );
}

function FaqItem({ q, a }: { q: string; a: ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="font-display font-semibold text-ink-900">{q}</h2>
      <div className="mt-2 space-y-2 text-sm leading-relaxed text-haze-600">{a}</div>
    </section>
  );
}

export default function FaqPage() {
  useTitle('Frequently asked questions');

  return (
    <LegalLayout
      title="Frequently asked questions"
      intro="Twelve questions that cover how TraceBack actually behaves. Nothing here describes a feature that does not exist, and no number on this page is invented."
    >
      <FaqItem
        q="How does matching work — is it AI?"
        a={
          <>
            <p>
              It is a deterministic scoring engine, not a language model. When a found item is
              published, it is compared against open lost reports on nine signals: category,
              wording, keywords, semantic embedding similarity, colour, brand, location, time and
              image similarity. Each signal has a fixed weight, produces a raw 0–1 value, and
              contributes{' '}
              <code className="rounded bg-haze-100 px-1 py-0.5 text-xs">weight × raw</code> points.
            </p>
            <p>
              Nothing is sent to an external AI service and no API key is involved. The same two
              reports always produce the same score — you can reproduce it yourself — and the
              engine version is displayed with every match.
            </p>
          </>
        }
      />

      <FaqItem
        q="Can I see why two reports were matched?"
        a={
          <>
            <p>
              Yes. Every suggestion carries a per-signal breakdown: the signal's weight, its raw
              score, the points it contributed and a plain-language note such as “1.2 km apart” or
              “Δ 2.1 days”. There is no black box — a claimant can challenge a suggestion and an
              administrator can audit it.
            </p>
            <p>
              You can also confirm, dismiss or mark a suggestion as a mismatch, and that feedback
              is recorded against the match.
            </p>
          </>
        }
      />

      <FaqItem
        q="Does a high score mean I will get my item back?"
        a={
          <>
            <p>
              No. A score is a suggestion that two reports describe the same thing. Nothing is ever
              auto-approved because a match scored well: a claimant still has to submit evidence,
              pass the owner's secret-signal questions, and be approved by the owner or a
              moderator. The score only saves you from reading every listing yourself.
            </p>
          </>
        }
      />

      <FaqItem
        q="How do I prove an item is really mine?"
        a={
          <>
            <p>
              The owner sets secret signals when they file the report — details only they could
              know, such as a scratch nobody photographed. When you claim the item you answer those
              questions privately. Answers are stored as salted hashes and are never returned by
              any API, so nobody — including administrators — can read them back.
            </p>
            <p>
              Attempts are limited: once the allowed number of tries is used up, the challenge locks
              and only the owner or a moderator can unlock the next step. Passing the challenge
              does not approve the claim by itself — approval is always an explicit decision.
            </p>
          </>
        }
      />

      <FaqItem
        q="Will the other side see my email address or phone number?"
        a={
          <>
            <p>
              No. All conversation happens in TraceBack's relay. Your email is used for sign-in and
              account mail only; it is never returned by a public endpoint. Messages that look like
              a phone number, email address or URL are flagged for moderator review while a claim
              is still unapproved, so contact details cannot slip through by accident.
            </p>
          </>
        }
      />

      <FaqItem
        q="What is a QR return tag?"
        a={
          <>
            <p>
              A printable sticker with a code that resolves to a short link
              (<code className="rounded bg-haze-100 px-1 py-0.5 text-xs">/t/…</code>). You attach
              it to an item; whoever finds it scans the code and lands on a page that explains the
              situation with one button: open an anonymous conversation with the owner. No phone
              number or email address is shared in either direction.
            </p>
            <p>
              Tags can be revoked at any time, each scan is counted, and a revoked or already-used
              tag simply shows a friendly “no longer active” page instead of reaching anyone.
            </p>
          </>
        }
      />

      <FaqItem
        q="What happens when we actually meet?"
        a={
          <>
            <p>
              Once a claim is approved, either party starts a handover and an eight-character code
              is generated. The code is stored hashed, expires after 24 hours, allows at most five
              attempts and is single-use per side. When <em>both</em> parties enter it — ideally
              in person — the report moves to RECOVERED, the claim closes and reputation events
              are written for both of you.
            </p>
            <p>
              Either side can dispute or cancel before completion, and every step is recorded so
              there is a clear account of who held the item and when.
            </p>
          </>
        }
      />

      <FaqItem
        q="What data does TraceBack store about me?"
        a={
          <>
            <p>
              Your email, display name, an optional institution and bio, a bcrypt hash of your
              password, salted IP hashes for abuse prevention, your reports and photos, hashed
              secret-signal answers, messages, handover records and audit logs. Cookies are limited
              to <code className="rounded bg-haze-100 px-1 py-0.5 text-xs">tb_session</code> and{' '}
              <code className="rounded bg-haze-100 px-1 py-0.5 text-xs">tb_refresh</code>.
            </p>
            <p>
              We do not collect phone numbers, payment details, device location, advertising
              identifiers or analytics — and we do not sell data. The full list is in the{' '}
              <Link to="/privacy" className="font-medium text-signal-600 hover:text-signal-700">
                privacy policy
              </Link>
              .
            </p>
          </>
        }
      />

      <FaqItem
        q="Are the coordinates on a report precise?"
        a={
          <>
            <p>
              Only for the owner. When you file a report you choose the precision: exact,
              approximate or none. Everyone else sees rounded coordinates on roughly a 100-metre
              grid — or just the named place — so a listing cannot be used to work out someone's
              home or locker number.
            </p>
          </>
        }
      />

      <FaqItem
        q="Do you publish statistics, and are they real?"
        a={
          <>
            <p>
              Every figure shown on the site is computed from the database at the moment you load
              the page — totals, recovery counts, average time to recovery. Nothing is seeded,
              rounded up for effect or made up for a demo. If a counter shows zero, it is zero.
            </p>
          </>
        }
      />

      <FaqItem
        q="Someone filed a false claim on my item. What can I do?"
        a={
          <>
            <p>
              You are the approver. Read the evidence, ask the claimant to answer your secret
              signals, and approve, reject or escalate. Every decision is recorded with a reason,
              claimants can dispute a rejection, and moderators can review or override a decision —
              with a written reason that lands in the audit log. Suspicious patterns can also be
              reported through the abuse form.
            </p>
          </>
        }
      />

      <FaqItem
        q="Can I edit or remove my report later?"
        a={
          <>
            <p>
              Yes. Owners can edit their reports, add or delete photos, manage secret signals and
              move the report through its allowed status transitions — from draft to active, to
              claim pending, and through to recovered, expired or archived. You can also delete
              your report outright.
            </p>
            <p>
              Moderators can hide, restore, archive or expire listings that break the{' '}
              <Link to="/terms" className="font-medium text-signal-600 hover:text-signal-700">
                terms
              </Link>
              , and every such action is audited.
            </p>
          </>
        }
      />
    </LegalLayout>
  );
}
