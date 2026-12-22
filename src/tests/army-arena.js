'use strict';
// 不读取游戏存档。每对棋局复用一个开局，双方互换先后手。完整实战可加 --full。
const { strategy: {field:F} } = require('../core');
const args=process.argv.slice(2);
const mode=args.find(a=>!a.startsWith('--')) || 'open';
const full=args.includes('--full');
const games=Number(args.find(a=>a.startsWith('--pairs='))?.slice(8) || 6);
if (!Number.isInteger(games) || games<1 || !Object.hasOwn(F.modes,mode)) throw Error('请指定玩法和正整数开局数');
function randomFor(seed) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}
const results={win:0,draw:0,loss:0,unfinished:0}, times=[];
const maxTurns=F.multi(mode) ? 600 : 360;
const masterDepth=F.secret(mode) || F.multi(mode) ? 3 : 4;
console.log(F.modes[mode],full ? '正式预算' : '固定深度 '+masterDepth+' 对 2',games+' 对开局');
for (let k=0;k<games;k++) {
  const seed=[18,392,4646,6868,7903,998][k] ?? 7193+k*271;
  const start=F.start(mode,randomFor(seed));
  for (const master of [0,1]) {
    let g=start;
    const rng=g.alive.map((_,s)=>randomFor(seed*5+s));
    while (!g.result && g.ply<maxTurns) {
      const strong=g.turn%2===master;
      const options=full ? {} : {ms:Infinity,depth:strong ? masterDepth : 2};
      const began=performance.now();
      const action=F.decide(F.observe(g),strong ? 'master' : 'normal',rng[g.turn],options);
      if (strong) times.push(performance.now()-began);
      g=F.advance(g,action);
    }
    const verdict=!g.result ? 'unfinished' : !g.result.winner ? 'draw' : g.result.winner===(master ? -1 : 1) ? 'win' : 'loss';
    results[verdict]++;
    console.log(seed,master ? '大师后手' : '大师先手',verdict,g.ply,g.result?.text || '达到步数上限');
  }
}
times.sort((a,b)=>a-b);
console.log(JSON.stringify({...results,masterMoves:times.length,p95ms:Math.round(times[Math.floor(times.length*.95)])}));
