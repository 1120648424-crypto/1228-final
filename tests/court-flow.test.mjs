import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCourt, advanceCourt } from '../dist/court-world.mjs';
import { perform } from '../dist/court-skills.mjs';
import { coach } from '../dist/court-cpu.mjs';

test('basketball skill→dash stepback', () => {
  const g = createCourt('basketball');
  const p = g.players[0];
  p.id = 'me';
  perform(g, p, 'skill');
  for (let i = 0; i < 6; i++) advanceCourt(g, 0.05);
  p.dz = 1;
  perform(g, p, 'dash');
  assert.equal(p.pose, 'stepback');
});

test('AI does not jump before human', () => {
  const g = createCourt('basketball');
  const p = g.players[0]; p.id="me";
  const positions = g.players.map(q => [q.x, q.z]);
  for (let i = 0; i < 20; i++) {
    coach(g);
    advanceCourt(g, 0.05);
  }
  for (let j = 1; j < g.players.length; j++) {
    const ai = g.players[j];
    assert.deepEqual([ai.x, ai.z], positions[j]);
  }
});

test('football pass received then keeper immediate pass', () => {
  const g = createCourt('football');
  const p = g.players[0];
  p.id = 'me';
  perform(g, p, 'pass');
  for (let i = 0; i < 8; i++) advanceCourt(g, 0.05);
  assert.equal(typeof g.players[1].receivedAt, 'number');
  const keeper = g.players[2];
  g.ball.owner = keeper.slot;
  keeper.cool = g.time + 0.2;
  assert.ok(keeper.cool > g.time);
  perform(g, keeper, 'pass');
  assert.equal(keeper.pose, 'pass');
});
