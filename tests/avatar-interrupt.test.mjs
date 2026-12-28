import { test } from 'node:test';
import assert from 'node:assert/strict';
import { supporter, setSupporterAction } from '../dist/supporter.js';
import { createVenuePlayers } from '../dist/venue-players.js';
import { Group, Vector3 } from '../dist/vendor/three.js';

function setupDOM() {
  const origDoc = globalThis.document;
  const origImg = globalThis.Image;
  globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get(_, p) { if (p === 'createLinearGradient') return () => ({ addColorStop() {} }); return () => {}; } }) }) };
  globalThis.Image = class {};
  return () => { globalThis.document = origDoc; globalThis.Image = origImg; };
}

test('interrupt: cheer->clap no standing jump, hand <0.08, +3000 idle seated', () => {
  const restore = setupDOM();
  try {
    const m = supporter(0);
    setSupporterAction(m, 'cheer');
    m.userData.animate(m.userData.actionStart + 700);
    const standing1 = m.userData.standing;
    const hand1 = m.userData.handPoint(new Vector3());
    assert.ok(hand1.y > 1, 'hand1.y should be greater than 1');
    setSupporterAction(m, 'clap');
    const t2 = m.userData.actionStart;
    m.userData.animate(t2);
    const standing2 = m.userData.standing;
    const hand2 = m.userData.handPoint(new Vector3());
    assert.ok(Math.abs(standing2 - standing1) < 0.01, 'standing should not jump');
    assert.ok(hand2.distanceTo(hand1) < 0.08, 'hand displacement < 0.08');
    m.userData.animate(t2 + 3000);
    assert.ok(m.userData.standing < 0.5, 'should be seated after +3000 idle');
  } finally { restore(); }
});

test('venuePlayers: sync move needsFrame true, remove position false, restore no stale', () => {
  const restore = setupDOM();
  try {
    const vp = createVenuePlayers(new Group(), { dataset: {} }, new Map([[6, new Group()]]));
    vp.sync([{ id: 'p', appearance: { style: 'fan' }, position: { x: 0, z: 8, yaw: 0 } }], 'me', 6, 'esports');
    vp.move('p', { x: 0, z: 8.4, yaw: 0 });
    assert.ok(vp.needsFrame(performance.now()) === true, 'needsFrame true after move');
    vp.sync([{ id: 'p', appearance: { style: 'fan' } }], 'me', 6, 'esports');
    assert.ok(vp.needsFrame(performance.now()) === false, 'needsFrame false when position removed');
    vp.sync([{ id: 'p', appearance: { style: 'fan' }, position: { x: 2, z: 10, yaw: 0 } }], 'me', 6, 'esports');
    const p = vp.model('p');
    assert.equal(p.position.x, 2);
    assert.equal(p.position.z, 10);
  } finally { restore(); }
});