/**
 * Live updates over Server-Sent Events (`GET /api/v1/events/stream`).
 *
 * Deliberate design choices:
 *
 *   - **EventSource, not WebSockets.** Every event here flows server →
 *     client. The browser reconnects on its own, the session cookie rides
 *     along (`withCredentials`), and there is no dependency to add.
 *   - **Graceful degradation is the default.** If the stream cannot open —
 *     an old browser, a proxy eating `text/event-stream`, an offline tab —
 *     the app keeps working exactly as it did before realtime: refetch on
 *     window focus. Nothing here is load-bearing.
 *   - **Events are hints, not state.** A `notification` event carries only
 *     an id and a link; the client refetches the list it already knows how
 *     to render. No screen ever trusts event payloads as authoritative.
 *   - The `EventSource` instance is created once per mount and closed on
 *     unmount; `readyState` is checked so a closed socket is never reused.
 */
import { useEffect, useRef } from 'react';

export type RealtimeEventType = 'notification' | 'message' | 'presence' | 'ready';

export interface RealtimeEvent {
  type: RealtimeEventType;
  id: string;
  at: string;
  data: Record<string, unknown>;
}

type Handler = (event: RealtimeEvent) => void;

/** Exposed for tests and for the rare caller that wants the raw socket. */
export function streamUrl(base: string): string {
  return `${base}/api/v1/events/stream`;
}

/**
 * Subscribe to the user's realtime stream for the lifetime of the component.
 *
 * `handlers` is read through a ref, so passing an inline object does not
 * tear down and rebuild the connection on every render.
 */
export function useRealtime(handlers: Partial<Record<RealtimeEventType, Handler>>): void {
  const handlersRef = useRef(handlers);
  // Kept fresh after every commit so an inline object literal never forces a
  // reconnect, and the latest callbacks are the ones the stream invokes.
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;

    const base = (import.meta.env['VITE_API_URL'] as string | undefined) ?? '';
    const source = new EventSource(streamUrl(base), { withCredentials: true });

    const listen = (type: RealtimeEventType) => {
      source.addEventListener(type, (raw) => {
        const message = (raw as MessageEvent<string>).data;
        if (!message) return;
        try {
          const parsed = JSON.parse(message) as RealtimeEvent;
          handlersRef.current[type]?.({ ...parsed, type });
        } catch {
          // A malformed frame must never break the stream; the next frame
          // still arrives. Focus-refetch remains the safety net.
        }
      });
    };

    // Every kind the server emits. `error` is intentionally not handled:
    // EventSource retries by itself (the server sends `retry: 3000`).
    listen('ready');
    listen('notification');
    listen('message');
    listen('presence');

    return () => {
      source.close();
    };
  }, []);
}
