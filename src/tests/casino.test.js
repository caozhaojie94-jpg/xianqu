'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../casino-core');

const key = 'xianqu.chips.v2';
function walletWith(data) {
  const storage = new Map(data ? [[key, JSON.stringify(data)]] : []);
  global.window = { localStorage: {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v)
  } };
  return new C.ChipWallet();
}

test('旧钱包零存款升级，存取只转账不改变资产、借款、还本与救济资格', () => {
  const w = walletWith({ balance: 17000, debt: 1300, creditModelVersion: 2, repaidPrincipalTotal: 5000 });
  assert.equal(w.savings, 0);
  const net = w.netWorth();
  const lots = JSON.stringify(w.loanLots);
  assert.ok(w.transfer('deposit', 17000).ok);
  assert.equal(w.balance, 0);
  assert.ok(!w.canBet(50) && !w.rescueAvailable());
  assert.equal(w.ledger[0].net, net);
  const next = new C.ChipWallet();
  assert.equal(next.savings, 17000);
  for (const amount of [0, -1, 0.01, NaN, '5', 17001, Infinity]) assert.ok(!next.transfer('withdraw', amount).ok);
  assert.ok(next.transfer('withdraw', 5000).ok);
  assert.equal(next.balance, 5000);
  assert.equal(next.savings, 12000);
  assert.equal(next.netWorth(), net);
  assert.equal(next.creditLevel(), '良好');
  assert.equal(JSON.stringify(next.loanLots), lots);
  assert.equal(next.ledger[0].savings, 12000);
  next.round = {};
  assert.ok(!next.transfer('deposit', 500).ok);
  next.round = null;
  next.eventActive = true;
  assert.ok(!next.transfer('withdraw', 500).ok);
  assert.ok(!w.transfer('withdraw', 1).ok);
  assert.equal(new C.ChipWallet().savings, 12000);
});

test('各档胜局进入同一钱包，失败回滚、借贷、存款和规则校验', () => {
  const w = walletWith();
  w.borrow(1000);
  w.setAutoRepay(true);
  w.transfer('deposit', 10900);
  assert.ok(!w.awardWin('guess', -1).ok && !w.awardWin('fake', 1).ok);
  let total = 0;
  for (const [id, prizes] of Object.entries(C.WIN_PRIZES)) {
    for (const [i, amount] of prizes.slice(1).entries()) {
      assert.equal(w.awardWin(id, i).amount, amount);
      total += amount;
      assert.equal(w.balance, total);
      assert.equal(w.ledger[0].type, 'win');
    }
  }
  assert.equal(new C.ChipWallet().balance, total);
  assert.equal(w.debt, 1300);
  const before = JSON.stringify(w.moneyFields());
  window.localStorage.setItem = () => { throw Error('quota'); };
  assert.ok(!w.awardWin('junqi', 3).ok);
  assert.ok(!w.transfer('withdraw', 100).ok);
  assert.ok(!w.transfer('deposit', 100).ok);
  assert.equal(JSON.stringify(w.moneyFields()), before);
});

// 让 Fisher–Yates 依序发出指定点数，生产代码依旧使用同一副 52 张牌。
function deal(values) {
  const deck = C.makeDeck();
  const samples = values.map(value => {
    const i = deck.findIndex(card => card.value === value);
    assert.ok(i >= 0);
    const sample = (i + 0.5) / deck.length;
    deck[i] = deck[deck.length - 1];
    deck.pop();
    return sample;
  });
  return () => samples.shift() ?? 0;
}

function blackjack(values, wallet = walletWith(), bet = 500) {
  const game = new C.BlackjackGame(wallet, { bet, random: deal(values) });
  assert.ok(game.start().ok);
  return game;
}

test('旧版信用分、欠款、流水和阅读数据迁移，正常大额钱包二次加载不变', () => {
  for (const [creditScore, level] of [[40, '普通'], [60, '良好'], [80, '优秀'], [95, '黑金']]) {
    const w = walletWith({ balance: 34567, debt: 1300, creditScore,
      ledger: [{ amount: 100, balance: 34567, debt: 1300, label: '旧流水' }] });
    assert.equal(w.creditLevel(), level);
    assert.equal(w.loanLots[0].face, 1000);
    window.localStorage.setItem('reader', 'keep');
    const restored = new C.ChipWallet();
    assert.equal(restored.creditLevel(), level);
    assert.equal(restored.balance, 34567);
    assert.equal(restored.ledger[0].label, '旧流水');
    assert.equal(window.localStorage.getItem('reader'), 'keep');
  }
  const w = walletWith({ balance: 2200001, debt: 0, creditModelVersion: 2, repaidPrincipalTotal: 75000, autoRepay: true });
  assert.equal(w.balance, 2200001);
  assert.equal(w.autoRepay, true);
  assert.equal(w.creditLimit(), 200000);
  const huge = walletWith({ balance: 2000001, debt: 1340000, creditScore: 80 });
  assert.equal(huge.balance, 2000001);
  assert.equal(huge.debt, 1340000);
  assert.equal(huge.creditLevel(),'优秀');
  assert.equal(new C.ChipWallet().balance,2000001);
});

test('最早的钱包按原数额迁移，一次保留本金、备份、零余额与超过百万的流水', () => {
  for (const balance of [0,42,1000002]) {
    walletWith();
    const raw = JSON.stringify({balance, creditScore:60, ledger:[{amount:balance,balance,debt:0}]});
    window.localStorage.setItem('xianqu.chips.v1',raw);
    const w = new C.ChipWallet();
    assert.equal(w.balance,balance);
    assert.equal(w.ledger[0].amount,balance);
    assert.equal(window.localStorage.getItem('xianqu.chips.v1'),raw);
    assert.equal(window.localStorage.getItem(key+'.before-migration'),raw);
    assert.equal(w.creditLevel(),'良好');
    assert.equal(new C.ChipWallet().balance,balance);
  }
});

test('异常账目只读，决不把初始筹码和零负债写回', () => {
  for (const data of [{balance:-1,debt:50},{balance:1234,debt:null},{balance:24000,debt:175,savings:-1},
    {balance:2345,debt:100,creditModelVersion:99},{balance:Number.MAX_SAFE_INTEGER+1,debt:1300}]) {
    const w = walletWith(data);
    assert.ok(w.readOnly);
    assert.ok(!w.claimDaily().ok);
    assert.ok(!w.awardWin('junqi',3).ok);
    assert.equal(window.localStorage.getItem(key),JSON.stringify(data));
  }
});

test('九出十三归、整笔还清、额度与桌限保持 v1.21.1', () => {
  const w = walletWith();
  assert.equal(w.autoRepay, false);
  assert.equal(w.maxBorrowFace(), 20000);
  assert.equal(w.borrow(20001).ok, false);
  assert.equal(w.borrow(5000).received, 4500);
  assert.equal(w.debt, 6500);
  w.repay(6499);
  assert.equal(w.repaidPrincipalTotal, 0);
  assert.equal(new C.ChipWallet().loanLots[0].debtRemaining, 1);
  w.repayFull();
  assert.equal(w.maxBorrowFace(), 50000);
  for (const [amount, limit] of [[20000, 100000], [50000, 200000]]) {
    w.credit(amount);
    w.borrow(amount);
    w.repayFull();
    assert.equal(w.creditLimit(), limit);
  }
  assert.deepEqual(Object.values(C.TABLE_TIERS).map(t => [t.minBet, ...Object.values(t.limits).map(l => l.maxBet)]), [
    [50, 50000, 50000, 10000, 10000, 50000],
    [200, 100000, 100000, 30000, 30000, 100000],
    [1000, 250000, 250000, 80000, 80000, 250000]
  ]);
});

test('五桌禁止局中借款，可还款，离桌后可恢复借款', () => {
  for (const Game of [C.BlackjackGame, C.ThreeCardGame, C.DouDizhuGame, C.MahjongGame, C.SicBoGame]) {
    const wallet = walletWith();
    wallet.borrow(1000);
    const game = new Game(wallet, { random: deal([9, 7, 8, 5]) });
    assert.ok(game.start().ok);
    assert.notEqual(game.phase, 'over');
    const before = wallet.balance;
    assert.equal(wallet.borrow(500).ok, false);
    assert.equal(wallet.balance, before);
    assert.equal(wallet.repay(100).ok, true);
    wallet.round = null;
    assert.ok(wallet.borrow(100).ok);
  }
});

test('先问保险再查黑杰克，拒绝超额、负数和重复投保', () => {
  const game = blackjack([9, 9, 14, 12]);
  assert.equal(game.phase, 'insurance');
  assert.equal(game.state().dealer[1], null);
  for (const n of [251, -1, NaN, 0.5]) assert.equal(game.insure(n).ok, false);
  assert.equal(game.hit().ok, false);
  assert.ok(game.insure(250).ok);
  assert.equal(game.insurancePayout, 750);
  assert.equal(game.net, 0);
  assert.equal(game.insure(250).ok, false);
  assert.equal(game.wallet.balance, 10000);
  assert.ok(game.wallet.borrow(500).ok);
  assert.equal(blackjack([9, 10, 11, 14]).result, 'lose');
  assert.equal(blackjack([14, 10, 14, 13]).insure(0).state.result, 'push');
  assert.equal(blackjack([14, 10, 14, 9]).insure(100).state.net, 500);
  const allIn = blackjack([7, 7, 14, 6, 2], walletWith(), 10000);
  assert.equal(allIn.insuranceLimit, 0);
  allIn.insure(0);
  assert.equal(allIn.canSplit(), false);
  allIn.stand();
  assert.equal(allIn.state().dealerTotal, 19);
});

test('分 A 各补一张，21 点仅 1:1，四手封顶，同值花牌允许分', () => {
  const aces = blackjack([14, 14, 10, 9, 10, 14]);
  aces.split();
  assert.equal(aces.phase, 'over');
  assert.equal(aces.net, 0);
  assert.deepEqual(aces.hands.map(h => h.cards.length), [2, 2]);
  for (const method of ['hit', 'split', 'double', 'stand']) assert.equal(aces[method]().ok, false);
  const g = blackjack([11, 12, 9, 8, 13, 10, 11, 12, 13, 11]);
  for (let i = 0; i < 3; i++) assert.ok(g.split().ok);
  assert.equal(g.canSplit(), false);
  assert.equal(g.hands.length, 4);
  for (let i = 0; i < 4; i++) {
    assert.equal(g.activeHand, i);
    assert.equal(g.wallet.balance, 8000);
    g.stand();
  }
  assert.equal(g.wallet.balance, 12000);
});

test('分牌后加倍、爆牌、保险和手动还款合并，自动还款只扣一次', () => {
  const w = walletWith();
  w.borrow(1000);
  w.setAutoRepay(true);
  const g = blackjack([5, 5, 14, 7, 6, 10, 12, 9], w);
  g.insure(100);
  g.split();
  assert.ok(g.double().ok);
  assert.equal(g.activeHand, 1);
  assert.equal(w.debt, 1300);
  w.repay(200);
  g.hit();
  assert.deepEqual(g.hands.map(h => h.result), ['win', 'lose']);
  assert.equal(g.net, 400);
  assert.equal(w.debt, 1060);
  assert.equal(w.balance, 11060);
  g.finish();
  assert.equal(w.ledger.filter(e => e.label.includes('自动还款')).length, 1);
});

test('骰宝 216 种开骰逐一核对 17 个下注区域', () => {
  function payout(type, dice) {
    const total = dice.reduce((a, b) => a + b);
    const triple = new Set(dice).size === 1;
    if (type.startsWith('face')) {
      const hits = dice.filter(n => n === Number(type.at(-1))).length;
      return hits ? 1 + hits : 0;
    }
    if (triple) return type === 'triple' ? 25 : type === 'triple' + dice[0] ? 151 : 0;
    return [total < 11 ? 'small' : 'big', total % 2 ? 'odd' : 'even'].includes(type) ? 2 : 0;
  }
  assert.equal(Object.keys(C.SICBO_TYPES).length, 17);
  for (let n = 0; n < 216; n++) {
    const dice = [1, 6, 36].map(divisor => Math.floor(n / divisor) % 6 + 1);
    for (const type of Object.keys(C.SICBO_TYPES)) {
      let i = 0;
      const w = walletWith();
      const game = new C.SicBoGame(w, { random: () => (dice[i++] - 0.5) / 6 });
      game.start();
      assert.ok(game.placeBet(type, 50).ok);
      game.roll();
      assert.equal(w.balance, 9950 + 50 * payout(type, dice), type + ' ' + dice);
      assert.equal(game.roll().ok, false);
    }
  }
});

test('骰宝新旧分区、整局上限和撤回', () => {
  for (const { limits: { sicbo: limits } } of Object.values(C.TABLE_TIERS)) {
    const w = walletWith();
    w.credit(500000);
    const game = new C.SicBoGame(w, { limits });
    game.start();
    for (const [type, cap] of [['odd', limits.maxTotal], ['face6', limits.maxTotal / 2],
      ['triple', limits.maxAnyTriple], ['triple6', limits.maxSpecificTriple]]) {
      assert.ok(game.placeBet(type, cap).ok);
      assert.equal(game.placeBet(type, 1).ok, false);
      assert.ok(game.clearBets().ok);
    }
    assert.ok(game.placeBet('small', limits.maxTotal).ok);
    assert.equal(game.placeBet('even', 1).ok, false);
    game.clearBets();
    assert.equal(w.balance, 510000);
  }
});

test('四人底池、明暗牌、弃牌轮次、指定比牌和特殊 235', () => {
  const w = walletWith();
  const g = new C.ThreeCardGame(w, { bet: 500 });
  g.start();
  assert.equal(g.pot, 2000);
  assert.equal(new Set(g.players.flatMap(p => p.cards.map(c => c.id))).size, 12);
  assert.equal(new Set(g.state().players.slice(1).map(p => p.style)).size, 3);
  assert.ok(g.state().players.every(p => !p.hand && p.cards.every(c => !c)));
  g.peek();
  assert.ok(g.state().players[0].hand);
  g.call(0);
  g.fold(1);
  g.call(2);
  assert.equal(g.round, 1);
  g.call(3);
  assert.equal(g.round, 2);
  g.round = 5;
  assert.equal(g.compareWith(0, 1).ok, false);
  assert.equal(g.compareWith(0, 7).ok, false);
  g.players[0].hand = C.evaluateThree([{value: 2,suit:'s'}, {value: 3,suit:'h'}, {value: 5,suit:'d'}]);
  g.players[3].hand = C.evaluateThree(C.makeDeck().filter(c => c.value === 14).slice(0, 3));
  g.compareWith(0, 3);
  assert.ok(g.players[3].folded);
  assert.equal(g.state().players[3].hand, null);
  assert.equal(g.pot, 4500);
});

test('每个桌型使用相同发牌序列，AI 不读取其他人的牌，局局能收尾', () => {
  let first;
  for (const tier of Object.keys(C.TABLE_TIERS)) {
    for (let n = 0; n < 40; n++) {
      let seed = n + 13;
      const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      const w = walletWith();
      w.credit(1000000);
      const g = new C.ThreeCardGame(w, { tier, random });
      g.start();
      const dealt = g.players.map(p => p.cards);
      if (n === 0) {
        if (!first) first = dealt;
        assert.deepEqual(dealt, first);
        g.call(0);
        const player = g.players[0];
        const original = player.hand;
        Object.defineProperty(player, 'hand', { configurable: true, get() { throw Error('暗牌被读取'); } });
        g.aiAct();
        Object.defineProperty(player, 'hand', { value: original });
      }
      for (let turn = 0; turn < 30 && g.phase !== 'over'; turn++) {
        const r = g.current === 0 ? g.call(0) : g.aiAct();
        assert.ok(r.ok);
      }
      assert.equal(g.phase, 'over');
      assert.equal(w.round, null);
      assert.equal(w.balance, 1010000 + g.net);
    }
  }
});

test('高额桌地主拦截对手报单，麻将按可见牌计算有效进张', () => {
  const hand = C.makeDdzDeck().filter(c => c.suit === 's' && [4, 7, 14].includes(c.value));
  const move = C.chooseDdzMove(hand, { type: 'single', rank: 3, length: 1 }, Math.random, { strength: 2, danger: true });
  assert.equal(move.pattern.rank, 14);
  const g = new C.MahjongGame(walletWith(), { tier: 'whale', random: deal([]) });
  g.start();
  const tile = C.chooseMjDiscard(g.hands[0], 0, []);
  assert.ok(g.hands[0].includes(tile));
});

function wonEventGame(events) {
  const { key, bank } = events.session;
  if (key === 'blackjack') return blackjack([14, 10, 9, 8], bank);
  if (key === 'sicbo') {
    const samples = [0.02, 0.2, 0.4];
    const game = new C.SicBoGame(bank, { random: () => samples.shift() });
    game.start();
    game.placeBet('small', 500);
    game.roll();
    return game;
  }
  const game = new C.ThreeCardGame(bank, { random: deal([14, 14, 14, 2, 2, 7, 3, 3, 8, 4, 4, 9]) });
  game.start();
  game.call(0);
  game.fold(1);
  game.fold(2);
  game.fold(3);
  return game;
}

test('免费每日挑战按日去重，月度徽章跨月保留，首胜奖励保留称号和负债', () => {
  const w = walletWith();
  w.borrow(1000);
  w.setAutoRepay(true);
  w.bet(w.balance);
  window.localStorage.setItem('xianqu.progress.v1', 'old-rank');
  let date;
  const events = new C.TableEvents(w, () => date);
  for (const n of [1, 2, 3, 3, 4, 5]) {
    date = '2026-12-0' + n;
    assert.ok(events.open('daily').ok);
    const game = wonEventGame(events);
    events.checkpoint(game);
    events.checkpoint(game);
    assert.equal(events.status().monthCount, n);
    assert.equal(w.balance, n * 500);
    assert.equal(w.ledger.filter(e => e.type === 'prize').length, n);
    assert.equal(w.debt, 1300);
    events.close();
  }
  date = '2027-01-01';
  const next = new C.TableEvents(new C.ChipWallet(), () => date);
  assert.equal(next.status().monthCount, 0);
  assert.equal(next.status().totalDays, 5);
  assert.equal(next.status().badges['2026-12'], '2026-12-05');
  assert.equal(window.localStorage.getItem('xianqu.progress.v1'), 'old-rank');
  assert.equal(next.wallet.balance, 2500);
  next.wallet.bet(2000);
  assert.equal(next.open('cup').ok, false);
});

test('闲趣杯三关独立筹码、每次夺冠各发一次奖励，报名费和奖励都有流水', () => {
  let w = walletWith();
  w.borrow(1000);
  w.setAutoRepay(true);
  for (let attempt = 0; attempt < 2; attempt++) {
    for (let i = 0; i < 3; i++) {
      w = new C.ChipWallet();
      const events = new C.TableEvents(w);
      const entered = events.open('cup');
      assert.ok(entered.ok);
      assert.equal(entered.key, C.CUP_STAGES[i]);
      assert.equal(w.borrow(10).ok, false);
      assert.equal(w.claimDaily().ok, false);
      if (!i) assert.equal(events.session.bank.balance, 10000);
      const game = wonEventGame(events);
      events.checkpoint(game);
      events.checkpoint(game);
      events.close();
      assert.equal(w.debt, 1300);
    }
    assert.equal(w.events.cup, null);
    assert.equal(w.events.cupWins, attempt + 1);
    assert.equal(w.balance, attempt ? 12900 : 11900);
    assert.equal(w.ledger.filter(e => e.type === 'prize').length, attempt + 1);
    assert.equal(w.ledger.filter(e => e.type === 'entry').length, attempt + 1);
  }
});

test('关闭后续赛保留分牌、庄家暗牌、骰宝注码和四人轮次，无二次扣费', () => {
  let events = new C.TableEvents(walletWith());
  events.open('cup');
  let game = blackjack([5, 5, 14, 7, 6, 10, 12, 9], events.session.bank);
  game.insure(100);
  game.split();
  game.double();
  function resume() {
    const before = game.state();
    events.checkpoint(game);
    events = new C.TableEvents(new C.ChipWallet());
    game = events.open('cup').game;
    assert.deepEqual(game.state(), before);
    assert.equal(events.wallet.balance, 9000);
  }
  resume();
  game.hit();
  assert.equal(game.net, 400);
  events.checkpoint(game);
  events.close();
  events.open('cup');
  game = new C.SicBoGame(events.session.bank, {});
  game.start();
  game.placeBet('face1', 100);
  resume();
  game.random = () => 0;
  game.roll();
  events.checkpoint(game);
  events.close();
  events.open('cup');
  game = new C.ThreeCardGame(events.session.bank, { tier: 'high' });
  game.start();
  game.peek();
  game.call(0);
  resume();
  assert.ok(game.acted.has(0));
  assert.equal(game.strength, 1);
  game.fold(1);
  game.fold(2);
  game.fold(3);
  events.checkpoint(game);
  assert.equal(events.wallet.balance, 11000);
});

test('闲趣杯破产后结束，存储写入失败不扣报名费', () => {
  const w = walletWith();
  const events = new C.TableEvents(w);
  events.open('cup');
  const g = blackjack([9, 6, 10, 14], events.session.bank, 10000);
  events.checkpoint(g);
  assert.equal(events.data.cup, null);
  assert.equal(w.balance, 9000);
  events.close();
  window.localStorage.setItem = () => { throw Error('quota'); };
  assert.equal(events.open('cup').ok, false);
  assert.equal(w.balance, 9000);
  assert.equal(w.ledger.length, 1);
});

test('写入失败不改变还款本金，旧窗口不能覆盖新账目', () => {
  const w = walletWith();
  const stale = new C.ChipWallet();
  w.borrow(5000);
  const source = window.localStorage;
  const before = source.getItem(key);
  assert.equal(stale.claimDaily().unsaved, true);
  source.setItem = () => { throw Error('quota'); };
  assert.equal(w.repay(6500).unsaved, true);
  assert.deepEqual([w.balance, w.debt, w.repaidPrincipalTotal], [14500, 6500, 0]);
  assert.equal(w.ledger.length, 1);
  assert.equal(source.getItem(key), before);
  assert.equal(new C.ChipWallet().debt, 6500);
});

test('分牌加倍后重开，结算写入失败可按原牌序重试，仅还款一次', () => {
  let w = walletWith();
  w.borrow(1000);
  w.setAutoRepay(true);
  let g = new C.BlackjackGame(w, { random: deal([5, 5, 14, 7, 6, 10, 12, 9]) });
  const act = (action, ...args) => w.play('blackjack', 'normal', g, action, ...args);
  assert.ok(act('start').ok);
  assert.ok(act('insure', 100).ok);
  assert.ok(act('split').ok);
  assert.ok(act('double').ok);
  w.repay(200);
  w = new C.ChipWallet();
  g = w.round;
  assert.equal(g.activeHand, 1);
  assert.equal(w.borrow(500).ok, false);
  const { setItem } = window.localStorage;
  const before = g.state();
  const saved = w.lastRaw;
  window.localStorage.setItem = () => { throw Error('quota'); };
  assert.equal(act('hit').unsaved, true);
  assert.deepEqual(g.state(), before);
  assert.equal(w.lastRaw, saved);
  assert.equal(w.debt, 1100);
  let writes = 0;
  window.localStorage.setItem = (...args) => { writes++; setItem(...args); };
  assert.ok(act('hit').ok);
  assert.equal(writes, 1);
  w = new C.ChipWallet();
  assert.deepEqual([g.net, w.balance, w.debt, w.round], [400, 11060, 1060, null]);
  assert.equal(w.ledger.filter(e => e.label.includes('自动还款')).length, 1);
});

test('另外四桌保留原牌及桌档，未开骰撤注，放弃其余桌不退投入', () => {
  for (const [name, Game] of Object.entries({
    threecard: C.ThreeCardGame, sicbo: C.SicBoGame, mahjong: C.MahjongGame, doudizhu: C.DouDizhuGame
  })) {
    const w = walletWith();
    const g = new Game(w, { bet: 500, random: () => 0.41 });
    const act = (action, ...args) => w.play(name, 'normal', g, action, ...args);
    assert.ok(act('start').ok);
    if (name === 'sicbo') assert.ok(act('placeBet', 'odd', 500).ok);
    if (name === 'threecard') assert.ok(act('peek').ok);
    const saved = new C.ChipWallet();
    assert.deepEqual(saved.table, w.table);
    assert.deepEqual(saved.round.state(), g.state());
    if (name === 'threecard') assert.ok(saved.round.acted instanceof Set);
    assert.equal(new C.TableEvents(saved).open('cup').ok, false);
    assert.ok(saved.play(name, 'normal', saved.round, 'leave').ok);
    const next = new C.ChipWallet();
    assert.equal(next.table, null);
    assert.equal(next.balance, name === 'sicbo' ? 10000 : 9500);
  }
});

test('杯赛过关写入失败，回到原牌局并可重试，无重复报名费', () => {
  const w = walletWith();
  const events = new C.TableEvents(w);
  events.open('cup');
  const game = new C.BlackjackGame(events.session.bank, { random: deal([10, 9, 10, 7]) });
  assert.ok(events.play(game, 'start').ok);
  const { setItem } = window.localStorage;
  window.localStorage.setItem = () => { throw Error('quota'); };
  assert.equal(events.play(game, 'stand').unsaved, true);
  assert.equal(events.data.cup.stage, 0);
  assert.equal(events.session.result, null);
  assert.equal(game.phase, 'player');
  window.localStorage.setItem = setItem;
  assert.ok(events.play(game, 'stand').ok);
  const saved = new C.ChipWallet();
  assert.equal(saved.events.cup.stage, 1);
  assert.equal(saved.balance, 9000);
});

test('不可读的账目和无法识别的未完牌局只读保护', () => {
  for (const raw of ['{', JSON.stringify({ balance: 18000, debt: 0, creditModelVersion: 2, table: { key: 'unknown' } })]) {
    walletWith();
    window.localStorage.setItem(key, raw);
    const w = new C.ChipWallet();
    assert.equal(w.claimDaily().ok, false);
    assert.equal(window.localStorage.getItem(key), raw);
  }
});

// 按实际牌序找出配对，生产代码不提供直接领取奖励的接口。
function treasurePairs(game) {
  const deck = game.state.deck;
  return [...new Set(deck)].map(id => [deck.indexOf(id), deck.lastIndexOf(id)]);
}

test('深海寻宝零余额也能玩，四档反复通关立即入账，重载不重发', () => {
  const w = walletWith({ balance: 0, debt: 1300, creditModelVersion: 2, autoRepay: true,
    lastRescue: '2026-12-17', lastDaily: '2026-12-17', repaidPrincipalTotal: 5000 });
  const before = JSON.stringify(w.loanLots);
  const g = new C.TreasureGame(w);
  let sum = 0;
  for (const level of [0, 1, 2, 3, 0]) {
    assert.ok(g.start(level).ok);
    const pairs = treasurePairs(g);
    assert.equal(pairs.length, [6, 8, 10, 10][level]);
    assert.equal(g.state.deck.length, 2 * pairs.length);
    const prize = [1000, 2000, 4000, 6000][level];
    for (const [i, j] of pairs) {
      assert.equal(g.flip(i).amount, 0);
      assert.equal(w.balance, sum);
      assert.equal(g.flip(j).amount, g.won ? prize : 0);
    }
    sum += prize;
    assert.ok(g.won && g.over);
    assert.equal(w.balance, sum);
    assert.equal(w.ledger[0].amount, prize);
    assert.equal(w.ledger[0].type, 'treasure');
    assert.equal(g.flip(0).ok, false);
    const reloaded = new C.TreasureGame(new C.ChipWallet());
    assert.ok(reloaded.won);
    assert.equal(reloaded.flip(0).ok, false);
    assert.equal(reloaded.wallet.balance, sum);
  }
  assert.equal(w.ledger.length, 5);
  assert.equal(w.debt, 1300);
  assert.equal(w.repaidPrincipalTotal, 5000);
  assert.equal(JSON.stringify(w.loanLots), before);
  assert.equal(w.autoRepay, true);
  assert.equal(w.lastDaily, '2026-12-17');
  assert.equal(w.lastRescue, '2026-12-17');
});

test('寻宝不能重复翻同一张或已配对的牌，用尽次数与重开不扣不奖', () => {
  const w = walletWith();
  const g = new C.TreasureGame(w);
  for (const x of [-1, 4, '1', 0.4]) assert.equal(g.start(x).ok, false);
  assert.equal(g.flip(0).ok, false);
  assert.ok(g.start().ok);
  const [[a,b], [c], [d]] = treasurePairs(g);
  g.flip(a);
  for (const x of [-1, 12, NaN, '1', a]) assert.equal(g.flip(x).ok, false);
  assert.equal(g.state.turns, 0);
  assert.ok(g.flip(b).match);
  assert.equal(g.flip(a).ok, false);
  for (let i = 1; i < 12; i++) {
    g.flip(c);
    assert.equal(g.flip(d).match, false);
  }
  assert.ok(g.over && !g.won);
  assert.equal(g.flip(c).ok, false);
  assert.ok(g.start().ok);
  assert.equal(g.state.turns, 0);
  assert.equal(w.balance, 10000);
  assert.deepEqual(w.ledger, []);
});

test('寻宝最后一步写入失败可重试，已翻牌可恢复，旧窗口不能覆盖新账目', () => {
  const w = walletWith();
  const g = new C.TreasureGame(w);
  g.start();
  const pairs = treasurePairs(g);
  const [a, b] = pairs.pop();
  for (const [i,j] of pairs) { g.flip(i); g.flip(j); }
  g.flip(a);
  const other = new C.TreasureGame(new C.ChipWallet());
  assert.deepEqual(other.state, g.state);
  const { setItem } = window.localStorage;
  window.localStorage.setItem = () => { throw Error('quota'); };
  assert.equal(g.flip(b).unsaved, true);
  assert.equal(w.balance, 10000);
  assert.deepEqual(w.ledger, []);
  assert.deepEqual(g.state, other.state);
  window.localStorage.setItem = setItem;
  assert.equal(g.flip(b).amount, 1000);
  assert.equal(other.flip(b).unsaved, true);
  assert.equal(other.wallet.balance, 10000);
  const saved = new C.ChipWallet();
  assert.equal(saved.balance, 11000);
  assert.equal(saved.ledger.length, 1);
});

test('寻宝与未结束的普通桌、活动赛事隔离，保留可续赛的闲趣杯', () => {
  const w = walletWith();
  const g = new C.TreasureGame(w);
  g.start();
  const events = new C.TableEvents(w);
  for (const mode of ['cup', 'daily']) {
    assert.ok(events.open(mode).ok);
    assert.equal(g.flip(0).ok, false);
    assert.equal(g.start().ok, false);
    events.close();
  }
  const cup = JSON.stringify(w.events.cup);
  const table = new C.SicBoGame(w, { bet: 500 });
  assert.ok(w.play('sicbo', 'normal', table, 'start').ok);
  assert.equal(g.flip(0).ok, false);
  assert.ok(w.play('sicbo', 'normal', table, 'leave').ok);
  for (const [i,j] of treasurePairs(g)) { g.flip(i); g.flip(j); }
  assert.equal(w.balance, 10000);
  assert.equal(JSON.stringify(new C.ChipWallet().events.cup), cup);
});

test('无效寻宝存档不会发奖或重置账目，超出安全整数时不提交', () => {
  const w = walletWith({ balance: Number.MAX_SAFE_INTEGER, debt: 0, creditModelVersion: 2,
    events: { days: ['2026-12-01'], treasure: { level: 0, deck: Array(12).fill(0), found: [0], turns: 1 } } });
  assert.equal(w.events.treasure, undefined);
  const g = new C.TreasureGame(w);
  g.start();
  for (const [i, j] of treasurePairs(g)) { g.flip(i); g.flip(j); }
  assert.ok(!g.over);
  assert.equal(w.balance, Number.MAX_SAFE_INTEGER);
  assert.deepEqual(w.events.days, ['2026-12-01']);
  assert.deepEqual(w.ledger, []);
});
