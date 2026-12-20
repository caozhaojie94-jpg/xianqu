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
  assert.equal(walletWith({ balance: 1000001, debt: 0 }).migrated, true);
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
