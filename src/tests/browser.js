'use strict';
// 可选集成测试。每项使用隔离的 Edge 配置和内存页面，不接触桌面版目录。
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const html = readFileSync(resolve(__dirname, '../../leisure-games.html'));
const url = 'https://xianqu.test/app.html';
const key = 'xianqu.chips.v2';
const action = (p, value) => p.locator(`[data-action="${value}"]`).first().click();
const nav = (p, value) => p.click(`[data-game="${value}"]`);
const account = p => p.evaluate(k => localStorage.getItem(k), key);
const dashboard = async p => {
  await p.click('#appearanceButton');
  await p.click('#backupOpen');
  await p.waitForSelector('#backupClose:enabled');
};
const save = async p => {
  await p.click('#backupSave');
  await p.locator('#backupHint').filter({ hasText: '已在本机备份' }).waitFor();
};
const restore = p => Promise.all([p.waitForEvent('load'), p.click('#backupRestore')]);

// 在测试域写入旧存档，先让另一个窗口持锁，再模拟升级和二次启动。
async function preserveUpgrade(p) {
  const marker = 'xianqu.gameReset.v131';
  const gameKeys = [
    key, key + '.before-migration', 'xianqu.chips.v1', 'xianqu.progress.v1',
    'xianqu.recent.v1', 'leisure.guess.best.v1', 'leisure.gomoku.wins.v1',
    'leisure.gomoku.difficulty.v1', 'leisure.tiles.best.v1', 'leisure.mines.best.v1',
    'leisure.mines.level.v1', 'leisure.puzzle.best.v1', 'leisure.puzzle.size.v1',
    'leisure.pool.mode.v1', 'leisure.pool.difficulty.v1'
  ];
  const seed = url + '?seed';
  await p.route(seed, route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  await p.goto(seed);
  const personal = {
    'xianqu.appearance.v1': JSON.stringify({ scheme: 'dark', reduce: true }),
    'leisure.reader.settings.v1': JSON.stringify({ fontSize: 23, lineHeight: 1.9, width: 680 }),
    'leisure.guess.sound.v1': 'off', 'unrelated.site': 'keep'
  };
  await p.evaluate(async ({ gameKeys, personal, key }) => {
    const wallet = JSON.stringify({ balance: 85400, debt: 13000, creditModelVersion: 2,
      repaidPrincipalTotal: 75000, autoRepay: true, events: { cupWins: 8, badges: { cup: '2026-12-01' } } });
    for (const k of gameKeys) localStorage.setItem(k, '7');
    for (const [k,v] of Object.entries(personal)) localStorage.setItem(k, v);
    localStorage.setItem(key, wallet);
    localStorage.setItem('xianqu.chips.v1', JSON.stringify({ balance: 80000 }));
    localStorage.setItem('xianqu.progress.v1', JSON.stringify({ points: 500, games: { pool: 15 } }));
    localStorage.setItem('xianqu.data.version', '1.30.0');
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('xianqu.backup.v1', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('manual');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('manual', 'readwrite');
      tx.objectStore('manual').put({ time: Date.now(), balance: 85400, debt: 13000, title: '旧称号',
        values: { ...localStorage, 'leisure.guess.sound.v1': 'off' }, ids: null }, 'preview');
      tx.oncomplete = resolve;
      tx.onabort = reject;
    });
    db.close();
    await new Promise(resolve => {
      navigator.locks.request('xianqu.active.v1', () => {
        resolve();
        return new Promise(done => { window.releaseTestLock = done; });
      });
    });
  }, { gameKeys, personal, key });
  const previous = await p.evaluate(() => ({ ...localStorage }));
  const next = await p.context().newPage();
  await next.goto(url);
  await next.waitForSelector('#otherWindow[open]');
  assert.equal(JSON.parse(await account(next)).balance, 85400);
  assert.equal(await next.evaluate(m => localStorage.getItem(m), marker), null);
  await next.close();
  await p.evaluate(() => releaseTestLock());
  await p.goto(url);
  await p.waitForSelector('.library-item');
  const values = await p.evaluate(() => ({ ...localStorage }));
  assert.equal(values[marker], 'done');
  for (const k of gameKeys) assert.equal(values[k], previous[k], k);
  for (const [k, v] of Object.entries(personal)) assert.equal(values[k], v);
  assert.equal(await p.textContent('#rankTitle'), '小试牛刀');
  assert.equal(await p.textContent('#chipBalance'), '85,400');
  await nav(p, 'casino');
  assert.equal(await p.textContent('[data-chip-debt]'), '13,000');
  assert.equal(await p.textContent('.wallet-credit strong'), '黑金信用');
  await p.evaluate(() => localStorage.removeItem('leisure.guess.sound.v1'));
  await dashboard(p);
  assert.match(await p.textContent('#backupSaved'), /余额 85,400/);
  await restore(p);
  await p.waitForSelector('.casino-lobby');
  assert.equal(await account(p),previous[key]);
  assert.equal(await p.evaluate(() => localStorage.getItem('leisure.guess.sound.v1')), 'off');
  await action(p, 'daily');
  const current = await account(p);
  assert.equal(JSON.parse(current).balance,87400);
  assert.equal(JSON.parse(current).debt,13000);
  assert.equal(JSON.parse(current).events.cupWins,8);
  await p.evaluate(() => {
    localStorage.setItem('xianqu.data.version', '1.30.0');
    localStorage.setItem('leisure.guess.best.v1', '5');
  });
  await p.reload();
  await p.waitForSelector('.casino-lobby');
  assert.equal(await account(p), current);
  assert.equal(await p.evaluate(() => localStorage.getItem('leisure.guess.best.v1')), '5');
}

async function interruptedUpgrade(p) {
  await p.addInitScript(() => {
    if (sessionStorage.getItem('injected')) return;
    sessionStorage.setItem('injected', '1');
    localStorage.setItem('xianqu.gameReset.v131','pending');
    localStorage.setItem('xianqu.chips.v2', JSON.stringify({ balance: 47000, debt: 6500, creditModelVersion: 2 }));
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === 'xianqu.gameReset.v131') throw new DOMException('模拟存储不可写', 'QuotaExceededError');
      return set.call(this, name, value);
    };
  });
  await p.goto(url);
  await p.waitForSelector('.library-item');
  assert.equal(JSON.parse(await account(p)).balance,47000);
  assert.equal(JSON.parse(await account(p)).debt,6500);
  await p.reload();
  await p.waitForSelector('.library-item');
  assert.equal(await p.textContent('#chipBalance'),'47,000');
  assert.equal(JSON.parse(await account(p)).debt,6500);
}

async function wallet(p) {
  await p.goto(url + '#casino');
  await action(p, 'daily');
  const other = await p.context().newPage();
  await other.goto(url);
  await other.waitForSelector('#otherWindow[open]', { timeout: 5000 });
  await other.close();
  await dashboard(p);
  await save(p);
  await p.click('#backupClose');
  await action(p, 'loan');
  await p.click('[data-loan-preset="5000"]');
  await p.click('[data-chip-action="borrow"]');
  const loan = await account(p);
  assert.equal(JSON.parse(loan).debt, 6500);
  await p.click('[data-chip-tab="repay"]');
  await p.evaluate(k => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (k === name) throw new DOMException('模拟空间不足', 'QuotaExceededError');
      return original.call(this, name, value);
    };
  }, key);
  await p.click('[data-chip-action="repay-full"]');
  assert.match(await p.textContent('#toastText'), /未保存/);
  assert.equal(await account(p), loan);
  await p.reload();
  await dashboard(p);
  assert.ok(await p.isDisabled('#backupRestore'));
  await p.click('#backupClose');
  assert.equal(await account(p), loan);
  await action(p, 'repay');
  await p.click('[data-chip-action="repay-full"]');
  assert.equal(JSON.parse(await account(p)).repaidPrincipalTotal, 5000);
}

async function tables(p) {
  await p.goto(url + '#casino');
  await p.click('[data-casino="blackjack"]');
  await p.evaluate(() => {
    const deck = CasinoCore.makeDeck();
    const sequence = [11, 12, 9, 8, 13, 10, 11, 12, 13, 11].map(value => {
      const index = deck.findIndex(c => c.value === value);
      const sample = (index + 0.5) / deck.length;
      deck[index] = deck[deck.length - 1];
      deck.pop();
      return sample;
    });
    const random = Math.random;
    Math.random = () => sequence.shift() ?? random();
  });
  await action(p, 'blackjack-start');
  for (let i = 0; i < 3; i++) await action(p, 'bj-split');
  const live = await account(p);
  await dashboard(p);
  await save(p);
  await p.click('#backupClose');
  await nav(p, 'home');
  await p.reload();
  await p.locator('#homeCup').filter({ hasText: '继续牌局' }).click();
  assert.equal(await p.locator('.bj-hand').count(), 4);
  assert.equal(await account(p), live);
  await action(p, 'back');
  await p.click('#confirmLeave [value="stay"]');
  await p.evaluate(k => {
    if (location.hostname !== 'xianqu.test') throw Error('测试来源异常');
    localStorage.removeItem(k);
  }, key);
  await p.reload();
  await dashboard(p);
  await restore(p);
  await p.waitForSelector('.bj-hand');
  assert.equal(await account(p), live);
  for (let i = 0; i < 4; i++) await action(p, 'bj-stand');
  await action(p, 'bj-review');
  await p.waitForSelector('#roundReview[open]');
  const result = await account(p);
  assert.equal(JSON.parse(result).balance, 12000);
  await p.reload();
  await p.waitForSelector('.casino-lobby');
  assert.equal(await account(p), result);
  await p.setViewportSize({ width: 760, height: 540 });
  await p.click('[data-casino="sicbo"]');
  await action(p, 'sicbo-start');
  await p.click('[data-bet="odd"]');
  const roll = await p.locator('[data-action="sicbo-roll"]').boundingBox();
  assert.ok(roll.y + roll.height <= 540);
  await action(p, 'sicbo-roll');
  const settled = await account(p);
  assert.equal(JSON.parse(settled).table, null);
  await p.reload();
  await p.waitForSelector('.casino-lobby');
  assert.equal(await account(p), settled);
}

async function shelf(p) {
  await p.goto(url + '#reader');
  await p.setInputFiles('#readerFileInput', {
    name: '试读.txt', mimeType: 'text/plain',
    buffer: Buffer.from('第一章 清晨\n一行白鹭。\n第二章 晚风\n远处的灯火。')
  });
  await p.waitForSelector('.reader-book', { state: 'attached' });
  if (!await p.isVisible('#readerOverlay')) await p.click('.reader-book-cover');
  await p.click('#readerNext');
  await p.waitForTimeout(130);
  await p.reload();
  await p.click('.reader-book-cover');
  await p.waitForSelector('#readerOverlay');
  assert.match(await p.innerText('#readerChapterTitle'), /晚风/);
  await p.click('#readerBack');
  await dashboard(p);
  await p.click('#backupBooks');
  await save(p);
  await p.click('#backupClose');
  await p.click('.reader-book-delete');
  await p.waitForSelector('.reader-book', { state: 'detached' });
  await dashboard(p);
  await restore(p);
  await p.click('.reader-book-cover');
  await p.waitForSelector('#readerOverlay');
  assert.match(await p.innerText('#readerChapterTitle'), /晚风/);
  assert.match(await p.textContent('#readerOverlay'), /远处的灯火/);
}

async function treasure(p) {
  await p.setViewportSize({ width: 760, height: 540 });
  await p.goto(url);
  // 这是新游戏里的零余额，等首次启动完成再写入测试账目。
  await p.waitForSelector('.library-item');
  await p.evaluate(k => {
    const day = new Date().toLocaleDateString('sv-SE');
    localStorage.setItem(k, JSON.stringify({
      balance: 0, debt: 1300, creditModelVersion: 2, lastRescue: day, lastDaily: day, autoRepay: true
    }));
  }, key);
  await p.reload();
  await p.waitForSelector('.library-item');
  assert.equal(JSON.parse(await account(p)).balance, 0);
  await p.click('#homeTreasure');
  const card = i => p.locator('.dive-card').nth(i);
  const pairs = async () => {
    const { deck } = JSON.parse(await account(p)).events.treasure;
    return [...new Set(deck)].map(id => [deck.indexOf(id), deck.lastIndexOf(id)]);
  };
  const positions = await pairs();
  assert.equal(positions.length, 6);
  const [[a, b], [c]] = positions;
  await card(a).click();
  await card(c).click();
  await card(b).evaluate(el => el.click());
  await p.waitForFunction(() => !document.querySelector('.dive-card.is-open'));
  assert.equal(await p.textContent('#diveTurns'), '11');
  await card(a).click();
  await p.reload();
  assert.ok(await p.isDisabled('[data-action="daily"]'));
  assert.ok(await p.isHidden('[data-action="rescue"]'));
  await p.click('[data-casino="blackjack"]');
  assert.ok(await p.isDisabled('[data-action="blackjack-start"]'));
  await action(p, 'treasure');
  assert.equal(await p.locator('.dive-card.is-open').count(), 1);
  assert.deepEqual(await pairs(), positions);
  await card(b).click();
  for (const [x, y] of positions.slice(1)) {
    await card(x).click();
    await card(y).click();
  }
  const saved = await account(p);
  assert.equal(JSON.parse(saved).balance, 1000);
  assert.equal(JSON.parse(saved).debt, 1300);
  assert.equal(JSON.parse(saved).ledger[0].type, 'treasure');
  assert.equal(await p.textContent('#chipBalance'), '1,000');
  assert.match(await p.textContent('#diveReward'), /已到账/);
  await card(b).evaluate(el => el.click());
  await p.reload();
  await action(p, 'treasure');
  assert.equal(await account(p), saved);
  await action(p, 'dive-lobby');
  await action(p, 'ledger');
  assert.match(await p.innerText('.chip-ledger'), /深海寻宝/);
  await p.click('[data-chip-close]');
  await action(p, 'events');
  assert.ok(await p.isEnabled('[data-action="event-cup"]'));
  await action(p, 'treasure');
  await p.emulateMedia({ colorScheme: 'dark' });
  for (const level of [1, 2]) {
    await p.click('[data-action="dive-level"][data-index="' + level + '"]');
    assert.equal(await p.locator('.dive-card').count(), level === 1 ? 16 : 20);
    assert.ok(await p.evaluate(() => {
      const board = document.querySelector('.dive');
      return board.scrollWidth <= board.clientWidth && board.getBoundingClientRect().bottom <= innerHeight;
    }));
  }
  await action(p, 'back');
  await action(p, 'back');
  await p.click('[data-casino="blackjack"]');
  assert.ok(await p.isEnabled('[data-action="blackjack-start"]'));
  await action(p, 'blackjack-start');
  await p.waitForSelector('.bj-felt');
}

async function pause(p) {
  // WebView2 收起到托盘时 document.hidden 可能仍为 false，分别模拟两个信号。
  await p.addInitScript(() => {
    const events = new EventTarget();
    Object.defineProperty(window.chrome, 'webview', { value: {
      addEventListener: (name, fn) => events.addEventListener(name, fn),
      postMessage() {}
    } });
    window.tray = hidden => events.dispatchEvent(new MessageEvent('message', {
      data: hidden ? 'window-hidden' : 'window-shown'
    }));
    let hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => hidden });
    window.visibility = value => {
      hidden = value;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  await p.goto(url + '#gomoku');
  const moves = () => p.textContent('#moveStat');
  await p.click('#gomokuView [data-level="master"]');
  await p.click('#gomokuBoard');
  await p.evaluate(() => { tray(true); visibility(true); tray(true); });
  await p.waitForTimeout(1800);
  assert.equal(await moves(), '1');
  await p.evaluate(() => tray(false));
  await p.waitForTimeout(240);
  assert.equal(await moves(), '1');
  await p.evaluate(() => { visibility(false); tray(false); });
  await p.waitForFunction(() => document.querySelector('#moveStat').textContent === '2');
  await p.waitForTimeout(300);
  assert.equal(await moves(), '2');

  await p.click('#gomokuView [data-level="normal"]');
  await p.click('#gomokuBoard');
  await p.evaluate(() => tray(true));
  await p.waitForTimeout(400);
  assert.equal(await moves(), '1');
  await p.evaluate(() => { tray(false); document.querySelector('#restartGomoku').click(); });
  await p.waitForTimeout(400);
  assert.equal(await moves(), '0');

  await p.click('#gomokuBoard');
  await p.evaluate(() => document.querySelector('[data-game="home"]').click());
  await p.waitForTimeout(400);
  assert.equal(await moves(), '1');
  await nav(p, 'gomoku');
  await p.waitForFunction(() => document.querySelector('#moveStat').textContent === '2');

  for (const game of ['mines', 'puzzle']) {
    await nav(p, game);
    if (game === 'mines') await p.locator('#minesBoard button').first().click();
    else await p.evaluate(() => {
      const grid = document.querySelector('#puzzleBoard');
      const i = [...grid.children].indexOf(grid.querySelector('.puzzle-blank'));
      const size = Number(grid.style.getPropertyValue('--size'));
      grid.children[i % size ? i - 1 : i + 1].click();
    });
    const timer = '#' + game + 'Timer';
    await p.waitForFunction(id => document.querySelector(id).textContent === '00:01', timer);
    await p.evaluate(key => key === 'mines' ? tray(true) : visibility(true), game);
    const stopped = await p.textContent(timer);
    await p.waitForTimeout(1300);
    assert.equal(await p.textContent(timer), stopped);
    await p.evaluate(() => { tray(false); visibility(false); });
    await p.waitForFunction(id => document.querySelector(id).textContent === '00:02', timer);
  }
}

async function sports(p) {
  await p.goto(url + '#gomoku');
  await p.click('#gomokuView [data-level="master"]');
  await p.click('#gomokuBoard');
  await p.waitForFunction(() => document.querySelector('#moveStat').textContent === '2', null, { timeout: 4200 });
  await p.click('#gomokuView [data-level="hard"]');
  await p.click('#gomokuBoard');
  await p.waitForFunction(() => document.querySelector('#moveStat').textContent === '2');
  await nav(p, 'pool');
  await p.click('[data-mode="practice"]');
  const previous = await account(p);
  await p.click('#poolShoot');
  const retry = p.locator('#poolShoot').filter({ hasText: '再试' });
  await retry.waitFor();
  const result = await p.textContent('#practiceStats');
  assert.match(result, /1 \/ 1/);
  const credited = await account(p);
  assert.equal(JSON.parse(credited).balance, (JSON.parse(previous)?.balance ?? 10000) + 100);
  assert.equal(JSON.parse(credited).ledger[0].type, 'win');
  await p.click('#poolReplay');
  await retry.waitFor();
  assert.equal(await p.textContent('#practiceStats'), result);
  assert.equal(await account(p), credited);
}

async function poolWorker(p) {
  await p.goto(url+'#pool');
  await p.waitForSelector('#poolDifficulty');
  // 从一局电脑先打的九球残局开始，只观察真实 Worker 返回与主线程击球。
  await p.evaluate(()=>{
    const proto=LeisureCore.PoolGame.prototype;
    const {reset,shoot,getAiShot}=proto;
    window.trial={shots:0,fallback:0,plans:0};
    const Original=window.Worker;
    window.Worker=class extends Original {
      constructor(...args) {
        super(...args);
        this.addEventListener('message',({data})=>{
          if (Number.isFinite(data?.angle)) trial.plans++;
        });
      }
    };
    proto.reset=function() {
      reset.call(this);
      this.turn='ai';
      this.breakShot=false;
      for (const b of this.balls) if (b.id!==0 && b.id!==9) b.active=false;
      Object.assign(this.cueBall,{x:500,y:315});
      Object.assign(this.getBall(9),{x:500,y:190});
      return this;
    };
    proto.getAiShot=function(...args) { trial.fallback++; return getAiShot.apply(this,args); };
    proto.shoot=function(...args) { trial.shots++; return shoot.apply(this,args); };
    let hidden=false;
    Object.defineProperty(document,'hidden',{get:()=>hidden});
    window.hideGame=value=>{ hidden=value; document.dispatchEvent(new Event('visibilitychange')); };
    document.querySelector('#poolView [data-mode="nine"]').click();
    document.querySelector('#poolDifficulty [data-level="master"]').click();
  });
  await p.waitForFunction(()=>trial.plans>0);
  await p.evaluate(()=>hideGame(true));
  await p.waitForTimeout(1300);
  assert.equal(await p.evaluate(()=>trial.shots),0);
  await p.evaluate(()=>hideGame(false));
  await p.waitForFunction(()=>trial.plans>1);
  await nav(p,'home');
  await p.waitForTimeout(1300);
  assert.equal(await p.evaluate(()=>trial.shots),0);
  await nav(p,'pool');
  await p.waitForFunction(()=>trial.shots===1);
  assert.equal(await p.evaluate(()=>trial.fallback),0);
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('xianqu.matches.v1')||'{}')['pool/nine/master']?.loss===1);
  await nav(p,'home');
  await nav(p,'pool');
  const entry=await p.evaluate(()=>JSON.parse(localStorage.getItem('xianqu.matches.v1'))['pool/nine/master']);
  assert.deepEqual(entry,{win:0,loss:1,draw:0});
}

async function bank(p) {
  await p.goto(url+'#casino');
  await action(p,'loan');
  await p.click('[data-loan-preset="5000"]');
  await p.click('[data-chip-action="borrow"]');
  await p.click('[data-chip-close]');
  await action(p,'bank');
  const balance = async () => JSON.parse(await account(p));
  await p.fill('#bankAmount', '1.5');
  await p.click('[data-chip-action="deposit"]');
  assert.match(await p.innerText('#bankFeedback'), /正整数/);
  await p.click('[data-bank-amount="14500"]');
  await p.click('[data-chip-action="deposit"]');
  let w = await balance();
  assert.deepEqual([w.balance, w.savings, w.debt, w.ledger[0].net],[0,14500,6500,8000]);
  await p.click('[data-chip-close]');
  assert.ok(!await p.isVisible('[data-action="rescue"]'));
  await dashboard(p);
  await save(p);
  assert.match(await p.textContent('#backupSaved'),/存款 14,500/);
  await p.click('#backupClose');
  await p.reload();
  await p.click('#chipPill');
  await p.fill('#bankAmount','4000');
  await p.click('[data-chip-action="withdraw"]');
  w = await balance();
  assert.deepEqual([w.balance,w.savings,w.debt,w.ledger[0].net],[4000,10500,6500,8000]);
  await p.click('[data-chip-close]');
  await p.click('[data-casino="sicbo"]');
  await action(p,'sicbo-start');
  await p.click('#chipPill');
  assert.equal(await p.locator('#bankAmount').count(),0);
  await p.click('[data-chip-close]');
  await p.click('[data-bet="odd"]');
  const pending = await balance();
  await p.reload();
  await p.waitForSelector('[data-action="sicbo-roll"]');
  assert.deepEqual(await balance(),pending);
}

async function ruleSheets(p) {
  await p.goto(url);
  await p.setViewportSize({width:760,height:540});
  async function check(title,detail) {
    await p.click('#helpButton');
    assert.equal(await p.textContent('#helpTitle'),title+' · 游戏规则');
    assert.ok((await p.innerText('#helpBody')).includes(detail),title);
    assert.ok(await p.locator('.help-modal').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    await p.keyboard.press('Escape');
  }
  for (const [key,title] of Object.entries({guess:'猜数字',gomoku:'五子棋',tiles:'2048',puzzle:'数字华容道',
      mines:'扫雷',pool:'台球',xiangqi:'中国象棋',junqi:'军棋'})) {
    await nav(p,key);
    await check(title,key === 'junqi' ? '工兵' : '胜局奖励');
  }
  await nav(p,'casino');
  for (const [game,title] of Object.entries({blackjack:'21 点',threecard:'炸金花',sicbo:'骰宝',mahjong:'麻将',doudizhu:'斗地主'})) {
    await p.click('[data-casino="'+game+'"]');
    await check(title,title);
    await action(p,'back');
  }
  await action(p,'treasure');
  await check('深海寻宝','海沟');
  await p.click('[data-action="dive-level"][data-index="3"]');
  assert.equal(await p.textContent('#diveTurns'),'13');
  await action(p,'back');
  await action(p,'events');
  await check('挑战与闲趣杯','首胜');
}

async function strategy(p) {
  await p.goto(url);
  for (const game of ['xiangqi','junqi']) {
    await nav(p,game);
    const view = p.locator('#'+game+'View');
    assert.deepEqual(await view.locator('[data-level]').allTextContents(),['轻松','标准','挑战','大师']);
    await view.locator('[data-level="master"]').click();
    const pieces = () => view.locator('[data-cell]').evaluateAll(els => els.map(b => Number(b.dataset.piece)));
    const initial = await pieces();
    const from = game === 'xiangqi' ? 64 : 30;
    const cell = i => view.locator('[data-cell="'+i+'"]');
    const dest = game === 'xiangqi' ? 67 : 25;
    await cell(from).click();
    assert.ok(await cell(dest).isEnabled());
    await cell(dest).evaluate(b => { b.click(); document.querySelector('[data-game=home]').click(); });
    await p.waitForTimeout(400);
    const paused = await pieces();
    assert.equal(paused[from],0);
    assert.equal(await view.locator('[data-undo]').isEnabled(),false);
    await nav(p,game);
    await view.locator('[data-undo]:enabled').waitFor();
    assert.notDeepEqual(await pieces(),paused);
    await view.locator('[data-undo]').click();
    assert.deepEqual(await pieces(),initial);
    await cell(from).click();
    await cell(dest).evaluate(el => el.click());
    await view.locator('[data-level="easy"]').click();
    const fresh = await pieces();
    await p.waitForTimeout(400);
    assert.deepEqual(await pieces(),fresh);
    assert.equal(fresh.filter(v=>v>0).length, game === 'xiangqi' ? 16 : 25);
  }
}

async function armyModes(p) {
  await p.goto(url);
  await nav(p,'junqi');
  const view=p.locator('#junqiView');
  const mode=id=>view.locator('[data-army-mode="'+id+'"]').click();
  const cell=i=>view.locator('[data-cell="'+i+'"]');
  const pieces=()=>view.locator('[data-cell]').evaluateAll(els=>els.map(el=>Number(el.dataset.piece)));
  const undo=view.locator('[data-undo]');
  const waitTurn=()=>view.locator('.match-state').filter({hasText:'轮到你'}).waitFor();
  assert.deepEqual(await view.locator('[data-army-mode]').allTextContents(),['双人明棋','双人暗棋','翻棋','四国军棋','四国明棋']);
  await view.locator('[data-level="easy"]').click();
  await mode('dark');
  const dark=await pieces();
  assert.equal(dark.filter(x=>x===-13).length,25);
  assert.equal(dark.filter(x=>x<0 && x!==-13).length,0);
  assert.ok((await cell(1).getAttribute('aria-label')).includes('暗子'));
  await view.locator('[data-setup]').click();
  await cell(30).click();
  const alt=dark.findIndex((x,i)=>i>30 && i<=34 && x!==dark[30]);
  await cell(alt).click();
  assert.equal((await pieces())[alt],dark[30]);
  await view.locator('[data-setup]').click();
  await cell(30).click(); await cell(25).click(); await waitTurn();
  assert.ok(await undo.isDisabled());
  await mode('flip');
  assert.equal((await pieces()).filter(x=>x===99).length,50);
  assert.equal(await view.locator('.face-down:not([data-seat="-1"])').count(),0);
  assert.ok(await view.locator('[data-setup]').isHidden());
  await cell(0).click(); await waitTurn();
  assert.equal((await pieces()).filter(x=>x===99).length,48);
  assert.ok(await undo.isDisabled());
  for (const id of ['four','fourOpen']) {
    await p.setViewportSize({width:id==='four' ? 760 : 1240,height:id==='four' ? 540 : 810});
    await mode(id);
    const before=await pieces();
    assert.equal(before.length,129);
    assert.equal(before.filter(Boolean).length,100);
    assert.equal(await view.locator('.face-down').count(),id==='four' ? 75 : 0);
    await cell(1).hover();
    assert.equal(await view.locator('.field-lens strong').innerText(),id==='four' ? '暗子' : await cell(1).innerText());
    assert.ok(await view.evaluate(el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight+1));
    await cell(30).click();
    assert.ok(await cell(126).isEnabled());
    await cell(126).click();
    await nav(p,'home');
    const paused=await pieces();
    await p.waitForTimeout(550);
    assert.deepEqual(await pieces(),paused);
    await nav(p,'junqi');
    await waitTurn();
    assert.match(await view.locator('.match-last small').innerText(),/第 4 步/);
    if (id==='fourOpen') {
      await undo.click();
      assert.deepEqual(await pieces(),before);
    }
  }
  await cell(30).click(); await cell(126).click();
  await mode('flip');
  await p.waitForTimeout(650);
  assert.equal((await pieces()).filter(x=>x===99).length,50);
  await p.reload();
  await view.locator('[data-army-mode="flip"][aria-pressed="true"]').waitFor();
  assert.equal(await account(p),null);
}

async function armyTeamPrize(p) {
  await p.goto(url);
  await p.waitForSelector('.library-item');
  await p.evaluate(()=>{
    const f=LeisureCore.strategy.field, start=f.start;
    f.start=(mode,...args)=>{
      if (mode!=='fourOpen') return start(mode,...args);
      return start(mode,Math.random,Object.assign(Array(129).fill(0),
        {58:1,1:21,61:-1,116:-21,66:6,75:-8,111:26,97:-25}));
    };
  });
  await nav(p,'junqi');
  const view=p.locator('#junqiView');
  await view.locator('[data-army-mode="fourOpen"]').click();
  await view.locator('[data-level="master"]').click();
  for (const i of [66,61]) await view.locator('[data-cell="'+i+'"]').click();
  await view.locator('.match-state').filter({hasText:'获胜'}).waitFor();
  assert.ok(await view.locator('[data-undo]').isDisabled());
  const prize=JSON.parse(await account(p));
  assert.equal(prize.balance,16000);
  assert.equal(prize.ledger.filter(e=>e.type==='win').length,1);
  await nav(p,'home'); await nav(p,'junqi');
  assert.deepEqual(JSON.parse(await account(p)),prize);
}

async function prizes(p) {
  await p.goto(url);
  await p.waitForSelector('.library-item');
  // 只替换测试域的开局，用真实落子、判胜、结算和存档路径。
  await p.evaluate(k => {
    const put = Storage.prototype.setItem;
    window.noSpace = true;
    Storage.prototype.setItem = function(name, value) {
      if (window.noSpace && name === k) throw new DOMException('quota','QuotaExceededError');
      put.call(this,name,value);
    };
    LeisureCore.strategy.initial = kind => kind === 'junqi' ?
      Object.assign(Array(60).fill(0),{1:-1,58:1,6:6,38:-8}) :
      Object.assign(Array(90).fill(0),{4:-1,85:1,12:5,14:5,49:7,18:5,22:-6});
  },key);
  for (const [game,a,b] of [['junqi',6,1],['xiangqi',18,22]]) {
    await nav(p,game);
    const view = p.locator('#'+game+'View');
    await view.locator('[data-level="master"]').click();
    for (const i of [a,b]) await view.locator('[data-cell="'+i+'"]').click();
    assert.match(await view.locator('.match-state').innerText(),/获胜/);
    assert.ok(await view.locator('[data-undo]').isDisabled());
    if (game === 'junqi') {
      assert.equal(await account(p),null);
      await p.evaluate(() => { window.noSpace = false; });
      await p.click('#retryPrize');
    }
    await nav(p,'home');
    await nav(p,game);
    assert.equal(JSON.parse(await account(p)).balance, game === 'junqi' ? 16000 : 22000);
    const entry=await p.evaluate(id=>JSON.parse(localStorage.getItem('xianqu.matches.v1'))[id],
      game==='junqi' ? 'junqi/open/master' : 'xiangqi/master');
    assert.deepEqual(entry,{win:1,draw:0,loss:0,last:[[a,b]]});
  }
  await nav(p,'guess');
  let lo = 1, hi = 1000;
  for (let step=0; step<10; step++) {
    await p.fill('#guessInput',String(Math.floor((lo+hi)/2)));
    await p.press('#guessInput','Enter');
    if (await p.isDisabled('#guessInput')) break;
    [lo,hi] = (await p.innerText('#rangeLabel')).match(/\d+/g).map(Number);
  }
  await p.waitForSelector('#winOverlay');
  const saved = JSON.parse(await account(p));
  assert.equal(saved.ledger.filter(e => e.type === 'win').length,3);
  assert.ok(saved.balance > 22000);
  await p.reload();
  await p.waitForSelector('#guessInput');
  assert.deepEqual(JSON.parse(await account(p)),saved);
}

async function run() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const scenario of [preserveUpgrade, interruptedUpgrade, wallet, tables, shelf, treasure, pause, sports, poolWorker, bank, ruleSheets, strategy, armyModes, armyTeamPrize, prizes]) {
      const context = await browser.newContext({ viewport: { width: 900, height: 600 }, reducedMotion: 'reduce' });
      await context.route('**/*', route => route.request().url().startsWith(url)
        ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('dialog', d => d.accept());
      try {
        await scenario(page);
        assert.deepEqual(errors, []);
        console.log('PASS', scenario.name);
      } catch (error) {
        console.error(scenario.name, errors);
        throw error;
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
