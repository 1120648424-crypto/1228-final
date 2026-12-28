import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBody, fabric } from '../dist/avatar-body.js';
import { Group, Vector3 } from '../dist/vendor/three.js';

const body = makeBody(new Group(), fabric('#ffffff'));
const { pose, torso, legs, arms } = body;
const v = new Vector3();
const soleY = a => (a.ankle.getWorldPosition(v).y - .091);

test('soles never penetrate ground', () => {
 for (const [action, strength] of [['stand',1],['walk',1],['dance',1],['clap',1]]) {
  for (let i = 0; i <= 20; i++) {
   pose(action, strength, i * .05, 1, { weight: action === 'walk' ? 1 : 0, phase: i * .3 });
   body.body.parent.updateMatrixWorld(true);
   for (const leg of legs) assert.ok(soleY(leg) >= -.001, `${action} t=${i}`);
  }
 }
});

test('standing restores neutral legs', () => {
 pose('stand', 1, 0, 1, { weight: 0, phase: 0 });
 body.body.parent.updateMatrixWorld(true);
 for (const leg of legs) {
  assert.ok(Math.abs(leg.hip.rotation.x) < .01);
  assert.ok(Math.abs(leg.knee.rotation.x) < .01);
 }
});

test('clap peak palms closer than .13', () => {
 let min = Infinity;
 for (let i = 0; i <= 60; i++) {
  pose('clap', 1, i * .02, 1, { weight: 0, phase: 0 });
  body.body.parent.updateMatrixWorld(true);
  const d = arms[0].palm.getWorldPosition(new Vector3()).distanceTo(arms[1].palm.getWorldPosition(new Vector3()));
  if (d < min) min = d;
 }
 assert.ok(min < .13, `min=${min}`);
});

test('torso rotation preserves hem center', () => {
 pose('stand', 0, 0, 1, { weight: 0, phase: 0 });
 body.body.parent.updateMatrixWorld(true);
 const rest = new Vector3(0, -.215, 0).applyMatrix4(torso.matrix);
 for (let i = 0; i < 20; i++) {
  pose('dance', 1, i * .05, 1);
  body.body.parent.updateMatrixWorld(true);
  const moved = new Vector3(0, -.215, 0).applyMatrix4(torso.matrix);
  assert.ok(moved.distanceTo(rest) <= .009, `d=${moved.distanceTo(rest)} i=${i}`);
 }
});

test('dress cycling preserves cuff/wrist scale and clap distance', () => {
 const outfits = ['hoodie', 'warmup', 'jersey'];
 const genders = [false, true];
 const colors = ['#3d89d4', '#e63946'];
 const kits = [
  { accent: '#ffffff', sport: 'soccer' },
  { accent: '#ffd700', sport: 'basketball' }
 ];
 for (const outfit of outfits) {
  for (const female of genders) {
   for (const color of colors) {
    for (const kit of kits) {
     body.dress(outfit, color, 1, female, kit, null);
     pose('clap', 1, Math.PI / 15, 1, { weight: 0, phase: 0 });
     body.body.parent.updateMatrixWorld(true);
     const palmL = arms[0].palm.getWorldPosition(new Vector3());
     const palmR = arms[1].palm.getWorldPosition(new Vector3());
     assert.ok(palmL.distanceTo(palmR) < 0.13,
      `clap distance=${palmL.distanceTo(palmR)} expected<0.13`);
     const sx = female ? .85 : 1;
     for (const arm of arms) {
      const expectedCuffX = .082 * sx;
      assert.ok(Math.abs(arm.cuff.scale.x - expectedCuffX) < .001,
       `cuff.scale.x=${arm.cuff.scale.x} expected=${expectedCuffX}`);
      assert.ok(arm.cuff.scale.x >= .04 && arm.cuff.scale.x <= .11,
       `cuff.scale.x out of range: ${arm.cuff.scale.x}`);
      const expectedWristX = .064 * sx;
      assert.ok(Math.abs(arm.wrist.scale.x - expectedWristX) < .001,
       `wrist.scale.x=${arm.wrist.scale.x} expected=${expectedWristX}`);
      assert.ok(arm.wrist.scale.x >= .04 && arm.wrist.scale.x <= .11,
       `wrist.scale.x out of range: ${arm.wrist.scale.x}`);
     }
    }
   }
  }
 }
 body.dress('hoodie', '#3d89d4', 1, false, { accent: '#ffffff', sport: 'soccer' }, null);
 pose('clap', 1, 0, 1, { weight: 0, phase: 0 });
 body.body.parent.updateMatrixWorld(true);
 let min = Infinity;
 for (let i = 0; i <= 60; i++) {
  pose('clap', 1, i * .02, 1, { weight: 0, phase: 0 });
  body.body.parent.updateMatrixWorld(true);
  const d = arms[0].palm.getWorldPosition(new Vector3()).distanceTo(
   arms[1].palm.getWorldPosition(new Vector3()));
  if (d < min) min = d;
 }
 assert.ok(min < .13, `min=${min}`);
});
