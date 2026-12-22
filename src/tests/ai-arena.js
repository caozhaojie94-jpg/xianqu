'use strict';

// 例：node src/tests/ai-arena.js ../xianqu-v133/src 1200
// 使用指定的本地历史版源码作为固定对手及对照组。只运行自己信任的本地代码。
const {resolve} = require('node:path');
const assert = require('node:assert/strict');
const root = process.argv[2];
const games = Number(process.argv[3] || 1200);
if (!root || !Number.isInteger(games) || games<1) throw Error('请提供历史版本的 src 目录和正整数局数');
const baseline = require(resolve(root,'casino-core.js'));
const current = require('../casino-core');
const engines = [require(resolve(root,'core.js')),require('../core')];

function rng(seed) {
  return () => ((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

// 同一批牌，地主一律采用历史版最高档策略。只变更农民策略，逐局核对起手相同。
function farmers(C,seed) {
  const wallet={bet:()=>true,canBet:()=>true,credit(){}};
  const g=new C.DouDizhuGame(wallet,{tier:'whale',random:rng(seed*11647)});
  assert.ok(g.start().ok && g.bid(3).ok);
  assert.equal(g.landlord,0);
  const opening=g.hands.map(h=>h.map(c=>c.id));
  for (let t=0;t<180 && g.phase!=='over';t++) {
    if (g.current!==0) {
      assert.ok(g.aiTurn().ok);
      continue;
    }
    const move=baseline.chooseDdzMove(g.hands[0],g.lastPlay?.pattern,g.random,{
      strength:2,danger:g.hands.slice(1).some(h=>h.length===1),
      pairDanger:g.hands.slice(1).some(h=>h.length===2)
    });
    assert.ok((move ? g.play(0,move.cards) : g.pass(0)).ok);
  }
  assert.equal(g.phase,'over');
  return {opening,won:g.winner!==0};
}

const results={games,old:0,current:0,gained:0,lost:0};
for (let seed=10001;seed<=10000+games;seed++) {
  const a=farmers(baseline,seed),b=farmers(current,seed);
  assert.deepEqual(a.opening,b.opening);
  if (a.won) results.old++;
  if (b.won) results.current++;
  if (!a.won && b.won) results.gained++;
  if (a.won && !b.won) results.lost++;
}
console.log('斗地主农民获胜',results);

// 每个模式使用 40 个散球局面，只记录第一杆。运行速度受机器和后台负载影响。
function setup(engine,mode,seed) {
  const random=rng(seed*534711);
  const g=new engine.PoolGame(mode,{difficulty:'master',random});
  g.breakShot=false;
  g.turn='ai';
  const placed=[];
  for (const b of g.balls) {
    if ((mode!=='snooker' && b.id>4 && b.id<8) ||
        (mode==='snooker' && b.color==='red' && b.id>6)) b.active=false;
    if (!b.active) continue;
    do {
      b.x=75+random()*840;
      b.y=75+random()*370;
    } while (placed.some(p=>Math.hypot(p.x-b.x,p.y-b.y)<32));
    placed.push(b);
  }
  if (mode==='snooker') g.snooker.redsRemaining=placed.filter(b=>b.color==='red').length;
  return g;
}
for (const mode of ['eight','nine','snooker']) {
  const stats=engines.map(()=>({continueOrWin:0,foulOrLoss:0,ms:[]}));
  for (let seed=1;seed<=40;seed++) {
    const tables=engines.map(engine=>setup(engine,mode,seed));
    assert.deepEqual(tables[0].balls,tables[1].balls);
    for (const [i,g] of tables.entries()) {
      const start=performance.now(),m=g.getAiShot();
      stats[i].ms.push(performance.now()-start);
      assert.ok(g.shoot(m.angle,m.power));
      while (g.phase==='rolling') g.stepFrame();
      if (g.lastEvent.foul || g.winner==='human') stats[i].foulOrLoss++;
      if (g.winner==='ai' || (!g.winner && !g.lastEvent.foul && g.turn==='ai')) stats[i].continueOrWin++;
    }
  }
  console.log(mode,'历史版、当前版',stats.map(({ms,...rest})=>({...rest,p95ms:Math.round(ms.sort((a,b)=>a-b)[37])})));
}
