'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const G = require('../core');

function position(black, white) {
  const grid = G.createBoard();
  for (const [r, c] of black) grid[r][c] = G.BLACK;
  for (const [r, c] of white) {
    assert.equal(grid[r][c], G.EMPTY);
    grid[r][c] = G.WHITE;
  }
  return grid;
}

function reply(grid, level) {
  const saved = G.cloneBoard(grid);
  const move = G.chooseMove(grid, G.WHITE, level, () => 0.5);
  assert.deepEqual(grid, saved);
  assert.equal(grid[move.row][move.col], G.EMPTY);
  return [move.row, move.col];
}

test('四档均能挡住边角跳四，双方同时能成五时先赢棋', () => {
  const black = [[0,0],[0,1],[0,3],[0,4],[12,8]];
  for (const level of ['easy', 'normal', 'hard', 'master']) {
    assert.deepEqual(reply(position(black, [[6,8],[10,2],[3,6],[7,7]]), level), [0,2]);
    assert.deepEqual(reply(position(black, [[3,3],[4,4],[6,6],[7,7]]), level), [5,5]);
  }
});

test('挑战和大师能识别双活三并抢占交叉点', () => {
  const grid = position([[7,6],[6,7],[7,8],[8,7]], [[5,9],[1,1],[4,4]]);
  for (const level of ['hard', 'master']) assert.deepEqual(reply(grid, level), [7,7]);
});

test('有双冲四强制胜时优先反击，覆盖旋转与镜像', () => {
  // 黑方可以造活四，但白方在中心交叉点能先同时威胁两处成五。
  const black = [[2,2],[2,3],[2,4],[11,13],[13,1],[12,10],[4,13]];
  const white = [[7,4],[7,6],[7,8],[4,7],[6,7],[8,7]];
  for (let symmetry = 0; symmetry < 8; symmetry++) {
    function transform([r,c]) {
      if (symmetry & 4) c = 14 - c;
      for (let i = 0; i < (symmetry & 3); i++) [r,c] = [c, 14-r];
      return [r, c];
    }
    for (const level of ['hard', 'master']) {
      const grid = position(black.map(transform), white.map(transform));
      assert.deepEqual(reply(grid, level), [7,7]);
      grid[7][7] = G.WHITE;
      assert.equal(G.immediateWinningCells(grid, G.BLACK).length, 0);
      const wins = G.immediateWinningCells(grid, G.WHITE);
      assert.equal(wins.length, 2);
      for (const [r, c] of wins) {
        grid[r][c] = G.WHITE;
        assert.ok(G.checkWin(grid, r, c, G.WHITE));
        grid[r][c] = G.EMPTY;
      }
    }
  }
});

test('从边角和中心进入深搜，落点合法且传入棋盘不变', () => {
  for (const point of [[0,0], [7,7]]) {
    const [r,c] = reply(position([point], []), 'hard');
    assert.ok(Math.abs(r - point[0]) <= 2 && Math.abs(c - point[1]) <= 2);
  }
});

test('在搜索树内部触发超时，返回完整迭代的合法落点且不带出试算棋子', () => {
  const grid = position([[7,7]], []);
  const before = G.cloneBoard(grid);
  let calls = 0, result;
  const self = { postMessage(value) { result = value; } };
  const performance = { now() { return ++calls < 6 ? 0 : 10000; } };
  vm.runInNewContext(G.gomokuWorkerSource(), { self, performance });
  self.onmessage({ data: { grid, difficulty: 'master' } });
  assert.ok(calls >= 6);
  assert.equal(grid[result.row][result.col], G.EMPTY);
  assert.deepEqual(grid, before);
});

test('随机局面的立即成五检测与实际落子判定一致', () => {
  let seed = 2871;
  for (let n = 0; n < 40; n++) {
    const grid = G.createBoard();
    for (let i = 0; i < 90; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const pos = seed % (G.SIZE * G.SIZE);
      grid[Math.floor(pos / G.SIZE)][pos % G.SIZE] = 1 + i % 2;
    }
    for (const player of [G.WHITE, G.BLACK]) {
      const expected = [];
      grid.forEach((row,r) => row.forEach((stone,c) => {
        if (stone) return;
        grid[r][c] = player;
        if (G.checkWin(grid, r, c, player)) expected.push(r * G.SIZE + c);
        grid[r][c] = G.EMPTY;
      }));
      const actual = G.immediateWinningCells(grid, player).map(([r,c]) => r * G.SIZE + c);
      assert.deepEqual(actual.sort((a,b) => a-b), expected);
    }
  }
});

test('大师不会为封堵边线单冲四，放弃对方双活三交点', () => {
  const grid = position([[7,6],[6,7],[7,8],[8,7],[0,0],[0,1],[0,2]],
    [[13,14],[3,8],[4,3],[12,2],[8,12],[11,9]]);
  assert.deepEqual(reply(grid,'master'),[7,7]);
});
