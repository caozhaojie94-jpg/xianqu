'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PoolGame } = require('../core');

function shoot(mode, angle, power, intervals, drill) {
  const game = new PoolGame(mode, { random: () => 0.5, drill });
  assert.ok(game.shoot(angle ?? game.startAngle, power));
  let frames = 0;
  while (game.phase === 'rolling' && frames < 2000) {
    game.update(intervals[frames++ % intervals.length]);
    game.getRenderState();
  }
  assert.notEqual(game.phase, 'rolling');
  return {
    event: game.lastEvent, turn: game.turn, winner: game.winner, scores: game.snooker.scores,
    balls: game.balls.map(b => [b.id, b.x, b.y, b.active])
  };
}

test('三种球局的 60 组开球在不同刷新率和抖动帧下结果与停球位置相同', () => {
  for (const mode of ['eight', 'nine', 'snooker']) {
    for (const angle of [-0.03, -0.015, 0, 0.015, 0.03]) {
      for (const power of [35, 55, 75, 100]) {
        const expected = shoot(mode, angle, power, [1 / 60]);
        for (const frames of [[1 / 30], [1 / 120], [1 / 144], [0.006, 0.033, 0.019, 0.011]]) {
          assert.deepEqual(shoot(mode, angle, power, frames), expected);
        }
      }
    }
  }
});

test('三组固定球位可复现，单杆练习不判正式比赛胜负', () => {
  for (let drill = 0; drill < 3; drill++) {
    const result = shoot('eight', null, 55, [1 / 60], drill);
    assert.equal(result.event.type, 'practice');
    assert.equal(result.balls.length, 2);
    assert.ok(!result.winner);
    if (drill === 0) assert.ok(result.event.hit);
    assert.deepEqual(shoot('eight', null, 55, [1 / 144], drill), result);
  }
});
