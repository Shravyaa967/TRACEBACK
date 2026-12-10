/**
 * In-process realtime hub.
 *
 * A tiny publish/subscribe registry keyed by user id. Feature modules publish
 * an event; every open Server-Sent Events stream for that user receives it.
 *
 * Scope and honesty notes:
 *   - This is a **single-node** hub. State lives in process memory, so a
 *     multi-instance deployment would only reach the instance that handled
 *     the write. The README's limitations section says so explicitly.
 *   - Events carry identifiers and already-safe display fields only. A chat
 *     message body is never published (mirrors `notify()`, which deliberately
 *     omits message content); the client refetches the conversation instead.
 *   - Publishing is fire-and-forget and must never throw into a caller that
 *     is mid-request: a broken stream degrades to "the client refreshes",
 *     which is exactly the pre-realtime behaviour.
 */

/** Event kinds a client may receive. Keep this list small and stable. */
export type RealtimeEventType = 'notification' | 'message' | 'presence';

export interface RealtimeEvent {
  type: RealtimeEventType;
  /** Monotonic-ish id so clients can deduplicate across reconnects. */
  id: string;
  /** ISO timestamp for ordering and stale-event rejection. */
  at: string;
  /** Payload is intentionally narrow — see the notes above. */
  data: Record<string, unknown>;
}

export interface Subscriber {
  /** Called with the serialised `data:` frame for one event. */
  deliver(event: RealtimeEvent): void;
}

/** Per-user subscriber sets. Multiple tabs = multiple subscribers. */
const subscribers = new Map<string, Set<Subscriber>>();

let sequence = 0;

function nextId(): string {
  sequence += 1;
  return `${Date.now().toString(36)}-${sequence.toString(36)}`;
}

/**
 * Register a listener for `userId`. Returns an unsubscribe function that is
 * safe to call more than once (Express cleanup paths often double-fire).
 */
export function subscribe(userId: string, subscriber: Subscriber): () => void {
  if (!userId) return () => undefined;
  const set = subscribers.get(userId) ?? new Set<Subscriber>();
  set.add(subscriber);
  subscribers.set(userId, set);

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const current = subscribers.get(userId);
    if (!current) return;
    current.delete(subscriber);
    if (current.size === 0) subscribers.delete(userId);
  };
}

/**
 * Build an event and deliver it to every stream open for `userId`.
 * Never throws: a failing subscriber is dropped rather than allowed to break
 * the request that triggered the notification.
 */
export function publish(
  userId: string,
  type: RealtimeEventType,
  data: Record<string, unknown>,
): RealtimeEvent | null {
  if (!userId) return null;
  const set = subscribers.get(userId);
  if (!set || set.size === 0) return null;

  const event: RealtimeEvent = { type, id: nextId(), at: new Date().toISOString(), data };
  for (const subscriber of [...set]) {
    try {
      subscriber.deliver(event);
    } catch {
      set.delete(subscriber);
    }
  }
  if (set.size === 0) subscribers.delete(userId);
  return event;
}

/** Number of live streams, optionally for one user. Used by tests and health. */
export function subscriberCount(userId?: string): number {
  if (userId) return subscribers.get(userId)?.size ?? 0;
  let total = 0;
  for (const set of subscribers.values()) total += set.size;
  return total;
}

/** Drop every subscriber. Test-only teardown. */
export function resetHub(): void {
  subscribers.clear();
}

/** Serialise one event as an SSE `data:` frame (single-line JSON). */
export function toSseFrame(event: RealtimeEvent): string {
  return `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}
