import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Mail, Send } from 'lucide-react';
import { useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import { Button, Select, TextArea, TextInput } from '@/components/ui';

/** Reserved placeholder domain (RFC 2606) — swapped for a real address on deploy. */
const ADDRESS = 'support@traceback.example';

const TOPICS: string[] = [
  'Bug report',
  'Help with my account',
  'Problem with a report or claim',
  'Privacy or data request',
  'Something else',
];

interface FormState {
  name: string;
  email: string;
  topic: string;
  message: string;
}

type FormErrors = Partial<Record<keyof FormState, string>>;

function validate(form: FormState): FormErrors {
  const errors: FormErrors = {};
  if (form.name.trim().length < 2) errors.name = 'Tell us your name (at least 2 characters).';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim()))
    errors.email = 'Enter an address we can reply to.';
  if (form.message.trim().length < 10)
    errors.message = 'Tell us a little more (at least 10 characters).';
  return errors;
}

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
        <p className="badge badge-neutral">Support</p>
        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl">
          {title}
        </h1>
        <p className="mt-5 text-base leading-relaxed text-haze-600">{intro}</p>
        <hr className="my-8 border-haze-200" />
        <div className="space-y-8">{children}</div>

        <nav
          className="mt-12 flex flex-wrap gap-2 border-t border-haze-200 pt-6 text-sm"
          aria-label="Related pages"
        >
          <Link to="/contact" className="btn btn-ghost btn-sm" aria-current="page">
            Contact
          </Link>
          <Link to="/faq" className="btn btn-ghost btn-sm">
            FAQ
          </Link>
          <Link to="/privacy" className="btn btn-ghost btn-sm">
            Privacy policy
          </Link>
          <Link to="/terms" className="btn btn-ghost btn-sm">
            Terms of service
          </Link>
        </nav>
      </article>
    </div>
  );
}

export default function ContactPage() {
  useTitle('Contact & support');
  const toast = useToast();

  const [form, setForm] = useState<FormState>({
    name: '',
    email: '',
    topic: TOPICS[0] ?? 'Something else',
    message: '',
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [opened, setOpened] = useState(false);

  const subject = `[${form.topic}] TraceBack support`;
  const body = [
    `Name: ${form.name.trim()}`,
    `Reply to: ${form.email.trim()}`,
    `Topic: ${form.topic}`,
    '',
    form.message.trim(),
  ].join('\n');

  const patch = (key: keyof FormState) => (value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const href = `mailto:${ADDRESS}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.location.href = href;
    setOpened(true);
  };

  const copyDetails = async () => {
    const text = `To: ${ADDRESS}\nSubject: ${subject}\n\n${body}`;
    if (!navigator.clipboard) {
      toast.error('Clipboard is unavailable here — copy the text below instead.');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Message details copied to your clipboard.');
    } catch {
      toast.error('Could not copy. Select the text and copy it manually.');
    }
  };

  return (
    <LegalLayout
      title="Contact & support"
      intro="Something broken, something confusing, or something that should not be on the site? Write to us. This page is honest about how delivery works: there is no mail relay wired into this build yet, so the form below opens your own mail application with everything filled in."
    >
      {/* ── Honest delivery notice ─────────────────────────────────────── */}
      <div className="rounded-2xl border border-signal-200 bg-signal-50 p-5">
        <p className="flex items-center gap-2 font-display font-semibold text-ink-900">
          <Mail size={17} aria-hidden="true" /> How this form actually works
        </p>
        <p className="mt-2 text-sm leading-relaxed text-haze-700">
          Submitting opens your mail client with the subject and body already written — nothing is
          sent from this page itself. The recipient address uses the reserved{' '}
          <code className="rounded bg-white px-1.5 py-0.5 text-xs font-semibold">example</code>{' '}
          placeholder domain, so it will not deliver anywhere until a maintainer replaces it with a
          real address on deployment. In development, that address is monitored by whoever is
          running the server.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="rounded-xl border border-signal-200 bg-white px-3 py-1.5 text-sm font-semibold text-ink-900">
            {ADDRESS}
          </code>
          <Button size="sm" onClick={() => void copyDetails()}>
            <Copy size={14} aria-hidden="true" /> Copy address
          </Button>
        </div>
      </div>

      {/* ── Form ───────────────────────────────────────────────────────── */}
      {opened ? (
        <div className="card p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-recover-100 text-recover-600">
            <Send size={20} aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-xl font-bold text-ink-900">
            Your mail application should be open
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-haze-600">
            We handed your message to your mail app with the address, subject and body filled in.
            Press send there and it is on its way. If nothing opened, copy the details and send
            them yourself.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={() => setOpened(false)}>
              Edit my message
            </Button>
            <Button onClick={() => void copyDetails()}>
              <Copy size={15} aria-hidden="true" /> Copy details
            </Button>
          </div>
        </div>
      ) : (
        <form className="card space-y-4 p-6" onSubmit={onSubmit} noValidate>
          <h2 className="panel-title">Send a message</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextInput
              label="Your name"
              required
              name="name"
              autoComplete="name"
              value={form.name}
              error={errors.name}
              onChange={(e) => patch('name')(e.target.value)}
            />
            <TextInput
              label="Reply-to address"
              required
              type="email"
              name="email"
              autoComplete="email"
              value={form.email}
              error={errors.email}
              onChange={(e) => patch('email')(e.target.value)}
            />
          </div>

          <Select
            label="Topic"
            required
            value={form.topic}
            onChange={(e) => patch('topic')(e.target.value)}
          >
            {TOPICS.map((topic) => (
              <option key={topic} value={topic}>
                {topic}
              </option>
            ))}
          </Select>

          <TextArea
            label="Message"
            required
            rows={7}
            maxLength={4000}
            hint="Include a report ID (rep_…) if your question is about a specific listing."
            placeholder="What happened, what you expected, and anything that helps us reproduce it."
            value={form.message}
            error={errors.message}
            onChange={(e) => patch('message')(e.target.value)}
          />

          <div className="flex flex-wrap gap-3">
            <Button variant="primary" type="submit">
              <Send size={15} aria-hidden="true" /> Open in my mail app
            </Button>
            <Button type="button" onClick={() => void copyDetails()}>
              <Copy size={15} aria-hidden="true" /> Copy instead
            </Button>
          </div>

          <p className="text-xs text-haze-500">
            Nothing is stored by this page — the message only ever leaves your browser when your
            mail application sends it.
          </p>
        </form>
      )}

      {/* ── What to expect ─────────────────────────────────────────────── */}
      <section>
        <h2 className="font-display text-lg font-semibold text-ink-900">What to expect</h2>
        <div className="mt-2 space-y-3 text-sm leading-relaxed text-haze-600">
          <p>
            This project is maintained by its authors. There is no support team on a clock, so
            replies happen when a maintainer picks the message up. If you are reporting a bug,
            steps to reproduce it are the fastest way to get it fixed.
          </p>
          <p>
            For quicker answers about how matching, verification or handovers work, read the{' '}
            <Link to="/faq" className="font-medium text-signal-600 hover:text-signal-700">
              FAQ
            </Link>{' '}
            first — it documents the actual behaviour of the application.
          </p>
        </div>
      </section>
    </LegalLayout>
  );
}
