'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const G = require('../core');
const C = require('../casino-core');

test('五子棋唯一防点同时可反冲活四，强制胜搜索能继续', () => {
  const b = G.createBoard();
  for (const c of [3,4,5,6]) b[7][c]=G.BLACK;
  b[7][2]=G.WHITE;
  for (const r of [5,6,8]) b[r][7]=G.WHITE;
  const old=G.cloneBoard(b);
  assert.deepEqual(G.immediateWinningCells(b,G.BLACK),[[7,7]]);
  assert.deepEqual(G.vcfSearch(b,G.WHITE,6,Date.now()+1000),{row:7,col:7});
  assert.deepEqual(b,old);
});

test('象棋中炮对屏风马能衔接出车，左右镜像都逐步校验合法性', () => {
  const e=G.strategy;
  for (const mirror of [false,true]) {
    const sq=i=>mirror ? i+8-2*(i%9) : i;
    let b=e.initial('xiangqi'), turn=1;
    const history=[e.key(b,turn)];
    for (const [a,z] of [[70,67],[7,24],[88,69],[1,20],[89,88],[29,38]]) {
      const from=sq(a),to=sq(z),before=b.slice();
      if (turn===-1) assert.deepEqual(e.choose('xiangqi',b,turn,'master',history),{from,to});
      assert.deepEqual(b,before);
      const m=e.legal('xiangqi',b,turn).find(m=>m.from===from && m.to===to);
      assert.ok(m);
      b=e.play(b,m);
      turn=-turn;
      history.push(e.key(b,turn));
    }
  }
});

test('四国明棋知道另一侧敌军能乘铁路反吃，不为排长送军长', () => {
  const f=G.strategy.field;
  const view=f.observe(f.start('fourOpen',()=>.5));
  view.board=Object.assign(Array(129).fill(0),{1:21,58:1,61:-1,118:-21,5:-5,9:-32,10:11});
  const original=structuredClone(view);
  const choice=f.decide(view,'master',()=>.5,{ms:Infinity,depth:1});
  assert.equal(choice.from,10);
  assert.notEqual(choice.to,5);
  const next=G.strategy.play(view.board,f.movesFor('fourOpen',view.board,0).find(m=>m.to===choice.to));
  assert.ok(!f.movesFor('fourOpen',next,3).some(m=>m.target===11));
  assert.deepEqual(view,original);
});

test('翻棋排掉最后一雷后，搜索能看见下一步夺旗', () => {
  const f=G.strategy.field;
  const view=f.observe(f.start('flip',()=>.5));
  view.board=Object.assign(Array(60).fill(0),{1:-1,58:1,6:-2,5:4,9:11,14:-10,50:-5});
  view.losses[1][2]=2;
  view.losses[0][2]=3;
  const search=v=>f.decide(v,'master',()=>.5,{ms:Infinity,depth:4});
  assert.deepEqual(search(view),{from:5,to:6});
  view.board[5]=0;
  view.board[6]=4;
  view.losses[1][2]++;
  assert.deepEqual(search(view),{from:6,to:1});
});

test('未保存牌点记录的旧斗地主牌局可接着出牌，余额、存款与牌局不重置', t => {
  let raw=null;
  const oldWindow=global.window;
  t.after(()=>{ if (oldWindow===undefined) delete global.window; else global.window=oldWindow; });
  global.window={localStorage:{getItem:()=>raw,setItem:(k,v)=>{ raw=v; }}};
  const w=new C.ChipWallet();
  assert.ok(w.transfer('deposit',2000).ok);
  const g=new C.DouDizhuGame(w,{bet:500,random:()=>.41});
  assert.ok(w.play('doudizhu','normal',g,'start').ok);
  assert.ok(w.play('doudizhu','normal',g,'bid',3).ok);
  const snapshot=JSON.parse(raw);
  delete snapshot.table.state.playedRanks;
  raw=JSON.stringify(snapshot);
  const restored=new C.ChipWallet();
  const card=restored.round.hands[0][0];
  assert.deepEqual(restored.round.hands,g.hands);
  assert.ok(restored.play('doudizhu','normal',restored.round,'play',0,[card]).ok);
  const again=new C.ChipWallet();
  assert.equal(again.round.playedRanks[card.value],1);
  assert.equal(again.round.playedRanks.reduce((a,b)=>a+b),1);
  assert.equal(again.balance,w.balance);
  assert.equal(again.savings,2000);
  assert.equal(again.table.id,w.table.id);
});

function tiles(...kinds) {
  const deck=C.makeMahjongTiles();
  return kinds.map(kind=>deck.splice(deck.findIndex(t=>t.kind===kind),1)[0]);
}

test('杠后补张仍按每个固定面子扣三张，可判杠上开花', () => {
  const g=new C.MahjongGame({});
  g.hands[1]=tiles(0,1,2,9,10,11,18,19,20,27);
  g.melds[1]=[tiles(33,33,33,33)];
  g.wall=tiles(27,27).slice(1);
  assert.equal(C.isWinningMj(g.hands[1],1,1),false);
  g.drawReplacement(1);
  assert.equal(g.winner,1);
  assert.equal(g.winInfo.method,'杠上开花');
});

test('麻将仅下家可吃，改善向听才吃，七对听牌不拆对', () => {
  const g=new C.MahjongGame({});
  const hand=tiles(0,1,9,10,11,18,19,20,27,27,5,6,32);
  const [offered]=tiles(2);
  g.hands[2]=hand;
  assert.equal(g.resolveAiClaims(offered,0),false);
  g.hands[2]=[];
  g.hands[1]=hand;
  assert.equal(g.resolveAiClaims(offered,0),true);
  assert.equal(g.current,1);
  assert.equal(g.hands[1].length,11);
  assert.deepEqual(g.melds[1][0].map(t=>t.kind),[0,1,2]);
  const pairs=new C.MahjongGame({});
  pairs.hands[1]=tiles(0,0,4,4,8,8,12,12,16,16,19,19,30);
  assert.equal(pairs.resolveAiClaims(tiles(4,4,4)[2],0),false);
});

test('麻将先判胡再判碰吃，不能用没有胡牌权的响应强行结算', () => {
  const g=new C.MahjongGame({});
  g.hands[0]=tiles(0,1,3,5,7,10,12,14,16,18,21,25,30);
  g.hands[2]=tiles(0,1,9,10,11,18,19,20,24,25,26,27,27);
  g.hands[3]=tiles(2);
  g.phase='discard';
  g.current=3;
  g.discard(3,g.hands[3][0].id);
  assert.equal(g.winner,2);
  assert.equal(g.pendingClaim,null);
  const other=new C.MahjongGame({});
  other.phase='claim';
  other.pendingClaim={canPong:true,canWin:false,tile:tiles(2)[0]};
  assert.equal(other.claimWin().ok,false);
  assert.equal(other.winner,null);
});

function cards(...ranks) {
  const deck=C.makeDdzDeck();
  return ranks.map(v=>deck.splice(deck.findIndex(c=>c.value===v),1)[0]);
}

test('斗地主地主报单时农民拦截，否则尊重队友出牌权，只统计已打出的牌', () => {
  for (const danger of [false,true]) {
    const g=new C.DouDizhuGame({},{tier:'whale',random:()=>.5});
    const lead=cards(5);
    Object.assign(g,{phase:'playing',current:2,landlord:0,
      lastPlay:{player:1,cards:lead,pattern:C.classifyDdz(lead)},
      hands:[danger ? cards(9) : cards(9,8,7),cards(6,6),cards(4,10,15)]});
    assert.ok(g.aiTurn().ok);
    assert.equal(g.lastPlay.player,danger ? 2 : 1);
    assert.equal(g.playedRanks[15],danger ? 1 : 0);
    assert.equal(g.playedRanks[10],0);
  }
});

test('斗地主残局保留完整顺子，同时能用对子接手', () => {
  const hand=cards(3,4,5,6,7,8,11,11);
  const lead=C.chooseDdzMove(hand,null,()=>.5,{strength:2,enemyLeft:6});
  assert.equal(lead.pattern.type,'straight');
  assert.equal(lead.cards.length,6);
  assert.equal(C.classifyDdz(hand.filter(c=>!lead.cards.includes(c))).type,'pair');
});

test('炸金花加权估值与穷举剩余 18,424 种手牌一致，含特殊 235 和 A23', () => {
  const deck=C.makeDeck();
  for (const ids of [['2h','3s','5d'],['14h','2h','3h'],['12s','12d','10s']]) {
    const own=deck.filter(c=>ids.includes(c.id)),others=deck.filter(c=>!own.includes(c));
    const mine=C.evaluateThree(own);
    let wins=0,total=0;
    for (let i=0;i<49;i++) for (let j=i+1;j<49;j++) for (let k=j+1;k<49;k++) {
      const opponent=C.evaluateThree([others[i],others[j],others[k]]);
      if (C.compareThree(mine,opponent)>0) wins++;
      total++;
    }
    assert.equal(total,18424);
    assert.equal(C.threePercentile(own,mine),wins/total);
  }
});

test('三种台球的试杆不改变原局，后台计算的击球能交回真实球桌', () => {
  let shot;
  const self={postMessage(m){ shot=m; }};
  vm.runInNewContext(G.poolWorkerSource(),{self,performance});
  for (const mode of ['eight','nine','snooker']) {
    const g=new G.PoolGame(mode,{difficulty:'master',random:()=>.5});
    g.turn='ai';
    g.breakShot=false;
    g.phase='ball-in-hand';
    g.ballInHand=true;
    const prior=Object.assign(Object.create(G.PoolGame.prototype),g);
    g.placeAiCueBall();
    assert.equal(g.phase,'aiming');
    assert.ok(prior.canPlaceCueBall(g.cueBall.x,g.cueBall.y));
    const before=JSON.stringify(g);
    assert.ok(Number.isFinite(g.previewShot(.12,46)));
    assert.equal(JSON.stringify(g),before);
    const {random,...data}=g;
    shot=null;
    self.onmessage({data:structuredClone(data)});
    assert.ok(Number.isFinite(shot.angle) && shot.power>=1 && shot.power<=100);
    assert.equal(JSON.stringify(g),before);
    assert.ok(g.shoot(shot.angle,shot.power));
  }
});
