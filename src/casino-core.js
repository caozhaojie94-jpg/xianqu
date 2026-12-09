/*
 * 闲趣 · 牌桌核心
 * 21 点、三张牌、斗地主、麻将的纯规则逻辑。
 * 所有游戏只使用本地随机数，不联网。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CasinoCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'xianqu.chips.v1';
  const START_BALANCE = 1000;
  const DAILY_BONUS = 200;
  const RESCUE_BONUS = 100;

  function todayKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
  }

  function readJson(key) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      /* 无 localStorage 时仅保留内存状态 */
    }
  }

  class ChipWallet {
    constructor(options) {
      const opts = options || {};
      this.key = opts.key || STORAGE_KEY;
      this.balance = START_BALANCE;
      this.lastDaily = '';
      this.lastRescue = '';
      this.listeners = [];
      this.load();
    }

    load() {
      const saved = readJson(this.key);
      if (!saved) return;
      const balance = Number(saved.balance);
      this.balance = Number.isFinite(balance) && balance >= 0 ? Math.floor(balance) : START_BALANCE;
      this.lastDaily = typeof saved.lastDaily === 'string' ? saved.lastDaily : '';
      this.lastRescue = typeof saved.lastRescue === 'string' ? saved.lastRescue : '';
    }

    save() {
      writeJson(this.key, {
        balance: this.balance,
        lastDaily: this.lastDaily,
        lastRescue: this.lastRescue
      });
    }

    onChange(listener) {
      if (typeof listener === 'function') this.listeners.push(listener);
    }

    notify() {
      this.listeners.forEach((listener) => {
        try {
          listener(this.balance, this);
        } catch (error) {
          /* 忽略单个监听器错误 */
        }
      });
    }

    canBet(amount) {
      return Number.isFinite(amount) && amount > 0 && this.balance >= amount;
    }

    bet(amount) {
      const value = Math.floor(Number(amount));
      if (!this.canBet(value)) return false;
      this.balance -= value;
      this.save();
      this.notify();
      return true;
    }

    credit(amount) {
      const value = Math.max(0, Math.floor(Number(amount)));
      if (!value) return;
      this.balance += value;
      this.save();
      this.notify();
    }

    dailyAvailable() {
      return this.lastDaily !== todayKey();
    }

    claimDaily() {
      if (!this.dailyAvailable()) {
        return { ok: false, message: '今天的筹码补给已经领过了' };
      }
      this.lastDaily = todayKey();
      this.balance += DAILY_BONUS;
      this.save();
      this.notify();
      return { ok: true, amount: DAILY_BONUS };
    }

    rescueAvailable() {
      return this.balance < 50 && this.lastRescue !== todayKey();
    }

    claimRescue() {
      if (!this.rescueAvailable()) {
        return { ok: false, message: '暂时不需要救济，或今天已经领过' };
      }
      this.lastRescue = todayKey();
      this.balance += RESCUE_BONUS;
      this.save();
      this.notify();
      return { ok: true, amount: RESCUE_BONUS };
    }
  }

  /* ------------------------------------------------------------------ */
  /* 扑克牌                                                              */
  /* ------------------------------------------------------------------ */

  const SUITS = [
    { id: 's', symbol: '♠', red: false },
    { id: 'h', symbol: '♥', red: true },
    { id: 'c', symbol: '♣', red: false },
    { id: 'd', symbol: '♦', red: true }
  ];

  const RANKS = [
    { value: 2, label: '2' },
    { value: 3, label: '3' },
    { value: 4, label: '4' },
    { value: 5, label: '5' },
    { value: 6, label: '6' },
    { value: 7, label: '7' },
    { value: 8, label: '8' },
    { value: 9, label: '9' },
    { value: 10, label: '10' },
    { value: 11, label: 'J' },
    { value: 12, label: 'Q' },
    { value: 13, label: 'K' },
    { value: 14, label: 'A' }
  ];

  function shuffle(items, randomFn) {
    const random = typeof randomFn === 'function' ? randomFn : Math.random;
    const list = items.slice();
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      const temp = list[i];
      list[i] = list[j];
      list[j] = temp;
    }
    return list;
  }

  function makeDeck() {
    const deck = [];
    SUITS.forEach((suit) => {
      RANKS.forEach((rank) => {
        deck.push({
          id: `${rank.value}${suit.id}`,
          value: rank.value,
          label: rank.label,
          suit: suit.id,
          suitSymbol: suit.symbol,
          red: suit.red
        });
      });
    });
    return deck;
  }

  function drawCard(deck) {
    return deck.pop() || null;
  }

  function handValue(cards) {
    let total = 0;
    let aces = 0;
    cards.forEach((card) => {
      if (card.value === 14) {
        total += 11;
        aces += 1;
      } else if (card.value >= 10) {
        total += 10;
      } else {
        total += card.value;
      }
    });
    while (total > 21 && aces > 0) {
      total -= 10;
      aces -= 1;
    }
    return { total, soft: aces > 0 };
  }

  /* ------------------------------------------------------------------ */
  /* 21 点                                                               */
  /* ------------------------------------------------------------------ */

  class BlackjackGame {
    constructor(wallet, options) {
      const opts = options || {};
      this.wallet = wallet;
      this.bet = Math.max(1, Math.floor(opts.bet || 50));
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.deck = [];
      this.player = [];
      this.dealer = [];
      this.phase = 'idle';
      this.result = null;
      this.message = '';
      this.stake = 0;
      this.round = 0;
    }

    start() {
      if (!this.wallet.bet(this.bet)) {
        return { ok: false, message: '筹码不足，先去牌桌领一下补给吧' };
      }
      this.stake = this.bet;
      this.deck = shuffle(makeDeck(), this.random);
      this.player = [drawCard(this.deck), drawCard(this.deck)];
      this.dealer = [drawCard(this.deck), drawCard(this.deck)];
      this.phase = 'player';
      this.result = null;
      this.message = '';
      this.round += 1;

      const playerBJ = handValue(this.player).total === 21;
      const dealerBJ = handValue(this.dealer).total === 21;
      if (playerBJ || dealerBJ) {
        this.finish();
      }
      return { ok: true, state: this.state() };
    }

    hit() {
      if (this.phase !== 'player') return { ok: false, message: '现在不能要牌' };
      this.player.push(drawCard(this.deck));
      if (handValue(this.player).total > 21) {
        this.finish();
      }
      return { ok: true, state: this.state() };
    }

    stand() {
      if (this.phase !== 'player') return { ok: false, message: '现在不能停牌' };
      this.dealerPlay();
      this.finish();
      return { ok: true, state: this.state() };
    }

    double() {
      if (this.phase !== 'player' || this.player.length !== 2) {
        return { ok: false, message: '只有首两张牌可以加倍' };
      }
      if (!this.wallet.bet(this.bet)) {
        return { ok: false, message: '筹码不足，无法加倍' };
      }
      this.stake += this.bet;
      this.player.push(drawCard(this.deck));
      if (handValue(this.player).total <= 21) this.dealerPlay();
      this.finish();
      return { ok: true, state: this.state() };
    }

    dealerPlay() {
      while (handValue(this.dealer).total < 17) {
        this.dealer.push(drawCard(this.deck));
      }
    }

    finish() {
      const player = handValue(this.player).total;
      const dealer = handValue(this.dealer).total;
      let outcome;
      if (player > 21) outcome = 'lose';
      else if (dealer > 21) outcome = 'win';
      else if (player > dealer) outcome = 'win';
      else if (player < dealer) outcome = 'lose';
      else outcome = 'push';

      const playerBJ = player === 21 && this.player.length === 2;
      const dealerBJ = dealer === 21 && this.dealer.length === 2;
      if (playerBJ && !dealerBJ) outcome = 'blackjack';
      else if (playerBJ && dealerBJ) outcome = 'push';

      if (outcome === 'blackjack') {
        this.wallet.credit(Math.floor(this.stake * 2.5));
        this.message = '黑杰克！按 3:2 赔付';
      } else if (outcome === 'win') {
        this.wallet.credit(this.stake * 2);
        this.message = '你赢了，筹码翻倍';
      } else if (outcome === 'push') {
        this.wallet.credit(this.stake);
        this.message = '平局，退回本局筹码';
      } else {
        this.message = '这局输给了庄家';
      }
      this.result = outcome;
      this.phase = 'over';
    }

    state(revealDealer) {
      const hideHole = this.phase === 'player' && !revealDealer;
      const dealerCards = hideHole ? [this.dealer[0], null] : this.dealer.slice();
      return {
        phase: this.phase,
        player: this.player.slice(),
        dealer: dealerCards,
        playerTotal: handValue(this.player).total,
        dealerTotal: hideHole ? handValue([this.dealer[0]]).total : handValue(this.dealer).total,
        result: this.result,
        message: this.message,
        stake: this.stake,
        bet: this.bet,
        round: this.round
      };
    }
  }

  /* ------------------------------------------------------------------ */
  /* 三张牌                                                              */
  /* ------------------------------------------------------------------ */

  const THREE_NAMES = ['单张', '对子', '顺子', '金花', '顺金', '豹子'];

  function evaluateThree(cards) {
    const values = cards.map((card) => card.value).sort((a, b) => b - a);
    const flush = cards.every((card) => card.suit === cards[0].suit);
    const counts = {};
    values.forEach((value) => {
      counts[value] = (counts[value] || 0) + 1;
    });
    const groups = Object.entries(counts)
      .map(([value, count]) => ({ value: Number(value), count }))
      .sort((a, b) => b.count - a.count || b.value - a.value);

    let straight = false;
    let straightHigh = values[0];
    if (values[0] - values[1] === 1 && values[1] - values[2] === 1) {
      straight = true;
    } else if (values[0] === 14 && values[1] === 3 && values[2] === 2) {
      straight = true;
      straightHigh = 3;
    }

    let category = 0;
    if (groups[0].count === 3) category = 5;
    else if (straight && flush) category = 4;
    else if (flush) category = 3;
    else if (straight) category = 2;
    else if (groups[0].count === 2) category = 1;

    const kickers = [];
    groups.forEach((group) => {
      for (let i = 0; i < group.count; i += 1) kickers.push(group.value);
    });
    if (category === 2 || category === 4) kickers[0] = straightHigh;

    return {
      category,
      name: THREE_NAMES[category],
      values,
      kickers,
      flush,
      straight,
      strength: category * 1000000 + kickers[0] * 10000 + (kickers[1] || 0) * 100 + (kickers[2] || 0)
    };
  }

  function compareThree(a, b) {
    for (let i = 0; i < 3; i += 1) {
      const av = a.kickers[i] || 0;
      const bv = b.kickers[i] || 0;
      if (av !== bv) return av > bv ? 1 : -1;
    }
    return 0;
  }

  class ThreeCardGame {
    constructor(wallet, options) {
      const opts = options || {};
      this.wallet = wallet;
      this.bet = Math.max(1, Math.floor(opts.bet || 50));
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.players = [];
      this.phase = 'idle';
      this.result = null;
      this.message = '';
      this.pot = 0;
      this.stake = 0;
    }

    start() {
      if (!this.wallet.bet(this.bet)) {
        return { ok: false, message: '筹码不足，先去领一下补给吧' };
      }
      this.stake = this.bet;
      this.pot = this.bet * 3;
      const deck = shuffle(makeDeck(), this.random);
      this.players = [
        { name: '你', cards: [drawCard(deck), drawCard(deck), drawCard(deck)], human: true, folded: false },
        { name: '阿岚', cards: [drawCard(deck), drawCard(deck), drawCard(deck)], folded: false },
        { name: '小满', cards: [drawCard(deck), drawCard(deck), drawCard(deck)], folded: false }
      ];
      this.players.forEach((player) => {
        player.hand = evaluateThree(player.cards);
      });
      this.phase = 'player';
      this.result = null;
      this.message = '';
      return { ok: true, state: this.state() };
    }

    call() {
      if (this.phase !== 'player') return { ok: false, message: '现在不能跟注' };
      if (!this.wallet.bet(this.bet)) return { ok: false, message: '筹码不足，无法跟注' };
      this.stake += this.bet;
      this.pot += this.bet;
      this.resolveAI();
      return { ok: true, state: this.state() };
    }

    fold() {
      if (this.phase !== 'player') return { ok: false, message: '现在不能弃牌' };
      this.players[0].folded = true;
      this.phase = 'over';
      this.result = 'fold';
      this.message = '你弃牌了，损失本局底注';
      this.resolveAI(false);
      return { ok: true, state: this.state() };
    }

    resolveAI(callHuman) {
      const shouldCall = callHuman !== false;
      this.players.slice(1).forEach((player) => {
        if (!shouldCall) return;
        const hand = player.hand;
        const high = hand.values[0];
        const threshold = hand.category >= 1 || (high >= 13 && hand.values[1] >= 10);
        if (threshold || this.random() < 0.22) {
          this.pot += this.bet;
        } else {
          player.folded = true;
        }
      });

      if (shouldCall && !this.players[0].folded) {
        const active = this.players.filter((player) => !player.folded);
        let winner = active[0];
        active.forEach((player) => {
          if (compareThree(player.hand, winner.hand) > 0) winner = player;
        });
        if (winner.human) {
          this.wallet.credit(this.pot);
          this.result = 'win';
          this.message = `你的${winner.hand.name}最大，赢下 ${this.pot} 筹码`;
        } else {
          this.result = 'lose';
          this.message = `${winner.name}的${winner.hand.name}更大，这局输了`;
        }
      } else if (this.players[0].folded) {
        this.result = 'fold';
      }
      this.phase = 'over';
    }

    state() {
      return {
        phase: this.phase,
        players: this.players.map((player) => ({
          name: player.name,
          cards: player.cards,
          hand: player.hand,
          folded: player.folded,
          human: Boolean(player.human)
        })),
        pot: this.pot,
        stake: this.stake,
        result: this.result,
        message: this.message,
        bet: this.bet
      };
    }
  }

  /* ------------------------------------------------------------------ */
  /* 斗地主                                                              */
  /* ------------------------------------------------------------------ */

  const DDZ_LABELS = {
    3: '3',
    4: '4',
    5: '5',
    6: '6',
    7: '7',
    8: '8',
    9: '9',
    10: '10',
    11: 'J',
    12: 'Q',
    13: 'K',
    14: 'A',
    15: '2',
    16: '小王',
    17: '大王'
  };

  function makeDdzDeck() {
    const deck = [];
    for (let value = 3; value <= 15; value += 1) {
      SUITS.forEach((suit) => {
        deck.push({
          id: `d${value}${suit.id}`,
          value,
          label: DDZ_LABELS[value],
          suit: suit.id,
          suitSymbol: suit.symbol,
          red: suit.red
        });
      });
    }
    deck.push({ id: 'joker-small', value: 16, label: '小王', suit: 'joker', suitSymbol: '★', red: false });
    deck.push({ id: 'joker-big', value: 17, label: '大王', suit: 'joker', suitSymbol: '★', red: true });
    return deck;
  }

  function sortDdzCards(cards) {
    return cards.slice().sort((a, b) => b.value - a.value || String(b.suit).localeCompare(String(a.suit)));
  }

  function ddzCounts(cards) {
    const counts = {};
    cards.forEach((card) => {
      counts[card.value] = (counts[card.value] || 0) + 1;
    });
    return counts;
  }

  function classifyDdz(cards) {
    const list = sortDdzCards(cards);
    const n = list.length;
    if (!n) return null;
    const counts = ddzCounts(list);
    const values = Object.keys(counts).map(Number).sort((a, b) => a - b);
    const groups = values.map((value) => ({ value, count: counts[value] }));

    if (n === 2 && counts[16] === 1 && counts[17] === 1) {
      return { type: 'rocket', rank: 100, length: 2, label: '王炸' };
    }
    if (n === 4 && values.length === 1 && counts[values[0]] === 4) {
      return { type: 'bomb', rank: values[0], length: 4, label: '炸弹' };
    }
    if (n === 1) {
      return { type: 'single', rank: values[0], length: 1, label: '单张' };
    }
    if (n === 2 && values.length === 1) {
      return { type: 'pair', rank: values[0], length: 2, label: '对子' };
    }
    if (n === 3 && values.length === 1) {
      return { type: 'triple', rank: values[0], length: 3, label: '三张' };
    }
    if (n === 4 && values.length === 2) {
      const triple = groups.find((group) => group.count === 3);
      const single = groups.find((group) => group.count === 1);
      if (triple && single) {
        return { type: 'tripleSingle', rank: triple.value, length: 4, label: '三带一' };
      }
    }
    if (n === 5 && values.length === 2) {
      const triple = groups.find((group) => group.count === 3);
      const pair = groups.find((group) => group.count === 2);
      if (triple && pair) {
        return { type: 'triplePair', rank: triple.value, length: 5, label: '三带二' };
      }
    }

    const sortedValues = values.slice().sort((a, b) => a - b);
    const consecutive = function (arr) {
      for (let i = 1; i < arr.length; i += 1) {
        if (arr[i] !== arr[i - 1] + 1) return false;
      }
      return true;
    };

    if (n >= 5 && values.length === n && consecutive(sortedValues) && sortedValues[n - 1] <= 14) {
      return { type: 'straight', rank: sortedValues[n - 1], length: n, label: '顺子' };
    }
    if (n >= 6 && n % 2 === 0 && groups.every((group) => group.count === 2) && consecutive(sortedValues) && sortedValues[sortedValues.length - 1] <= 14) {
      return { type: 'pairStraight', rank: sortedValues[sortedValues.length - 1], length: n, label: '连对' };
    }
    if (n >= 6 && n % 3 === 0 && groups.every((group) => group.count === 3) && consecutive(sortedValues) && sortedValues[sortedValues.length - 1] <= 14) {
      return { type: 'airplane', rank: sortedValues[sortedValues.length - 1], length: n, label: '飞机' };
    }
    return null;
  }

  function ddzBeats(candidate, current) {
    if (!candidate) return false;
    if (!current) return true;
    if (candidate.type === 'rocket') return current.type !== 'rocket';
    if (current.type === 'rocket') return false;
    if (candidate.type === 'bomb' && current.type !== 'bomb') return true;
    if (current.type === 'bomb' && candidate.type !== 'bomb') return false;
    if (candidate.type !== current.type || candidate.length !== current.length) return false;
    return candidate.rank > current.rank;
  }

  function generateDdzMoves(hand) {
    const sorted = sortDdzCards(hand);
    const groups = {};
    sorted.forEach((card) => {
      if (!groups[card.value]) groups[card.value] = [];
      groups[card.value].push(card);
    });
    const values = Object.keys(groups).map(Number).sort((a, b) => a - b);
    const seen = new Set();
    const moves = [];
    const push = function (cards) {
      const key = cards.map((card) => card.id).sort().join(',');
      if (seen.has(key)) return;
      const pattern = classifyDdz(cards);
      if (!pattern) return;
      seen.add(key);
      moves.push({ cards: sortDdzCards(cards), pattern });
    };
    const take = function (value, count) {
      return groups[value].slice(0, count);
    };
    const consecutive = function (arr) {
      for (let i = 1; i < arr.length; i += 1) {
        if (arr[i] !== arr[i - 1] + 1) return false;
      }
      return true;
    };

    values.forEach((value) => {
      push(take(value, 1));
      if (groups[value].length >= 2) push(take(value, 2));
      if (groups[value].length >= 3) push(take(value, 3));
      if (groups[value].length >= 4) push(take(value, 4));
    });

    if (groups[16] && groups[17]) push([groups[16][0], groups[17][0]]);

    values.forEach((tripleValue) => {
      if (groups[tripleValue].length < 3) return;
      values.forEach((other) => {
        if (other === tripleValue) return;
        if (groups[other].length >= 1) push(take(tripleValue, 3).concat(take(other, 1)));
        if (groups[other].length >= 2) push(take(tripleValue, 3).concat(take(other, 2)));
      });
    });

    for (let start = 3; start <= 10; start += 1) {
      for (let length = 5; start + length - 1 <= 14; length += 1) {
        const seq = [];
        for (let i = 0; i < length; i += 1) seq.push(start + i);
        if (seq.every((value) => groups[value] && groups[value].length >= 1)) {
          push(seq.reduce((cards, value) => cards.concat(take(value, 1)), []));
        }
      }
    }
    for (let start = 3; start <= 12; start += 1) {
      for (let length = 3; start + length - 1 <= 14; length += 1) {
        const seq = [];
        for (let i = 0; i < length; i += 1) seq.push(start + i);
        if (seq.every((value) => groups[value] && groups[value].length >= 2)) {
          push(seq.reduce((cards, value) => cards.concat(take(value, 2)), []));
        }
      }
    }
    for (let start = 3; start <= 13; start += 1) {
      for (let length = 2; start + length - 1 <= 14; length += 1) {
        const seq = [];
        for (let i = 0; i < length; i += 1) seq.push(start + i);
        if (seq.every((value) => groups[value] && groups[value].length >= 3)) {
          push(seq.reduce((cards, value) => cards.concat(take(value, 3)), []));
        }
      }
    }

    return moves;
  }

  function chooseDdzMove(hand, lastPattern, randomFn) {
    const random = typeof randomFn === 'function' ? randomFn : Math.random;
    let moves = generateDdzMoves(hand).filter((move) => ddzBeats(move.pattern, lastPattern));
    if (!moves.length) return null;

    const allIn = moves.filter((move) => move.cards.length === hand.length);
    if (allIn.length) return allIn[0];

    if (lastPattern) {
      const safe = moves.filter((move) => move.pattern.type !== 'bomb' && move.pattern.type !== 'rocket');
      if (safe.length) moves = safe;
      moves.sort((a, b) => a.pattern.rank - b.pattern.rank || a.cards.length - b.cards.length);
      return moves[0];
    }

    const safe = moves.filter((move) => move.pattern.type !== 'bomb' && move.pattern.type !== 'rocket');
    if (safe.length) moves = safe;
    moves.sort((a, b) => {
      const scoreA = a.pattern.rank * 10 - a.cards.length * 24 + random() * 3;
      const scoreB = b.pattern.rank * 10 - b.cards.length * 24 + random() * 3;
      return scoreA - scoreB;
    });
    return moves[0];
  }

  class DouDizhuGame {
    constructor(wallet, options) {
      const opts = options || {};
      this.wallet = wallet;
      this.bet = Math.max(1, Math.floor(opts.bet || 50));
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.hands = [[], [], []];
      this.bottom = [];
      this.landlord = null;
      this.current = 0;
      this.lastPlay = null;
      this.passes = 0;
      this.phase = 'idle';
      this.winner = null;
      this.message = '';
      this.stake = 0;
    }

    start() {
      if (!this.wallet.bet(this.bet)) {
        return { ok: false, message: '筹码不足，先去领一下补给吧' };
      }
      this.stake = this.bet;
      const deck = shuffle(makeDdzDeck(), this.random);
      this.hands = [[], [], []];
      for (let i = 0; i < 51; i += 1) this.hands[i % 3].push(deck.pop());
      this.bottom = [deck.pop(), deck.pop(), deck.pop()];
      this.hands = this.hands.map(sortDdzCards);
      this.landlord = null;
      this.current = 0;
      this.lastPlay = null;
      this.passes = 0;
      this.phase = 'bidding';
      this.winner = null;
      this.message = '看牌后决定要不要叫地主';
      return { ok: true, state: this.state() };
    }

    callLandlord(want) {
      if (this.phase !== 'bidding') return { ok: false, message: '现在不能叫地主' };
      this.landlord = want ? 0 : 1;
      this.hands[this.landlord] = sortDdzCards(this.hands[this.landlord].concat(this.bottom));
      this.phase = 'playing';
      this.current = this.landlord;
      this.lastPlay = null;
      this.passes = 0;
      this.message = this.landlord === 0 ? '你成为地主，先出牌' : '阿岚成为地主，你先看牌';
      return { ok: true, state: this.state() };
    }

    play(index, cards) {
      if (this.phase !== 'playing' || index !== this.current) {
        return { ok: false, message: '还没轮到你出牌' };
      }
      const ids = new Set(cards.map((card) => card.id));
      if (ids.size !== cards.length || cards.some((card) => !this.hands[index].some((item) => item.id === card.id))) {
        return { ok: false, message: '选中的牌不在手里' };
      }
      const pattern = classifyDdz(cards);
      if (!pattern) return { ok: false, message: '这几张牌不构成合法牌型' };
      if (this.lastPlay && !ddzBeats(pattern, this.lastPlay.pattern)) {
        return { ok: false, message: '管不上上家的牌' };
      }

      this.hands[index] = this.hands[index].filter((card) => !ids.has(card.id));
      this.lastPlay = { player: index, cards: sortDdzCards(cards), pattern };
      this.passes = 0;
      if (!this.hands[index].length) {
        this.finish(index);
      } else {
        this.current = (index + 1) % 3;
        this.message = index === 0 ? '你出牌了' : `${this.playerName(index)}出了${pattern.label}`;
      }
      return { ok: true, state: this.state() };
    }

    pass(index) {
      if (this.phase !== 'playing' || index !== this.current) {
        return { ok: false, message: '还没轮到你' };
      }
      if (!this.lastPlay || this.lastPlay.player === index) {
        return { ok: false, message: '你是本轮先手，必须出牌' };
      }
      this.passes += 1;
      if (this.passes >= 2) {
        this.current = this.lastPlay.player;
        this.lastPlay = null;
        this.passes = 0;
        this.message = `${this.playerName(this.current)}重新领出`;
      } else {
        this.current = (index + 1) % 3;
        this.message = `${this.playerName(index)}选择不出`;
      }
      return { ok: true, state: this.state() };
    }

    aiTurn() {
      if (this.phase !== 'playing' || this.current === 0) return null;
      const index = this.current;
      const move = chooseDdzMove(this.hands[index], this.lastPlay ? this.lastPlay.pattern : null, this.random);
      if (move) return this.play(index, move.cards);
      return this.pass(index);
    }

    finish(index) {
      this.phase = 'over';
      this.winner = index;
      const landlordWon = index === this.landlord;
      const playerSideWon = this.landlord === 0 ? landlordWon : !landlordWon;
      if (playerSideWon) {
        this.wallet.credit(this.stake * 2);
        this.message = this.landlord === 0 ? '地主获胜，你赢下筹码' : '农民获胜，你赢下筹码';
      } else {
        this.message = this.landlord === 0 ? '农民获胜，这局输了' : '地主获胜，这局输了';
      }
    }

    playerName(index) {
      return ['你', '阿岚', '小满'][index] || '玩家';
    }

    state() {
      return {
        phase: this.phase,
        hands: this.hands.map((hand) => hand.slice()),
        handCounts: this.hands.map((hand) => hand.length),
        bottom: this.bottom.slice(),
        landlord: this.landlord,
        current: this.current,
        lastPlay: this.lastPlay
          ? { player: this.lastPlay.player, cards: this.lastPlay.cards.slice(), pattern: this.lastPlay.pattern }
          : null,
        passes: this.passes,
        winner: this.winner,
        message: this.message,
        stake: this.stake,
        bet: this.bet,
        players: ['你', '阿岚', '小满']
      };
    }
  }

  /* ------------------------------------------------------------------ */
  /* 麻将 · 推倒胡（简化：可碰、可胡，不吃）                              */
  /* ------------------------------------------------------------------ */

  const MJ_WINDS = ['东', '南', '西', '北'];
  const MJ_DRAGONS = ['中', '发', '白'];

  function makeMahjongTiles() {
    const tiles = [];
    const add = function (kind, label, suit, num, honor) {
      for (let copy = 0; copy < 4; copy += 1) {
        tiles.push({
          id: `${kind}-${copy}`,
          kind,
          label,
          suit,
          num,
          honor: Boolean(honor)
        });
      }
    };
    for (let num = 1; num <= 9; num += 1) add(num - 1, `${num}万`, '万', num, false);
    for (let num = 1; num <= 9; num += 1) add(8 + num, `${num}筒`, '筒', num, false);
    for (let num = 1; num <= 9; num += 1) add(17 + num, `${num}条`, '条', num, false);
    MJ_WINDS.forEach((label, index) => add(27 + index, label, '风', index + 1, true));
    MJ_DRAGONS.forEach((label, index) => add(31 + index, label, '箭', index + 1, true));
    return tiles;
  }

  function sortMjTiles(tiles) {
    return tiles.slice().sort((a, b) => a.kind - b.kind || String(a.id).localeCompare(String(b.id)));
  }

  function mjCounts(tiles) {
    const counts = new Array(34).fill(0);
    tiles.forEach((tile) => {
      counts[tile.kind] += 1;
    });
    return counts;
  }

  function canFormMjMelds(counts, need) {
    if (need === 0) return counts.every((count) => count === 0);
    let first = -1;
    for (let i = 0; i < counts.length; i += 1) {
      if (counts[i] > 0) {
        first = i;
        break;
      }
    }
    if (first < 0) return false;

    if (counts[first] >= 3) {
      counts[first] -= 3;
      if (canFormMjMelds(counts, need - 1)) {
        counts[first] += 3;
        return true;
      }
      counts[first] += 3;
    }
    if (first < 27 && first % 9 <= 6 && counts[first + 1] > 0 && counts[first + 2] > 0) {
      counts[first] -= 1;
      counts[first + 1] -= 1;
      counts[first + 2] -= 1;
      if (canFormMjMelds(counts, need - 1)) {
        counts[first] += 1;
        counts[first + 1] += 1;
        counts[first + 2] += 1;
        return true;
      }
      counts[first] += 1;
      counts[first + 1] += 1;
      counts[first + 2] += 1;
    }
    return false;
  }

  function isWinningMj(tiles, meldCount) {
    const melds = meldCount || 0;
    const counts = mjCounts(tiles);
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (total !== 14 - melds * 3) return false;

    if (melds === 0 && counts.every((count) => count === 0 || count === 2)) {
      return true;
    }

    for (let kind = 0; kind < counts.length; kind += 1) {
      if (counts[kind] < 2) continue;
      counts[kind] -= 2;
      if (canFormMjMelds(counts, 4 - melds)) {
        counts[kind] += 2;
        return true;
      }
      counts[kind] += 2;
    }
    return false;
  }

  function chooseMjDiscard(hand) {
    if (!hand.length) return null;
    const counts = new Array(34).fill(0);
    hand.forEach((tile) => {
      counts[tile.kind] += 1;
    });
    let best = hand[0];
    let bestScore = Infinity;
    const uniqueKinds = Array.from(new Set(hand.map((tile) => tile.kind)));
    uniqueKinds.forEach((kind) => {
      const count = counts[kind];
      let value = count * 10;
      if (count >= 3) value += 120;
      else if (count === 2) value += 45;
      if (kind < 27) {
        const before = kind % 9 > 0 ? counts[kind - 1] : 0;
        const after = kind % 9 < 8 ? counts[kind + 1] : 0;
        value += before * 8 + after * 8;
        if (before && after) value += 20;
      } else {
        value += 4;
      }
      value += Math.random() * 3;
      if (value < bestScore) {
        bestScore = value;
        best = hand.find((tile) => tile.kind === kind);
      }
    });
    return best || hand[0];
  }

  class MahjongGame {
    constructor(wallet, options) {
      const opts = options || {};
      this.wallet = wallet;
      this.bet = Math.max(1, Math.floor(opts.bet || 50));
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.wall = [];
      this.hands = [[], [], [], []];
      this.melds = [[], [], [], []];
      this.discards = [];
      this.current = 0;
      this.phase = 'idle';
      this.pendingClaim = null;
      this.winner = null;
      this.message = '';
      this.stake = 0;
      this.players = ['你', '阿岚', '小满', '老周'];
    }

    start() {
      if (!this.wallet.bet(this.bet)) {
        return { ok: false, message: '筹码不足，先去领一下补给吧' };
      }
      this.stake = this.bet;
      this.wall = shuffle(makeMahjongTiles(), this.random);
      this.hands = [[], [], [], []];
      this.melds = [[], [], [], []];
      this.discards = [];
      for (let round = 0; round < 13; round += 1) {
        for (let index = 0; index < 4; index += 1) {
          this.hands[index].push(this.wall.pop());
        }
      }
      this.hands = this.hands.map(sortMjTiles);
      this.current = 0;
      this.phase = 'discard';
      this.pendingClaim = null;
      this.winner = null;
      this.message = '你坐庄，先摸一张';
      this.drawFor(0);
      return { ok: true, state: this.state() };
    }

    drawFor(index) {
      if (this.phase === 'over') return;
      if (!this.wall.length) {
        this.phase = 'over';
        this.winner = null;
        this.message = '牌墙摸完了，本局流局，筹码退回';
        this.wallet.credit(this.stake);
        return;
      }
      const tile = this.wall.pop();
      this.hands[index].push(tile);
      this.hands[index] = sortMjTiles(this.hands[index]);
      if (isWinningMj(this.hands[index], this.melds[index].length)) {
        this.finishWin(index, '自摸');
        return;
      }
      this.phase = 'discard';
      this.current = index;
      this.message = index === 0 ? '轮到你了，选一张牌打出' : `${this.players[index]}摸牌`;
    }

    discard(index, tileId) {
      if (this.phase !== 'discard' || this.current !== index) {
        return { ok: false, message: '现在不能出牌' };
      }
      const tileIndex = this.hands[index].findIndex((tile) => tile.id === tileId);
      if (tileIndex < 0) return { ok: false, message: '这张牌不在手里' };
      const tile = this.hands[index].splice(tileIndex, 1)[0];
      this.discards.push({ tile, player: index });
      this.hands[index] = sortMjTiles(this.hands[index]);

      if (index !== 0) {
        if (this.canWinWith(0, tile)) {
          this.pendingClaim = { tile, from: index, canWin: true, canPong: this.canPong(0, tile) };
          this.phase = 'claim';
          this.message = `${this.players[index]}打出${tile.label}，你可以胡`;
          return { ok: true, state: this.state() };
        }
        if (this.canPong(0, tile)) {
          this.pendingClaim = { tile, from: index, canWin: false, canPong: true };
          this.phase = 'claim';
          this.message = `${this.players[index]}打出${tile.label}，你可以碰`;
          return { ok: true, state: this.state() };
        }
      }

      this.advanceTurn(index);
      return { ok: true, state: this.state() };
    }

    advanceTurn(from) {
      this.current = (from + 1) % 4;
      this.phase = 'discard';
      this.drawFor(this.current);
    }

    canPong(index, tile) {
      return this.hands[index].filter((item) => item.kind === tile.kind).length >= 2;
    }

    canWinWith(index, tile) {
      return isWinningMj(this.hands[index].concat(tile), this.melds[index].length);
    }

    claimPong() {
      if (this.phase !== 'claim' || !this.pendingClaim || !this.pendingClaim.canPong) {
        return { ok: false, message: '现在不能碰' };
      }
      const tile = this.pendingClaim.tile;
      let removed = 0;
      this.hands[0] = this.hands[0].filter((item) => {
        if (removed < 2 && item.kind === tile.kind) {
          removed += 1;
          return false;
        }
        return true;
      });
      this.melds[0].push([tile, tile, tile]);
      if (this.discards.length && this.discards[this.discards.length - 1].tile.id === tile.id) {
        this.discards.pop();
      }
      this.current = 0;
      this.phase = 'discard';
      this.pendingClaim = null;
      this.message = `你碰了${tile.label}，请打出一张牌`;
      return { ok: true, state: this.state() };
    }

    claimWin() {
      if (this.phase !== 'claim' || !this.pendingClaim) {
        return { ok: false, message: '现在不能胡' };
      }
      const tile = this.pendingClaim.tile;
      this.hands[0].push(tile);
      this.finishWin(0, '点炮');
      return { ok: true, state: this.state() };
    }

    passClaim() {
      if (this.phase !== 'claim' || !this.pendingClaim) {
        return { ok: false, message: '现在没有可处理的碰/胡' };
      }
      const from = this.pendingClaim.from;
      this.pendingClaim = null;
      this.advanceTurn(from);
      return { ok: true, state: this.state() };
    }

    aiDiscard() {
      if (this.phase !== 'discard' || this.current === 0) return null;
      const index = this.current;
      const tile = chooseMjDiscard(this.hands[index]);
      if (!tile) return null;
      return this.discard(index, tile.id);
    }

    finishWin(index, method) {
      this.phase = 'over';
      this.winner = index;
      if (index === 0) {
        this.wallet.credit(this.stake * 3);
        this.message = `${method}！你胡了，赢下 ${this.stake * 2} 筹码`;
      } else {
        this.message = `${this.players[index]}${method}胡了，这局输了`;
      }
    }

    state() {
      return {
        phase: this.phase,
        hands: this.hands.map((hand) => hand.slice()),
        melds: this.melds.map((melds) => melds.map((meld) => meld.slice())),
        discards: this.discards.slice(),
        wallCount: this.wall.length,
        current: this.current,
        pendingClaim: this.pendingClaim,
        winner: this.winner,
        message: this.message,
        stake: this.stake,
        bet: this.bet,
        players: this.players.slice()
      };
    }
  }

  return {
    ChipWallet,
    BlackjackGame,
    ThreeCardGame,
    DouDizhuGame,
    MahjongGame,
    makeDeck,
    shuffle,
    handValue,
    evaluateThree,
    compareThree,
    THREE_NAMES,
    makeDdzDeck,
    sortDdzCards,
    classifyDdz,
    ddzBeats,
    generateDdzMoves,
    chooseDdzMove,
    makeMahjongTiles,
    sortMjTiles,
    isWinningMj,
    chooseMjDiscard
  };
});
