import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createVenueRoom } from '../dist/venue-room.js';
import { webcrypto } from 'node:crypto';

const originalFetch = globalThis.fetch;
const originalEventSource = globalThis.EventSource;
const hadCrypto = 'crypto' in globalThis;


class MockEventSource {
  constructor(url) {
    this.url = url;
    this.listeners = {};
    this.onerror = null;
    this.closed = false;
  }
  addEventListener(type, handler) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(handler);
  }
  close() { this.closed = true; }
  emit(type, data) {
    const event = { data: JSON.stringify(data) };
    (this.listeners[type] || []).forEach(fn => fn(event));
  }
}



describe('venue-timeouts', () => {
  let fetchCalls, eventSources, updates, received;

  beforeEach(() => {
    fetchCalls = [];
    eventSources = [];
    updates = [];
    received = [];
    globalThis.EventSource = class extends MockEventSource {
      constructor(url) { super(url); eventSources.push(this); }
    };
    if (!hadCrypto) {
      Object.defineProperty(globalThis, 'crypto', { value: webcrypto, writable: true, configurable: true });
    }
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.EventSource = originalEventSource;
    if (!hadCrypto) delete globalThis.crypto;
  });

  it('availability success, room snapshot, move timeout 503, retry 204, chat no timeout, seq increments', async () => {
    let moveCallCount = 0;
    const receivedMoves = [];

    globalThis.fetch = (url, opts) => {
      fetchCalls.push({ url: String(url), opts });
      const u = String(url);

      if (!opts || !opts.method) {
        return Promise.resolve({
          ok: true,
          headers: { get: h => h === 'X-Venue-Rooms' ? '1' : null }
        });
      }

      const action = new URL(u).searchParams.get('action');

      if (action === 'move') {
        moveCallCount++;
        receivedMoves.push(new URL(u).searchParams.get('seq'));
        if (moveCallCount === 1) {
          return new Promise((_, reject) => {
            const signal = opts && opts.signal;
            if (signal) {
              if (signal.aborted) { reject(new Error('aborted')); return; }
              signal.addEventListener('abort', () => reject(new Error('aborted')));
            }
          });
        }
        return Promise.resolve({ status: 204, ok: true });
      }

      if (action === 'chat') {
        assert.equal(opts.signal, undefined,
          'chat request must not carry a timeout signal');
        return Promise.resolve({ status: 204, ok: true });
      }

      return Promise.resolve({ status: 204, ok: true });
    };

    const room = createVenueRoom({
      update: s => updates.push(s),
      receive: (type, data) => received.push({ type, data })
    });

    await room.join({ theme: 'classic', capacity: 6 });

    assert.equal(updates.length, 1);
    assert.equal(updates[0].status, 'connecting');

    const es = eventSources[0];
    assert.ok(es, 'EventSource should have been created');
    es.emit('room', { selfId: 'p1' });
    assert.equal(updates.length, 2);
    assert.equal(updates[1].status, 'joined');
    assert.equal(updates[1].selfId, 'p1');

    const timeoutPromise = room.action('move', { x: 10, y: 20 });

    await new Promise(r => setTimeout(r, 1200));

    const moveResult = await timeoutPromise;
    assert.equal(moveResult, 503,
      'first move should return 503 after 1200ms timeout');

    const retryResult = await room.action('move', { x: 30, y: 40 });
    assert.equal(retryResult, 204,
      'second move should succeed with 204');

    const chatResult = await room.action('chat', { text: 'hello' });
    assert.equal(chatResult, 204);

    assert.equal(receivedMoves.length, 2);
    assert.equal(receivedMoves[0], '1');
    assert.equal(receivedMoves[1], '2');

    room.leave();
  });
});
