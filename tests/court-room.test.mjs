import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createVenueRoomHandler } from '../venue-rooms.mjs';

test('football court join, pass flight, keeper conflict and rejoin', async () => {
  const handle = createVenueRoomHandler();
  const base = 'http://localhost/arena-room/';
  const mk = i => {
    const session = String(i).padStart(32, '0');
    const q = '?capacity=6&session=' + session;
    const packets = [];
    const res = Object.assign(new EventEmitter(), {
      writeHead() { return this },
      write(p) { packets.push(p); return !this.writableNeedDrain },
      end() {}
    });
    handle({ method: 'GET', headers: {} }, res, new URL(base + 'events' + q));
    return {
      res, packets,
      post(fields) {
        const r = { writeHead(s) { assert.equal(s, 204); return this }, end() {} };
        handle({ method: 'POST', headers: {} }, r, new URL(base + 'action' + q + '&' + new URLSearchParams(fields)));
      }
    };
  };

  const a = mk(1), b = mk(2), c = mk(3), d = mk(4);
  const all = [a, b, c, d];

  try {
    // Join: slot0=blue field(a), slot1=blue field(c), slot2=blue keeper(b)
    a.post({ action: 'court', cmd: 'join', sport: 'football', team: '0', role: 'field' });
    c.post({ action: 'court', cmd: 'join', sport: 'football', team: '0', role: 'field' });
    b.post({ action: 'court', cmd: 'join', sport: 'football', team: '0', role: 'keeper' });

    // 4th keeper on same team → conflict 409
    const r4 = { writeHead(s) { assert.equal(s, 409); return this }, end() {} };
    handle({ method: 'POST', headers: {} }, r4,
      new URL(base + 'action?capacity=6&session=' + '4'.padStart(32, '0') + '&action=court&cmd=join&sport=football&team=0&role=keeper'));

    // Non-participant must not receive court events
    assert.equal(d.packets.filter(p => p.includes('event: game')).length, 0);

    // First blue field holder (slot0) passes to slot1 (field player)
    a.post({ action: 'court', cmd: 'pass', sport: 'football' });

    // Wait ~150ms for SSE frames (50ms tick)
    await new Promise(r => setTimeout(r, 150));

    // d has no court-related SSE events
    assert.equal(d.packets.filter(p => p.includes('court')).length, 0);
    // c has court-related SSE events
    assert.ok(c.packets.some(p => p.includes('court')), 'c should receive court events');

    // Find game event with court payload containing pass flight
    const gameFrames = a.packets.filter(p => p.startsWith('event: game'));
    assert.ok(gameFrames.length > 0, 'should receive game events');

    let found = false;
    for (const frame of gameFrames) {
      const m = frame.match(/data:\s*(\{.+\})/);
      if (!m) continue;
      const g = JSON.parse(m[1]).court;
      if (!g || !g.ball || !g.ball.flight) continue;
      // Verify all 3 blue team players present
      const teammates = g.players.filter(p => p.team === 0);
      assert.ok(teammates.length >= 3, 'should have 3 blue team players');
      assert.ok(teammates.some(p => p.id), 'teammates should have ids');
      // Pass flight targets slot1 (field player)
      if (g.ball.flight.kind === 'pass' && g.ball.flight.to === 1) {
        found = true;
        break;
      }
    }
    assert.ok(found, 'should find pass flight to field player slot1');

    // Disconnect keeper (b, slot2), then 4th person can join as keeper
    b.res.emit('close');
    await new Promise(r => setTimeout(r, 60));

    const r5 = { writeHead(s) { assert.equal(s, 204); return this }, end() {} };
    handle({ method: 'POST', headers: {} }, r5,
      new URL(base + 'action?capacity=6&session=' + '4'.padStart(32, '0') + '&action=court&cmd=join&sport=football&team=0&role=keeper'));

  } finally {
    for (const { res } of all) res.emit('close');
  }
});
