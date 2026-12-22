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

  const STORAGE_KEY = 'xianqu.chips.v2';
  const LEGACY_STORAGE_KEY = 'xianqu.chips.v1';
  const START_BALANCE = 10000;
  const DAILY_BONUS = 2000;
  const RESCUE_BONUS = 1000;
  const CREDIT_MODEL_VERSION = 2;
  const CREDIT_LEVELS = [
    { id: 'normal', name: '普通', min: 0, principalLimit: 20000 },
    { id: 'good', name: '良好', min: 5000, principalLimit: 50000 },
    { id: 'great', name: '优秀', min: 25000, principalLimit: 100000 },
    { id: 'black', name: '黑金', min: 75000, principalLimit: 200000 }
  ];
  const TABLE_TIERS = {
    normal: {
      id: 'normal',
      name: '普通桌',
      minBet: 50,
      chips: [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000],
      limits: {
        blackjack: { maxBet: 50000, label: '21 点' },
        threecard: { maxBet: 50000, maxStake: 50000, label: '炸金花' },
        doudizhu: { maxBet: 10000, label: '斗地主' },
        mahjong: { maxBet: 10000, label: '麻将' },
        sicbo: {
          maxBet: 50000,
          maxTotal: 50000,
          maxParity: 50000,
          maxFace: 25000,
          maxAnyTriple: 10000,
          maxSpecificTriple: 5000,
          label: '骰宝'
        }
      }
    },
    high: {
      id: 'high',
      name: '高额桌',
      minBet: 200,
      chips: [200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000],
      limits: {
        blackjack: { maxBet: 100000, label: '21 点' },
        threecard: { maxBet: 100000, maxStake: 100000, label: '炸金花' },
        doudizhu: { maxBet: 30000, label: '斗地主' },
        mahjong: { maxBet: 30000, label: '麻将' },
        sicbo: {
          maxBet: 100000,
          maxTotal: 100000,
          maxParity: 100000,
          maxFace: 50000,
          maxAnyTriple: 20000,
          maxSpecificTriple: 10000,
          label: '骰宝'
        }
      }
    },
    whale: {
      id: 'whale',
      name: '豪客桌',
      minBet: 1000,
      chips: [1000, 2000, 5000, 10000, 20000, 50000, 100000, 250000],
      limits: {
        blackjack: { maxBet: 250000, label: '21 点' },
        threecard: { maxBet: 250000, maxStake: 250000, label: '炸金花' },
        doudizhu: { maxBet: 80000, label: '斗地主' },
        mahjong: { maxBet: 80000, label: '麻将' },
        sicbo: {
          maxBet: 250000,
          maxTotal: 250000,
          maxParity: 250000,
          maxFace: 125000,
          maxAnyTriple: 50000,
          maxSpecificTriple: 20000,
          label: '骰宝'
        }
      }
    }
  };
  const TABLE_LIMITS = TABLE_TIERS.normal.limits;

  function todayKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
  }

  function copyState(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function roundState(game) {
    const { wallet, random, acted, ...state } = game;
    if (acted) state.acted = Array.from(acted);
    return copyState(state);
  }

  function applyRound(game, state) {
    // 这些字段在部分游戏首次下注时才创建，重载后同样要能回滚结算。
    game.autoRepaid = 0;
    game.net = 0;
    for (const field of Object.keys(game)) {
      if (field === 'wallet' || field === 'random' || !Object.hasOwn(state, field)) continue;
      game[field] = field === 'acted' ? new Set(state[field]) : state[field];
    }
    return game;
  }

  // 表中各档由轻松到大师。每局只在实际胜出时调用一次，不把固定奖品计作牌桌净赢。
  const WIN_PRIZES = {
    guess: ['猜数字', 150, 300, 500],
    gomoku: ['五子棋', 500, 1200, 2600, 5000],
    xiangqi: ['中国象棋', 800, 1800, 3500, 6000],
    junqi: ['军棋', 800, 1800, 3500, 6000],
    tiles2048: ['2048', 3000],
    mines: ['扫雷', 500, 1200, 2500, 4000],
    puzzle: ['数字华容道', 500, 1200, 2500, 4000],
    pool: ['台球', 800, 1800, 3500, 6000],
    practice: ['台球单杆练习', 100, 200, 300]
  };

  class ChipWallet {
    constructor(options) {
      const opts = options || {};
      this.key = opts.key || STORAGE_KEY;
      this.balance = START_BALANCE;
      this.savings = 0;
      this.debt = 0;
      this.initialCapital = START_BALANCE;
      this.repaidPrincipalTotal = 0;
      this.loanLots = [];
      this.autoRepay = false;
      this.creditModelVersion = CREDIT_MODEL_VERSION;
      this.lastDaily = '';
      this.lastRescue = '';
      this.ledger = [];
      this.listeners = [];
      this.round = null;
      this.eventActive = false;
      this.events = { days: [], cup: null, cupWins: 0, badges: {} };
      this.table = null;
      this.writingTurn = false;
      this.storageError = '';
      this.lastRaw = null;
      this.load();
      this.savedMoney = copyState(this.moneyFields());
    }

    load() {
      let saved, raw;
      try {
        this.lastRaw = window.localStorage.getItem(this.key);
        // 只有两代钱包都不存在时才使用新玩家的初始额度。旧版余额不缩放、不保底。
        raw = this.lastRaw ?? (this.key === STORAGE_KEY ? window.localStorage.getItem(LEGACY_STORAGE_KEY) : null);
        if (raw !== null) {
          saved = JSON.parse(raw);
          if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw Error('wallet');
        }
      } catch {
        this.readOnly = true;
        this.storageError = '无法读取筹码存档，已保留原数据。请检查存储后重开。';
        return;
      }
      if (saved) {
        const events = saved.events;
        if (events) {
          const cup = events.cup;
          if (cup && [0, 1, 2].includes(cup.stage) && Number.isSafeInteger(cup.balance) && cup.balance >= 0) {
            this.events.cup = cup;
          }
          if (Number.isSafeInteger(events.cupWins) && events.cupWins > 0) this.events.cupWins = events.cupWins;
          if (Array.isArray(events.days)) this.events.days = [...new Set(events.days.filter(d => typeof d === 'string'))];
          if (events.badges && typeof events.badges === 'object') this.events.badges = events.badges;
          if (validTreasure(events.treasure)) this.events.treasure = events.treasure;
        }
        if (Object.hasOwn(saved, 'savings')) {
          if (!Number.isSafeInteger(saved.savings) || saved.savings < 0) {
            this.readOnly = true;
            this.storageError = '存款记录异常，已保护原始存档。请检查本机备份。';
            return;
          }
          this.savings = saved.savings;
        }
        const readAmount = value => typeof value === 'number' ||
          (typeof value === 'string' && /^\d+$/.test(value)) ? Number(value) : NaN;
        const balance = readAmount(saved.balance);
        const version = Number(saved.creditModelVersion ?? 1);
        const oldModel = version < CREDIT_MODEL_VERSION;
        const debt = oldModel && saved.debt === undefined ? 0 : readAmount(saved.debt);
        if (!Number.isSafeInteger(balance) || balance < 0 || !Number.isSafeInteger(debt) || debt < 0 ||
            !Number.isSafeInteger(balance + this.savings) || !Number.isInteger(version) || version > CREDIT_MODEL_VERSION) {
          this.readOnly = true;
          this.storageError = '筹码账目无法识别，已保留原数据并暂停写入。';
          return;
        }
        this.lastDaily = typeof saved.lastDaily === 'string' ? saved.lastDaily : '';
        this.lastRescue = typeof saved.lastRescue === 'string' ? saved.lastRescue : '';
        // 余额大小不是异常依据。旧模型只迁移信用等级，不改资金和负债。
        this.balance = Math.floor(balance);
        this.debt = Math.floor(debt);
        this.initialCapital = Number.isFinite(Number(saved.initialCapital))
          ? Math.max(1, Math.floor(Number(saved.initialCapital)))
          : START_BALANCE;
        if (oldModel) {
          const score = Number.isFinite(Number(saved.creditScore))
            ? Math.max(0, Math.min(100, Math.floor(Number(saved.creditScore))))
            : 40;
          // v1.20 的信用分等级映射到新的“累计已还本金”起点。
          const converted = score >= 95 ? 75000 : score >= 80 ? 25000 : score >= 60 ? 10000 : 0;
          this.repaidPrincipalTotal = Math.max(converted,
            Number.isSafeInteger(saved.repaidPrincipalTotal) ? saved.repaidPrincipalTotal : 0);
          this.autoRepay = saved.autoRepay === true;
        } else {
          const repaid = Number(saved.repaidPrincipalTotal);
          this.repaidPrincipalTotal =
            Number.isFinite(repaid) && repaid >= 0 ? Math.floor(repaid) : 0;
          this.autoRepay = saved.autoRepay === true;
        }
        const loadedLots = !Array.isArray(saved.loanLots) ? [] : saved.loanLots;
        const lots = [];
        loadedLots.forEach((entry) => {
          if (!entry) return;
          const face = Math.floor(Number(entry.face));
          const debtRemaining = Math.floor(Number(entry.debtRemaining));
          if (!Number.isFinite(face) || face < 1) return;
          if (!Number.isFinite(debtRemaining) || debtRemaining < 1) return;
          lots.push({
            id: typeof entry.id === 'string' ? entry.id : `loan-${lots.length + 1}`,
            face,
            debtAdded: Math.max(debtRemaining, Math.floor(Number(entry.debtAdded) || debtRemaining)),
            debtRemaining,
            createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : ''
          });
        });
        // 兼容旧存档或意外损坏：剩余负债没有对应借款时，补一笔迁移借款。
        let accounted = lots.reduce((sum, lot) => sum + lot.debtRemaining, 0);
        if (accounted > this.debt) {
          let excess = accounted - this.debt;
          while (excess > 0 && lots.length) {
            const last = lots[lots.length - 1];
            const cut = Math.min(last.debtRemaining, excess);
            last.debtRemaining -= cut;
            excess -= cut;
            if (last.debtRemaining <= 0) lots.pop();
          }
          accounted = this.debt;
        }
        if (accounted < this.debt) {
          const missing = this.debt - accounted;
          lots.push({
            id: `migration-${Date.now()}`,
            face: Math.max(1, Math.floor(missing / 1.3)),
            debtAdded: missing,
            debtRemaining: missing,
            createdAt: new Date().toISOString()
          });
        }
        this.loanLots = lots;
        const ledger = Array.isArray(saved.ledger) ? saved.ledger : [];
        const maxLedger = Number.MAX_SAFE_INTEGER;
        this.ledger = ledger
          .filter(function (entry) {
            return (
              entry &&
              Number.isFinite(Number(entry.amount)) &&
              Math.abs(Number(entry.amount)) <= maxLedger &&
              Math.abs(Number(entry.balance)) <= maxLedger &&
              Math.abs(Number(entry.debt)) <= maxLedger
            );
          })
          .slice(0, 300);
        this.creditModelVersion = CREDIT_MODEL_VERSION;
        if (saved.table) {
          try {
            const { key, state, tier, id } = saved.table;
            if (!Object.hasOwn(TABLE_GAMES, key) || !Object.hasOwn(TABLE_TIERS, tier)
                || !id || !state || !Number.isSafeInteger(state.stake) || state.stake < 0
                || !Number.isSafeInteger(state.bet) || state.bet <= 0
                || !TABLE_PHASES[key].includes(state.phase)) throw Error('incomplete');
            const game = applyRound(new TABLE_GAMES[key](this), copyState(state));
            game.state();
            this.round = game;
            this.table = saved.table;
          } catch {
            this.readOnly = true;
            this.storageError = '牌局存档无法识别，已保护原始账目。请使用对应版本打开。';
            return;
          }
        }
        if (oldModel || this.lastRaw === null) {
          try {
            const backup = this.key + '.before-migration';
            if (window.localStorage.getItem(backup) === null) window.localStorage.setItem(backup, raw);
          } catch {
            this.storageError = '暂时无法备份旧账目，本次未覆盖原存档';
            this.readOnly = true;
            return;
          }
          this.save();
        }
        return;
      }

    }

    moneyFields() {
      return {
        balance: this.balance,
        savings: this.savings,
        debt: this.debt,
        initialCapital: this.initialCapital,
        repaidPrincipalTotal: this.repaidPrincipalTotal,
        loanLots: this.loanLots,
        autoRepay: this.autoRepay,
        creditModelVersion: this.creditModelVersion,
        lastDaily: this.lastDaily,
        lastRescue: this.lastRescue,
        ledger: this.ledger.slice(0, 300)
      };
    }

    // 对比加载时的原文，防止旧窗口覆盖新账目。整个钱包与局面只写一个键。
    save() {
      if (this.readOnly) return false;
      if (this.writingTurn) return true;
      try {
        if (window.localStorage.getItem(this.key) !== this.lastRaw) {
          this.storageError = '另一个窗口已更新存档，请重开闲趣后再操作';
          return false;
        }
        if (!Number.isSafeInteger(this.balance) || !Number.isSafeInteger(this.balance + this.savings)) {
          this.storageError = '筹码总额超出可保存范围，本次操作未写入';
          return false;
        }
        const money = this.moneyFields();
        const raw = JSON.stringify({ ...money, table: this.table, events: this.events });
        window.localStorage.setItem(this.key, raw);
        this.lastRaw = raw;
        this.savedMoney = copyState(money);
        this.storageError = '';
        return true;
      } catch {
        this.storageError = '本次操作未保存，请检查本机存储空间后重试';
        return false;
      }
    }

    commitMoney() {
      if (this.writingTurn) return true;
      if (!this.save()) {
        Object.assign(this, copyState(this.savedMoney));
        return false;
      }
      this.notify();
      return true;
    }

    failedWrite() {
      return { ok: false, unsaved: true, message: this.storageError };
    }

    // 每个玩家或 AI 操作是一次提交，下注、牌序、赔付和自动还款不能分开写。
    play(key, tier, game, action, ...args) {
      if (!Object.hasOwn(TABLE_GAMES, key) || !(game instanceof TABLE_GAMES[key]) ||
          game.wallet !== this || this.eventActive || this.writingTurn ||
          (action === 'start' ? this.round : this.round !== game)) {
        return { ok: false, message: '请先完成当前牌局' };
      }
      const previous = this.table;
      const oldRound = this.round;
      const before = roundState(game);
      const rollback = () => {
        this.table = previous;
        this.round = oldRound;
        applyRound(game, before);
        Object.assign(this, copyState(this.savedMoney));
      };
      let result;
      this.writingTurn = true;
      try {
        if (action === 'leave') {
          if (key === 'sicbo' && game.stake > 0) game.clearBets();
          else if (game.stake > 0) this.record('leave', '放弃未结算牌局', 0, 0);
          this.round = null;
          result = { ok: true };
        } else {
          result = game[action](...args);
        }
        if (result?.ok === false) {
          rollback();
          return result;
        }
        this.table = this.round ? {
          key, tier, id: previous?.id || Date.now().toString(36), state: roundState(game)
        } : null;
      } catch (error) {
        rollback();
        throw error;
      } finally {
        this.writingTurn = false;
      }
      if (!this.save()) {
        rollback();
        return this.failedWrite();
      }
      this.notify();
      return result || { ok: true };
    }

    record(type, label, amount, debtDelta) {
      this.ledger.unshift({
        type,
        label,
        amount: Math.floor(Number(amount) || 0),
        debtDelta: Math.floor(Number(debtDelta) || 0),
        balance: this.balance,
        debt: this.debt,
        savings: this.savings,
        net: this.netWorth(),
        time: new Date().toISOString()
      });
      if (this.ledger.length > 300) this.ledger.length = 300;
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

    bet(amount, label) {
      const value = Math.floor(Number(amount));
      if (!this.canBet(value)) return false;
      this.balance -= value;
      this.record('bet', label || '牌局下注', -value, 0);
      return this.commitMoney();
    }

    credit(amount, label) {
      const value = Math.max(0, Math.floor(Number(amount)));
      if (!value) return;
      this.balance += value;
      this.record('payout', label || '牌局赔付', value, 0);
      return this.commitMoney();
    }

    creditLevelInfo() {
      let level = CREDIT_LEVELS[0];
      CREDIT_LEVELS.forEach((item) => {
        if (this.repaidPrincipalTotal >= item.min) level = item;
      });
      return level;
    }

    creditLevel() {
      return this.creditLevelInfo().name;
    }

    nextCreditLevelInfo() {
      return CREDIT_LEVELS.find((item) => item.min > this.repaidPrincipalTotal) || null;
    }

    creditLimit() {
      return this.creditLevelInfo().principalLimit;
    }

    maxDebt() {
      return Math.floor(this.creditLimit() * 1.3);
    }

    remainingCredit() {
      return Math.max(0, this.maxDebt() - this.debt);
    }

    maxBorrowFace() {
      return Math.floor(this.remainingCredit() / 1.3);
    }

    creditProgress() {
      const current = this.creditLevelInfo();
      const next = this.nextCreditLevelInfo();
      return {
        level: current,
        next,
        repaid: this.repaidPrincipalTotal,
        target: next ? next.min : null
      };
    }

    setAutoRepay(enabled) {
      this.autoRepay = Boolean(enabled);
      if (!this.commitMoney()) return this.failedWrite();
      return { ok: true, autoRepay: this.autoRepay };
    }

    borrow(principal) {
      if (this.eventActive) return { ok: false, message: '挑战和杯赛中不能借款' };
      if (this.round) return { ok: false, message: '牌局进行中，结算后才能新增借款' };
      const face = Math.floor(Number(principal));
      if (!Number.isFinite(face) || face < 1) {
        return { ok: false, message: '借款金额至少为 1 筹码' };
      }
      const maxFace = this.maxBorrowFace();
      if (maxFace < 1) {
        return { ok: false, message: '信用额度已用尽，先还款恢复额度' };
      }
      if (face > maxFace) {
        return { ok: false, message: `超出可借本金，当前最多可借 ${maxFace} 筹码` };
      }
      const received = Math.floor(face * 0.9);
      const debtAdded = Math.floor(face * 1.3);
      this.balance += received;
      this.debt += debtAdded;
      this.loanLots.push({
        id: `loan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        face,
        debtAdded,
        debtRemaining: debtAdded,
        createdAt: new Date().toISOString()
      });
      this.record(
        'loan',
        `借款 ${face} · 九出十三归（到账 ${received}，负债 ${debtAdded}）`,
        received,
        debtAdded
      );
      if (!this.commitMoney()) return this.failedWrite();
      return {
        ok: true,
        face,
        received,
        debtAdded,
        balance: this.balance,
        debt: this.debt,
        net: this.netWorth(),
        creditLevel: this.creditLevel(),
        creditLimit: this.creditLimit(),
        maxDebt: this.maxDebt(),
        maxBorrowFace: this.maxBorrowFace()
      };
    }

    repay(amount, reason) {
      const requested = Math.floor(Number(amount));
      if (!Number.isFinite(requested) || requested < 1) {
        return { ok: false, message: '还款金额至少为 1 筹码' };
      }
      const value = Math.min(requested, this.debt);
      if (value <= 0) return { ok: false, message: '当前没有负债' };
      if (this.balance < value) {
        return { ok: false, message: `现金不足，需要 ${value} 筹码，当前只有 ${this.balance}` };
      }
      const beforeDebt = this.debt;
      const beforeLevel = this.creditLevel();
      const beforeRepaid = this.repaidPrincipalTotal;
      this.balance -= value;
      this.debt -= value;
      // 还款按最早一笔借款优先；整笔还清时才把该笔本金计入升级进度。
      let remaining = value;
      let repaidPrincipalGain = 0;
      for (let i = 0; i < this.loanLots.length && remaining > 0; i += 1) {
        const lot = this.loanLots[i];
        const payment = Math.min(lot.debtRemaining, remaining);
        lot.debtRemaining -= payment;
        remaining -= payment;
        if (lot.debtRemaining <= 0) {
          repaidPrincipalGain += lot.face;
          this.repaidPrincipalTotal += lot.face;
          this.loanLots.splice(i, 1);
          i -= 1;
        }
      }
      let creditUp = false;
      if (this.creditLevel() !== beforeLevel) creditUp = true;
      this.record('repay', `${reason === 'auto' ? '自动还款' : '还款'} ${value}`, -value, -value);
      if (!this.commitMoney()) return this.failedWrite();
      return {
        ok: true,
        repaid: value,
        repaidPrincipalGain,
        balance: this.balance,
        debt: this.debt,
        net: this.netWorth(),
        repaidPrincipalTotal: this.repaidPrincipalTotal,
        creditLevel: this.creditLevel(),
        creditLimit: this.creditLimit(),
        maxDebt: this.maxDebt(),
        creditUp
      };
    }

    autoRepayFromWinnings(netProfit) {
      const profit = Math.floor(Number(netProfit));
      if (!this.autoRepay || !Number.isFinite(profit) || profit <= 0 || this.debt <= 0) {
        return { ok: false, amount: 0 };
      }
      const amount = Math.min(this.debt, Math.floor(profit * 0.1));
      if (amount < 1) return { ok: false, amount: 0 };
      return this.repay(amount, 'auto');
    }

    repayFull() {
      return this.repay(this.debt);
    }

    transfer(direction, amount) {
      if (this.round || this.table || this.eventActive || this.writingTurn) {
        return { ok: false, message: '请先结算牌局或退出赛事' };
      }
      const deposit = direction === 'deposit';
      if ((!deposit && direction !== 'withdraw') || !Number.isSafeInteger(amount) || amount <= 0) {
        return { ok: false, message: '请输入正整数筹码' };
      }
      if (amount > (deposit ? this.balance : this.savings)) {
        return { ok: false, message: deposit ? '可用筹码不足' : '银行存款不足' };
      }
      const change = deposit ? -amount : amount;
      if (!Number.isSafeInteger(this.balance + change) || !Number.isSafeInteger(this.savings - change)) {
        return { ok: false, message: '转入账户已达上限' };
      }
      this.balance += change;
      this.savings -= change;
      this.record(direction, deposit ? '存入银行' : '从银行取出', change, 0);
      if (!this.commitMoney()) return this.failedWrite();
      return { ok: true, amount };
    }

    awardWin(game, level) {
      const entry = Object.hasOwn(WIN_PRIZES, game) && WIN_PRIZES[game];
      const amount = entry && Number.isInteger(level) && entry[level + 1];
      if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(this.balance + amount) || this.writingTurn) {
        return { ok: false, message: '暂时无法发放奖励，请检查钱包' };
      }
      this.balance += amount;
      this.record('win', entry[0] + ' · 获胜奖励', amount, 0);
      if (!this.commitMoney()) return this.failedWrite();
      return { ok: true, amount };
    }

    netWorth() {
      return this.balance + this.savings - this.debt;
    }

    profit() {
      return this.netWorth() - this.initialCapital;
    }

    dailyAvailable() {
      return !this.eventActive && this.lastDaily !== todayKey();
    }

    claimDaily() {
      if (!this.dailyAvailable()) {
        return { ok: false, message: '今天的筹码补给已经领过了' };
      }
      this.lastDaily = todayKey();
      this.balance += DAILY_BONUS;
      this.record('daily', `每日补给 +${DAILY_BONUS}`, DAILY_BONUS, 0);
      if (!this.commitMoney()) return this.failedWrite();
      return { ok: true, amount: DAILY_BONUS };
    }

    rescueAvailable() {
      return !this.eventActive && this.balance + this.savings < 500 && this.lastRescue !== todayKey();
    }

    claimRescue() {
      if (!this.rescueAvailable()) {
        return { ok: false, message: '暂时不需要救济，或今天已经领过' };
      }
      this.lastRescue = todayKey();
      this.balance += RESCUE_BONUS;
      this.record('rescue', `救济补给 +${RESCUE_BONUS}`, RESCUE_BONUS, 0);
      if (!this.commitMoney()) return this.failedWrite();
      return { ok: true, amount: RESCUE_BONUS };
    }
  }


  // 一次只跟踪一局。手动还款、补给等钱包变动不计入本局净盈利。
  function beginRound(game) {
    const wallet = game.wallet;
    if (wallet.round || !wallet.canBet(game.bet)) return false;
    wallet.round = game;
    game.stake = game.bet;
    game.autoRepaid = 0;
    game.net = 0;
    return wallet.bet(game.bet);
  }

  function settleRound(game, payout, label) {
    const wallet = game.wallet;
    if (wallet.round !== game) return;
    game.net = payout - game.stake;
    if (payout) wallet.credit(payout, label);
    if (wallet.autoRepay) game.autoRepaid = wallet.autoRepayFromWinnings(game.net).repaid || 0;
    wallet.round = null;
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
      this.maxBet = Math.min(250000, Math.max(1, Math.floor(Number(opts.maxBet) || 50000)));
      this.bet = Math.min(this.maxBet, Math.max(1, Math.floor(opts.bet || 500)));
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.deck = [];
      this.hands = [];
      this.activeHand = 0;
      this.insurance = 0;
      this.insurancePayout = 0;
      this.net = 0;
      this.dealer = [];
      this.phase = 'idle';
      this.result = null;
      this.message = '';
      this.stake = 0;
      this.round = 0;
      this.history = [];
    }

    start() {
      if (!beginRound(this)) {
        return { ok: false, message: '筹码不足，先去牌桌领一下补给吧' };
      }
      this.deck = shuffle(makeDeck(), this.random);
      this.hands = [this.newHand([drawCard(this.deck), drawCard(this.deck)])];
      this.activeHand = 0;
      this.insurance = 0;
      this.insurancePayout = 0;
      this.dealer = [drawCard(this.deck), drawCard(this.deck)];
      this.phase = this.dealer[0].value === 14 ? 'insurance' : 'player';
      this.result = null;
      this.message = '';
      this.round += 1;
      this.history = [];

      if (this.phase === 'player') this.checkNaturals();
      return { ok: true, state: this.state() };
    }

    newHand(cards, splitAces = false) {
      return { cards, stake: this.bet, splitAces, done: false, result: null, payout: 0 };
    }

    get player() {
      return this.hands[this.activeHand]?.cards || [];
    }

    get insuranceLimit() {
      return Math.min(Math.floor(this.bet / 2), this.wallet.balance);
    }

    insure(amount) {
      if (this.phase !== 'insurance') return { ok: false, message: '现在不能投保' };
      if (!Number.isSafeInteger(amount) || amount < 0 || amount > this.insuranceLimit) {
        return { ok: false, message: `保险金额须为 0 到 ${this.insuranceLimit} 的整数` };
      }
      if (amount && !this.wallet.bet(amount, '21 点保险')) {
        return { ok: false, message: '保险筹码不足' };
      }
      this.insurance = amount;
      this.history.push(amount ? '投保 ' + amount : '不投保');
      this.stake += amount;
      this.phase = 'player';
      this.checkNaturals();
      return { ok: true, state: this.state() };
    }

    checkNaturals() {
      const dealerBJ = this.dealer[0].value >= 10 && handValue(this.dealer).total === 21;
      if (dealerBJ) this.insurancePayout = this.insurance * 3;
      if (dealerBJ || handValue(this.player).total === 21) this.finish();
    }

    canSplit() {
      if (this.phase !== 'player' || this.player.length !== 2 || this.hands.length >= 4) return false;
      const points = (card) => card.value === 14 ? 11 : Math.min(card.value, 10);
      return !this.hands[this.activeHand].splitAces && points(this.player[0]) === points(this.player[1])
        && this.wallet.canBet(this.bet);
    }

    split() {
      if (!this.canSplit()) return { ok: false, message: '分牌需要两张同点数牌和足够筹码，最多四手' };
      if (!this.wallet.bet(this.bet, '21 点分牌')) return { ok: false, message: '分牌筹码不足' };
      this.stake += this.bet;
      this.history.push('第 ' + (this.activeHand + 1) + ' 手分牌');
      const aces = this.player[0].value === 14;
      const pair = this.player.map((card) => this.newHand([card, drawCard(this.deck)], aces));
      this.hands.splice(this.activeHand, 1, ...pair);
      this.advance();
      return { ok: true, state: this.state() };
    }

    // 分 A 后每手只补一张。自动跳过所有已经完成的手牌，庄家只行动一次。
    advance() {
      while (this.activeHand < this.hands.length) {
        const hand = this.hands[this.activeHand];
        if (!hand.done && !hand.splitAces && handValue(hand.cards).total < 21) return;
        hand.done = true;
        this.activeHand += 1;
      }
      this.activeHand = this.hands.length - 1;
      if (this.hands.some((hand) => handValue(hand.cards).total <= 21)) this.dealerPlay();
      this.finish();
    }

    canDouble() {
      const total = handValue(this.player).total;
      return this.phase === 'player' && this.player.length === 2 && !this.hands[this.activeHand].splitAces
        && total >= 9 && total <= 11 && this.wallet.canBet(this.bet);
    }

    hit() {
      if (this.phase !== 'player') return { ok: false, message: '现在不能要牌' };
      this.history.push('第 ' + (this.activeHand + 1) + ' 手要牌');
      this.player.push(drawCard(this.deck));
      this.advance();
      return { ok: true, state: this.state() };
    }

    stand() {
      if (this.phase !== 'player') return { ok: false, message: '现在不能停牌' };
      this.history.push('第 ' + (this.activeHand + 1) + ' 手停牌');
      this.hands[this.activeHand].done = true;
      this.advance();
      return { ok: true, state: this.state() };
    }

    double() {
      if (!this.canDouble()) return { ok: false, message: '加倍需要首两张 9–11 点和足够筹码' };
      if (!this.wallet.bet(this.bet, '21 点加倍')) {
        return { ok: false, message: '筹码不足，无法加倍' };
      }
      this.stake += this.bet;
      this.history.push('第 ' + (this.activeHand + 1) + ' 手加倍');
      this.hands[this.activeHand].stake += this.bet;
      this.hands[this.activeHand].done = true;
      this.player.push(drawCard(this.deck));
      this.advance();
      return { ok: true, state: this.state() };
    }

    dealerPlay() {
      while (true) {
        const value = handValue(this.dealer);
        if (value.total < 17) {
          this.dealer.push(drawCard(this.deck));
        } else if (value.total === 17 && value.soft) {
          this.dealer.push(drawCard(this.deck));
        } else {
          break;
        }
      }
    }

    finish() {
      if (this.phase !== 'player') return;
      const dealer = handValue(this.dealer).total;
      const dealerBJ = dealer === 21 && this.dealer.length === 2;
      let payout = this.insurancePayout;
      for (const hand of this.hands) {
        const total = handValue(hand.cards).total;
        const natural = this.hands.length === 1 && hand.cards.length === 2 && total === 21;
        hand.done = true;
        if (natural && !dealerBJ) hand.result = 'blackjack';
        else if (total > 21 || (dealerBJ && !natural)) hand.result = 'lose';
        else if (dealer > 21 || total > dealer) hand.result = 'win';
        else hand.result = total === dealer ? 'push' : 'lose';
        hand.payout = hand.result === 'blackjack' ? Math.floor(hand.stake * 11 / 5)
          : hand.result === 'win' ? hand.stake * 2 : hand.result === 'push' ? hand.stake : 0;
        payout += hand.payout;
      }
      this.phase = 'over';
      settleRound(this, payout, '21 点整局结算');
      this.result = this.hands.length === 1 ? this.hands[0].result
        : this.net > 0 ? 'win' : this.net < 0 ? 'lose' : 'push';
      const label = dealerBJ ? '庄家黑杰克' : this.result === 'blackjack' ? '黑杰克 6:5' : '整局净收益';
      this.message = `${label} · ${this.net > 0 ? '+' : ''}${this.net.toLocaleString('zh-CN')} 筹码`;
    }

    state() {
      const hideHole = this.phase === 'player' || this.phase === 'insurance';
      const dealerCards = hideHole ? [this.dealer[0], null] : this.dealer.slice();
      return {
        phase: this.phase,
        hands: this.hands.map((hand) => ({
          ...hand, cards: hand.cards.slice(), total: handValue(hand.cards).total
        })),
        activeHand: this.activeHand,
        canSplit: this.canSplit(),
        canDouble: this.canDouble(),
        insuranceLimit: this.insuranceLimit,
        insurance: this.insurance,
        insurancePayout: this.insurancePayout,
        net: this.net,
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

  const THREE_NAMES = ['单张', '对子', '拖拉机', '金花', '顺金', '豹子', '特殊235'];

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
      // 炸金花顺子顺序：AKQ > A23 > KQJ > ... > 234。
      straightHigh = 13.5;
    }

    const is235 = values[0] === 5 && values[1] === 3 && values[2] === 2;
    const special235 = is235 && !flush;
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
      name: special235 ? '特殊235' : THREE_NAMES[category],
      values,
      kickers,
      flush,
      straight,
      is235: special235,
      strength: category * 1000000 + kickers[0] * 10000 + (kickers[1] || 0) * 100 + (kickers[2] || 0)
    };
  }

  function compareThree(a, b) {
    // 特殊235 只吃豹子；对其它牌型仍按普通单张比较。
    if (a.is235 || b.is235) {
      if (a.is235 && b.is235) return 0;
      if (a.is235) return b.category === 5 ? 1 : compareThreeBasic(a, b);
      return a.category === 5 ? -1 : compareThreeBasic(a, b);
    }
    return compareThreeBasic(a, b);
  }

  function compareThreeBasic(a, b) {
    if (a.category !== b.category) return a.category > b.category ? 1 : -1;
    for (let i = 0; i < 3; i += 1) {
      const av = a.kickers[i] || 0;
      const bv = b.kickers[i] || 0;
      if (av !== bv) return av > bv ? 1 : -1;
    }
    return 0;
  }

  const THREE_STYLES = [
    { name: '稳守', raise: 0.78, bluff: 0.03, callHigh: 13 },
    { name: '激进', raise: 1.28, bluff: 0.11, callHigh: 11 },
    { name: '诈唬', raise: 1, bluff: 0.21, callHigh: 12 }
  ];

  function tableStrength(tier) {
    return tier === 'whale' ? 2 : tier === 'high' ? 1 : 0;
  }

  // 只从自己手中的三张扣牌。按点数组合及花色数加权，等价于逐手比较剩余的 18,424 种三张牌。
  const threeOdds = new WeakMap();
  function threePercentile(cards, hand) {
    if (threeOdds.has(cards)) return threeOdds.get(cards);
    const copies = Array(15).fill(4);
    for (const card of cards) copies[card.value]--;
    let wins = 0, total = 0;
    for (let a=2; a<=14; a++) for (let b=a; b<=14; b++) for (let c=b; c<=14; c++) {
      let n = copies[a] * (copies[b] - Number(a===b)) * (copies[c] - Number(c===a) - Number(c===b));
      n /= a===c ? 6 : a===b || b===c ? 2 : 1;
      if (!n) continue;
      const flushes = a<b && b<c ? SUITS.filter(s => !cards.some(card =>
        card.suit===s.id && (card.value===a || card.value===b || card.value===c))).length : 0;
      const other = [{value:a,suit:0},{value:b,suit:0},{value:c,suit:1}];
      if (compareThree(hand,evaluateThree(other)) > 0) wins += n-flushes;
      if (flushes) {
        other[2].suit = 0;
        if (compareThree(hand,evaluateThree(other)) > 0) wins += flushes;
      }
      total += n;
    }
    const result = wins/total;
    threeOdds.set(cards,result);
    return result;
  }

  class ThreeCardGame {
    constructor(wallet, options) {
      const opts = options || {};
      this.wallet = wallet;
      this.maxStake = Math.min(250000, Math.max(1, Math.floor(Number(opts.maxStake) || 50000)));
      this.strength = tableStrength(opts.tier);
      this.bet = Math.min(this.maxStake, Math.max(1, Math.floor(opts.bet || 500)));
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.players = [];
      this.phase = 'idle';
      this.result = null;
      this.message = '';
      this.pot = 0;
      this.stake = 0;
      this.humanPaid = 0;
      this.currentStake = 0;
      this.current = 0;
      this.round = 1;
      this.maxRounds = 6;
      this.acted = new Set();
      this.humanSeen = false;
    }

    start() {
      if (!beginRound(this)) {
        return { ok: false, message: '筹码不足，先去领一下补给吧' };
      }
      this.stake = this.bet;
      this.humanPaid = this.bet;
      this.currentStake = this.bet;
      const deck = shuffle(makeDeck(), this.random);
      this.players = ['你', '阿岚', '小满', '老周'].map((name, index) => {
        const cards = [drawCard(deck), drawCard(deck), drawCard(deck)];
        return { name, cards, hand: evaluateThree(cards), human: index === 0, folded: false,
          seen: index !== 0, style: THREE_STYLES[index - 1], raises: 0 };
      });
      this.pot = this.bet * this.players.length;
      this.phase = 'betting';
      this.result = null;
      this.message = '发牌完成。你可以闷牌跟注、看牌、加倍、比牌或弃牌。';
      this.current = 0;
      this.round = 1;
      this.acted = new Set();
      this.humanSeen = false;
      return { ok: true, state: this.state() };
    }

    activePlayers() {
      return this.players
        .map((player, index) => ({ player, index }))
        .filter((item) => !item.player.folded);
    }

    nextActive(from) {
      for (let step = 1; step <= this.players.length; step += 1) {
        const index = (from + step) % this.players.length;
        if (!this.players[index].folded) return index;
      }
      return null;
    }

    callCost(index) {
      if (index === 0 && !this.humanSeen) {
        return Math.max(1, Math.floor(this.currentStake / 2));
      }
      return this.currentStake;
    }

    peek() {
      if (this.phase !== 'betting' || this.current !== 0) {
        return { ok: false, message: '现在不能看牌' };
      }
      this.humanSeen = true;
      this.players[0].seen = true;
      this.message = `你看牌了。之后跟注按明牌价 ${this.currentStake} 计算。`;
      return { ok: true, state: this.state() };
    }

    pay(index, amount) {
      if (index === 0) {
        if (!this.wallet.bet(amount)) return false;
        this.stake += amount;
        this.humanPaid += amount;
      }
      this.pot += amount;
      return true;
    }

    call(index) {
      if (this.phase !== 'betting' || index !== this.current) {
        return { ok: false, message: '还没轮到你' };
      }
      const cost = this.callCost(index);
      if (!this.pay(index, cost)) return { ok: false, message: '筹码不足，无法跟注' };
      this.message = `${this.players[index].name}${index === 0 && !this.humanSeen ? '闷跟' : '跟注'} ${cost}`;
      this.actionDone(index);
      return { ok: true, state: this.state() };
    }

    raise(index) {
      if (this.phase !== 'betting' || index !== this.current) {
        return { ok: false, message: '还没轮到你' };
      }
      const cost = this.currentStake * 2;
      if (cost > this.maxStake) {
        return { ok: false, message: `本桌单注上限 ${this.maxStake}，不能继续加倍` };
      }
      if (!this.pay(index, cost)) return { ok: false, message: '筹码不足，无法加倍' };
      this.currentStake = cost;
      this.players[index].raises += 1;
      this.message = `${this.players[index].name}加倍到 ${cost}`;
      this.actionDone(index);
      return { ok: true, state: this.state() };
    }

    fold(index) {
      if (this.phase !== 'betting' || index !== this.current) {
        return { ok: false, message: '还没轮到你' };
      }
      this.players[index].folded = true;
      this.message = `${this.players[index].name}弃牌`;
      if (index === 0) {
        this.showdown();
      } else {
        this.actionDone(index);
      }
      return { ok: true, state: this.state() };
    }

    canCompare() {
      return this.activePlayers().length === 2 || this.round >= 5;
    }

    comparePlayers(first, second) {
      return compareThree(this.players[first].hand, this.players[second].hand);
    }

    compareWith(index, target) {
      if (this.phase !== 'betting' || index !== this.current) {
        return { ok: false, message: '还没轮到你比牌' };
      }
      if (!this.canCompare()) {
        return { ok: false, message: '至少打到第 5 手，或只剩两家时才能比牌' };
      }
      if (!Number.isInteger(target) || target === index || !this.players[target] || this.players[target].folded) {
        return { ok: false, message: '比牌对象不可用' };
      }
      const cost = this.currentStake * 2;
      if (!this.pay(index, cost)) return { ok: false, message: '筹码不足，无法比牌' };
      const outcome = this.comparePlayers(index, target);
      const loser = outcome > 0 ? target : index;
      this.players[loser].folded = true;
      this.message = `${this.players[index].name}与${this.players[target].name}比牌：${this.players[loser].name}出局`;
      if (this.players[0].folded) {
        this.showdown();
      } else {
        this.actionDone(index);
      }
      return { ok: true, state: this.state() };
    }

    actionDone(index) {
      this.acted.add(index);
      const active = this.activePlayers();
      if (active.length <= 1) {
        this.showdown();
        return;
      }
      if (active.every((item) => this.acted.has(item.index))) {
        this.round += 1;
        this.acted.clear();
        if (this.round > this.maxRounds) {
          this.showdown();
          return;
        }
      }
      this.current = this.nextActive(index);
      if (this.current === null) this.showdown();
    }

    showdown() {
      if (this.phase === 'over') return;
      const active = this.activePlayers();
      if (active.length === 0) {
        this.phase = 'over';
        settleRound(this, 0);
        this.result = 'fold';
        this.message = '本局结束';
        return;
      }
      let winner = active[0];
      active.forEach((item) => {
        if (this.comparePlayers(item.index, winner.index) > 0) winner = item;
      });
      this.phase = 'over';
      this.current = winner.index;
      this.result = winner.player.human ? 'win' : 'lose';
      settleRound(this, winner.player.human ? this.pot : 0, '炸金花结算');
      if (winner.player.human) {
        this.message = `你的${winner.player.hand.name}最大，赢下 ${this.pot} 筹码`;
      } else if (this.players[0].folded) {
        this.message = `你已弃牌，${winner.player.name}的${winner.player.hand.name}赢下底池`;
      } else {
        this.message = `${winner.player.name}的${winner.player.hand.name}更大，这局输了`;
      }
    }

    aiAct() {
      if (this.phase !== 'betting' || this.current === 0) return null;
      const index = this.current;
      const player = this.players[index];
      const active = this.activePlayers();
      // 只按自己的牌、对手公开的看牌/加倍记录和底池决策。比牌由规则层执行。
      const opponents = active.filter((item) => item.index !== index);
      if (!opponents.length) return this.showdown();
      const style = player.style;
      const hand = player.hand;
      const high = hand.values[0];
      const pressure = Math.log2(this.currentStake / this.bet);
      const strong = hand.category >= 2 || (hand.category === 1 && hand.kickers[0] >= 10);
      // 多家加注时尽早放弃边缘牌，单挑时按公开赔率保留大单张。
      const raises = opponents.reduce((sum, item) => sum + item.player.raises, 0);
      if (this.strength) {
        // 看牌后的连续加注更有分量。单挑可按底池价格抓诈唬，多人局则收窄跟注范围。
        const base = threePercentile(player.cards,hand);
        const signal = item => item.player.raises * (item.player.seen ? 1 : .45)
          + (item.player.seen ? Math.min(2,this.round-1)*.32 : 0);
        const estimate = opponents.reduce((p,item)=>p * Math.pow(base,1 + signal(item)*.82),1);
        const call = this.callCost(index);
        const price = call/(this.pot+call);
        const comparePrice = 2*call/(this.pot+2*call);
        const margin = this.strength===2 ? .04 : .07;
        if (!strong && estimate<price+margin && (pressure || opponents.length>1) &&
            this.random()>style.bluff/(1+raises)) return this.fold(index);
        if (opponents.length===1 && !strong && estimate>comparePrice+margin && estimate<.66 &&
            (pressure || this.round>=3)) return this.compareWith(index,opponents[0].index);
        if (estimate>.79 && pressure<3 && call*2<=this.maxStake &&
            this.random()<.54*style.raise) return this.raise(index);
        if (estimate>=price+margin && estimate<.4 && pressure) return this.call(index);
      }
      if (!strong && (raises >= 2 || pressure >= 2) && hand.category === 0 &&
          (opponents.length > 1 || high < 13 || this.callCost(index) * 5 > this.pot)) return this.fold(index);
      if (hand.category >= 3 && pressure < 2 && this.currentStake * 2 <= this.maxStake &&
          opponents.length > 1 && this.random() < 0.5 + this.strength * 0.16) return this.raise(index);
      if (this.canCompare()) {
        const chance = hand.category >= 4 ? 0.72 : hand.category >= 2 ? 0.55 : hand.category >= 1 ? 0.4 : 0.18;
        if (this.random() < chance + this.strength * (strong ? 0.1 : -0.06)) {
          const signals = (item) => item.player.raises * 2 + Number(item.player.seen);
          if (this.strength) opponents.sort((a, b) => (strong ? -1 : 1) * (signals(a) - signals(b)));
          const target = this.strength ? opponents[0] : opponents[Math.floor(this.random() * opponents.length)];
          return this.compareWith(index, target.index);
        }
      }
      const bluff = style.bluff / (1 + this.strength * (pressure + opponents.length - 1));
      const base = [bluff, 0.45, 0.65, 0.9, 1, 1][hand.category];
      const adjust = strong ? 0.08 : hand.category === 1 ? -0.08 * pressure : 0;
      if (this.currentStake * 2 <= this.maxStake && this.random() < base * style.raise + adjust * this.strength) {
        return this.raise(index);
      }
      const price = this.currentStake / this.pot;
      const highCard = high >= style.callHigh && hand.values[1] >= 9;
      if (hand.category >= 1 || (highCard && (!this.strength || price < 0.36 / this.strength))) return this.call(index);
      return this.fold(index);
    }

    state() {
      const active = this.activePlayers();
      return {
        phase: this.phase,
        players: this.players.map((player, index) => ({
          name: player.name,
          style: player.style?.name,
          cards: !player.folded && (this.phase === 'over' || (index === 0 && this.humanSeen))
            ? player.cards.slice() : [null, null, null],
          hand: !player.folded && (this.phase === 'over' || (index === 0 && this.humanSeen)) ? player.hand : null,
          folded: player.folded,
          human: Boolean(player.human),
          seen: Boolean(player.seen)
        })),
        pot: this.pot,
        stake: this.stake,
        humanPaid: this.humanPaid,
        currentStake: this.currentStake,
        callCost: this.callCost(0),
        raiseCost: this.currentStake * 2,
        compareCost: this.currentStake * 2,
        humanSeen: this.humanSeen,
        current: this.current,
        round: this.round,
        maxRounds: this.maxRounds,
        activeCount: active.length,
        canCompare: this.canCompare(),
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

  function ddzConsecutive(values) {
    for (let i = 1; i < values.length; i += 1) {
      if (values[i] !== values[i - 1] + 1) return false;
    }
    return true;
  }

  function findAirplaneCore(counts, k, wingType) {
    for (let start = 3; start + k - 1 <= 14; start += 1) {
      const seq = [];
      for (let i = 0; i < k; i += 1) seq.push(start + i);
      if (!seq.every((value) => counts[value] >= 3)) continue;
      const remaining = Object.assign({}, counts);
      seq.forEach((value) => {
        remaining[value] -= 3;
      });
      const restValues = Object.keys(remaining)
        .map(Number)
        .filter((value) => remaining[value] > 0);
      const restCount = restValues.reduce((sum, value) => sum + remaining[value], 0);
      if (wingType === 'single' && restCount === k) {
        return { rank: seq[seq.length - 1], length: k * 4, label: '飞机带单' };
      }
      if (
        wingType === 'pair' &&
        restCount === k * 2 &&
        restValues.every((value) => remaining[value] === 2)
      ) {
        return { rank: seq[seq.length - 1], length: k * 5, label: '飞机带对' };
      }
    }
    return null;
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

    const bombGroup = groups.find((group) => group.count === 4);
    if (bombGroup) {
      const rest = groups.filter((group) => group !== bombGroup);
      const restCount = rest.reduce((sum, group) => sum + group.count, 0);
      if (n === 6 && restCount === 2) {
        return { type: 'fourTwoSingle', rank: bombGroup.value, length: 6, label: '四带二' };
      }
      if (n === 8 && restCount === 4 && rest.every((group) => group.count === 2)) {
        return { type: 'fourTwoPair', rank: bombGroup.value, length: 8, label: '四带两对' };
      }
    }

    if (n >= 8 && n % 4 === 0) {
      const airplaneSingle = findAirplaneCore(counts, n / 4, 'single');
      if (airplaneSingle) return { type: 'airplaneSingle', ...airplaneSingle };
    }
    if (n >= 10 && n % 5 === 0) {
      const airplanePair = findAirplaneCore(counts, n / 5, 'pair');
      if (airplanePair) return { type: 'airplanePair', ...airplanePair };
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
    if (n >= 5 && values.length === n && ddzConsecutive(sortedValues) && sortedValues[n - 1] <= 14) {
      return { type: 'straight', rank: sortedValues[n - 1], length: n, label: '顺子' };
    }
    if (
      n >= 6 &&
      n % 2 === 0 &&
      groups.every((group) => group.count === 2) &&
      ddzConsecutive(sortedValues) &&
      sortedValues[sortedValues.length - 1] <= 14
    ) {
      return { type: 'pairStraight', rank: sortedValues[sortedValues.length - 1], length: n, label: '连对' };
    }
    if (
      n >= 6 &&
      n % 3 === 0 &&
      groups.every((group) => group.count === 3) &&
      ddzConsecutive(sortedValues) &&
      sortedValues[sortedValues.length - 1] <= 14
    ) {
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

    values.forEach((bombValue) => {
      if (groups[bombValue].length < 4) return;
      const restSingles = [];
      values.forEach((value) => {
        if (value === bombValue) return;
        restSingles.push(...groups[value]);
      });
      if (restSingles.length >= 2) {
        push(groups[bombValue].slice(0, 4).concat(restSingles.slice(0, 2)));
      }
      const restPairs = [];
      values.forEach((value) => {
        if (value === bombValue || groups[value].length < 2) return;
        restPairs.push(groups[value].slice(0, 2));
      });
      if (restPairs.length >= 2) {
        push(groups[bombValue].slice(0, 4).concat(restPairs[0], restPairs[1]));
      }
    });

    for (let start = 3; start <= 13; start += 1) {
      for (let length = 2; start + length - 1 <= 14; length += 1) {
        const seq = [];
        for (let i = 0; i < length; i += 1) seq.push(start + i);
        if (!seq.every((value) => groups[value] && groups[value].length >= 3)) continue;
        const core = seq.reduce((cards, value) => cards.concat(take(value, 3)), []);
        const wings = [];
        values.forEach((value) => {
          if (seq.includes(value)) return;
          groups[value].forEach((card) => wings.push(card));
        });
        if (wings.length >= length) push(core.concat(wings.slice(0, length)));
        const pairWings = [];
        values.forEach((value) => {
          if (seq.includes(value) || groups[value].length < 2) return;
          pairWings.push(groups[value].slice(0, 2));
        });
        if (pairWings.length >= length) {
          push(core.concat(...pairWings.slice(0, length)));
        }
      }
    }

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

  // 残局复用本手合法牌型，按点数而非花色记忆拆牌结果。每次至少消掉一个最低点。
  function ddzPlanner(hand, options) {
    const groups = options.map(({cards}) => Object.entries(ddzCounts(cards)).map(([r,n])=>[Number(r),n]));
    groups.sort((a,b)=>b.length-a.length);
    const cache = new Map();
    function solve(counts) {
      let first=3;
      while (first<=17 && !counts[first]) first++;
      if (first>17) return 0;
      const key=counts.join('');
      if (cache.has(key)) return cache.get(key);
      let best=hand.length;
      for (const group of groups) {
        if (!group.some(([r])=>r===first) || group.some(([r,n])=>counts[r]<n)) continue;
        for (const [r,n] of group) counts[r]-=n;
        best=Math.min(best,1+solve(counts));
        for (const [r,n] of group) counts[r]+=n;
        if (best===1) break;
      }
      cache.set(key,best);
      return best;
    }
    return cards=>{
      const counts=Array(18).fill(0);
      for (const card of cards) counts[card.value]++;
      return solve(counts);
    };
  }

  function chooseDdzMove(hand, lastPattern, randomFn, strategy) {
    const random = typeof randomFn === 'function' ? randomFn : Math.random;
    const options=generateDdzMoves(hand);
    let moves = options.filter((move) => ddzBeats(move.pattern, lastPattern));
    if (!moves.length) return null;

    const allIn = moves.filter((move) => move.cards.length === hand.length);
    if (allIn.length) return allIn[0];

    if (strategy) {
      const counts = ddzCounts(hand);
      const plan = hand.length <= [8,11,14][strategy.strength] ? ddzPlanner(hand,options) : null;
      // 自己的牌和已出过的牌可用于判断哪些单张或对子已无人能压，旧局缺少记录时保守估计。
      const unknown = Array.from({length:18},(_,v)=>(v>15 ? 1 : 4)-(counts[v]||0)-(strategy.played?.[v]||0));
      const control = (type,rank) => {
        if (type==='rocket') return true;
        if (type!=='pair' && type!=='single' && type!=='bomb') return false;
        if (unknown[16] && unknown[17]) return false;
        for (let v=3;v<=17;v++) {
          if (unknown[v]>=4 && (type!=='bomb' || v>rank)) return false;
          if (type!=='bomb' && v>rank && unknown[v]>=(type==='pair'?2:1)) return false;
        }
        return true;
      };
      const score = (move) => {
        const spent = ddzCounts(move.cards);
        const { type, rank } = move.pattern;
        const bomb = type === 'bomb' || type === 'rocket';
        let cost = rank - move.cards.length * 3;
        for (const value of Object.keys(spent)) {
          if (spent[value] < counts[value]) cost += counts[value] === 4 ? 42 : 6 + 4 * strategy.strength;
        }
        if (bomb) cost += strategy.danger ? 8 : 42;
        // 对手只剩一张时，尽量不领单。必须接单时用大牌拦截。
        if (strategy.danger && type==='single') cost-=rank*2;
        const left = hand.filter(card => !move.cards.includes(card));
        const finish=classifyDdz(left);
        if (finish) {
          cost-=60;
          if (control(type,rank)) cost-=180;
        } else if (plan) cost+=(plan(left)-1)*(6+strategy.strength*2);
        else if (strategy.strength && left.length<=12) {
          const longest=generateDdzMoves(left).reduce((n,m)=>Math.max(n,m.cards.length),0);
          cost-=longest*2;
        }
        if (strategy.pairDanger && type==='pair') cost+=lastPattern ? -2*rank : 58;
        if (strategy.danger && type==='single') cost+=lastPattern ? -2*rank : 107;
        if (strategy.enemyLeft<=4 && !lastPattern && move.cards.length===strategy.enemyLeft && !control(type,rank)) cost+=28;
        if (!lastPattern && strategy.friendLeft===1 && !strategy.danger && type==='single' && rank<=10) {
          cost-=95-rank*3;
        }
        if (!lastPattern && strategy.friendLeft===2 && !strategy.pairDanger && type==='pair' && rank<=10) {
          cost-=60-rank*2;
        }
        if (!bomb && (spent[16] || spent[17]) && counts[16] && counts[17] && !finish) cost+=30;
        return cost;
      };
      const ratings=moves.map(move=>({move,cost:score(move)})).sort((a,b)=>a.cost-b.cost);
      const best=ratings[0].move;
      if (lastPattern && strategy.strength) {
        // 不为接一手小牌拆顺子或浪费炸弹，报单、报双或能两手走完时除外。
        const left=hand.filter(c=>!best.cards.includes(c));
        if (!strategy.danger && !strategy.pairDanger && !classifyDdz(left) && strategy.enemyLeft>4) {
          if (best.pattern.type==='bomb' || best.pattern.type==='rocket') return null;
          if (plan && plan(left)>plan(hand)) return null;
        }
      }
      return best;
    }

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
      this.strength = tableStrength(opts.tier);
      this.maxBet = Math.min(80000, Math.max(1, Math.floor(Number(opts.maxBet) || 10000)));
      this.bet = Math.min(this.maxBet, Math.max(1, Math.floor(opts.bet || 500)));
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
      this.bids = [];
      this.bidder = 0;
      this.highestBid = 0;
      this.highestBidder = null;
      this.bidActions = 0;
      this.multiplier = 1;
      this.bombCount = 0;
      this.playedCounts = [0, 0, 0];
      this.playedHands = [0, 0, 0];
      this.playedRanks = Array(18).fill(0);
    }

    start() {
      if (!beginRound(this)) {
        return { ok: false, message: '筹码不足，先去领一下补给吧' };
      }
      this.stake = this.bet;
      this.deal();
      return { ok: true, state: this.state() };
    }

    deal() {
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
      this.bids = [];
      this.bidder = 0;
      this.highestBid = 0;
      this.highestBidder = null;
      this.bidActions = 0;
      this.multiplier = 1;
      this.bombCount = 0;
      this.playedCounts = [0, 0, 0];
      this.playedHands = [0, 0, 0];
      this.playedRanks = Array(18).fill(0);
      this.message = '叫分：1 分、2 分、3 分，或者不叫';
    }

    handBidStrength(index) {
      const hand = this.hands[index];
      let score = 0;
      hand.forEach((card) => {
        if (card.value >= 15) score += 2.4;
        else if (card.value === 14) score += 1.2;
        else if (card.value === 13) score += 0.8;
      });
      const counts = ddzCounts(hand);
      Object.values(counts).forEach((count) => {
        if (count === 4) score += 3.2;
        else if (count === 3) score += 1.2;
      });
      if (counts[16] && counts[17]) score += 3;
      return score;
    }

    bid(value) {
      if (this.phase !== 'bidding') return { ok: false, message: '现在不能叫分' };
      const bid = Number(value);
      if (![0, 1, 2, 3].includes(bid)) return { ok: false, message: '只能叫 1、2、3 分或不叫' };
      if (bid > 0 && bid <= this.highestBid) {
        return { ok: false, message: `叫分必须高于 ${this.highestBid} 分` };
      }
      if (bid > 0) {
        this.highestBid = bid;
        this.highestBidder = this.bidder;
      }
      this.bids.push({ player: this.bidder, value: bid });
      this.bidActions += 1;

      if (this.highestBid === 3 || this.bidActions >= 3) {
        this.finalizeBidding();
        return { ok: true, state: this.state() };
      }
      this.bidder = (this.bidder + 1) % 3;
      this.message = bid === 0
        ? `${this.playerName((this.bidder + 2) % 3)}不叫`
        : `${this.playerName((this.bidder + 2) % 3)}叫 ${bid} 分`;
      return { ok: true, state: this.state() };
    }

    finalizeBidding() {
      if (this.highestBidder === null || this.highestBid === 0) {
        this.deal();
        this.message = '三家都不叫，重新发牌';
        return;
      }
      this.landlord = this.highestBidder;
      this.multiplier = this.highestBid;
      this.hands[this.landlord] = sortDdzCards(this.hands[this.landlord].concat(this.bottom));
      this.phase = 'playing';
      this.current = this.landlord;
      this.lastPlay = null;
      this.passes = 0;
      this.message = this.landlord === 0
        ? '你成为地主，先出牌'
        : `${this.playerName(this.landlord)}成为地主`;
    }

    aiBid() {
      if (this.phase !== 'bidding' || this.bidder === 0) return null;
      const index = this.bidder;
      const score = this.handBidStrength(index);
      let bid = 0;
      if (score >= 8) bid = 3;
      else if (score >= 5.5) bid = 2;
      else if (score >= 3.5) bid = 1;
      if (bid > 0 && bid <= this.highestBid) {
        bid = score >= this.highestBid + 2.5 ? this.highestBid + 1 : 0;
      }
      if (bid > 3) bid = 0;
      return this.bid(bid);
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
      this.playedCounts[index] += cards.length;
      this.playedHands[index] += 1;
      for (const card of cards) this.playedRanks[card.value]++;
      if (pattern.type === 'bomb' || pattern.type === 'rocket') {
        this.bombCount += 1;
        this.multiplier = Math.min(16, this.multiplier * 2);
      }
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
      if (
        this.landlord !== index &&
        this.lastPlay &&
        this.lastPlay.player !== this.landlord &&
        this.lastPlay.player !== index
      ) {
        const finishMove = chooseDdzMove(
          this.hands[index],
          this.lastPlay.pattern,
          this.random
        );
        if (finishMove && finishMove.cards.length === this.hands[index].length) {
          return this.play(index, finishMove.cards);
        }
        const last=this.lastPlay.pattern;
        // 队友领小单、地主下手报单时要拦截。地主已经让过则把出牌权留给队友。
        const remain=this.hands[this.landlord].length;
        const stop=this.strength && (index+1)%3===this.landlord &&
          ((remain===1 && last.type==='single' && last.rank<15) ||
           (remain===2 && last.type==='pair' && last.rank<14));
        if (!stop) return this.pass(index);
      }
      const danger = this.hands.some((hand, seat) =>
        (seat === this.landlord) !== (index === this.landlord) && hand.length === 1);
      const move = chooseDdzMove(this.hands[index], this.lastPlay?.pattern, this.random, {
        strength:this.strength, danger, played:this.playedRanks,
        enemyLeft:Math.min(...this.hands.map((hand,s)=>(s===this.landlord)!==(index===this.landlord) ? hand.length : 99)),
        friendLeft:this.landlord!==index && (index+1)%3!==this.landlord ? this.hands[(index+1)%3].length : 0,
        pairDanger: this.hands.some((hand, seat) =>
          (seat === this.landlord) !== (index === this.landlord) && hand.length === 2)
      });
      if (move && this.strength && this.lastPlay && this.landlord!==index &&
          (index+1)%3!==this.landlord && this.hands[(index+1)%3].length===this.lastPlay.pattern.length &&
          this.hands[this.landlord].length>2 && move.cards.length<this.hands[index].length) {
        return this.pass(index);
      }
      if (move) return this.play(index, move.cards);
      return this.pass(index);
    }

    finish(index) {
      this.phase = 'over';
      this.winner = index;
      const landlordWon = index === this.landlord;
      const farmers = [0, 1, 2].filter((seat) => seat !== this.landlord);
      const farmerPlayed = farmers.reduce((sum, seat) => sum + this.playedCounts[seat], 0);
      let spring = '';
      if (landlordWon && farmerPlayed === 0) {
        this.multiplier = Math.min(32, this.multiplier * 2);
        spring = ' · 春天';
      } else if (!landlordWon && this.playedHands[this.landlord] <= 1) {
        this.multiplier = Math.min(32, this.multiplier * 2);
        spring = ' · 反春天';
      }
      const playerSideWon = this.landlord === 0 ? landlordWon : !landlordWon;
      const winAmount = this.stake * this.multiplier;
      settleRound(this, playerSideWon ? this.stake + winAmount : 0, '斗地主结算');
      if (playerSideWon) {
        this.message = `${this.landlord === 0 ? '地主' : '农民'}获胜${spring} · ${this.multiplier} 倍，你赢下 ${winAmount} 筹码`;
      } else {
        this.message = `${this.landlord === 0 ? '农民' : '地主'}获胜${spring} · ${this.multiplier} 倍，这局输了`;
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
        multiplier: this.multiplier,
        bombs: this.bombCount,
        bids: this.bids.slice(),
        bidder: this.bidder,
        highestBid: this.highestBid,
        highestBidder: this.highestBidder,
        bidActions: this.bidActions,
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

  function mjKongCount(melds) {
    return (melds || []).filter((meld) => meld.length === 4).length;
  }

  function isWinningMj(tiles, meldCount, kongCount) {
    const melds = meldCount || 0;
    const kongs = kongCount || 0;
    const counts = mjCounts(tiles);
    const total = counts.reduce((sum, count) => sum + count, 0);
    // 杠后会补一张牌，手牌中每副明牌只少三张，不能再减杠数。
    if (kongs>melds || total !== 14 - melds * 3) return false;
    return mjComplete(counts,melds);
  }

  function mjComplete(counts,melds) {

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

  function mjChiOptions(hand, tile) {
    if (tile.honor) return [];
    const result = [];
    const base = tile.kind - (tile.num - 1);
    const patterns = [
      [tile.num - 2, tile.num - 1],
      [tile.num - 1, tile.num + 1],
      [tile.num + 1, tile.num + 2]
    ];
    patterns.forEach((pair) => {
      if (pair[0] < 1 || pair[1] > 9) return;
      const first = hand.find((item) => item.kind === base + pair[0] - 1);
      const second = hand.find((item) => item.kind === base + pair[1] - 1);
      if (first && second) result.push([first, second]);
    });
    return result;
  }

  function mjFanInfo(game, index, selfDraw, kongDraw) {
    const hand = game.hands[index];
    const melds = game.melds[index];
    const all = hand.concat(melds.reduce((tiles, meld) => tiles.concat(meld), []));
    const suited = all.filter((tile) => tile.suit === '万' || tile.suit === '筒' || tile.suit === '条');
    const suits = new Set(suited.map((tile) => tile.suit));
    const hasHonor = all.some((tile) => tile.honor);
    const counts = mjCounts(hand);
    let fan = 1;
    let label = '平胡';

    const sevenPairs =
      melds.length === 0 &&
      hand.length === 14 &&
      counts.every((count) => count === 0 || count === 2);
    if (sevenPairs) {
      fan = 4;
      label = '七对';
    } else if (suits.size === 1 && !hasHonor) {
      fan = 3;
      label = '清一色';
    } else if (suits.size === 1 && hasHonor) {
      fan = 2;
      label = '混一色';
    }

    const allTriplets = (function () {
      if (!all.length) return false;
      const local = mjCounts(hand);
      for (let pair = 0; pair < local.length; pair += 1) {
        if (local[pair] < 2) continue;
        local[pair] -= 2;
        if (local.every((count) => count % 3 === 0)) {
          local[pair] += 2;
          return melds.every((meld) => meld.length >= 3) && local.every((count) => count === 0 || count === 3);
        }
        local[pair] += 2;
      }
      return false;
    })();
    if (allTriplets && label === '平胡') {
      fan = 2;
      label = '碰碰胡';
    }

    if (selfDraw) fan += 1;
    if (kongDraw) fan += 1;
    fan = Math.min(fan, 10);
    return { fan, label };
  }

  function mjShanten(counts, openMelds) {
    let best = 8;
    const c = counts.slice();
    const fixed = Math.max(0, Math.min(4, Number(openMelds) || 0));
    const floor = c.reduce((sum,n)=>sum+n,0)+fixed*3===14 ? -1 : 0;
    // 七对需要七种不同的对子，四张同种不能充作两对。
    if (!fixed) {
      const pairs=c.filter(n=>n>=2).length;
      best=Math.min(best,6-pairs+Math.max(0,7-c.filter(Boolean).length));
    }
    function search(kind, melds, taatsu, pair) {
      if (best===floor) return;
      while (kind<34 && c[kind]===0) kind++;
      if (kind >= 34) {
        const totalMelds = fixed + melds;
        const usefulTaatsu = Math.min(taatsu, Math.max(0, 4 - totalMelds));
        const value = 8 - totalMelds * 2 - usefulTaatsu - (pair ? 1 : 0);
        if (value < best) best = value;
        return;
      }
      const suit = kind < 27;
      const position = kind % 9;
      if (c[kind] >= 3) {
        c[kind] -= 3;
        search(kind, melds + 1, taatsu, pair);
        c[kind] += 3;
      }
      if (suit && position <= 6 && c[kind + 1] > 0 && c[kind + 2] > 0) {
        c[kind] -= 1;
        c[kind + 1] -= 1;
        c[kind + 2] -= 1;
        search(kind, melds + 1, taatsu, pair);
        c[kind] += 1;
        c[kind + 1] += 1;
        c[kind + 2] += 1;
      }
      if (!pair && c[kind] >= 2) {
        c[kind] -= 2;
        search(kind, melds, taatsu, true);
        c[kind] += 2;
      }
      if (c[kind]>=2 && fixed+melds+taatsu<4) {
        c[kind]-=2;
        search(kind,melds,taatsu+1,pair);
        c[kind]+=2;
      }
      if (fixed+melds+taatsu<4 && suit && position <= 7 && c[kind + 1] > 0) {
        c[kind] -= 1;
        c[kind + 1] -= 1;
        search(kind, melds, taatsu + 1, pair);
        c[kind] += 1;
        c[kind + 1] += 1;
      }
      if (fixed+melds+taatsu<4 && suit && position <= 6 && c[kind + 2] > 0) {
        c[kind] -= 1;
        c[kind + 2] -= 1;
        search(kind, melds, taatsu + 1, pair);
        c[kind] += 1;
        c[kind + 2] += 1;
      }
      c[kind] -= 1;
      search(kind, melds, taatsu, pair);
      c[kind] += 1;
    }
    search(0, 0, 0, false);
    return best;
  }

  // 只有吃碰后还可以实际弃出一张牌且向听改善才拆搭，保护已经听牌的七对。
  function claimDistance(hand, fixed, remove) {
    const counts=mjCounts(hand);
    for (const tile of remove) counts[tile.kind]--;
    let best=8;
    for (let k=0;k<34;k++) {
      if (!counts[k]) continue;
      counts[k]--;
      best=Math.min(best,mjShanten(counts,fixed+1));
      counts[k]++;
    }
    return best;
  }

  function chooseMjDiscard(hand, meldCount, visible, defense) {
    if (!hand.length) return null;
    const counts = new Array(34).fill(0);
    hand.forEach((tile) => {
      counts[tile.kind] += 1;
    });
    const uniqueKinds = Array.from(new Set(hand.map((tile) => tile.kind)));
    const keepValue = {};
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
      keepValue[kind] = value;
    });
    let bestKind = uniqueKinds[0];
    let bestShanten = Infinity;
    let bestKeep = Infinity;
    const distances = Array(34);
    uniqueKinds.forEach((kind) => {
      counts[kind] -= 1;
      const shanten = mjShanten(counts, meldCount || 0);
      distances[kind]=shanten;
      counts[kind] += 1;
      if (shanten < bestShanten || (shanten === bestShanten && keepValue[kind] < bestKeep)) {
        bestShanten = shanten;
        bestKeep = keepValue[kind];
        bestKind = kind;
      }
    });
    if (visible) {
      // 相同向听数下，扣除手牌、牌河和明刻后，优先保留剩余进张更多的打法。
      const remaining = counts.map(count => 4 - count);
      visible.forEach(tile => { remaining[tile.kind] -= 1; });
      let bestOuts = -1;
      for (const kind of uniqueKinds) {
        counts[kind] -= 1;
        if (distances[kind] === bestShanten) {
          let outs = 0;
          for (let draw = 0; draw < 34; draw += 1) {
            if (remaining[draw] <= 0) continue;
            counts[draw] += 1;
            // 已听牌时只需判胡，避免为每一种摸牌重新枚举整手拆搭方式。
            const helps = bestShanten === 0 ? mjComplete(counts, meldCount || 0) :
              mjShanten(counts, meldCount) < bestShanten;
            if (helps) outs += remaining[draw];
            counts[draw] -= 1;
          }
          // 只参考公开牌河。后盘同向听优先打出对手近期舍过的安全张。
          if (defense && bestShanten > 0) outs += defense[kind];
          if (outs > bestOuts || (outs === bestOuts && keepValue[kind] < keepValue[bestKind])) {
            bestOuts = outs;
            bestKind = kind;
          }
        }
        counts[kind] += 1;
      }
    }
    return hand.find((tile) => tile.kind === bestKind) || hand[0];
  }

  class MahjongGame {
    constructor(wallet, options) {
      const opts = options || {};
      this.wallet = wallet;
      this.strength = tableStrength(opts.tier);
      this.maxBet = Math.min(80000, Math.max(1, Math.floor(Number(opts.maxBet) || 10000)));
      this.bet = Math.min(this.maxBet, Math.max(1, Math.floor(opts.bet || 500)));
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.wall = [];
      this.hands = [[], [], [], []];
      this.melds = [[], [], [], []];
      this.discards = [];
      this.current = 0;
      this.phase = 'idle';
      this.pendingClaim = null;
      this.winner = null;
      this.winInfo = null;
      this.message = '';
      this.stake = 0;
      this.players = ['你', '阿岚', '小满', '老周'];
    }

    start() {
      if (!beginRound(this)) {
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
      this.winInfo = null;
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
        settleRound(this, this.stake, '麻将流局');
        return;
      }
      const tile = this.wall.pop();
      this.hands[index].push(tile);
      this.hands[index] = sortMjTiles(this.hands[index]);
      if (isWinningMj(this.hands[index], this.melds[index].length, mjKongCount(this.melds[index]))) {
        this.finishWin(index, '自摸', true, false);
        return;
      }
      this.phase = 'discard';
      this.current = index;
      this.message = index === 0 ? '轮到你了，选一张牌打出' : `${this.players[index]}摸牌`;
    }

    drawReplacement(index) {
      if (this.phase === 'over') return;
      if (!this.wall.length) {
        this.phase = 'over';
        this.winner = null;
        this.message = '牌墙摸完了，本局流局，筹码退回';
        settleRound(this, this.stake, '麻将流局');
        return;
      }
      const tile = this.wall.pop();
      this.hands[index].push(tile);
      this.hands[index] = sortMjTiles(this.hands[index]);
      if (isWinningMj(this.hands[index], this.melds[index].length, mjKongCount(this.melds[index]))) {
        this.finishWin(index, '杠上开花', true, true);
        return;
      }
      this.phase = 'discard';
      this.current = index;
      this.message = index === 0 ? '杠后补牌，请打出一张' : `${this.players[index]}杠后补牌`;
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
        const canWin = this.canWinWith(0, tile);
        const canPong = this.canPong(0, tile);
        const canKong = this.canKong(0, tile);
        const chiOptions = index === 3 ? mjChiOptions(this.hands[0], tile) : [];
        if (canWin || canPong || canKong || chiOptions.length) {
          // 玩家可胡时仍优先询问玩家。其余吃碰须先让过更高优先级的合法声明。
          if (!canWin && this.resolveAiClaims(tile,index,canPong || canKong ? 'win' : 'pong')) {
            return { ok:true,state:this.state() };
          }
          this.pendingClaim = {
            tile,
            from: index,
            canWin,
            canPong,
            canKong,
            canChi: chiOptions.length > 0,
            chiOptions
          };
          this.phase = 'claim';
          this.message = canWin
            ? `${this.players[index]}打出${tile.label}，你可以胡`
            : canKong
            ? `${this.players[index]}打出${tile.label}，你可以杠`
            : canPong
            ? `${this.players[index]}打出${tile.label}，你可以碰`
            : `${this.players[index]}打出${tile.label}，你可以吃`;
          return { ok: true, state: this.state() };
        }
      }

      const claimed = this.resolveAiClaims(tile, index);
      if (!claimed) this.advanceTurn(index);
      return { ok: true, state: this.state() };
    }

    resolveAiClaims(tile, from, through = 'chi') {
      for (let index = 1; index < 4; index += 1) {
        if (index === from) continue;
        if (this.canWinWith(index, tile)) {
          this.hands[index].push(tile);
          this.finishWin(index, '点炮', false, false);
          return true;
        }
      }
      if (through==='win') return false;
      // 先检查所有人的胡牌，避免前一家碰牌抢走后家的胡牌。
      for (let index = 1; index < 4; index += 1) {
        if (index === from) continue;
        const fixed=this.melds[index].length;
        const counts=mjCounts(this.hands[index]);
        if (counts[tile.kind]<2) continue;
        const before=mjShanten(counts,fixed);
        const afterKong=counts.slice();
        afterKong[tile.kind]-=3;
        if (this.canKong(index,tile) && this.wall.length && mjShanten(afterKong,fixed+1)<=before) {
          let removed = 0;
          this.hands[index] = this.hands[index].filter((item) => {
            if (removed < 3 && item.kind === tile.kind) {
              removed += 1;
              return false;
            }
            return true;
          });
          this.melds[index].push([tile, tile, tile, tile]);
          if (this.discards.length && this.discards[this.discards.length - 1].tile.id === tile.id) {
            this.discards.pop();
          }
          this.current = index;
          this.message = `${this.players[index]}杠了${tile.label}`;
          this.drawReplacement(index);
          return true;
        }
        if (this.canPong(index, tile)) {
          if (claimDistance(this.hands[index],fixed,[tile,tile])>=before) continue;
          let removed = 0;
          this.hands[index] = this.hands[index].filter((item) => {
            if (removed < 2 && item.kind === tile.kind) {
              removed += 1;
              return false;
            }
            return true;
          });
          this.melds[index].push([tile, tile, tile]);
          if (this.discards.length && this.discards[this.discards.length - 1].tile.id === tile.id) {
            this.discards.pop();
          }
          this.current = index;
          this.phase = 'discard';
          this.message = `${this.players[index]}碰了${tile.label}`;
          return true;
        }
      }
      if (through==='pong') return false;
      // 仅下家能吃，而且必须让胡、杠、碰先处理。只看自己的手牌和这张公开弃牌。
      const next=(from+1)%4;
      if (next) {
        const hand=this.hands[next], fixed=this.melds[next].length;
        const options=mjChiOptions(hand,tile);
        if (!options.length) return false;
        let best=mjShanten(mjCounts(hand),fixed), chosen=null;
        for (const pair of options) {
          const after=claimDistance(hand,fixed,pair);
          if (after<best) { best=after; chosen=pair; }
        }
        if (chosen) {
          this.hands[next]=hand.filter(item=>!chosen.includes(item));
          this.melds[next].push(chosen.concat(tile));
          this.removeLastDiscard(tile);
          this.current=next;
          this.phase='discard';
          this.message=this.players[next]+'吃了'+tile.label;
          return true;
        }
      }
      return false;
    }

    advanceTurn(from) {
      this.current = (from + 1) % 4;
      this.phase = 'discard';
      this.drawFor(this.current);
    }

    canPong(index, tile) {
      return this.hands[index].filter((item) => item.kind === tile.kind).length >= 2;
    }

    canKong(index, tile) {
      return this.hands[index].filter((item) => item.kind === tile.kind).length >= 3;
    }

    canWinWith(index, tile) {
      return isWinningMj(
        this.hands[index].concat(tile),
        this.melds[index].length,
        mjKongCount(this.melds[index])
      );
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
      this.removeLastDiscard(tile);
      this.current = 0;
      this.phase = 'discard';
      this.pendingClaim = null;
      this.message = `你碰了${tile.label}，请打出一张牌`;
      return { ok: true, state: this.state() };
    }

    claimChi() {
      if (
        this.phase !== 'claim' ||
        !this.pendingClaim ||
        !this.pendingClaim.canChi ||
        !this.pendingClaim.chiOptions.length
      ) {
        return { ok: false, message: '现在不能吃' };
      }
      const tile = this.pendingClaim.tile;
      const pair = this.pendingClaim.chiOptions[0];
      const ids = new Set(pair.map((item) => item.id));
      this.hands[0] = this.hands[0].filter((item) => !ids.has(item.id));
      this.melds[0].push(pair.concat(tile));
      this.removeLastDiscard(tile);
      this.current = 0;
      this.phase = 'discard';
      this.pendingClaim = null;
      this.message = `你吃了${tile.label}，请打出一张牌`;
      return { ok: true, state: this.state() };
    }

    claimKong() {
      if (this.phase !== 'claim' || !this.pendingClaim || !this.pendingClaim.canKong) {
        return { ok: false, message: '现在不能杠' };
      }
      const tile = this.pendingClaim.tile;
      let removed = 0;
      this.hands[0] = this.hands[0].filter((item) => {
        if (removed < 3 && item.kind === tile.kind) {
          removed += 1;
          return false;
        }
        return true;
      });
      this.melds[0].push([tile, tile, tile, tile]);
      this.removeLastDiscard(tile);
      this.pendingClaim = null;
      this.current = 0;
      this.message = `你杠了${tile.label}，补一张牌`;
      this.drawReplacement(0);
      return { ok: true, state: this.state() };
    }

    concealedKongKinds() {
      const counts = mjCounts(this.hands[0]);
      return counts
        .map((count, kind) => ({ count, kind }))
        .filter((item) => item.count >= 4)
        .map((item) => item.kind);
    }

    claimConcealedKong(kind) {
      if (this.phase !== 'discard' || this.current !== 0) {
        return { ok: false, message: '现在不能暗杠' };
      }
      const matching = this.hands[0].filter((tile) => tile.kind === kind);
      if (matching.length < 4) return { ok: false, message: '手里没有四张相同的牌' };
      const ids = new Set(matching.slice(0, 4).map((tile) => tile.id));
      this.hands[0] = this.hands[0].filter((tile) => !ids.has(tile.id));
      this.melds[0].push(matching.slice(0, 4));
      this.message = `暗杠${matching[0].label}，补一张牌`;
      this.drawReplacement(0);
      return { ok: true, state: this.state() };
    }

    removeLastDiscard(tile) {
      if (this.discards.length && this.discards[this.discards.length - 1].tile.id === tile.id) {
        this.discards.pop();
      }
    }

    claimWin() {
      if (this.phase !== 'claim' || !this.pendingClaim?.canWin || !this.canWinWith(0,this.pendingClaim.tile)) {
        return { ok: false, message: '现在不能胡' };
      }
      const tile = this.pendingClaim.tile;
      this.hands[0].push(tile);
      this.finishWin(0, '点炮', false, false);
      return { ok: true, state: this.state() };
    }

    passClaim() {
      if (this.phase !== 'claim' || !this.pendingClaim) {
        return { ok: false, message: '现在没有可处理的吃/碰/杠/胡' };
      }
      const claim = this.pendingClaim;
      this.pendingClaim = null;
      const claimed = this.resolveAiClaims(claim.tile, claim.from);
      if (!claimed) this.advanceTurn(claim.from);
      return { ok: true, state: this.state() };
    }

    aiDiscard() {
      if (this.phase !== 'discard' || this.current === 0) return null;
      const index = this.current;
      const visible = this.discards.map(d => d.tile).concat(this.melds.flat(2));
      const defense = new Array(34).fill(0);
      if (this.discards.length >= 24 && this.strength) {
        for (const discard of this.discards.slice(-16)) {
          if (discard.player !== index) defense[discard.tile.kind] += this.strength;
        }
      }
      const tile = chooseMjDiscard(this.hands[index], this.melds[index].length, visible, defense);
      if (!tile) return null;
      return this.discard(index, tile.id);
    }

    finishWin(index, method, selfDraw, kongDraw) {
      this.phase = 'over';
      this.winner = index;
      const info = mjFanInfo(this, index, selfDraw, kongDraw);
      this.winInfo = {
        method,
        fan: info.fan,
        label: info.label
      };
      const winAmount = this.stake * info.fan;
      settleRound(this, index === 0 ? this.stake + winAmount : 0, '麻将结算');
      if (index === 0) {
        this.message = `${method} · ${info.label} ${info.fan} 番，你胡了，赢下 ${winAmount} 筹码`;
      } else {
        this.message = `${this.players[index]}${method}胡了（${info.label} ${info.fan} 番），这局输了`;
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
        winInfo: this.winInfo || null,
        concealedKongs: this.phase === 'discard' && this.current === 0 ? this.concealedKongKinds() : [],
        message: this.message,
        stake: this.stake,
        bet: this.bet,
        players: this.players.slice()
      };
    }
  }

  /* ------------------------------------------------------------------ */
  /* 骰宝：大小、单双、点数和豹子                                       */
  /* ------------------------------------------------------------------ */

  const SICBO_TYPES = {
    small: { label: '小', odds: 1 },
    big: { label: '大', odds: 1 },
    odd: { label: '单', odds: 1 },
    even: { label: '双', odds: 1 },
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(n => [`face${n}`, { label: `${n} 点`, face: n }])),
    triple: { label: '任意豹子', odds: 24 },
    triple1: { label: '一豹', odds: 150 },
    triple2: { label: '二豹', odds: 150 },
    triple3: { label: '三豹', odds: 150 },
    triple4: { label: '四豹', odds: 150 },
    triple5: { label: '五豹', odds: 150 },
    triple6: { label: '六豹', odds: 150 }
  };

  function emptySicboBets() {
    const bets = {};
    Object.keys(SICBO_TYPES).forEach((key) => {
      bets[key] = 0;
    });
    return bets;
  }

  class SicBoGame {
    constructor(wallet, options) {
      const opts = options || {};
      this.wallet = wallet;
      this.limits = Object.assign({}, TABLE_LIMITS.sicbo, opts.limits || {});
      this.bet = Math.min(this.limits.maxBet, Math.max(1, Math.floor(opts.bet || 500)));
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.bets = emptySicboBets();
      this.phase = 'betting';
      this.stake = 0;
      this.dice = [];
      this.total = 0;
      this.triple = false;
      this.payout = 0;
      this.result = null;
      this.message = '选择下注区，可重复押注，开骰前可撤回。';
    }

    start() {
      if (this.wallet.round) return { ok: false, message: '本局还未结束' };
      this.wallet.round = this;
      this.autoRepaid = 0;
      this.net = 0;
      this.bets = emptySicboBets();
      this.phase = 'betting';
      this.stake = 0;
      this.dice = [];
      this.total = 0;
      this.triple = false;
      this.payout = 0;
      this.result = null;
      this.message = '选择下注区，可重复押注，开骰前可撤回。';
      return { ok: true, state: this.state() };
    }

    placeBet(type, amount) {
      if (this.phase !== 'betting') return { ok: false, message: '本局已经开骰，下一局再下注' };
      const meta = SICBO_TYPES[type];
      if (!Object.hasOwn(SICBO_TYPES, type)) return { ok: false, message: '没有这个下注区域' };
      const value = Math.floor(Number(amount));
      if (!Number.isFinite(value) || value < 1) return { ok: false, message: '下注金额至少为 1 筹码' };
      const limits = this.limits;
      let areaMax = limits.maxBet;
      if (meta.face) areaMax = limits.maxFace;
      else if (type === 'odd' || type === 'even') areaMax = limits.maxParity;
      else if (type === 'triple') areaMax = limits.maxAnyTriple;
      else if (type.startsWith('triple')) areaMax = limits.maxSpecificTriple;
      if (this.bets[type] + value > areaMax) {
        return { ok: false, message: `本区上限 ${areaMax} 筹码` };
      }
      if (this.stake + value > limits.maxTotal) {
        return { ok: false, message: `本局总下注上限 ${limits.maxTotal} 筹码` };
      }
      if (this.wallet.round !== this || !this.wallet.bet(value, `骰宝下注 · ${meta.label}`)) {
        return { ok: false, message: '筹码不足，请先减注或回牌桌' };
      }
      this.bets[type] += value;
      this.stake += value;
      this.message = `已押 ${meta.label} ${this.bets[type]} 筹码，可继续加注或摇骰子。`;
      return { ok: true, state: this.state() };
    }

    clearBets() {
      if (this.phase !== 'betting' || this.stake <= 0) {
        return { ok: false, message: '当前没有可撤销的下注' };
      }
      const refund = this.stake;
      this.wallet.credit(refund, '骰宝撤单');
      this.bets = emptySicboBets();
      this.stake = 0;
      this.message = `已撤销本局下注，退回 ${refund} 筹码。`;
      return { ok: true, state: this.state() };
    }

    roll() {
      if (this.phase !== 'betting') return { ok: false, message: '本局已经开骰' };
      if (this.stake <= 0) return { ok: false, message: '先至少下一注再摇骰子' };
      this.dice = [0, 0, 0].map(() => Math.min(6, Math.floor(this.random() * 6) + 1));
      this.total = this.dice.reduce((sum, value) => sum + value, 0);
      this.triple = this.dice[0] === this.dice[1] && this.dice[1] === this.dice[2];
      let payout = 0;
      const wins = [];
      Object.keys(SICBO_TYPES).forEach((type) => {
        const amount = this.bets[type] || 0;
        if (!amount) return;
        const meta = SICBO_TYPES[type];
        const odds = meta.face ? this.dice.filter(die => die === meta.face).length : meta.odds;
        let win = false;
        if (type === 'small') win = !this.triple && this.total <= 10;
        else if (type === 'big') win = !this.triple && this.total >= 11;
        else if (type === 'odd') win = !this.triple && this.total % 2 === 1;
        else if (type === 'even') win = !this.triple && this.total % 2 === 0;
        else if (meta.face) win = odds > 0;
        else if (type === 'triple') win = this.triple;
        else if (type.indexOf('triple') === 0) {
          win = this.triple && this.dice[0] === Number(type.slice(6));
        }
        if (win) {
          payout += amount * (odds + 1);
          wins.push(`${meta.label} +${amount * odds}`);
        }
      });
      this.payout = payout;
      settleRound(this, payout, '骰宝赔付');
      this.result = payout > this.stake ? 'win' : payout < this.stake ? 'lose' : 'tie';
      this.phase = 'over';
      const kind = this.triple ? '豹子' : this.total >= 11 ? '大' : '小';
      this.message = `开出 ${this.dice.join(' ')} · ${this.total} 点 · ${kind}${
        wins.length ? '；' + wins.join('、') : '；没有命中'
      }`;
      return { ok: true, state: this.state() };
    }

    state() {
      return {
        phase: this.phase,
        bets: Object.assign({}, this.bets),
        stake: this.stake,
        dice: this.dice.slice(),
        total: this.total,
        triple: this.triple,
        payout: this.payout,
        result: this.result,
        message: this.message,
        bet: this.bet,
        net: this.payout - this.stake
      };
    }
  }

  // 挑战和杯赛只持有独立筹码。报名费和首通奖与进度在同一个存档里一起写入。
  const EVENT_GAMES = { blackjack: BlackjackGame, sicbo: SicBoGame, threecard: ThreeCardGame };
  const CUP_STAGES = Object.keys(EVENT_GAMES);
  const CUP_FEE = 1000;
  const TABLE_GAMES = { ...EVENT_GAMES, doudizhu: DouDizhuGame, mahjong: MahjongGame };
  const TABLE_PHASES = {
    blackjack: ['insurance', 'player'], threecard: ['betting'], sicbo: ['betting'],
    doudizhu: ['bidding', 'playing'], mahjong: ['claim', 'discard']
  };
  const CUP_PRIZE = 2000;
  const MONTHLY_GOAL = 5;

  class EventBank {
    constructor(balance) {
      this.balance = balance;
      this.round = null;
    }

    canBet(amount) {
      return Number.isSafeInteger(amount) && amount > 0 && this.balance >= amount;
    }

    bet(amount) {
      if (!this.canBet(amount)) return false;
      this.balance -= amount;
      return true;
    }

    credit(amount) {
      this.balance += amount;
    }
  }

  // 深海寻宝用配对次数限制一局。奖励只在最后一对翻开时随进度一起入账。
  const TREASURE_LEVELS = Object.freeze([
    { name: '浅湾', pairs: 6, turns: 12, prize: 1000 },
    { name: '珊瑚礁', pairs: 8, turns: 14, prize: 2000 },
    { name: '深海', pairs: 10, turns: 16, prize: 4000 },
    { name: '海沟', pairs: 10, turns: 13, prize: 6000 }
  ].map(Object.freeze));

  function validTreasure(state) {
    if (!state || !Number.isInteger(state.level)) return false;
    const level = TREASURE_LEVELS[state.level];
    const { deck, found, turns, first } = state;
    if (!level || !Array.isArray(deck) || deck.length !== level.pairs * 2 ||
        !Array.isArray(found) || found.length > level.pairs ||
        !Number.isInteger(turns) || turns < found.length || turns > level.turns) return false;
    const counts = new Map();
    for (const item of deck) {
      if (!Number.isInteger(item) || item < 0 || item >= 10) return false;
      counts.set(item, (counts.get(item) || 0) + 1);
    }
    if (counts.size !== level.pairs || [...counts.values()].some(n => n !== 2) ||
        new Set(found).size !== found.length || !found.every(item => counts.has(item))) return false;
    if (first === null) return true;
    return turns < level.turns && Number.isInteger(first) && first >= 0 && first < deck.length &&
      !found.includes(deck[first]);
  }

  class TreasureGame {
    constructor(wallet, random = Math.random) {
      this.wallet = wallet;
      this.random = random;
    }

    get state() { return this.wallet.events.treasure; }
    get level() { return TREASURE_LEVELS[this.state.level]; }
    get won() { return this.state.found.length === this.level.pairs; }
    get over() { return this.won || this.state.turns >= this.level.turns; }

    start(index = 0) {
      if (!Number.isInteger(index) || !TREASURE_LEVELS[index]) {
        return { ok: false, message: '请选择寻宝难度' };
      }
      const pool = shuffle(Array.from({ length: 10 }, (_, i) => i), this.random);
      const items = pool.slice(0, TREASURE_LEVELS[index].pairs);
      return this.#commit({
        level: index, deck: shuffle(items.concat(items), this.random),
        first: null, turns: 0, found: []
      });
    }

    flip(index) {
      const s = this.state;
      if (!s || this.over || !Number.isInteger(index) || index < 0 || index >= s.deck.length ||
          s.first === index || s.found.includes(s.deck[index])) {
        return { ok: false, message: '请选择另一张未翻开的牌' };
      }
      if (s.first === null) return this.#commit({ ...s, first: index });

      const match = s.deck[s.first] === s.deck[index];
      const found = match ? [...s.found, s.deck[index]] : s.found;
      const result = this.#commit({ ...s, first: null, turns: s.turns + 1, found });
      if (result.ok) result.match = match;
      return result;
    }

    #commit(next) {
      const wallet = this.wallet;
      if (wallet.round || wallet.eventActive || wallet.writingTurn) {
        return { ok: false, message: '请先结束当前牌局或退出赛事' };
      }
      const previous = this.state;
      const level = TREASURE_LEVELS[next.level];
      const amount = next.found.length === level.pairs ? level.prize : 0;
      if (amount) {
        if (!Number.isSafeInteger(wallet.balance + amount)) {
          return { ok: false, message: '余额达到上限，请先使用部分筹码' };
        }
        wallet.balance += amount;
        wallet.record('treasure', `深海寻宝 · ${level.name}通关`, amount, 0);
      }
      // 同一份存档保存牌面、次数、余额和流水，避免刷新重发或写入失败丢失奖励。
      wallet.events.treasure = next;
      if (!wallet.commitMoney()) {
        wallet.events.treasure = previous;
        return wallet.failedWrite();
      }
      return { ok: true, amount };
    }
  }

  class TableEvents {
    constructor(wallet, dateKey = todayKey) {
      this.wallet = wallet;
      this.dateKey = dateKey;
      this.data = wallet.events;
      this.session = null;
    }

    status() {
      const day = this.dateKey();
      const month = day.slice(0, 7);
      return {
        day, month,
        dailyGame: CUP_STAGES[(Number(day.slice(-2)) - 1) % CUP_STAGES.length],
        completed: this.data.days.includes(day),
        monthCount: this.data.days.filter(d => d.slice(0, 7) === month).length,
        monthGoal: MONTHLY_GOAL,
        totalDays: this.data.days.length,
        cupWins: this.data.cupWins,
        badges: this.data.badges,
        cup: this.data.cup
      };
    }

    open(mode) {
      if (this.session || this.wallet.round || !['daily', 'cup'].includes(mode)) {
        return { ok: false, message: '请先结束当前牌局' };
      }
      const isCup = mode === 'cup';
      if (isCup && !this.data.cup) {
        if (!this.wallet.canBet(CUP_FEE)) return { ok: false, message: '报名需要 1,000 筹码' };
        const ledger = this.wallet.ledger.slice();
        this.data.cup = { stage: 0, balance: 10000, round: null };
        this.wallet.balance -= CUP_FEE;
        this.wallet.record('entry', '闲趣杯报名', -CUP_FEE, 0);
        if (!this.wallet.save()) {
          this.wallet.balance += CUP_FEE;
          this.wallet.ledger = ledger;
          this.data.cup = null;
          return { ok: false, message: '本机无法保存杯赛进度，未扣报名费' };
        }
        this.wallet.notify();
      }
      const { day, dailyGame } = this.status();
      const cup = isCup ? this.data.cup : null;
      const bank = new EventBank(cup ? cup.balance : 10000);
      const key = cup ? CUP_STAGES[cup.stage] : dailyGame;
      this.wallet.eventActive = true;
      this.session = { mode, bank, key, day, stage: cup?.stage, result: null };
      let game = null;
      if (cup?.round) {
        game = applyRound(new EVENT_GAMES[key](bank), copyState(cup.round));
        bank.round = game;
      }
      return { ok: true, game, key };
    }

    close() {
      this.session = null;
      this.wallet.eventActive = false;
    }

    // 比赛进度、门票和通关奖共用钱包存档。失败时恢复比赛筹码、原牌序和奖励资格。
    play(game, action, ...args) {
      const session = this.session;
      if (!session || session.result || game.wallet !== session.bank ||
          !(game instanceof EVENT_GAMES[session.key]) ||
          (action === 'start' ? session.bank.round : session.bank.round !== game)) {
        return { ok: false, message: '当前挑战已结束' };
      }
      const before = roundState(game);
      const { balance, round } = session.bank;
      const data = copyState(this.data);
      const result = game[action](...args);
      if (result?.ok === false) return result;
      this.checkpoint(game);
      if (!session.saveFailed) return result || { ok: true };
      Object.assign(session.bank, { balance, round });
      applyRound(game, before);
      Object.assign(this.data, data);
      Object.assign(this.wallet, copyState(this.wallet.savedMoney));
      session.result = null;
      return this.wallet.failedWrite();
    }

    checkpoint(game) {
      const session = this.session;
      if (!session || session.result || game.wallet !== session.bank || !(game instanceof EVENT_GAMES[session.key])) return;
      const cup = session.mode === 'cup' ? this.data.cup : null;
      if (cup) {
        cup.balance = session.bank.balance;
        cup.round = game.phase === 'over' ? null : roundState(game);
      }
      if (game.phase !== 'over') {
        if (cup) session.saveFailed = !this.wallet.save();
        return;
      }

      const won = game.net > 0;
      const day = this.dateKey();
      const badges = this.data.badges;
      let next = true;
      let message;
      if (!cup) {
        if (session.day !== day) {
          message = '日期已更新，请参加今天的挑战';
        } else if (won) {
          const first = !this.data.days.includes(day);
          if (first) {
            this.data.days.push(day);
            this.wallet.balance += 500;
            this.wallet.record('prize', '每日挑战 · 首胜', 500, 0);
          }
          badges.daily ||= day;
          const { month, monthCount } = this.status();
          if (monthCount >= MONTHLY_GOAL) badges[month] ||= day;
          message = first ? '今日首胜 · 获得 500 筹码' : '今天已领取首胜奖励';
          next = false;
        } else message = '本局未净胜，可免费再试';
      } else {
        if (won) cup.stage += 1;
        if (cup.stage === CUP_STAGES.length) {
          this.data.cup = null;
          this.data.cupWins += 1;
          badges.cup ||= day;
          next = false;
          this.wallet.balance += CUP_PRIZE;
          this.wallet.record('prize', '闲趣杯通关', CUP_PRIZE, 0);
          message = (this.data.cupWins === 1 ? '首次夺冠 · 获得冠军徽章和 ' : '再次夺冠 · 获得 ') + '2,000 筹码';
        } else if (cup.balance < TABLE_TIERS.normal.minBet) {
          this.data.cup = null;
          next = false;
          message = '杯赛筹码不足 50，本次比赛结束';
        } else message = won ? `闯关成功 · 进入第 ${cup.stage + 1} 关` : '本局未净胜 · 可继续挑战本关';
      }
      session.result = { won, next, message };
      session.saveFailed = !this.wallet.save();
      if (!session.saveFailed) this.wallet.notify();
    }
  }

  return {
    ChipWallet,
    WIN_PRIZES,
    TableEvents,
    TreasureGame,
    TREASURE_LEVELS,
    CUP_STAGES,
    CREDIT_LEVELS,
    TABLE_LIMITS,
    TABLE_TIERS,
    BlackjackGame,
    ThreeCardGame,
    SicBoGame,
    SICBO_TYPES,
    DouDizhuGame,
    MahjongGame,
    makeDeck,
    shuffle,
    handValue,
    evaluateThree,
    compareThree,
    threePercentile,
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
