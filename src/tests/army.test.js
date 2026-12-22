'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {strategy:E}=require('../core');
const F=E.field;
const random=seed=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const state=(mode,map)=>F.start(mode,Math.random,Object.assign(Array(F.multi(mode)?129:60).fill(0),map));
const plays=(g,from,to)=>F.actions(g).some(m=>m.from===from && m.to===to);
const go=(g,from,to)=>F.advance(g,{from,to});

test('五玩法与 100 组布阵，四军各 25 子，十字九站及铁路双向连通',()=>{
  assert.equal(Object.keys(F.modes).length,5);
  for (const mode of Object.keys(F.modes)) {
    const map=F.layout(mode);
    for (const edges of [map.lanes,map.tracks]) edges.forEach((row,i)=>{
      assert.equal(new Set(row).size,row.length);
      row.forEach(j=>assert.ok(j!==i && edges[j].includes(i)));
    });
    if (F.multi(mode)) {
      assert.equal(map.points.length,129);
      assert.equal(new Set(map.points.map(p=>p.join(','))).size,129);
      assert.equal(map.tents.size,20);
      for (let i=120;i<129;i++) assert.equal(map.tracks[i].length,4);
    }
    for (let seed=0;seed<20;seed++) {
      const g=F.start(mode,random(seed));
      for (let s=0;s<g.alive.length;s++) {
        const pieces=g.board.filter(p=>F.owner(p)===s).map(F.rank);
        assert.deepEqual(pieces.sort((a,b)=>a-b),[1,2,2,2,3,3,4,4,4,5,5,5,6,6,6,7,7,8,8,9,9,10,10,11,12]);
      }
      for (const i of map.tents) assert.equal(g.board[i],0);
      assert.ok(F.actions(g).length);
    }
  }
});
test('开局可交换阵型，军旗、地雷、炸弹和翻棋受限，开战后锁定',()=>{
  const g=F.start('dark',random(1));
  const a=F.swap(g,30,31);
  assert.equal(a.board[30],g.board[31]);
  assert.ok(F.swap(g,56,58));
  for (const r of [1,2,3]) assert.equal(F.swap(g,g.board.indexOf(r),30),null);
  assert.equal(F.swap(g,30,25),null);
  assert.equal(F.swap(go(g,30,25),31,32),null);
  assert.equal(F.swap(F.start('flip',random(1)),30,31),null);
});
test('暗棋的视图、行动提示和决策不因交换未暴露的军旗和军衔而变化',()=>{
  const a=F.start('dark',random(4)), b=F.start('dark',random(4));
  for (const [i,j] of [[1,3],[25,29]]) [b.board[i],b.board[j]]=[b.board[j],b.board[i]];
  const x=F.observe(a),y=F.observe(b);
  assert.deepEqual(x,y);
  assert.ok(!('history' in x));
  assert.equal(x.board.filter(p=>p===-13).length,25);
  const opts={depth:2,ms:Infinity};
  assert.deepEqual(F.decide(x,'master',random(6),opts),F.decide(y,'master',random(6),opts));
  for (let i=0;i<20;i++) {
    const sample=F.sample(x,random(i));
    assert.equal(sample.includes(-13),false);
    assert.deepEqual(sample.slice().sort(),a.board.slice().sort());
  }
  const g=state('dark',{1:-1,3:-5,6:6,8:7,9:-2,58:1});
  assert.ok(!plays(g,6,1) && !plays(g,8,3));
});
test('暗棋司令阵亡亮旗、铁路转弯亮工兵、交战后幸存者可见',()=>{
  const g=state('dark',{1:-1,58:1,30:3,25:-12,5:-2,4:-5,32:7});
  const next=go(g,30,25);
  assert.equal(F.observe(next,0).board[1],-1);
  assert.equal(F.observe(next,0).board[5],-13);
  const z=state('dark',{1:-1,58:1,25:4,39:-6,5:-2});
  const turn=go(z,25,29);
  assert.equal(F.observe(turn,1).board[29],13);
  const bent=go(z,25,9);
  assert.equal(F.observe(bent,1).board[9],4);
  const take=go(z,25,5);
  assert.equal(F.observe(take,1).board[5],4);
  assert.equal(F.observe(take,0).board[1],-1);
});
test('翻棋开局全扣，不能跨过或撞击暗子，翻一次换手，随机军旗受未翻雷保护',()=>{
  const g=F.start('flip',random(2));
  const v=F.observe(g);
  assert.equal(v.board.filter(p=>p===99).length,50);
  assert.ok(F.actions(g).every(m=>m.flip));
  const n=go(g,-1,0);
  assert.equal(n.turn,1);
  assert.equal(F.observe(n).board[0],g.board[0]);
  assert.throws(()=>go(n,-1,0));
  const s=state('flip',{1:7,58:1,6:-1,9:-2,10:-2,13:-2,20:-7});
  s.seen[1]=s.seen[6]=true;
  assert.ok(plays(s,1,0));
  assert.equal(plays(s,1,6),false);
  s.board[9]=s.board[10]=s.board[13]=0;
  s.losses[1][2]=3;
  assert.equal(go(s,1,6).result.winner,1);
});
test('四国铁路直行、工兵转弯、行营、挡路与盟友保护',()=>{
  const g=state('fourOpen',{30:7,120:26,125:-27,36:-10});
  assert.ok(plays(g,30,126) && plays(g,30,123));
  assert.ok(!plays(g,30,120) && !plays(g,30,125) && !plays(g,30,36));
  g.board[30]=4;
  assert.ok(plays(g,30,125));
  g.board[126]=5;g.board[32]=5;g.board[34]=5;
  assert.ok(!plays(g,30,125));
});
test('四国夺一旗仅淘汰一军、清场跳过、盟友胜局共享，红方出局后可接管绿方',()=>{
  const g=state('fourOpen',{58:1,1:21,61:-1,116:-21,66:6,75:-8,111:26,97:-25});
  const n=go(g,66,61);
  assert.equal(n.board[75],0);
  assert.deepEqual(n.alive,[true,false,true,true]);
  assert.equal(n.turn,2);
  assert.equal(n.result,null);
  assert.equal(go(n,111,116).result.winner,1);
  const h=state('four',{58:1,1:21,61:-1,116:-21,53:-7,44:4,111:26,97:-25});
  h.turn=1;
  const k=go(h,53,58);
  assert.equal(F.player(k),2);
  assert.equal(k.turn,2);
  assert.equal(k.board[44],0);
  assert.equal(k.result,null);
});
test('大师战术题：守住下一手会丢的军旗，不贪吃远处军长，优先夺旗与排雷',()=>{
  const suite=[
    [{1:-1,58:1,53:-6,52:9,25:12,20:-11,19:-7,7:-2},52,53],
    [{1:-1,58:1,6:5,53:-6,52:9},6,1],
    [{1:-1,58:1,6:4,7:-2,43:-9},6,7]
  ];
  for (const [map,from,to] of suite) {
    const g=state('open',map);
    const reply=F.decide(F.observe(g),'master',random(29),{ms:Infinity,depth:4});
    assert.deepEqual(reply,{from,to});
  }
});
test('五种军棋 Worker 四档均能给出合法行动，四方轮转，原棋盘不变',()=>{
  let action;
  const self={postMessage(m){action=m;}};
  vm.runInNewContext(E.workerSource(),{self,performance});
  for (const mode of Object.keys(F.modes)) {
    let g=F.start(mode,random(130));
    for (const level of Object.keys(E.levels)) {
      const before=JSON.stringify(g), v=F.observe(g);
      if (mode==='four' && !g.ply) assert.equal(v.board.filter(p=>F.rank(p)===13).length,75);
      self.onmessage({data:{field:v,level}});
      assert.equal(JSON.stringify(g),before);
      const prev=g.turn;
      g=F.advance(g,action);
      assert.equal(g.turn,(prev+1)%g.alive.length);
    }
  }
});
test('重复、无交战与无法行动判定，终局拒绝继续行动',()=>{
  const g=state('open',{1:-1,58:1,30:5,5:-6});
  g.quiet=119;
  const n=go(g,30,31);
  assert.equal(n.result.winner,0);
  assert.throws(()=>go(n,5,6));
  g.quiet=0;
  g.history=Array(2).fill(n.history.at(-1));
  assert.match(go(g,30,31).result.text,/重复/);
  g.board[5]=0;
  assert.equal(go(g,30,31).result.winner,1);
});
