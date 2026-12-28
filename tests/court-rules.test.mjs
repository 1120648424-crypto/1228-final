import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCourt, advanceCourt } from '../dist/court-world.mjs';
import { perform } from '../dist/court-skills.mjs';

for (const sport of ['basketball', 'football']) {
  test(`${sport} shoot scores and resets`, () => {
    const g = createCourt(sport);
    const p = g.players[0];
    assert.equal(g.ball.owner, p.slot);
    p.x = 0; p.z = -7; p.dx = 1;
    g.score[0] = sport === 'basketball' ? 9 : 2;
    perform(g, p, 'shoot', sport==='basketball'?100:70);
    for (let i = 0; i < 20; i++) advanceCourt(g, 0.05);
    assert.equal(g.winner, 0);
    assert.equal(g.score[0], sport === 'basketball' ? 11 : 3);
    const ids = g.players.map(pl => pl.id);
    for (let i = 0; i < 105; i++) advanceCourt(g, 0.05);
    assert.equal(g.score[0], 0);
    assert.equal(g.winner, undefined);
    if (sport === 'basketball') assert.ok(g.clock <= 24);
    assert.deepEqual(g.players.map(pl => pl.id), ids);
  });

  test(`${sport} pass and steal`, () => {
    const g = createCourt(sport);
    const p0 = g.players[0], p1 = g.players[1];
    perform(g, p0, 'pass');
    for (let i = 0; i < 3; i++) advanceCourt(g, 0.05);
    const def = sport === 'basketball' ? g.players[2] : g.players[3];
    def.x = (p0.x+p1.x)/2; def.z = (p0.z+p1.z)/2;
    perform(g, def, 'skill');
    assert.equal(g.ball.owner, def.slot);
    assert.equal(g.ball.flight, null);
    assert.equal(g.clock, sport === 'basketball' ? 24 : 16);
  });
}
