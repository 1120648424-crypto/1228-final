import { test } from 'node:test';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCourt, advanceCourt } from '../dist/court-world.mjs';
import { perform } from '../dist/court-skills.mjs';
import { coach } from '../dist/court-cpu.mjs';

function init(sport) {
  const g = createCourt(sport);
  g.players[0].x = 0;
  g.players[0].z = sport === 'basketball' ? -2 : -7;
  return g;
}

function step(g, n) { for (let i = 0; i < n; i++) advanceCourt(g, 0.05); }

describe('篮球投篮', () => {
  it('6.25外三分命中得3分', () => {
    const g = init('basketball');
    g.players[0].z = -8.3 + 6.25;
    perform(g, g.players[0], 'shoot', 100);
    assert.equal(g.ball.flight.kind, 'shot');
    assert.equal(g.ball.flight.points, 3);
    step(g, 20);
    assert.equal(g.score[0], 3);
  });

  it('1.8米内sprint扣篮得2分', () => {
    const g = init('basketball');
    g.players[0].z = -8.3 + 1.8;
    g.players[0].sprint = true;
    perform(g, g.players[0], 'shoot', 100);
    assert.equal(g.ball.flight.kind, 'dunk');
    step(g, 20);
    assert.equal(g.score[0], 2);
  });

  it('1.8米内非sprint上篮得2分', () => {
    const g = init('basketball');
    g.players[0].z = -8.3 + 1.8;
    perform(g, g.players[0], 'shoot', 100);
    assert.equal(g.ball.flight.kind, 'layup');
    step(g, 20);
    assert.equal(g.score[0], 2);
  });

  it('失手后球先弹框，无人起跳时自动分配篮板', () => {
    const g = init('basketball');
    perform(g, g.players[0], 'shoot', 0);
    step(g, 20);
    assert.equal(g.ball.owner, -1);
    assert.equal(g.ball.flight.kind, 'rebound');
    step(g, 13);
    assert.ok(g.ball.owner >= 0);
    assert.equal(g.ball.flight, null);
  });

  it('投篮后邻近敌人shoot指令即刻盖帽owner===2', () => {
    const g = init('basketball');
    perform(g, g.players[0], 'shoot', 100);
    const p2 = g.players[2];
    p2.x = g.players[0].x + 1;
    p2.z = g.players[0].z + 1;
    perform(g, p2, 'shoot', 50);
    assert.equal(g.ball.owner, 2);
  });

  it('持球者skill后免对手skill抢断', () => {
    const g = init('basketball');
    perform(g, g.players[0], 'skill', 70);
    const p2 = g.players[2];
    p2.x = g.players[0].x + 0.5;
    p2.z = g.players[0].z + 0.5;
    perform(g, p2, 'skill', 70);
    assert.equal(g.ball.owner, 0);
  });

  it('不动500步后owner===2', () => {
    const g = init('basketball');
    step(g, 500);
    assert.equal(g.ball.owner, 2);
  });
});

describe('足球射门', () => {
  it('队友1主动pass不能强索真人0号球', () => {
    const g = init('football');
    g.players[0].id = 'real-player-0';
    g.players[1].x = 2;
    g.players[1].z = -5;
    perform(g, g.players[1], 'pass', 70);
    assert.equal(g.ball.owner, 0);
  });

  it('0号dx=1射门瞄准x2门将x=2则owner===5', () => {
    const g = init('football');
    g.players[5].x = 2;
    g.players[0].x = 0;
    g.players[0].z = -7;
    g.players[0].dx = 1;
    perform(g, g.players[0], 'shoot', 70);
    assert.equal(g.ball.flight.kind, 'kick');
    step(g, 16);
    assert.equal(g.ball.owner, 5);
  });

  it('0号dx=1射门瞄准x2门将x=0则score[0]===1', () => {
    const g = init('football');
    g.players[0].x = 0;
    g.players[0].z = -7;
    g.players[0].dx = 1;
    perform(g, g.players[0], 'shoot', 70);
    assert.equal(g.ball.flight.kind, 'kick');
    step(g, 16);
    assert.equal(g.score[0], 1);
  });
});
test('篮球运动AI 2000步球权flight互斥坐标有限', () => {
  const g = createCourt('basketball');
  for (let i = 0; i < 2000; i++) {
    coach(g);
    advanceCourt(g, .05);
    if (g.ball.owner >= 0) assert.equal(g.ball.flight, null, '持球时无flight');
    if (g.ball.owner === -1) assert.ok(g.ball.flight !== null, '无主时必有flight');
    for (const p of g.players) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), `球员${p.slot}坐标有限`);
    }
  }
});

test('足球运动AI 2000步球权flight互斥坐标有限', () => {
  const g = createCourt('football');
  for (let i = 0; i < 2000; i++) {
    coach(g);
    advanceCourt(g, .05);
    if (g.ball.owner >= 0) assert.equal(g.ball.flight, null, '持球时无flight');
    if (g.ball.owner === -1) assert.ok(g.ball.flight !== null, '无主时必有flight');
    for (const p of g.players) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z), `球员${p.slot}坐标有限`);
    }
  }
});
