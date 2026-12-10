import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  publish,
  resetHub,
  subscriberCount,
  subscribe,
  toSseFrame,
  type RealtimeEvent,
} from './hub.js';

function collect(): { events: RealtimeEvent[]; deliver: (e: RealtimeEvent) => void } {
  const events: RealtimeEvent[] = [];
  return { events, deliver: (e) => events.push(e) };
}

beforeEach(() => {
  resetHub();
});

describe('subscribe / publish', () => {
  it('delivers a published event to every subscriber of that user', () => {
    const a = collect();
    const b = collect();
    subscribe('user-1', a);
    subscribe('user-1', b);

    const event = publish('user-1', 'notification', { id: 'n1' });

    expect(event).not.toBeNull();
    expect(a.events).toHaveLength(1);
    expect(b.events).toHaveLength(1);
    expect(a.events[0]?.type).toBe('notification');
    expect(a.events[0]?.data).toEqual({ id: 'n1' });
  });

  it('does not leak events across users', () => {
    const mine = collect();
    const theirs = collect();
    subscribe('user-1', mine);
    subscribe('user-2', theirs);

    publish('user-1', 'message', { conversationId: 'c1' });

    expect(mine.events).toHaveLength(1);
    expect(theirs.events).toHaveLength(0);
  });

  it('returns null (no-op) when nobody is listening', () => {
    expect(publish('nobody-here', 'notification', { id: 'x' })).toBeNull();
    expect(subscriberCount('nobody-here')).toBe(0);
  });

  it('ignores an empty user id rather than throwing', () => {
    expect(publish('', 'notification', {})).toBeNull();
    const unsubscribe = subscribe('', collect());
    expect(subscriberCount('')).toBe(0);
    expect(() => unsubscribe()).not.toThrow();
  });

  it('stamps every event with a type, an id and an ISO timestamp', () => {
    const target = collect();
    subscribe('user-1', target);
    publish('user-1', 'presence', {});

    const event = target.events[0] as RealtimeEvent;
    expect(event.type).toBe('presence');
    expect(event.id).toMatch(/\S+/);
    expect(Number.isNaN(Date.parse(event.at))).toBe(false);
  });

  it('assigns distinct ids so clients can deduplicate across reconnects', () => {
    const target = collect();
    subscribe('user-1', target);
    publish('user-1', 'notification', { id: 'a' });
    publish('user-1', 'notification', { id: 'b' });

    const ids = target.events.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('unsubscribe', () => {
  it('stops delivery immediately', () => {
    const target = collect();
    const unsubscribe = subscribe('user-1', target);

    publish('user-1', 'notification', {});
    unsubscribe();
    publish('user-1', 'notification', {});

    expect(target.events).toHaveLength(1);
  });

  it('is safe to call more than once (Express cleanup double-fires)', () => {
    const unsubscribe = subscribe('user-1', collect());
    unsubscribe();
    expect(() => unsubscribe()).not.toThrow();
    expect(subscriberCount('user-1')).toBe(0);
  });

  it('removes the user entry entirely once the last subscriber leaves', () => {
    const first = subscribe('user-1', collect());
    const second = subscribe('user-1', collect());
    expect(subscriberCount('user-1')).toBe(2);

    first();
    expect(subscriberCount('user-1')).toBe(1);
    second();
    expect(subscriberCount('user-1')).toBe(0);
  });

  it('does not disturb other users when it runs', () => {
    const other = collect();
    subscribe('user-2', other);
    const unsubscribe = subscribe('user-1', collect());
    unsubscribe();

    publish('user-2', 'notification', {});
    expect(other.events).toHaveLength(1);
  });
});

describe('fault isolation', () => {
  it('a throwing subscriber is dropped without blocking the others', () => {
    const broken = vi.fn(() => {
      throw new Error('socket gone');
    });
    const healthy = collect();

    subscribe('user-1', { deliver: broken });
    subscribe('user-1', healthy);

    expect(() => publish('user-1', 'notification', {})).not.toThrow();
    expect(healthy.events).toHaveLength(1);

    // The broken subscriber was evicted, so the next publish skips it.
    publish('user-1', 'notification', {});
    expect(broken).toHaveBeenCalledTimes(1);
    expect(healthy.events).toHaveLength(2);
    expect(subscriberCount('user-1')).toBe(1);
  });
});

describe('toSseFrame', () => {
  const event: RealtimeEvent = {
    type: 'notification',
    id: 'abc-1',
    at: '2026-12-09T12:00:00.000Z',
    data: { id: 'n1', link: '/matches' },
  };

  it('emits id, event and data lines terminated by a blank line', () => {
    const frame = toSseFrame(event);
    expect(frame).toBe(
      'id: abc-1\nevent: notification\ndata: {"type":"notification","id":"abc-1","at":"2026-12-09T12:00:00.000Z","data":{"id":"n1","link":"/matches"}}\n\n',
    );
  });

  it('keeps the payload on a single data line (multi-line frames break parsers)', () => {
    const frame = toSseFrame(event);
    const dataLines = frame.split('\n').filter((l) => l.startsWith('data: '));
    expect(dataLines).toHaveLength(1);
    expect(frame.endsWith('\n\n')).toBe(true);
  });

  it('round-trips through JSON.parse', () => {
    const frame = toSseFrame(event);
    const payload = JSON.parse(frame.split('data: ')[1] as string) as RealtimeEvent;
    expect(payload).toEqual(event);
  });
});

describe('subscriberCount', () => {
  it('totals across users when no id is given', () => {
    subscribe('user-1', collect());
    subscribe('user-1', collect());
    subscribe('user-2', collect());

    expect(subscriberCount()).toBe(3);
    expect(subscriberCount('user-1')).toBe(2);
    expect(subscriberCount('user-2')).toBe(1);
    expect(subscriberCount('user-3')).toBe(0);
  });
});

describe('resetHub', () => {
  it('clears every subscriber (test isolation)', () => {
    subscribe('user-1', collect());
    subscribe('user-2', collect());
    resetHub();
    expect(subscriberCount()).toBe(0);
    expect(publish('user-1', 'notification', {})).toBeNull();
  });
});
