import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCourt, advanceCourt } from '../dist/court-world.mjs';
import { perform } from '../dist/court-skills.mjs';

describe('court combos', () => {

  for (const slot of [0, 2]) {
    it(`basketball slot ${slot} stepback then shoot`, () => {
      const g = createCourt('basketball');
      g.ball.owner = slot;
      const p = g.players[slot];
      p.x=0;p.z=-4;p.dz=1;
      const origZ = p.z;
      perform(g, p, 'dash');
      assert.equal(p.pose, 'stepback');
      for (let i = 0; i < 8; i++) advanceCourt(g, 0.05);
      const moved = p.z - origZ;
      assert.ok(Math.abs(moved) > 1, `displacement ${moved} should exceed 1`);
      assert.ok(moved>0, 'moved backward');
      assert.equal(perform(g, p, 'shoot', 100), true);
    });
  }

  it('football keeper dive recover and pass', () => {
    const g = createCourt('football');
    const p = g.players[0];
    const k = g.players[5];
    p.x = 0;
    p.z = -7;
    p.dx = 1;
    perform(g, p, 'shoot', 70);
    for (let i = 0; i < 7; i++) advanceCourt(g, 0.05);
    k.dx = 1;
    perform(g, k, 'skill');
    assert.equal(k.pose, 'dive');
    for (let i = 0; i < 9; i++) advanceCourt(g, 0.05);
    assert.equal(g.ball.owner, 5);
    for (let i = 0; i < 10; i++) advanceCourt(g, 0.05);
    assert.equal(perform(g, k, 'pass'), true);
  });

});
