import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Inbox, MessageCircle, Send, ShieldCheck } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAsync, useTitle } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';
import { useToast } from '@/lib/toast';
import type { ConversationView, MessageView } from '@/lib/types';
import {
  Button,
  CardSkeleton,
  EmptyState,
  ErrorState,
  Spinner,
  timeAgo,
} from '@/components/ui';

interface ConversationsResponse {
  conversations: ConversationView[];
}

interface MessagesResponse {
  messages: MessageView[];
}

interface SendResponse {
  message: MessageView;
  contactSharingLocked: boolean;
}

/**
 * Two panes on wide screens (list + thread), one pane on phones.
 * The `:conversationId` route param drives which thread is open; without it the
 * page shows the inbox.
 */
export default function MessagesPage() {
  const { conversationId } = useParams<{ conversationId: string }>();
  useTitle(conversationId ? 'Conversation' : 'Messages');

  const inbox = useAsync<ConversationsResponse>(
    (signal) => api.get<ConversationsResponse>('/api/v1/conversations', { signal }),
    [],
  );

  // A live message wakes the inbox so arrival badges and ordering update
  // without a focus or refresh. Harmless if the stream is unavailable.
  useRealtime({
    message: () => inbox.reload(),
  });

  const conversations = inbox.data?.conversations ?? [];
  const active = conversations.find((c) => c.id === conversationId) ?? null;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            Messages
          </h1>
          <p className="mt-1 text-sm text-haze-600">
            Private, pseudonymous conversations. Real names appear only once a claim is approved.
          </p>
        </div>
        <Button size="sm" to="/claims">
          Go to claims
        </Button>
      </header>

      {inbox.loading && !inbox.data ? (
        <div className="space-y-3">
          <CardSkeleton rows={3} />
          <CardSkeleton rows={3} />
        </div>
      ) : inbox.error ? (
        <ErrorState
          title="Conversations could not load"
          message={inbox.error}
          onRetry={inbox.reload}
        />
      ) : conversations.length === 0 ? (
        <EmptyState
          icon={<Inbox size={22} />}
          title="No conversations yet"
          description="Conversations open automatically when you file a claim, or when somebody scans the QR return tag on your item. Nothing here is ever shared with anyone else."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" to="/claims">
                Open claims
              </Button>
              <Button size="sm" to="/qr-tags">
                Print a return tag
              </Button>
            </div>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
          <ul className="divide-y divide-haze-200 self-start overflow-hidden rounded-2xl border border-haze-200 bg-white shadow-card">
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <Link
                  to={`/messages/${conversation.id}`}
                  className={`block px-4 py-3.5 transition-colors hover:bg-haze-50 ${
                    conversation.id === conversationId ? 'bg-signal-50/70' : ''
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-ink-900">
                      {conversation.otherParty.displayName ?? conversation.otherParty.pseudonym}
                    </p>
                    {conversation.unreadCount > 0 ? (
                      <span className="shrink-0 rounded-full bg-signal-600 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-white">
                        {conversation.unreadCount}
                      </span>
                    ) : null}
                  </div>
                  {conversation.reportTitle ? (
                    <p className="mt-0.5 truncate text-xs text-haze-500">
                      Re: {conversation.reportTitle}
                    </p>
                  ) : null}
                  <p className="mt-1 truncate text-xs text-haze-600">
                    {conversation.lastMessage
                      ? `${conversation.lastMessage.fromMe ? 'You: ' : ''}${conversation.lastMessage.body}`
                      : 'No messages yet'}
                  </p>
                </Link>
              </li>
            ))}
          </ul>

          {conversationId ? (
            <Thread
              conversationId={conversationId}
              conversation={active}
              onReadChange={() => inbox.reload()}
            />
          ) : (
            <div className="card hidden p-8 lg:block">
              <EmptyState
                icon={<MessageCircle size={22} />}
                title="Pick a conversation"
                description="Select a conversation on the left to read and reply."
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Thread ─────────────────────────────────────────────────────────────── */

function Thread({
  conversationId,
  conversation,
  onReadChange,
}: {
  conversationId: string;
  conversation: ConversationView | null;
  onReadChange: () => void;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [localError, setLocalError] = useState('');

  const thread = useAsync<MessagesResponse>(
    (signal) =>
      api.get<MessagesResponse>(`/api/v1/conversations/${conversationId}/messages`, {
        query: { limit: 100 },
        signal,
      }),
    [conversationId],
  );

  // Live arrivals: refetch only when the event names *this* conversation, so
  // traffic in other threads never disturbs the one on screen.
  useRealtime({
    message: (event) => {
      if (event.data['conversationId'] === conversationId) thread.reload();
    },
  });

  const messages = thread.data?.messages ?? [];

  // Mark the thread read once loaded, then let the inbox refresh its badges.
  // The callback lives in a ref so a parent re-render cannot re-fire the POST.
  const markedRef = useRef<string | null>(null);
  const onReadChangeRef = useRef(onReadChange);
  useEffect(() => {
    onReadChangeRef.current = onReadChange;
  });

  useEffect(() => {
    if (!conversationId || markedRef.current === conversationId) return;
    let alive = true;
    api
      .post(`/api/v1/conversations/${conversationId}/read`)
      .then(() => {
        if (!alive) return;
        markedRef.current = conversationId;
        onReadChangeRef.current();
      })
      .catch(() => {
        /* badge refresh is best-effort — the thread itself already loaded */
      });
    return () => {
      alive = false;
    };
  }, [conversationId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setLocalError('');
    try {
      const res = await api.post<SendResponse>(
        `/api/v1/conversations/${conversationId}/messages`,
        { body },
      );
      setDraft('');
      thread.setData((prev) =>
        prev ? { ...prev, messages: [...prev.messages, res.message] } : prev,
      );
      if (res.contactSharingLocked) {
        toast.push(
          'Contact details are held for review until the claim is approved.',
          'info',
        );
      }
      onReadChange();
    } catch (err) {
      setLocalError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  const partyName =
    conversation?.otherParty.displayName ?? conversation?.otherParty.pseudonym ?? 'Conversation';

  return (
    <section className="card flex min-h-[26rem] flex-col overflow-hidden" aria-label="Conversation">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-haze-200 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Button size="sm" className="lg:hidden" onClick={() => navigate('/messages')}>
            <ArrowLeft size={14} />
          </Button>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink-900">{partyName}</p>
            {conversation?.reportTitle ? (
              <p className="truncate text-xs text-haze-500">Re: {conversation.reportTitle}</p>
            ) : null}
          </div>
        </div>
        <span className="badge badge-neutral">
          <ShieldCheck size={12} className="mr-1" />
          Anonymous chat
        </span>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {thread.loading && !thread.data ? (
          <div className="space-y-3" aria-busy="true">
            <div className="h-16 w-2/3 rounded-2xl bg-haze-100" />
            <div className="ml-auto h-12 w-1/2 rounded-2xl bg-signal-100" />
            <div className="h-16 w-3/5 rounded-2xl bg-haze-100" />
          </div>
        ) : thread.error ? (
          <ErrorState
            title="Messages could not load"
            message={thread.error}
            onRetry={thread.reload}
          />
        ) : messages.length === 0 ? (
          <p className="py-8 text-center text-sm text-haze-500">
            No messages yet. Say hello — keep it about the item.
          </p>
        ) : (
          <>
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${message.isMine ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${
                    message.isMine
                      ? 'bg-signal-600 text-white'
                      : 'border border-haze-200 bg-haze-50 text-ink-800'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{message.body}</p>
                  <p
                    className={`mt-1 text-[10px] ${
                      message.isMine ? 'text-signal-100' : 'text-haze-500'
                    }`}
                  >
                    {timeAgo(message.createdAt)}
                    {message.requiresReview ? ' · held for review' : ''}
                  </p>
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </>
        )}
      </div>

      <form
        className="border-t border-haze-200 px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {localError ? (
          <p className="error-text mb-2" role="alert">
            {localError}
          </p>
        ) : null}
        <div className="flex items-end gap-2">
          <label className="sr-only" htmlFor="message-body">
            Message
          </label>
          <textarea
            id="message-body"
            className="input min-h-[2.75rem] flex-1 resize-none"
            rows={1}
            maxLength={4000}
            placeholder="Write a message…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            disabled={sending}
          />
          <Button type="submit" variant="primary" loading={sending} disabled={!draft.trim()}>
            {sending ? <Spinner className="h-4 w-4" /> : <Send size={14} />}
            <span className="sr-only">Send</span>
          </Button>
        </div>
        <p className="mt-2 text-[11px] text-haze-500">
          Messages are stored for the two participants only. Contact details are held for review
          until a claim is approved.
        </p>
      </form>
    </section>
  );
}
