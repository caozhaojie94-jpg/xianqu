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
