'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { strategy: E, GuessGame, Minesweeper, SlidingPuzzle, Game2048 } = require('../core');
const X = 'xiangqi', J = 'junqi';
const position = (kind, entries) => Object.assign(Array(kind === X ? 90 : 60).fill(0),entries);
const move = (kind,b,from,to) => E.legal(kind,b,Math.sign(b[from])).find(m => m.from === from && m.to === to);

test('中国象棋标准开局 perft 1–3，搜索不得改动原局', () => {
  const start = E.initial(X);
  function perft(board,turn,depth) {
    if (!depth) return 1;
    return E.legal(X,board,turn).reduce((n,m) => n + perft(E.play(board,m),-turn,depth-1),0);
  }
  assert.deepEqual([1,2,3].map(d => perft(start,1,d)), [44,1920,79666]);
  assert.deepEqual(start,E.initial(X));
});

test('堵马腿、塞象眼、隔子炮、过河兵与将帅照面', () => {
  const b = position(X,{4:-1,85:1,49:5,82:4,73:7,83:3,75:2,67:6,13:-7,40:7,36:7});
  assert.ok(!move(X,b,82,63));
  assert.ok(!move(X,b,83,67));
  assert.ok(move(X,b,36,37));
  assert.ok(!move(X,b,73,74));
  assert.ok(!move(X,b,36,45));
  b[73] = 0;
  assert.ok(move(X,b,82,63));
  b[40] = 0;
  assert.ok(move(X,b,67,13));
  b[40] = 7;
  assert.ok(!move(X,b,67,13));
  b[13] = b[67] = b[40] = 0;
  assert.ok(!move(X,b,49,50));
  b[75] = 0;
  assert.ok(move(X,b,83,67));
  b[49] = 0;
  assert.ok(E.checked(b,1));
  assert.ok(E.checked(b,-1));
});

test('将死、困毙、三次重复与无吃子和棋', () => {
  const b = position(X,{4:-1,85:1,12:5,14:5,49:7});
  assert.equal(E.outcome(X,b,-1,[],0).text,'困毙');
  b[22] = 5;
  assert.equal(E.outcome(X,b,-1,[],0).text,'将死');
  const start = E.initial(X);
  const history = Array(3).fill(E.key(start,1));
  assert.equal(E.outcome(X,start,-1,history,0),null);
  assert.equal(E.outcome(X,start,1,history,0).winner,0);
  assert.equal(E.outcome(X,start,-1,[],120).winner,0);
});

test('100 组军棋布阵，双方各 25 子，行营空，军旗、雷、炸弹位置合法', () => {
  for (let i=0; i<100; i++) {
    const b = E.initial(J);
    for (const side of [-1,1]) {
      const count = Array(13).fill(0);
      b.forEach((p,j) => {
        if (p*side <= 0) return;
        count[Math.abs(p)]++;
        const k = side < 0 ? j : 59-j;
        assert.ok(k < 30 && !E.camps.has(j));
        if (Math.abs(p) === 1) assert.ok(E.bases.has(j));
        if (Math.abs(p) === 2) assert.ok(k<10);
        if (Math.abs(p) === 3) assert.ok(k<25);
      });
      assert.deepEqual(count,[0,1,3,2,3,3,3,2,2,2,2,1,1]);
    }
  }
});

test('双人明棋铁路转弯、阻挡、行营保护、前线与大本营', () => {
  const b = position(J,{1:-1,58:1,25:4,56:5,16:-5,21:6});
  assert.ok(move(J,b,25,7));
  b[25] = 7;
  assert.ok(!move(J,b,25,7));
  assert.ok(move(J,b,25,5));
  b[20] = 5;
  assert.ok(!move(J,b,25,5));
  assert.ok(!move(J,b,56,55));
  assert.ok(!move(J,b,16,21));
  assert.ok(move(J,b,21,27));
  b[26] = 6;
  assert.ok(!move(J,b,26,31));
  b[27] = 7;
  assert.ok(move(J,b,27,32));
});

test('军棋吃子、排雷与夺旗，未排雷不能直接吃旗', () => {
  const b = position(J,{1:-1,58:1,6:4,7:-2,5:12});
  assert.ok(!move(J,b,6,1));
  const next = E.play(b,move(J,b,6,7));
  assert.equal(next[7],4);
  next[6] = 5;
  const won = E.play(next,move(J,next,6,1));
  assert.equal(E.outcome(J,won,-1,[],0).winner,1);
  for (const [a,d,result] of [[5,-2,-2],[3,-2,0],[12,-3,0],[5,-5,0],[6,-8,-8],[12,-8,12]]) {
    b[6] = a;
    b[7] = d;
    assert.equal(move(J,b,6,7).result,result);
  }
  assert.equal(E.outcome(J,position(J,{1:-1,58:1,6:5}),-1,[],0).winner,1);
});

test('两种棋离线 Worker 四档都能抓住一步胜，原棋盘不被搜索污染', () => {
  for (const kind of [X,J]) {
    const b = kind === J ? position(J,{1:-1,58:1,6:6,38:-8}) :
      position(X,{4:-1,85:1,12:5,14:5,49:7,18:5,22:-6});
    const original = b.slice();
    let result;
    const self = { postMessage(value) { result=value; } };
    vm.runInNewContext(E.workerSource(),{self,performance});
    for (const level of Object.keys(E.levels)) {
      self.onmessage({data:[kind,b,1,level]});
      const m = move(kind,b,result.from,result.to);
      assert.ok(m);
      const next = E.play(b,m);
      assert.equal(E.outcome(kind,next,-1,[],0)?.winner,1);
      assert.deepEqual(b,original);
    }
  }
});

test('猜数字末次猜中和用尽次数、扫雷首点、滑块乱序和 2048 额外出块', () => {
  const g = new GuessGame({ min:1, max:1000, limit:10, random:()=>0.999 });
  for (let i=1;i<=9;i++) assert.equal(g.guess(i).finished,false);
  assert.equal(g.guess(1).ok,false);
  assert.equal(g.guess(1000).status,'correct');
  g.reset();
  for (let i=1;i<=10;i++) g.guess(i);
  assert.ok(g.finished && !g.guess(1000).ok);
  for (const level of Object.keys(E.levels)) {
    const mines = new Minesweeper({level});
    mines.reveal(0,0);
    assert.ok(!mines.over && !mines.mines[0][0]);
  }
  for (const size of [3,4,5,6]) {
    const puzzle = new SlidingPuzzle({size});
    assert.ok(!puzzle.isSolved());
    assert.equal(new Set(puzzle.tiles).size,size*size);
  }
  const tiles = new Game2048({random:()=>0});
  tiles.moves=11;
  tiles.move('right');
  assert.equal(tiles.emptyCells().length,13);
});
