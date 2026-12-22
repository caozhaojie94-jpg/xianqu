/* 闲趣 · 界面与交互 */
// 读取游戏进度前取得写入权，防止多个窗口同时写档。
(function withActiveWindow(launch) {
  'use strict';
  function retry(title, detail) {
    const dialog = document.querySelector('#otherWindow');
    if (title) {
      dialog.querySelector('h3').textContent = title;
      dialog.querySelector('p').textContent = detail;
    }
    dialog.oncancel = event => event.preventDefault();
    dialog.querySelector('button').onclick = () => location.reload();
    dialog.showModal();
  }

  if (!navigator.locks?.request) return launch(retry);
  let entered = false;
  navigator.locks.request('xianqu.active.v1', { ifAvailable: true }, async lock => {
    if (!lock) return retry();
    entered = true;
    launch(retry);
    await new Promise(resolve => window.addEventListener('pagehide', resolve, { once: true }));
  }).catch(error => {
    if (!entered) retry('暂时无法打开存档', '请关闭其他闲趣窗口后重试。');
    else console.error(error);
  });
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
})(function launch(retry) {
  'use strict';

  const Core = window.LeisureCore;
  if (!Core) {
    console.error('游戏核心加载失败');
    return;
  }

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const STORAGE = {
    appearance: 'xianqu.appearance.v1',
    recent: 'xianqu.recent.v1',
    best: 'leisure.guess.best.v1',
    sound: 'leisure.guess.sound.v1',
    wins: 'leisure.gomoku.wins.v1',
    matches: 'xianqu.matches.v1',
    difficulty: 'leisure.gomoku.difficulty.v1',
    xiangqi: 'xianqu.xiangqi.level.v1',
    junqi: 'xianqu.junqi.level.v1',
    armyMode: 'xianqu.junqi.mode.v1',
    tilesBest: 'leisure.tiles.best.v1',
    minesBest: 'leisure.mines.best.v1',
    minesLevel: 'leisure.mines.level.v1',
    puzzleBest: 'leisure.puzzle.best.v1',
    puzzleSize: 'leisure.puzzle.size.v1',
    readerSettings: 'leisure.reader.settings.v1',
    poolMode: 'leisure.pool.mode.v1',
    poolDifficulty: 'leisure.pool.difficulty.v1'
  };

  /* ------------------------------------------------------------------ */
  /* 小工具                                                              */
  /* ------------------------------------------------------------------ */

  function readStorage(key, fallback) {
    try {
      const value = window.localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      /* 隐私模式或本地文件限制下静默降级 */
    }
  }

  function localDateKey() {
    const date = new Date();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  }

  function loadBest() {
    const raw = Number(readStorage(STORAGE.best, ''));
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }

  function loadWinRecord() {
    try {
      const parsed = JSON.parse(readStorage(STORAGE.wins, '{}'));
      if (parsed && parsed.date === localDateKey() && Number.isInteger(parsed.count)) {
        return { date: parsed.date, count: Math.max(0, parsed.count) };
      }
    } catch (error) {
      /* ignore malformed data */
    }
    return { date: localDateKey(), count: 0 };
  }

  function saveWinRecord(record) {
    writeStorage(STORAGE.wins, JSON.stringify(record));
  }

  function readJsonStorage(key, fallback) {
    try {
      const raw = readStorage(key, '');
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (error) {
      return fallback;
    }
  }

  // 仅在本机按玩法、难度累计已完成对局。每组只留最后一局的末段公开坐标。
  // 独立于筹码、称号和 AI 输入，切页、重试派奖和中途重开不重复计数。
  function recordMatch(mode, level, winner, moves = []) {
    const stats = readJsonStorage(STORAGE.matches, {});
    if (Array.isArray(stats)) return;
    const id = mode + '/' + level;
    const prior = stats[id];
    const total = name => Number.isSafeInteger(prior?.[name]) && prior[name] > 0 ? prior[name] : 0;
    const entry = { win: total('win'), draw: total('draw'), loss: total('loss') };
    entry[winner === 1 ? 'win' : winner === -1 ? 'loss' : 'draw']++;
    if (moves.length) entry.last = moves.slice(-12).map(m =>
      m.row === undefined ? [m.from, m.to] : [m.row, m.col]);
    stats[id] = entry;
    writeStorage(STORAGE.matches, JSON.stringify(stats));
  }

  const WALLET_KEY = 'xianqu.chips.v2';
  const PROGRESS_KEY = 'xianqu.progress.v1';
  // 兼容仍在同一台电脑上的 v1.31。仅标记已完成，永远不执行或续跑旧清零流程。
  const COMPAT_EPOCH = 'xianqu.gameReset.v131';
  try {
    if (localStorage.getItem(COMPAT_EPOCH) !== 'done') localStorage.setItem(COMPAT_EPOCH, 'done');
  } catch { /* 旧版本的标记写入失败不影响读取现有存档。 */ }
  try { localStorage.setItem('xianqu.data.version', '1.34.0'); } catch {}

  /* ------------------------------------------------------------------ */
  /* 玩家称号与挑战进度                                                  */
  /* ------------------------------------------------------------------ */

  const PROGRESS_TITLES = [
    { id: 'novice', name: '初入闲趣', points: 0, hard: 0, desc: '刚来到闲趣俱乐部' },
    { id: 'rookie', name: '小试牛刀', points: 50, hard: 0, desc: '完成几局挑战，开始找到手感' },
    { id: 'rising', name: '渐入佳境', points: 120, hard: 1, desc: '赢下第一个高难度挑战' },
    { id: 'adept', name: '游刃有余', points: 260, hard: 2, desc: '征服两个不同的高难度挑战' },
    { id: 'expert', name: '闲趣高手', points: 500, hard: 3, desc: '三个高难度挑战已经拦不住你' },
    { id: 'master', name: '一代宗师', points: 900, hard: 4, desc: '四种高难度玩法全部通关' },
    { id: 'legend', name: '闲趣传奇', points: 1500, hard: 5, desc: '五种高难度挑战全部拿下' }
  ];
  const HARD_CHALLENGES = {
    gomoku: '五子棋 · 大师难度',
    xiangqi: '中国象棋 · 大师难度',
    junqi: '军棋 · 大师难度',
    mines: '扫雷 · 挑战或大师',
    pool: '台球 · 挑战或大师',
    puzzle: '数字华容道 · 6×6',
    guess: '猜数字 · 9 次以内猜中'
  };
  const WIN_POINTS = {
    gomoku: { easy: 10, normal: 30, hard: 80, master: 140 },
    mines: { easy: 15, normal: 35, hard: 80, master: 140 },
    pool: { easy: 15, normal: 35, hard: 80, master: 140 }
  };

  function loadProgress() {
    const data = readJsonStorage(PROGRESS_KEY, {});
    return {
      points: Number.isFinite(Number(data.points)) ? Math.max(0, Math.floor(Number(data.points))) : 0,
      hardGames: data.hardGames && typeof data.hardGames === 'object' ? data.hardGames : {},
      games: data.games && typeof data.games === 'object' ? data.games : {}
    };
  }

  let progress = loadProgress();
  let rankModal = null;

  function saveProgress() {
    writeStorage(PROGRESS_KEY, JSON.stringify(progress));
  }

  function progressHardCount() {
    return Object.keys(HARD_CHALLENGES).filter((key) => (progress.hardGames[key] || 0) > 0).length;
  }

  function currentTitle() {
    const hardCount = progressHardCount();
    let index = 0;
    PROGRESS_TITLES.forEach((title, i) => {
      if (progress.points >= title.points && hardCount >= title.hard) index = i;
    });
    return { ...PROGRESS_TITLES[index], index, hardCount };
  }

  function nextTitle() {
    const current = currentTitle();
    return PROGRESS_TITLES[current.index + 1] || null;
  }

  function updateRankUI() {
    const current = currentTitle();
    const title = $('#rankTitle');
    const score = $('#rankScore');
    if (title) title.textContent = current.name;
    if (score) score.textContent = `${progress.points} 分`;
    if (rankModal && !rankModal.hidden) renderRankModal();
  }

  const waitingPrizes = [];
  function prizeTier(id) {
    const level = { gomoku: gomoku.difficulty, pool: poolDifficultyValue, mines: minesLevel };
    if (id === 'guess') return guessGame.attempts.length <= 7 ? 2 : guessGame.attempts.length <= 9 ? 1 : 0;
    if (id === 'tiles2048') return 0;
    if (id === 'practice') return poolDrill;
    if (id === 'puzzle') return puzzleSize-3;
    return Object.keys(Core.strategy.levels).indexOf(matchViews[id]?.level() || level[id]);
  }
  function payPrizes(promotion) {
    let awarded = 0;
    while (waitingPrizes.length) {
      const result = window.LeisureCasino.awardWin(...waitingPrizes[0]);
      if (!result.ok) {
        $('#retryPrize').hidden = false;
        showToast(result.message, '!');
        return;
      }
      awarded += result.amount;
      waitingPrizes.shift();
    }
    $('#retryPrize').hidden = true;
    const prefix = typeof promotion === 'string' ? promotion + ' · ' : '';
    if (awarded) showToast(prefix + '获胜奖励 +' + awarded.toLocaleString('zh-CN') + ' 筹码');
  }
  function awardWin(id, promotion) {
    waitingPrizes.push([id, prizeTier(id)]);
    payPrizes(promotion);
  }

  function recordWinProgress(gameId, points, isHard) {
    const value = Math.floor(Number(points) || 0);
    if (value <= 0) return;
    const before = currentTitle();
    progress.points += value;
    progress.games[gameId] = (progress.games[gameId] || 0) + 1;
    if (isHard) progress.hardGames[gameId] = (progress.hardGames[gameId] || 0) + 1;
    saveProgress();
    const after = currentTitle();
    updateRankUI();
    const promoted = after.index > before.index;
    if (promoted) Sound.win();
    awardWin(gameId, promoted ? '称号升级为' + after.name : '');
  }

  function ensureRankModal() {
    if (rankModal) return;
    rankModal = document.createElement('div');
    rankModal.className = 'chip-modal-backdrop rank-modal-backdrop';
    rankModal.hidden = true;
    rankModal.addEventListener('click', (event) => {
      if (event.target === rankModal || event.target.closest('[data-rank-close]')) {
        rankModal.hidden = true;
        $('.app-shell').inert = false;
        $('#rankCard').focus({ preventScroll: true });
      }
    });
    document.body.appendChild(rankModal);
  }

  function openRankModal() {
    ensureRankModal();
    rankModal.hidden = false;
    renderRankModal();
    $('.app-shell').inert = true;
    $('[data-rank-close]', rankModal).focus();
  }

  function renderRankModal() {
    if (!rankModal) return;
    const current = currentTitle();
    const next = nextTitle();
    const hardCount = progressHardCount();
    const progressText = next
      ? `距离下一称号还需要 ${Math.max(0, next.points - progress.points)} 分${
          next.hard > hardCount ? `，以及 ${next.hard - hardCount} 项新的高难度挑战` : ''
        }`
      : '已解锁全部称号，继续刷新各玩法的高难度纪录吧。';
    const titleRows = PROGRESS_TITLES.map((title, index) => {
      const unlocked = current.index >= index;
      const isCurrent = current.id === title.id;
      return `<div class="rank-row ${unlocked ? 'is-unlocked' : 'is-locked'} ${isCurrent ? 'is-current' : ''}">
        <span class="rank-number">${String(index + 1).padStart(2, '0')}</span>
        <div class="rank-row-copy"><strong>${title.name}</strong><small>${title.desc}</small></div>
        <div class="rank-row-req"><b>${title.points} 分</b><small>高难 ${title.hard} 项</small></div>
        <span class="rank-row-state">${isCurrent ? '当前' : unlocked ? '已解锁' : '未解锁'}</span>
      </div>`;
    }).join('');
    const hardRows = Object.keys(HARD_CHALLENGES)
      .map((key) => {
        const done = (progress.hardGames[key] || 0) > 0;
        return `<div class="rank-hard-item ${done ? 'is-done' : ''}">
          <span>${done ? '✓' : '○'}</span>
          <strong>${HARD_CHALLENGES[key]}</strong>
        </div>`;
      })
      .join('');
    rankModal.innerHTML = `<section class="chip-modal rank-modal" role="dialog" aria-modal="true" aria-label="玩家称号">
      <button class="chip-modal-close" type="button" data-rank-close aria-label="关闭">×</button>
      <div class="chip-modal-head"><span class="casino-kicker">CHALLENGE RANK</span><h3>玩家称号</h3><p>不断挑战高难度，才能解锁更高称号</p></div>
      <div class="rank-hero">
        <span class="rank-crest">${current.name.slice(0, 1)}</span>
        <div><small>当前称号</small><strong>${current.name}</strong><span>${current.desc}</span></div>
        <div class="rank-hero-score"><b>${progress.points}</b><small>挑战积分</small></div>
      </div>
      <div class="rank-progress-copy"><span>${next ? `下一称号：${next.name}` : '最高称号已达成'}</span><b>${hardCount} / ${Object.keys(HARD_CHALLENGES).length} 项高难已征服</b></div>
      <div class="rank-bar"><span style="width:${next ? Math.min(100, Math.round((progress.points / next.points) * 100)) : 100}%"></span></div>
      <p class="rank-next-note">${progressText}</p>
      <div class="rank-section-label">称号阶梯</div>
      <div class="rank-list">${titleRows}</div>
      <div class="rank-section-label">高难度挑战 <small>不同玩法分别计数</small></div>
      <div class="rank-hard-grid">${hardRows}</div>
    </section>`;
  }


  function formatClock(totalSeconds) {
    const seconds = Math.max(0, Math.floor(totalSeconds));
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
  }

  function prefersReducedMotion() {
    return document.documentElement.classList.contains('less-motion') ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function formatAttempts(count) {
    if (count === 1) return '一发入魂，只用了 1 次猜测。';
    if (count <= 4) return `用了 ${count} 次猜测，直觉很准。`;
    return `用了 ${count} 次猜测，答案终于出现。`;
  }

  /* ------------------------------------------------------------------ */
  /* 音效（Web Audio，无外部资源）                                       */
  /* ------------------------------------------------------------------ */

  let soundEnabled = readStorage(STORAGE.sound, 'on') !== 'off';
  let audioContext = null;

  function ensureAudio() {
    if (!soundEnabled) return null;
    if (!audioContext) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      try {
        audioContext = new AudioCtor();
      } catch (error) {
        return null;
      }
    }
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(() => {});
    }
    return audioContext;
  }

  function tone(frequency, options) {
    if (!soundEnabled) return;
    const settings = options || {};
    const context = ensureAudio();
    if (!context) return;

    const duration = settings.duration || 0.12;
    const gainValue = settings.gain || 0.02;
    const delay = settings.delay || 0;
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = settings.type || 'sine';
    oscillator.frequency.setValueAtTime(frequency, start);
    if (settings.slideTo) {
      oscillator.frequency.exponentialRampToValueAtTime(settings.slideTo, start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  const Sound = {
    click() {
      tone(660, { duration: 0.045, gain: 0.012, type: 'sine' });
    },
    error() {
      tone(220, { duration: 0.11, gain: 0.018, type: 'triangle', slideTo: 190 });
    },
    high() {
      tone(330, { duration: 0.14, gain: 0.022, type: 'triangle', slideTo: 250 });
    },
    low() {
      tone(470, { duration: 0.14, gain: 0.022, type: 'triangle', slideTo: 610 });
    },
    correct() {
      [523.25, 659.25, 783.99].forEach((frequency, index) => {
        tone(frequency, { duration: 0.24, gain: 0.02, delay: index * 0.075 });
      });
    },
    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
        tone(frequency, { duration: 0.42, gain: 0.022, delay: index * 0.09 });
      });
    },
    lose() {
      [392, 329.63, 261.63].forEach((frequency, index) => {
        tone(frequency, { duration: 0.3, gain: 0.018, type: 'triangle', delay: index * 0.11 });
      });
    },
    stone(player) {
      tone(player === Core.BLACK ? 270 : 220, {
        duration: 0.055,
        gain: 0.012,
        type: 'triangle'
      });
    },
    tile(merged) {
      tone(merged ? 590 : 430, {
        duration: 0.05,
        gain: 0.008,
        type: 'sine'
      });
    }
  };

  /* ------------------------------------------------------------------ */
  /* 全局状态                                                            */
  /* ------------------------------------------------------------------ */

  let activeGame = 'guess';
  let guessGame = new Core.GuessGame({ min: 1, max: 1000, limit: 10 });
  let bestScore = loadBest();
  let winRecord = loadWinRecord();
  let winTimer = null;
  let toastTimer = null;
  let lastFocusedElement = null;

  let tilesGame = null;
  let tilesBestScore = Number(readStorage(STORAGE.tilesBest, '0')) || 0;
  let tilesWinAcknowledged = false;

  let minesGame = null;
  let minesLevel = ['easy', 'normal', 'hard', 'master'].includes(readStorage(STORAGE.minesLevel, 'easy'))
    ? readStorage(STORAGE.minesLevel, 'easy')
    : 'easy';
  let minesBest = readJsonStorage(STORAGE.minesBest, {});
  let minesElapsed = 0;

  let puzzleGame = null;
  let puzzleSize = [3, 4, 5, 6].includes(Number(readStorage(STORAGE.puzzleSize, '6'))) ? Number(readStorage(STORAGE.puzzleSize, '6')) : 6;
  let puzzleBest = readJsonStorage(STORAGE.puzzleBest, {});
  let puzzleElapsed = 0;

  let readerBooks = [];
  let readerDbPromise = null;
  let readerActiveBook = null;
  let readerContentData = null;
  let readerChapterIndex = 0;
  let readerScrollRatio = 0;
  let readerSaveTimer = null;
  let readerSettings = readJsonStorage(STORAGE.readerSettings, {
    fontSize: 19,
    lineHeight: 1.9,
    width: 720,
    theme: 'paper'
  });

  let poolMode = readStorage(STORAGE.poolMode, 'eight');
  if (!['eight', 'nine', 'snooker', 'practice'].includes(poolMode)) poolMode = 'eight';
  let poolDrill = 0;
  let lastPractice = null;
  let practiceShots = 0;
  let practiceHits = 0;
  let replaying = false;
  let lastClack = 0;
  let poolDifficultyValue = readStorage(STORAGE.poolDifficulty, 'normal');
  if (!['easy', 'normal', 'hard', 'master'].includes(poolDifficultyValue)) poolDifficultyValue = 'normal';
  let poolGame = null;
  let poolAimAngle = 0;
  let poolPointer = { x: 0, y: 0, inside: false };
  let poolAnimationFrame = null;
  let poolLastTime = 0;
  let poolAiTimer = null;
  let poolAiWorker = null;
  let poolActive = false;
  let poolResizeObserver = null;
  let poolResultShown = false;
  let poolAiPreview = false;
  let poolCharging = false;
  let poolChargeStart = 0;
  let poolChargePower = 12;
  let poolPointerId = null;
  let poolPowerBeforeCharge = 55;
  const POOL_CHARGE_MIN = 12;
  const POOL_CHARGE_FULL_MS = 1150;

  /* ------------------------------------------------------------------ */
  /* DOM                                                                 */
  /* ------------------------------------------------------------------ */

  const guessView = $('#guessView');
  const gomokuView = $('#gomokuView');
  const stageTitle = $('#stageTitle');
  const pageTitle = $('#pageTitle');
  const pageSubtitle = $('#pageSubtitle');

  const guessForm = $('#guessForm');
  const guessInput = $('#guessInput');
  const guessButton = $('#guessButton');
  const guessOrb = $('#guessOrb');
  const guessNumber = $('#guessNumber');
  const guessStatus = $('#guessStatus');
  const roundNumber = $('#roundNumber');
  const feedback = $('#feedback');
  const feedbackIcon = $('#feedbackIcon');
  const feedbackTitle = $('#feedbackTitle');
  const feedbackText = $('#feedbackText');
  const rangeLabel = $('#rangeLabel');
  const rangeSuffix = $('#rangeSuffix');
  const rangeFill = $('#rangeFill');
  const attemptStat = $('#attemptStat');
  const bestStat = $('#bestStat');
  const historyList = $('#historyList');
  const winOverlay = $('#winOverlay');
  const winNumber = $('#winNumber');
  const winSummary = $('#winSummary');
  const recordPill = $('#recordPill');
  const confettiLayer = $('#confettiLayer');
  const playAgainButton = $('#playAgainButton');
  const resetGuessButton = $('#resetGuess');

  const soundToggle = $('#soundToggle');
  const soundLabel = $('#soundLabel');

  const helpButton = $('#helpButton');
  const helpModal = $('#helpModal');
  const closeHelpButton = $('#closeHelp');
  const helpTitle = $('#helpTitle');
  const helpBody = $('#helpBody');

  const toast = $('#toast');
  const toastIcon = $('#toastIcon');
  const toastText = $('#toastText');

  const boardCanvas = $('#gomokuBoard');
  const boardFrame = $('#boardFrame');
  const boardStatus = $('#boardStatus');
  const turnStone = $('#turnStone');
  const moveBadge = $('#moveBadge');
  const thinkingChip = $('#thinkingChip');
  const boardBanner = $('#boardBanner');
  const bannerSymbol = $('#bannerSymbol');
  const bannerTitle = $('#bannerTitle');
  const bannerText = $('#bannerText');
  const bannerAgain = $('#bannerAgain');
  const humanRow = $('#humanRow');
  const aiRow = $('#aiRow');
  const humanTurnLabel = $('#humanTurnLabel');
  const aiTurnLabel = $('#aiTurnLabel');
  const difficultyControl = $('#difficultyControl');
  const difficultyHint = $('#difficultyHint');
  const resultBadge = $('#resultBadge');
  const moveStat = $('#moveStat');
  const winStat = $('#winStat');
  const undoButton = $('#undoGomoku');
  const restartGomokuButton = $('#restartGomoku');

  const tilesView = $('#tilesView');
  const minesView = $('#minesView');
  const puzzleView = $('#puzzleView');
  const poolView = $('#poolView');
  const casinoView = $('#casinoView');
  const chipPill = $('#chipPill');
  const chipBalance = $('#chipBalance');
  const hideButton = $('#hideButton');

  const tilesBoard = $('#tilesBoard');
  const tilesStatus = $('#tilesStatus');
  const tilesScoreBadge = $('#tilesScoreBadge');
  const tilesResult = $('#tilesResult');
  const tilesStateBadge = $('#tilesStateBadge');
  const tilesScoreEl = $('#tilesScore');
  const tilesBestEl = $('#tilesBest');
  const tilesMovesEl = $('#tilesMoves');
  const tilesNewButton = $('#tilesNew');

  const minesBoard = $('#minesBoard');
  const minesStatus = $('#minesStatus');
  const minesTimer = $('#minesTimer');
  const minesResult = $('#minesResult');
  const minesStateBadge = $('#minesStateBadge');
  const minesLevelHint = $('#minesLevelHint');
  const minesDifficulty = $('#minesDifficulty');
  const minesRemaining = $('#minesRemaining');
  const minesBestEl = $('#minesBest');
  const minesNewButton = $('#minesNew');

  const puzzleBoard = $('#puzzleBoard');
  const puzzleStatus = $('#puzzleStatus');
  const puzzleTimer = $('#puzzleTimer');
  const puzzleResult = $('#puzzleResult');
  const puzzleStateBadge = $('#puzzleStateBadge');
  const puzzleSizeHint = $('#puzzleSizeHint');
  const puzzleSizeControl = $('#puzzleSizeControl');
  const puzzleMovesEl = $('#puzzleMoves');
  const puzzleBestEl = $('#puzzleBest');
  const puzzleNewButton = $('#puzzleNew');

  const readerView = $('#readerView');
  const readerDropzone = $('#readerDropzone');
  const readerBooksEl = $('#readerBooks');
  const readerEmpty = $('#readerEmpty');
  const readerBookCount = $('#readerBookCount');
  const readerLastBook = $('#readerLastBook');
  const readerImportButton = $('#readerImportButton');
  const readerEmptyImport = $('#readerEmptyImport');
  const readerFileInput = $('#readerFileInput');
  const readerOverlay = $('#readerOverlay');
  const readerBack = $('#readerBack');
  const readerTitle = $('#readerTitle');
  const readerChapterTitle = $('#readerChapterTitle');
  const readerTocToggle = $('#readerTocToggle');
  const readerSettingsToggle = $('#readerSettingsToggle');
  const readerToc = $('#readerToc');
  const readerTocClose = $('#readerTocClose');
  const readerTocList = $('#readerTocList');
  const readerSettingsPanel = $('#readerSettings');
  const readerSettingsClose = $('#readerSettingsClose');
  const readerContentWrap = $('#readerContentWrap');
  const readerContent = $('#readerContent');
  const readerFontSize = $('#readerFontSize');
  const readerFontSizeValue = $('#readerFontSizeValue');
  const readerLineHeight = $('#readerLineHeight');
  const readerLineHeightValue = $('#readerLineHeightValue');
  const readerWidth = $('#readerWidth');
  const readerWidthValue = $('#readerWidthValue');
  const readerEncoding = $('#readerEncoding');
  const readerThemeButtons = $('#readerThemeButtons');
  const readerReimport = $('#readerReimport');
  const readerPrev = $('#readerPrev');
  const readerNext = $('#readerNext');
  const readerProgressBar = $('#readerProgressBar');
  const readerProgressText = $('#readerProgressText');

  const poolCanvas = $('#poolCanvas');
  const poolTableWrap = $('#poolTableWrap');
  const poolModeControl = $('#poolModeControl');
  const poolDifficulty = $('#poolDifficulty');
  const poolNewButton = $('#poolNew');
  const poolHuman = $('#poolHuman');
  const poolAi = $('#poolAi');
  const poolHumanDetail = $('#poolHumanDetail');
  const poolAiDetail = $('#poolAiDetail');
  const poolHumanScore = $('#poolHumanScore');
  const poolAiScore = $('#poolAiScore');
  const poolThinking = $('#poolThinking');
  const poolResult = $('#poolResult');
  const poolStatus = $('#poolStatus');
  const poolPower = $('#poolPower');
  const poolPowerValue = $('#poolPowerValue');
  const poolShootButton = $('#poolShoot');
  const poolCtx = poolCanvas.getContext('2d');
  const pool3dCanvas = $('#pool3dCanvas');
  const poolGuideCanvas = $('#poolGuideCanvas');
  let pool3d = null;
  let poolRackChanged = true;
  let poolGuideCtx = null;
  let poolViewWidth = 1000;
  let poolViewHeight = 520;
  let poolViewDpr = 1;

  const ctx = boardCanvas.getContext('2d');

  /* ------------------------------------------------------------------ */
  /* 通用 UI                                                             */
  /* ------------------------------------------------------------------ */

  function showToast(message, icon) {
    toastText.textContent = message;
    toastIcon.textContent = icon || '✓';
    toast.classList.remove('is-visible');
    // 强制重排，让连续出现的提示也能重新播放动画。
    void toast.offsetWidth;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 2600);
  }

  function renderSoundState() {
    soundToggle.setAttribute('aria-pressed', soundEnabled ? 'true' : 'false');
    soundLabel.textContent = soundEnabled ? '已开启' : '已关闭';
  }

  function updateHeaderChips(balance) {
    if (!chipBalance) return;
    const value = Number(balance);
    chipBalance.textContent = Number.isFinite(value)
      ? value.toLocaleString('zh-CN')
      : '10,000';
  }

  const library = {
    guess: '猜数字', gomoku: '五子棋', xiangqi: '中国象棋', junqi: '军棋', tiles: '2048', mines: '扫雷',
    puzzle: '数字华容道', pool: '台球', casino: '牌桌', reader: '小说阅读'
  };

  // 首页图标比侧栏更大，细节随尺寸缩放。
  function libraryArt(key) {
    const icons = {
      guess: '<circle cx="40" cy="42" r="26" fill="#0d5cbf"/><circle cx="40" cy="38" r="26" fill="#ffffff"/><text x="40" y="53" font-size="42" fill="#146de0">?</text>',
      gomoku: '<rect x="8" y="8" width="64" height="64" rx="15" fill="#f8d49b"/><path stroke="#996a31" stroke-width="1.4" d="M25 10V70M40 10V70M55 10V70M10 25H70M10 40H70M10 55H70"/><g fill="#18202b"><circle cx="25" cy="25" r="10"/><circle cx="55" cy="55" r="10"/></g><g fill="#fffdfa"><circle cx="55" cy="25" r="10"/><circle cx="25" cy="55" r="10"/></g><circle cx="40" cy="40" r="10" fill="#293340"/><circle cx="36" cy="36" r="2.6" fill="#ffffff8a"/>',
      xiangqi: '<circle cx="40" cy="43" r="31" fill="#943326"/><circle cx="40" cy="39" r="31" fill="#ffe4aa"/><circle cx="40" cy="39" r="26" stroke="#b3361e" stroke-width="2" fill="none"/><text x="40" y="51" fill="#b3361e" font-size="33">帅</text>',
      junqi: '<g transform="rotate(-10 40 40)"><path d="M17 67V10" stroke="#fff3cd" stroke-width="4" stroke-linecap="round"/><path fill="#ffdf99" d="M19 13C40 3 48 29 69 15V53C45 65 38 40 19 51Z"/><path fill="#b4362a" d="m41 22 4 8 10 2-7 6 1 10-8-5-9 3 2-9-6-8 9 1Z"/></g>',
      tiles: '<g transform="rotate(-15 34 30)"><rect x="13" y="13" width="37" height="39" rx="9" fill="#fff0b6"/><text x="31" y="40" fill="#bc6c1a" font-size="25">2</text></g><g transform="rotate(9 52 51)"><rect x="31" y="31" width="39" height="40" rx="10" fill="#c65d13"/><rect x="31" y="27" width="39" height="40" rx="10" fill="#ffe4a2"/><text x="50" y="56" fill="#bc5816" font-size="26">4</text></g>',
      mines: '<path d="M40 12V68M12 40H68M20 20L60 60M20 60L60 20" stroke="#fff1ec" stroke-linecap="round" stroke-width="5"/><circle cx="40" cy="40" r="21" fill="#fff9ef"/><circle cx="34" cy="34" r="6" fill="#ec5259"/>',
      puzzle: '<path d="M15 23Q15 15 23 15H56Q65 15 65 23V56Q65 65 56 65H23Q15 65 15 56Z" stroke="#e8fffd" stroke-width="3" fill="#08666355"/><g fill="#fff"><rect x="20" y="20" width="18" height="18" rx="5"/><rect x="42" y="20" width="18" height="18" rx="5"/><rect x="20" y="42" width="18" height="18" rx="5"/></g>',
      pool: '<circle cx="42" cy="48" r="26" fill="#06262f55"/><circle cx="40" cy="39" r="26" fill="#121e27"/><path d="M19 36Q21 18 41 17" fill="none" stroke="#fff7" stroke-width="4" stroke-linecap="round"/><circle cx="40" cy="39" r="14.5" fill="#fffaf0"/><text x="40" y="48" font-size="25" fill="#151e2a">8</text>',
      casino: '<g transform="rotate(-17 34 38)"><rect x="13" y="15" width="35" height="48" rx="5" fill="#203252"/><path d="M19 21H42V57H19Z" stroke="#ffe587" stroke-width="2" fill="none"/></g><g transform="rotate(13 50 40)"><rect x="31" y="16" width="36" height="50" rx="5" fill="#fff9e8"/><path d="M49 53C44 48 32 39 38 33Q44 28 49 34Q55 28 60 33C66 40 54 48 49 53Z" fill="#e5364b"/></g>',
      reader: '<path d="M12 21Q25 14 39 23V63Q25 54 12 60ZM42 23Q54 14 68 21V60Q55 54 42 63Z" fill="#fff9e6"/><path d="M56 19V40L60 36L64 40V19Z" fill="#e34137"/><path d="M19 29Q25 27 33 31M19 37Q25 35 33 39M19 45Q25 43 33 47" stroke="#f6ae54" stroke-width="2" fill="none"/>'
    };
    return `<svg viewBox="0 0 80 80" aria-hidden="true" text-anchor="middle" font-weight="bold" font-family="Arial, sans-serif">${icons[key]}</svg>`;
  }
  let recent = readJsonStorage(STORAGE.recent, []);
  recent = Array.isArray(recent) ? [...new Set(recent.filter(key => Object.hasOwn(library, key)))] : [];
  let recentOnly = false;

  function renderHome() {
    const list = $('#libraryList');
    list.replaceChildren();
    const keys = recentOnly ? recent : Object.keys(library);
    const details = {
      guess: bestScore ? `最佳 ${bestScore} 次` : '',
      tiles: tilesBestScore ? `最高 ${tilesBestScore.toLocaleString('zh-CN')} 分` : '',
      gomoku: winRecord.count ? `今天已赢 ${winRecord.count} 局` : '',
      xiangqi: '楚河汉界', junqi: '五种玩法',
      reader: readerBooks.length ? `书架中有 ${readerBooks.length} 本书` : ''
    };
    keys.forEach(key => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'library-item';
      item.dataset.launch = key;
      item.innerHTML = `<span class="nav-icon nav-icon-${key}" aria-hidden="true">${libraryArt(key)}</span>
        <span class="nav-copy"><strong>${library[key]}</strong><small></small></span>`;
      $('small', item).textContent = details[key] || '';
      list.append(item);
    });
    if (!keys.length) {
      list.innerHTML = '<div class="library-empty">暂无最近记录</div>';
    }
    const pending = window.LeisureCasino.pending();
    $('#homeTreasure').hidden = !!pending || window.LeisureCasino.backupStatus().inEvent;
    $('.spotlight-copy h3').textContent = pending ? pending.title : '闲趣杯';
    $('#homeCup').firstChild.nodeValue = pending ? '继续牌局 ' : '查看挑战 ';
    if (pending) {
      $('#cupSummary').textContent = pending.detail;
      return;
    }
    const status = window.LeisureCasino.eventStatus();
    $('#cupSummary').textContent = status.cup
      ? `第 ${status.cup.stage + 1} 关 · 杯赛筹码 ${status.cup.balance.toLocaleString('zh-CN')}`
      : '21 点 · 骰宝 · 炸金花';
  }

  // 手动备份单独存放，预览时不加载 TXT 正文。更新预览和书架共用一次事务。
  async function backupStore(mode, operation) {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('xianqu.backup.v1', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('manual');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('manual', mode);
        tx.onabort = () => reject(tx.error);
        try {
          const request = operation(tx.objectStore('manual'));
          tx.oncomplete = () => resolve(request.result);
        } catch (error) {
          tx.abort();
          reject(error);
        }
      });
    } finally {
      db.close();
    }
  }

  // 已存在的书和阅读进度优先，书籍元数据和正文成对补回。
  async function restoreBooks(books) {
    if (!books.length) return;
    const db = await openReaderDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['books', 'contents'], 'readwrite');
      const shelf = tx.objectStore('books');
      const contents = tx.objectStore('contents');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      for (const { meta, content } of books) {
        const key = shelf.getKey(meta.id);
        const body = contents.getKey(meta.id);
        body.onsuccess = () => {
          if (key.result === undefined) shelf.add(meta);
          if (body.result === undefined) contents.add(content);
        };
      }
    });
  }

  function bindBackup() {
    const dialog = $('#backupSheet');
    const hint = $('#backupHint');
    const save = $('#backupSave');
    const restore = $('#backupRestore');
    const include = $('#backupBooks');
    const close = $('#backupClose');
    const keys = [PROGRESS_KEY, ...Object.values(STORAGE), WALLET_KEY];
    let saved, busy = false;
    function describe(item) {
      if (item.personalOnly) return item.ids?.length ? '旧版个人备份 · 书架 ' + item.ids.length + ' 本' : '旧版个人设置';
      return [
        item.title, '余额 ' + item.balance.toLocaleString('zh-CN'), '存款 ' + (item.savings || 0).toLocaleString('zh-CN'), '负债 ' + item.debt.toLocaleString('zh-CN'),
        item.ids ? '书架 ' + item.ids.length + ' 本' : '未含书架'
      ].join(' · ');
    }
    function current() {
      const { balance, savings, debt, raw, blocked } = window.LeisureCasino.backupStatus();
      if (blocked || raw !== localStorage.getItem(WALLET_KEY)) throw Error('wallet');
      return { balance, savings, debt, title: currentTitle().name, ids: readerBooks.map(b => b.id) };
    }
    function missing() {
      return saved && (keys.some(k => typeof saved.values[k] === 'string' && localStorage.getItem(k) === null)
        || saved.ids?.some(id => !readerBooks.some(b => b.id === id)));
    }
    function preview(message) {
      $('#backupCurrent').textContent = describe(current());
      $('#backupTime').textContent = saved ? '备份于 ' + new Date(saved.time).toLocaleString('zh-CN') : '尚无备份';
      $('#backupSaved').textContent = saved ? describe(saved) : '含账目、牌局、称号、成绩和设置';
      save.textContent = saved ? '更新备份' : '创建备份';
      save.disabled = false;
      restore.disabled = !missing() || window.LeisureCasino.backupStatus().inEvent;
      hint.textContent = message || '只补回缺失的记录，已有账目和书籍会保留。清除应用数据也会删除本机备份。';
    }
    async function run(task) {
      if (busy) return;
      busy = save.disabled = restore.disabled = include.disabled = close.disabled = true;
      try {
        await task();
      } catch (error) {
        hint.textContent = error?.message === 'wallet' ? '当前账目未同步，请重开闲趣后再试。'
          : '操作未完成，请检查本机空间后重试。已有数据会保留。';
      } finally {
        busy = include.disabled = close.disabled = false;
      }
    }
    dialog.oncancel = event => { if (busy) event.preventDefault(); };
    close.onclick = () => dialog.close();
    $('#backupOpen').onclick = () => run(async () => {
      $('#appearanceSheet').close();
      $('#backupCurrent').textContent = $('#backupSaved').textContent = '';
      $('#backupTime').textContent = '正在读取…';
      hint.textContent = '';
      dialog.showModal();
      // 只读预览，保留旧版备份内的完整钱包和书架索引。
      saved = await backupStore('readonly', store => store.get('preview'));
      include.checked = !!saved?.ids;
      preview();
    });
    save.onclick = () => run(async () => {
      if (saved && !window.confirm('替换上次的本机备份？' +
          (saved.ids?.length && !include.checked ? '新备份将不再包含书架。' : ''))) return preview();
      hint.textContent = '正在备份…';
      const books = [];
      if (include.checked) {
        for (const meta of await getAllReaderBooks()) {
          const content = await getReaderContent(meta.id);
          if (!content) throw Error('incomplete');
          books.push({ meta, content });
        }
      }
      const snapshot = {
        ...current(), gameEpoch: COMPAT_EPOCH, time: Date.now(), ids: include.checked ? books.map(b => b.meta.id) : null,
        values: Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)]))
      };
      await backupStore('readwrite', store => {
        store.put(books, 'books');
        return store.put(snapshot, 'preview');
      });
      saved = snapshot;
      preview('已在本机备份。' + (include.checked ? '已包含书架和阅读进度。' : '未包含 TXT 书架。'));
    });
    restore.onclick = () => run(async () => {
      if (!missing() || !window.confirm('仅补回缺失的存档和书籍，随后重新打开闲趣。未保存的小游戏进度将丢失，继续吗？')) return preview();
      hint.textContent = '正在补回缺失记录…';
      const books = saved.ids?.length ? await backupStore('readonly', store => store.get('books')) : [];
      await restoreBooks(books);
      current();
      // 账目是单个原子记录，永远不拆出余额、借据或未结算的押注单独恢复。
      for (const k of keys) {
        if (typeof saved.values[k] === 'string' && localStorage.getItem(k) === null) {
          localStorage.setItem(k, saved.values[k]);
        }
      }
      location.reload();
    });
  }

  function bindAppearance() {
    const root = document.documentElement;
    const sheet = $('#appearanceSheet');
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const saved = readJsonStorage(STORAGE.appearance, {});
    const prefs = {
      scheme: ['light', 'dark'].includes(saved.scheme) ? saved.scheme : 'auto',
      compact: saved.compact === true,
      reduce: saved.reduce === true
    };
    function apply() {
      root.dataset.scheme = prefs.scheme === 'auto' ? (media.matches ? 'dark' : 'light') : prefs.scheme;
      root.classList.toggle('compact-nav', prefs.compact);
      root.classList.toggle('less-motion', prefs.reduce);
      $('#compactOption').checked = prefs.compact;
      $('#motionOption').checked = prefs.reduce;
      const toggle = $('#sidebarToggle');
      toggle.title = prefs.compact ? '展开侧栏' : '收起侧栏';
      toggle.setAttribute('aria-label', toggle.title);
      toggle.setAttribute('aria-expanded', String(!prefs.compact));
      $$('[data-scheme-choice]').forEach(button => {
        const selected = button.dataset.schemeChoice === prefs.scheme;
        button.setAttribute('aria-pressed', String(selected));
        if (selected) $('#appearanceValue').textContent = button.textContent;
      });
      scheduleResize();
      if (poolActive) window.requestAnimationFrame(resizePoolCanvas);
    }
    function change(key, value) {
      prefs[key] = value;
      writeStorage(STORAGE.appearance, JSON.stringify(prefs));
      apply();
    }
    $$('.nav-item').forEach(item => {
      item.title = $('.nav-copy strong', item).textContent;
      item.setAttribute('aria-label', item.title);
    });
    $('#appearanceButton').addEventListener('click', () => sheet.showModal());
    $('#sidebarToggle').addEventListener('click', () => change('compact', !prefs.compact));
    $('#compactOption').addEventListener('change', e => change('compact', e.target.checked));
    $('#motionOption').addEventListener('change', e => change('reduce', e.target.checked));
    sheet.addEventListener('click', e => {
      const choice = e.target.closest('[data-scheme-choice]');
      if (choice) change('scheme', choice.dataset.schemeChoice);
      if (e.target === sheet) sheet.close();
    });
    media.addEventListener('change', apply);
    apply();
  }


  function setActiveGame(nextGame, options) {
    const settings = options || {};
    if (nextGame !== 'home' && !Object.hasOwn(library, nextGame)) return;
    const previousGame = activeGame;
    matchViews[previousGame]?.stop();
    activeGame = nextGame;
    if (nextGame === 'junqi' || nextGame === 'xiangqi') {
      matchViews[nextGame] ||= nextGame === 'junqi' ? attachField() : attachStrategy(nextGame);
      matchViews[nextGame].resume();
    }
    const ruleLabel = ['home','reader'].includes(nextGame) ? '使用帮助' : '游戏规则';
    $('span',helpButton).textContent = ruleLabel;
    helpButton.title = ruleLabel;
    helpButton.setAttribute('aria-label', ruleLabel);
    document.documentElement.dataset.view = nextGame;
    if (nextGame === 'home') renderHome();
    else {
      recent = [nextGame, ...recent.filter(key => key !== nextGame)];
      writeStorage(STORAGE.recent, JSON.stringify(recent));
    }

    $$('.nav-item').forEach((item) => {
      const isActive = item.dataset.game === nextGame;
      item.classList.toggle('is-active', isActive);
      item.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });

    const views = {
      home: $('#homeView'),
      guess: guessView,
      gomoku: gomokuView,
      xiangqi: $('#xiangqiView'),
      junqi: $('#junqiView'),
      tiles: tilesView,
      mines: minesView,
      puzzle: puzzleView,
      pool: poolView,
      casino: casinoView,
      reader: readerView
    };
    Object.keys(views).forEach((key) => {
      const view = views[key];
      const isActive = key === nextGame;
      view.hidden = !isActive;
      view.classList.toggle('is-active', isActive);
      view.setAttribute('aria-hidden', isActive ? 'false' : 'true');
    });

    if (nextGame === 'pool') {
      poolActive = true;
      window.requestAnimationFrame(() => {
        resizePoolCanvas();
        updatePoolUI();
        startPoolLoop();
        if (poolGame && poolGame.turn === 'ai' && poolGame.phase !== 'over') {
          schedulePoolAi();
        }
        if (poolGame && poolGame.phase === 'over') showPoolResult();
      });
    } else if (previousGame === 'pool') {
      stopPoolLoop();
    }

    if (window.LeisureCasino) {
      if (nextGame === 'casino') {
        window.LeisureCasino.enter();
      } else if (previousGame === 'casino') {
        window.LeisureCasino.leave();
      }
    }

    pageTitle.textContent = nextGame === 'home' ? '今天' : library[nextGame];
    pageSubtitle.textContent = nextGame === 'home'
      ? new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })
      : nextGame === 'pool' ? '按住蓄力，松开击球' : '';
    document.title = `闲趣 · ${pageTitle.textContent}`;
    try {
      window.history.replaceState(null, '', `#${nextGame}`);
    } catch (error) {
      /* file:// 下部分浏览器不支持，忽略即可 */
    }

    stageTitle.classList.remove('is-switching');
    void stageTitle.offsetWidth;
    stageTitle.classList.add('is-switching');


    minesClock.sync();
    puzzleClock.sync();
    if (previousGame !== nextGame && gomoku.status === 'thinking') {
      if (previousGame === 'gomoku') stopSearch();
      else if (nextGame === 'gomoku') scheduleAIMove();
    }
    if (nextGame === 'gomoku') {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(resizeBoard);
      });
    } else if (nextGame === 'guess' && !settings.keepFocus && winOverlay.hidden && !guessGame.finished) {
      window.setTimeout(() => {
        guessInput.focus({ preventScroll: true });
      }, 80);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 猜数字                                                              */
  /* ------------------------------------------------------------------ */

  const FEEDBACK_ICONS = {
    neutral: `
      <svg viewBox="0 0 22 22" fill="none" aria-hidden="true">
        <path d="M11 4.2v13.6M4.2 11h13.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      </svg>`,
    high: `
      <svg viewBox="0 0 22 22" fill="none" aria-hidden="true">
        <path d="M11 5v12M6.4 12.2L11 16.8l4.6-4.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`,
    low: `
      <svg viewBox="0 0 22 22" fill="none" aria-hidden="true">
        <path d="M11 17V5M6.4 9.8L11 5.2l4.6 4.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`,
    correct: `
      <svg viewBox="0 0 22 22" fill="none" aria-hidden="true">
        <path d="M5 11.4l4 4L17.2 6.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`,
    error: `
      <svg viewBox="0 0 22 22" fill="none" aria-hidden="true">
        <path d="M11 5.4v7.1" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
        <circle cx="11" cy="16.6" r="1.05" fill="currentColor"/>
      </svg>`
  };

  const HISTORY_ICONS = {
    high: `<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M6 2.5v7M3.2 6.8L6 9.6l2.8-2.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    low: `<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M6 9.5v-7M3.2 5.2L6 2.4l2.8 2.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    correct: `<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 6.2l2.2 2.2L9.5 3.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  };

  const EMPTY_HISTORY = `
    <div class="empty-state">
      <span class="empty-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
          <path d="M5 5.5h14v13H5z" opacity=".45"/>
          <path d="M8 9.5h8M8 13h5"/>
        </svg>
      </span>
      <p>暂无记录</p>
    </div>`;

  function setGuessStatus(text, finished) {
    guessStatus.innerHTML = '<span class="status-dot"></span>' + text;
    guessStatus.classList.toggle('is-finished', Boolean(finished));
  }

  function setOrb(value, state) {
    guessOrb.classList.remove('is-high', 'is-low', 'is-correct', 'is-pop');
    if (state) guessOrb.classList.add(`is-${state}`);
    guessNumber.textContent = value === null || value === undefined ? '?' : String(value);
    guessNumber.classList.toggle('is-question', value === null || value === undefined);
    if (value !== null && value !== undefined) {
      void guessOrb.offsetWidth;
      guessOrb.classList.add('is-pop');
    }
  }

  function showFeedback(type, title, text) {
    feedback.hidden = type === 'neutral';
    feedback.className = `feedback is-${type}`;
    feedbackIcon.innerHTML = FEEDBACK_ICONS[type] || FEEDBACK_ICONS.neutral;
    feedbackTitle.textContent = title;
    feedbackText.textContent = text;
    if (feedback.animate && !prefersReducedMotion()) {
      feedback.animate(
        [
          { opacity: 0.55, transform: 'translateY(3px)' },
          { opacity: 1, transform: 'translateY(0)' }
        ],
        { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }
      );
    }
  }

  function updateRangeUI() {
    const low = guessGame.low;
    const high = guessGame.high;
    const span = guessGame.max - guessGame.min + 1;
    const left = ((low - guessGame.min) / span) * 100;
    const width = ((high - low + 1) / span) * 100;
    rangeLabel.textContent = `${low} – ${high}`;
    $('.orb-hint', guessOrb).textContent = `还剩 ${high - low + 1} 个数`;
    guessOrb.style.setProperty('--remaining', `${width}%`);
    rangeSuffix.textContent = `${low} – ${high}`;
    rangeFill.style.left = `${left}%`;
    rangeFill.style.width = `${Math.max(0, Math.min(100, width))}%`;
    if (!guessGame.finished) {
      guessInput.placeholder = `输入 ${low} – ${high}`;
    }
  }

  function updateGuessStats() {
    const attempts = guessGame.attempts.length;
    attemptStat.textContent = String(attempts);
    bestStat.textContent = bestScore === null ? '—' : String(bestScore);
    if (guessGame.finished) {
      roundNumber.textContent = String(Math.max(1, attempts));
    } else {
      roundNumber.textContent = String(attempts + 1);
    }
  }

  function renderHistory() {
    const attempts = guessGame.attempts;
    if (!attempts.length) {
      historyList.innerHTML = EMPTY_HISTORY;
      return;
    }

    const labels = { high: '太大', low: '太小', correct: '命中' };
    historyList.innerHTML = attempts
      .slice()
      .reverse()
      .map((attempt, index) => {
        const animationDelay = index < 3 ? `style="animation-delay:${index * 24}ms"` : '';
        return `
          <div class="history-item ${attempt.status}" ${animationDelay}>
            <span class="history-index">${String(attempt.number).padStart(2, '0')}</span>
            <span class="history-guess"><i class="stone-dot"></i>${attempt.value}</span>
            <span class="history-tag">${HISTORY_ICONS[attempt.status] || ''}${labels[attempt.status] || ''}</span>
          </div>`;
      })
      .join('');
    historyList.scrollTop = 0;
  }

  function triggerFormError() {
    guessForm.classList.remove('is-error');
    void guessForm.offsetWidth;
    guessForm.classList.add('is-error');
    window.setTimeout(() => guessForm.classList.remove('is-error'), 400);
  }

  function resetGuessRound(options) {
    const settings = options || {};
    window.clearTimeout(winTimer);
    winTimer = null;
    guessGame = new Core.GuessGame({ min: 1, max: 1000, limit: 10 });
    guessInput.disabled = false;
    guessButton.disabled = false;
    guessInput.value = '';
    winOverlay.hidden = true;
    confettiLayer.innerHTML = '';
    recordPill.classList.remove('is-hidden');
    setOrb(null, null);
    showFeedback('neutral', '', '');
    setGuessStatus('游戏进行中', false);
    updateRangeUI();
    updateGuessStats();
    renderHistory();
    guessInput.setAttribute('aria-label', '输入 1 到 1000 之间的数字');

    if (settings.focus) {
      window.setTimeout(() => guessInput.focus({ preventScroll: true }), 60);
    }
  }

  function handleGuessSubmit(event) {
    event.preventDefault();
    if (winTimer || guessGame.finished) return;

    const raw = guessInput.value.trim();
    if (!raw) {
      showFeedback('error', '还没有输入', '先写下一个 1 到 1000 之间的数字。');
      triggerFormError();
      Sound.error();
      guessInput.focus();
      return;
    }

    const result = guessGame.guess(raw);
    if (!result.ok) {
      showFeedback('error', '再试一次', result.error);
      triggerFormError();
      Sound.error();
      guessInput.select();
      return;
    }

    const value = result.value;
    setOrb(value, result.status === 'correct' ? 'correct' : result.status);
    renderHistory();
    updateGuessStats();
    updateRangeUI();

    if (result.finished && result.status !== 'correct') {
      setGuessStatus('次数用尽', true);
      guessInput.disabled = true;
      guessButton.disabled = true;
      setOrb(guessGame.secret, 'high');
      showFeedback('error', '答案是 ' + guessGame.secret, '点右上角的重开按钮再试一局。');
      Sound.lose();
      resetGuessButton.focus();
      return;
    }
    if (result.status === 'high') {
      showFeedback('high', '太大了', `答案小于 ${value}`);
      setGuessStatus('范围缩小中', false);
      Sound.high();
      guessInput.value = '';
      guessInput.focus();
      return;
    }

    if (result.status === 'low') {
      showFeedback('low', '太小了', `答案大于 ${value}`);
      setGuessStatus('范围缩小中', false);
      Sound.low();
      guessInput.value = '';
      guessInput.focus();
      return;
    }

    // 猜中：先显示数字，再揭晓结果卡片。
    guessInput.disabled = true;
    guessButton.disabled = true;
    showFeedback('correct', '猜中了！', `答案就是 ${guessGame.secret}。`);
    setGuessStatus('本局完成', true);
    Sound.correct();

    recordWinProgress('guess', result.attempts <= 9 ? 40 : 20, result.attempts <= 9);
    winTimer = window.setTimeout(() => {
      winTimer = null;
      if (!guessGame.finished) return;
      completeGuessRound();
    }, 650);
  }

  function completeGuessRound() {
    const attempts = guessGame.attempts.length;
    const previousBest = bestScore;
    const isRecord = previousBest === null || attempts < previousBest;

    if (isRecord) {
      bestScore = attempts;
      writeStorage(STORAGE.best, String(bestScore));
    }

    winNumber.textContent = String(guessGame.secret);
    winSummary.textContent = formatAttempts(attempts);

    if (isRecord) {
      recordPill.textContent = previousBest === null ? '首个最佳成绩' : '新的最佳成绩';
      recordPill.classList.remove('is-hidden');
    } else if (attempts === bestScore) {
      recordPill.textContent = '追平最佳成绩';
      recordPill.classList.remove('is-hidden');
    } else {
      recordPill.classList.add('is-hidden');
    }

    updateGuessStats();
    winOverlay.hidden = false;
    Sound.win();
    spawnConfetti();

    window.setTimeout(() => {
      if (!winOverlay.hidden) winOverlay.focus({ preventScroll: true });
    }, 320);
  }

  function spawnConfetti() {
    if (prefersReducedMotion()) return;
    const colors = ['#0a84ff', '#7a5cff', '#ff9f0a', '#30b85a', '#ff6b9d', '#5ac8fa'];
    const pieces = [];
    for (let index = 0; index < 30; index += 1) {
      const x = 5 + Math.random() * 90;
      const width = 4 + Math.random() * 5;
      const height = 8 + Math.random() * 8;
      const color = colors[Math.floor(Math.random() * colors.length)];
      const rotation = Math.round(Math.random() * 180);
      const duration = 1.5 + Math.random() * 1.1;
      const delay = Math.random() * 0.35;
      const drift = -40 + Math.random() * 80;
      pieces.push(
        `<i style="--x:${x.toFixed(1)}%;--w:${width.toFixed(1)}px;--h:${height.toFixed(
          1
        )}px;--c:${color};--r:${rotation}deg;--t:${duration.toFixed(
          2
        )}s;--delay:${delay.toFixed(2)}s;--dx:${drift.toFixed(1)}px"></i>`
      );
    }
    confettiLayer.innerHTML = pieces.join('');
  }

  /* ------------------------------------------------------------------ */
  /* 五子棋                                                              */
  /* ------------------------------------------------------------------ */

  /* 中国象棋与军棋 */
  const strategy = Core.strategy;
  const matchViews = {};
  function chessArt() {
    let lines = 'M350 50L550 250M550 50L350 250M350 750L550 950M550 750L350 950';
    for (let i=50; i<=950; i+=100) lines += `M50 ${i}h800`;
    for (let i=50; i<=850; i+=100) lines += `M${i} 50v400m0 100v400`;
    let corners = '';
    for (const y of [250,350,650,750]) {
      for (const x of y === 250 || y === 750 ? [150,750] : [50,250,450,650,850]) {
        for (const dx of [-1,1]) for (const dy of [-1,1]) {
          if (x+dx*20 >= 50 && x+dx*20 <= 850) corners += `M${x+dx*25} ${y+dy*9}h${-16*dx}v${16*dy}`;
        }
      }
    }
    return `<svg viewBox="0 0 900 1000" aria-hidden="true" class="strategy-lines">
      <rect x="42" y="42" width="816" height="916" fill="none" stroke="#83471f" stroke-width="5"/>
      <path d="${lines}M50 450v100M850 450v100" stroke="#75441f" stroke-width="2.8" fill="none"/>
      <path d="${corners}" stroke="#75441f" stroke-width="3" fill="none"/>
      <g text-anchor="middle" font-family="KaiTi, STKaiti, SimSun, serif" font-size="56" fill="#683816">
        <text x="239" y="519">楚　河</text><text x="661" y="519">汉　界</text>
      </g></svg>`;
  }

  // 图形和点击坐标直接使用同一份车站、铁路和道路数据。
  function fieldArt(mode) {
    const f=strategy.field, map=f.layout(mode), four=f.multi(mode);
    const W=four ? 1760 : 1000, H=four ? 1760 : 1360;
    const xy=map.points.map(([x,y])=>four ? [80+x*100,80+y*100] : [116+x*192,78+y*102]);
    const route=edges=>edges.map((row,i)=>row.filter(j=>i<j).map(j=>`M${xy[i]}L${xy[j]}`).join('')).join('');
    const tracks=route(map.tracks);
    const tent=`<circle r="36" fill="#163f39" stroke="#dfca8a" stroke-width="3"/>
      <circle r="30" fill="#336958" stroke="#88b199" stroke-width="1.8"/>
      <path d="M-21 11 0-15 21 11ZM-6-18 6-8M6-18-6-8" fill="#fce5a8" stroke="#fce5a8" stroke-width="3" stroke-linecap="round"/>
      <path d="M-7 13 0-4 7 13Z" fill="#316857"/>`;
    const ridge=`<path d="M0 88 52 38 95 74 168 9 263 86 326 44 413 98 478 51 530 89V140H0Z" fill="#8aab8b"/>
      <path d="M101 76 168 9 206 52 169 30 153 53 150 45Z M278 72 326 44 356 68 325 55Z" fill="#e6d99c"/>
      <path d="M0 96 66 64 138 98 220 65 263 99 320 88 380 117 448 87 530 109V145H0Z" fill="#406e60"/>
      <path d="M0 135 91 100 127 115 181 106 281 135 313 103 399 143 473 119 530 132V158H0Z" fill="#194e48"/>`;
    const contours=Array.from({length:12},(_,k)=>
      `<path transform="translate(0 ${k*13})" d="M-60 100C40 46 172 202 273 114S463 9 532 50"/>`).join('');
    const river=`<rect y="593" x="0" width="1000" height="174" fill="#12656a"/>
      <path d="M0 665 Q276 612 509 657T1000 637V770H0Z" fill="#1e7980"/>
      <path d="M0 684 Q170 648 380 687T753 680T1000 681V770H0Z" fill="#24868a"/>
      <path d="M0 728Q192 700 356 737T713 721T1000 722V770H0Z" fill="#165259"/>
      <g transform="translate(-5 604) scale(.95 .51)">${ridge}</g>
      <g transform="translate(508 603) scale(.95 .49)">${ridge}</g>
      <path d="M0 716 64 704 146 730 210 712 340 705 470 739 750 704 896 727 1000 697V774H0Z" fill="#174e48"/>
      <g fill="none" stroke="#f1dea0" stroke-width="3" opacity=".72">
        <path d="M184 678h90m12 0h32m68 15h50m109-17h90m91 17h110M304 702h45m312 0h70"/>
      </g>
      ${[116,500,884].map(x=>`<g transform="translate(${x} 680)">
        <rect x="-31" y="-75" width="62" height="150" fill="#644a30" stroke="#1a3733" stroke-width="6"/>
        <path d="M-29 0H29" stroke="#d5a76b" stroke-width="146" stroke-dasharray="5 3"/>
        <path d="M-28 -76V76M28 -76V76" stroke="#efc57e" stroke-width="7"/>
      </g>`).join('')}`;
    const compass=`<g transform="translate(265 258)" fill="none" stroke="#e0ca86" opacity=".8">
      <circle r="115" stroke-width="2"/><circle r="102" stroke-width="7" stroke-dasharray="2 8.68"/>
      <path d="M-75-75 75 75M75-75-75 75M-132 0H132M0-132V132" stroke-width="3"/>
      <path d="M0-128 20-20 128 0 20 20 0 128-20 20-128 0-20-20Z" fill="#d8c594" stroke-width="2"/>
      <path fill="#22554a" d="M0 0V-125L20-20ZM0 0H125L20 20ZM0 0V125L-20 20ZM0 0H-125L-20-20Z"/>
      <circle r="14" fill="#174341" stroke-width="4"/></g>`;
    const moon=`<path fill="#ece6bc" d="M176 125a72 72 0 1 0 72 92 66 66 0 0 1-72-92"/>
      <path d="M330 186h44m-22-22v44M91 262h30m-15-15v30M286 89h30m-15-15v30" stroke="#eee6a8" stroke-width="6"/>`;
    const sunrise=`<circle cx="362" cy="248" r="78" fill="#f4c17b"/>
      <path d="M164 146q20-7 40 12 8-26 39-31M218 202q17-10 33 6 11-22 31-20M92 208q15-8 29 6 4-19 28-22"
        stroke="#f1da9a" stroke-width="7" fill="none"/>`;
    const fort=`<g transform="translate(222 124)" fill="#b59c61">
      <path d="M-6 0h11v89H-6ZM6 1q28-20 69 0-17 7-2 24-38-18-67 3Z"/>
      <path d="M-76 242-54 96H54L76 242Z" fill="#75977c"/><path d="M-51 230-30 110H30L46 232Z" fill="#337062"/>
      <path d="M-71 72h23v15h24V72H-8v15H8V72H24v15H48V72H71v36H-71Z" fill="#dbc088"/>
      <path d="M-13 168v-22a13 13 0 1 1 26 0v22Z" fill="#1c4d45"/></g>`;
    const corners=four ? [[37,33],[1193,33],[37,1190],[1193,1190]].map(([x,y],i)=>
      `<g transform="translate(${x} ${y})"><rect width="530" height="530" rx="42" fill="#0f3736" opacity=".78"/>
        <g fill="none" stroke="#b9cfa2" opacity=".2" stroke-width="2">${contours}</g>
        ${[compass,sunrise,moon,fort][i]}
        <g transform="translate(${i%2 ? 530 : 0} 286) scale(${i%2 ? -1 : 1} 1.47)" opacity=".88">${ridge}</g>
        <path d="M40 492H190M340 492H490" stroke="#f6d897" stroke-width="2" opacity=".6"/>
        <text x="265" y="508" text-anchor="middle" fill="#efdba3" font-size="45" font-family="KaiTi,serif">${['西 北','东 北','西 南','东 南'][i]}</text></g>`).join('') : river;
    const art=`<svg viewBox="0 0 ${W} ${H}" class="strategy-lines" aria-hidden="true">
      <defs>
        <linearGradient id="felt" x1="0" y1="0" x2=".7" y2="1">
          <stop stop-color="#214f50"/><stop offset=".5" stop-color="#246456"/><stop offset="1" stop-color="#113d39"/>
        </linearGradient>
        <pattern id="terrain" width="530" height="320" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="#e2e7b9" stroke-width="1.6" opacity=".105">${contours}</g>
        </pattern>
        <clipPath id="map-inset"><rect x="22" y="22" width="${W-44}" height="${H-44}" rx="26"/></clipPath>
      </defs>
      <rect x="10" y="10" width="${W-20}" height="${H-20}" rx="38" fill="url(#felt)" stroke="#dfbc7c" stroke-width="5"/>
      <g clip-path="url(#map-inset)">
        <rect width="100%" height="100%" fill="url(#terrain)"/>
        ${corners}
        <g fill="none" stroke-linejoin="round">
          <path d="${route(map.lanes)}" stroke="#e2d8a3" stroke-width="3.4" opacity=".69"/>
          <path d="${tracks}" stroke="#142e28" stroke-width="20"/>
          <path d="${tracks}" stroke="#e2c68d" stroke-width="15"/>
          <path d="${tracks}" stroke="#253f32" stroke-width="9" stroke-dasharray="9 4"/>
        </g>
        ${xy.map(([x,y],i)=>`<g transform="translate(${x} ${y})">${map.tents.has(i) ? tent :
          map.forts.has(i) && mode!=='flip' ? '<rect x="-45" y="-36" width="90" height="72" rx="15" fill="#7f653b" stroke="#f1d692" stroke-width="4"/>' :
          '<circle r="14" stroke="#d8c491" stroke-width="3" fill="#174d40"/><circle r="5" fill="#d8c491"/>'}</g>`).join('')}
      </g>
      <rect x="21" y="21" width="${W-42}" height="${H-42}" rx="28" fill="none" stroke="#ccb27a" stroke-width="2.6"/>
    </svg>`;
    return {art,xy,W,H};
  }

  function strategyTask(data,receive) {
    let worker, url;
    const fallback=()=>receive(data.field ?
      strategy.field.decide(data.field,data.level,Math.random,{ms:75}) : strategy.choose(...data));
    try {
      url=URL.createObjectURL(new Blob([strategy.workerSource()],{type:'text/javascript'}));
      worker=new Worker(url);
      worker.onmessage=e=>receive(e.data);
      worker.onerror=e=>{ e.preventDefault(); worker.terminate(); fallback(); };
      worker.postMessage(data);
    } catch { worker?.terminate(); fallback(); }
    finally { if (url) URL.revokeObjectURL(url); }
    return worker;
  }

  function attachField() {
    const f=strategy.field, view=$('#junqiView');
    const levels=Object.keys(strategy.levels);
    let level=readStorage(STORAGE.junqi,'normal');
    if (!levels.includes(level)) level='normal';
    let mode=readStorage(STORAGE.armyMode,'open');
    if (!Object.hasOwn(f.modes,mode)) mode='open';
    let g, cells, moves, selected, setup, rounds, last, notice;
    let timer, worker, generation=0;
    const medal=`<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 2 36 8V20Q36 30 20 38Q4 30 4 20V8Z" fill="none" stroke="currentColor" stroke-width="2"/>
      <path d="M20 8 23.3 15 31 16.2 25.5 21.4 26.8 29 20 25.3 13.2 29 14.5 21.4 9 16.2 16.7 15Z" fill="currentColor"/></svg>`;
    const flag=`<svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 25V4c6-4 10 5 17 1v12c-7 4-11-5-17-1"/></svg>`;
    view.innerHTML=`<div class="match-layout army-layout">
      <div class="match-stage"><div class="strategy-board army-map" role="group" aria-label="军棋棋盘"></div></div>
      <aside class="match-side army-panel">
        <div class="match-top"><span class="army-seal">${flag}</span>
          <div><small data-side></small><strong class="match-state" role="status"></strong></div>
          <button type="button" class="formation" data-setup>布阵</button>
        </div>
        <div class="army-modes" role="group" aria-label="军棋玩法">
          ${Object.entries(f.modes).map(([key,title])=>`<button type="button" data-army-mode="${key}">${title}</button>`).join('')}
        </div>
        <div class="match-difficulty">
          <div class="match-caption"><b>对手难度</b><span class="match-value"></span></div>
          <div class="segmented" role="group" aria-label="对手难度">
            ${levels.map(k=>`<button type="button" data-level="${k}">${strategy.levels[k]}</button>`).join('')}
          </div>
        </div>
        <div class="army-sides"></div>
        <div class="match-last" aria-live="polite"><small></small><strong></strong></div>
        <div class="match-actions">
          <button class="secondary-button" type="button" data-undo>悔棋</button>
          <button class="primary-button" type="button" data-restart>新一局</button>
        </div>
      </aside>
    </div>`;
    const surface=$('.army-map',view);
    const teamName=s=>f.colors[s]+'方';
    const who=p=>!p ? '' : p===99 ? '待翻棋子' : teamName(f.owner(p))+f.label(p);
    const myTurn=()=>!g.result && g.turn===f.player(g);
    const visible=()=>f.observe(g,f.player(g)).board;
    const where=i=>{
      const [x,y]=f.layout(mode).points[i];
      return String.fromCharCode(65+x)+(Math.floor(y)+1);
    };
    const prompt={
      open:'排掉蓝方三颗地雷，再夺军旗。',
      dark:'敌子隐藏，交战后亮明身份。',
      flip:'点背面翻一子，或移动已翻红子。',
      four:'红绿同盟，对抗蓝金。交战后亮子。',
      fourOpen:'红绿同盟，攻下蓝金两方军旗。'
    };
    const note=['','军旗不能移动。排尽敌雷后才能夺旗。','地雷不能移动，用工兵排雷或炸弹炸雷。','炸弹与交战棋子一起移除。','工兵能沿铁路转弯，排雷后可留在原位。'];
    function paint() {
      const map=f.layout(mode), b=visible(), me=f.player(g);
      const targets=new Set(selected<0 ? [] : moves.filter(m=>m.from===selected).map(m=>m.to));
      const mine=myTurn();
      cells.forEach((cell,i)=>{
        const p=b[i], s=f.owner(p), back=p===99 || f.rank(p)===13;
        const canFlip=p===99 && selected===-1;
        const target=targets.has(i);
        const selectable=s===me || target || canFlip;
        const place=map.tents.has(i) ? '行营' : map.forts.has(i) && mode!=='flip' ? '大本营' : '车站';
        cell.disabled=!mine || !selectable || (setup && s!==me);
        cell.className=[target ? 'possible' : '',target && p ? 'attack' : '',selected===i ? 'selected' : '',
          last?.from===i ? 'origin' : '',last?.to===i ? 'landed' : '',back ? 'face-down' : '',
          f.rank(p)===1 ? 'standard' : '',place==='大本营' ? 'fort' : ''].join(' ');
        cell.setAttribute('aria-label',where(i)+' '+place+' '+who(p)+(target ? ' 可落子' : ''));
        cell.setAttribute('aria-pressed',String(selected===i));
        if (cell.dataset.piece!==String(p)) {
          cell.dataset.piece=p;
          cell.dataset.seat=s;
          cell.innerHTML=p ? `<span>${back ? medal : f.label(p)}</span>` : '';
        }
      });
      const lens=$('.field-lens',surface);
      if (lens) lens.hidden=true;
      const win=g.result?.winner;
      $('.army-seal',view).dataset.seat=me;
      $('[data-side]',view).textContent=teamName(me)+' · 你'+(f.multi(mode) ? (g.alive[me^2] ? '　'+teamName(me^2)+' · 盟友' : '　盟友已出局') : '');
      $('.match-state',view).textContent=g.result ? (win===1 ? '你获胜了' : win===-1 ? '对方获胜' : '和棋') :
        setup ? '调整阵型' : !mine ? teamName(g.turn)+'思考中' :
        selected>=0 ? f.label(b[selected])+(targets.size ? ' · 选落点' : ' · 不可移动') :
        mode==='flip' && !g.ply ? '请翻第一子' : g.ply ? '轮到你走棋' : '你执红先行';
      const setupBtn=$('[data-setup]',view);
      setupBtn.hidden=!!g.ply || mode==='flip';
      setupBtn.textContent=setup ? '完成' : '布阵';
      setupBtn.setAttribute('aria-pressed',String(setup));
      $('.match-value',view).textContent='胜局 +'+window.CasinoCore.WIN_PRIZES.junqi[levels.indexOf(level)+1].toLocaleString('zh-CN');
      $$('[data-level],[data-army-mode]',view).forEach(btn=>{
        const on=btn.dataset.level===level || btn.dataset.armyMode===mode;
        btn.classList.toggle('is-active',on);
        btn.setAttribute('aria-pressed',String(on));
      });
      $('.army-sides',view).innerHTML=g.alive.map((alive,s)=>{
        const lost=g.losses[s].reduce((a,b)=>a+b,0);
        const role=s===me ? '你' : s%2===0 ? '盟友' : '对手';
        return `<div data-seat="${s}" class="${!alive ? 'out' : !g.result && g.turn===s ? 'active' : ''}">
          ${flag}<b>${teamName(s)}</b><small>${role}</small>
          <span>${alive ? (3-g.losses[s][2])+' 雷 · '+(25-lost)+' 子' : '已出局'}</span></div>`;
      }).join('');
      const tip=selected>=0 && (map.forts.has(selected) && mode!=='flip' && f.rank(b[selected])!==1 ?
        '进入大本营后不能移动。' : note[f.rank(b[selected])]);
      $('.match-last small',view).textContent=g.result ? '对局结束' : setup ? '布阵规则' :
        tip ? '走法提示' : last ? '第 '+g.ply+' 步' : f.modes[mode];
      $('.match-last strong',view).textContent=g.result?.text || notice || (setup ? '点两枚红子交换，完成后开始走棋。' :
        tip || last?.text || prompt[mode]);
      const undo=$('[data-undo]',view);
      undo.disabled=!mine || !rounds.length || setup;
      undo.title=f.secret(mode) || mode==='flip' ? '有新棋子亮明的回合不能悔棋' : '撤回上一轮';
      $('[data-restart]',view).textContent=g.result ? '再来一局' : '新一局';
    }
    function stop() {
      generation++;
      clearTimeout(timer);
      worker?.terminate();
      worker=null;
    }
    function resume() {
      stop();
      if (activeGame!=='junqi' || windowPaused || g.result || myTurn()) return;
      const id=generation, start=performance.now();
      worker=strategyTask({field:f.observe(g),level},reply=>{
        if (generation!==id) return;
        timer=setTimeout(()=>{
          if (generation!==id || activeGame!=='junqi' || windowPaused) return;
          const m=moves.find(x=>x.from===reply?.from && x.to===reply?.to);
          commit(m || moves[0]);
        },Math.max(0,(f.multi(mode) ? 370 : 300)-(performance.now()-start)));
      });
    }
    function commit(m) {
      stop();
      const before=visible(), prev=g;
      const actor=teamName(g.turn);
      if (myTurn()) rounds.push({g,last});
      g=f.advance(g,m);
      const after=visible();
      // 不允许通过悔棋反复翻查敌方。接管盟友后也不能撤回出局状态。
      if (m.flip || g.removed.length || (f.secret(mode) && (m.target || g.seen[m.to] && !prev.seen[m.from]))) rounds=[];
      let text;
      if (m.flip) text=actor+'翻出'+who(after[m.to]);
      else if (m.target) text=who(m.piece)+(m.result===m.piece ? '吃掉' : m.result ? '不敌' : '换掉')+who(m.target);
      else text=who(before[m.from])+'　'+where(m.from)+' → '+where(m.to);
      if (g.removed.length) text=g.removed.map(teamName).join('、')+'出局'+(g.removed.includes(0) && !g.result ? '，你接管绿方' : '');
      last={from:m.from,to:m.to,text};
      selected=-1;
      notice='';
      moves=f.actions(g);
      if (g.result) recordMatch('junqi/'+mode,level,g.result.winner,g.recent);
      if (g.result?.winner===1) {
        recordWinProgress('junqi',WIN_POINTS.gomoku[level],level==='master');
        Sound.win();
      } else if (g.result?.winner===-1) Sound.lose();
      else Sound.click();
      paint();
      resume();
    }
    function reset() {
      stop();
      g=f.start(mode,Math.random,mode==='open' ? strategy.initial('junqi') : undefined);
      setup=false; selected=-1; notice=''; last=null; rounds=[];
      moves=f.actions(g);
      const {art,xy,W,H}=fieldArt(mode);
      surface.classList.toggle('cross',f.multi(mode));
      surface.setAttribute('aria-label',f.modes[mode]+'棋盘');
      surface.innerHTML=art+`<div class="field-cells">${xy.map(([x,y],i)=>
        `<button type="button" data-cell="${i}" style="left:${x*100/W}%;top:${y*100/H}%"></button>`).join('')}</div>`+
        (f.multi(mode) ? '<div aria-hidden="true" class="field-lens" hidden><small></small><strong></strong></div>' : '');
      cells=$$('[data-cell]',surface);
      paint();
    }
    // 放大镜只使用已渲染的公开值，四国小棋子放大后不遮住相邻可点位置。
    function inspect(e) {
      const lens=$('.field-lens',surface);
      if (!lens) return;
      const cell=e.target.closest('[data-cell]');
      const value=Number(cell?.dataset.piece);
      lens.hidden=!value;
      if (!value) return;
      lens.dataset.seat=cell.dataset.seat;
      $('small',lens).textContent=teamName(f.owner(value))+' · '+where(Number(cell.dataset.cell));
      $('strong',lens).textContent=f.label(value);
    }
    surface.addEventListener('pointerover',inspect);
    surface.addEventListener('focusin',inspect);
    surface.addEventListener('pointerleave',()=>inspect({target:surface}));
    surface.addEventListener('focusout',()=>inspect({target:surface}));
    view.addEventListener('click',e=>{
      const btn=e.target.closest('button');
      if (!btn || btn.disabled || activeGame!=='junqi' || windowPaused) return;
      const data=btn.dataset;
      if (data.armyMode) {
        if (data.armyMode===mode) return;
        mode=data.armyMode;
        writeStorage(STORAGE.armyMode,mode);
        return reset();
      }
      if (data.level) {
        if (level===data.level) return;
        level=data.level;
        writeStorage(STORAGE.junqi,level);
        return reset();
      }
      if ('restart' in data) return reset();
      if (!myTurn()) return;
      notice='';
      if ('setup' in data && !g.ply && mode!=='flip') {
        setup=!setup;
        selected=-1;
        return paint();
      }
      if ('undo' in data && rounds.length) {
        ({g,last}=rounds.pop());
        selected=-1;
        moves=f.actions(g);
        return paint();
      }
      const i=Number(data.cell);
      if (!setup) {
        const m=moves.find(x=>x.from===selected && x.to===i);
        if (m) return commit(m);
      } else if (selected>=0 && selected!==i) {
        const next=f.swap(g,selected,i);
        if (next) {
          g=next;
          moves=f.actions(g);
          selected=-1;
        } else notice='旗在大本营，雷放后两排，炸弹不放前线。';
        return paint();
      }
      if (f.owner(g.board[i])===g.turn) {
        selected=selected===i ? -1 : i;
        Sound.click();
        paint();
      }
    });
    reset();
    return {stop,resume,level:()=>level,mode:()=>mode};
  }

  function attachStrategy(kind) {
    const view = $('#' + kind + 'View');
    const columns = 9;
    const levels = Object.keys(strategy.levels);
    const key = STORAGE[kind];
    let level = readStorage(key,'normal');
    if (!levels.includes(level)) level = 'normal';
    let board, turn, result, moves, snapshots, selected, log, history, quiet;
    let worker, timer, generation = 0;
    const opponent = '黑方';
    const reward = () => window.CasinoCore.WIN_PRIZES[kind][levels.indexOf(level)+1];
    const where = i => String.fromCharCode(65 + i%columns) + (Math.floor(i/columns)+1);
    const coordinate = i => where(i) + ' ' + (board[i] ? (board[i] > 0 ? '红方' : opponent) +
      strategy.name(kind,board[i]) : '空位');
    view.innerHTML = `<div class="match-layout">
      <div class="match-stage">
        <div class="strategy-board board-${kind}" role="group" aria-label="${library[kind]}棋盘">
          ${chessArt()}
          <div class="strategy-cells"></div>
        </div>
      </div>
      <aside class="match-side">
        <div class="match-top"><span class="match-sign">帅</span>
          <div><small>红方 · 你</small><strong class="match-state" role="status"></strong></div>
        </div>
        <div class="match-difficulty">
          <div class="match-caption"><b>对手难度</b><span class="match-value"></span></div>
          <div class="segmented" role="group" aria-label="对手难度">
            ${levels.map(k => `<button type="button" data-level="${k}">${strategy.levels[k]}</button>`).join('')}
          </div>
        </div>
        <div class="match-sides"></div>
        <div class="match-last"></div>
        <div class="match-actions">
          <button class="secondary-button" type="button" data-undo>悔棋</button>
          <button class="primary-button" type="button" data-restart>新一局</button>
        </div>
      </aside>
    </div>`;
    const grid = $('.strategy-cells',view);
    const cells = Array.from({length: 90}, (_,i) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.dataset.cell = i;
      grid.append(cell);
      return cell;
    });

    function paint() {
      const last = log.at(-1);
      const targets = moves.filter(m => m.from === selected).map(m => m.to);
      cells.forEach((cell,i) => {
        const p = board[i];
        const target = targets.includes(i);
        cell.className = [p > 0 ? 'red' : p < 0 ? 'enemy' : '', target ? 'possible' : '',
          selected === i ? 'selected' : '', last?.from === i ? 'origin' : '', last?.to === i ? 'landed' : ''].join(' ');
        cell.disabled = !!result || turn < 0 || (p <= 0 && !target);
        cell.setAttribute('aria-label', coordinate(i) + (target ? ' 可落子' : ''));
        cell.setAttribute('aria-pressed', String(selected === i));
        if (cell.dataset.piece !== String(p)) {
          cell.dataset.piece = p;
          cell.innerHTML = p ? `<span>${strategy.name(kind,p)}</span>` : '';
        }
      });
      const inCheck = strategy.checked(board,turn);
      const status = $('.match-state',view);
      status.textContent = result ? (result.winner > 0 ? '你获胜了' : result.winner < 0 ? '小白获胜' : '和棋') :
        turn < 0 ? (inCheck ? '将军 · 小白应将' : '小白思考中') :
        selected >= 0 ? strategy.name(kind,board[selected]) + (targets.length ? ' · 请选择落点' : ' · 不能移动') :
        inCheck ? '被将军，请应将' : log.length ? '轮到你走棋' : '你执红先行';
      $('.match-value',view).textContent = '胜局 +' + reward().toLocaleString('zh-CN');
      $$('[data-level]',view).forEach(btn => {
        const on = btn.dataset.level === level;
        btn.classList.toggle('is-active',on);
        btn.setAttribute('aria-pressed',String(on));
      });
      $('.match-sides',view).innerHTML = [1,-1].map(side => {
        const count = board.filter(v => v*side > 0).length;
        return `<div class="${turn === side && !result ? 'to-move' : ''}">
          <i class="${side === 1 ? 'red' : 'enemy'}"></i>
          <b>${side === 1 ? '你' : '小白'}</b>
          <span>${count+' 子'}</span></div>`;
      }).join('');
      const instruction = '选中红子，点击标记处走棋。';
      const detail = result ? result.text : last ? describe(last) : instruction;
      $('.match-last',view).innerHTML = `<small>${result ? '对局结束' : last ? '第 '+log.length+' 步' : '楚河汉界'}</small>
        <strong>${detail}</strong>`;
      $('[data-undo]',view).disabled = !!result || turn < 0 || log.length < 2;
      $('[data-restart]',view).textContent = result ? '再来一局' : '新一局';
    }

    function describe(m) {
      const actor = m.piece > 0 ? '你' : '小白';
      const a = strategy.name(kind,m.piece), b = strategy.name(kind,m.target);
      if (m.target) return actor+'的'+a + (m.result === m.piece ? '吃掉' + b :
        m.result ? '不敌' + b : '与'+b+'同归于尽');
      return actor+' · '+a+'　'+where(m.from)+' → '+where(m.to);
    }

    function stop() {
      generation++;
      clearTimeout(timer);
      worker?.terminate();
      worker = null;
    }
    function resume() {
      stop();
      if (windowPaused || activeGame !== kind || turn > 0 || result) return;
      const id = generation, start = performance.now();
      const args = [kind,board,turn,level,history];
      function receive(reply) {
        if (generation !== id) return;
        timer = setTimeout(() => {
          if (generation !== id || windowPaused || activeGame !== kind || turn !== -1) return;
          const move = moves.find(m => m.from === reply?.from && m.to === reply?.to);
          if (move) commit(move);
        },Math.max(0,280-(performance.now()-start)));
      }
      worker = strategyTask(args,receive);
    }
    function commit(m) {
      stop();
      snapshots.push({ board,quiet });
      board = strategy.play(board,m);
      turn *= -1;
      selected = -1;
      quiet = m.target ? 0 : quiet+1;
      history.push(strategy.key(board,turn));
      log.push(m);
      result = strategy.outcome(kind,board,turn,history,quiet);
      moves = result ? [] : strategy.legal(kind,board,turn);
      if (result) recordMatch(kind,level,result.winner,log);
      if (result?.winner === 1) {
        recordWinProgress(kind, WIN_POINTS.gomoku[level], level === 'master');
        Sound.win();
      } else if (result?.winner === -1) Sound.lose();
      else Sound.click();
      paint();
      resume();
    }
    function reset() {
      stop();
      board = strategy.initial(kind);
      turn = 1;
      selected = -1;
      result = null;
      moves = strategy.legal(kind,board,turn);
      quiet = 0;
      history = [strategy.key(board,turn)];
      snapshots = [];
      log = [];
      paint();
    }
    view.addEventListener('click', e => {
      const button = e.target.closest('button');
      if (!button || button.disabled || activeGame !== kind) return;
      if (button.dataset.level) {
        if (button.dataset.level === level) return;
        level = button.dataset.level;
        writeStorage(key,level);
        return reset();
      }
      if (button.hasAttribute('data-restart')) return reset();
      if (turn !== 1 || result) return;
      if (button.hasAttribute('data-undo') && log.length >= 2) {
        const snapshot = snapshots.at(-2);
        board = snapshot.board;
        quiet = snapshot.quiet;
        log.splice(-2);
        history.splice(-2);
        snapshots.splice(-2);
        moves = strategy.legal(kind,board,turn);
        selected = -1;
        return paint();
      }
      const i = Number(button.dataset.cell);
      const move = moves.find(m => m.from === selected && m.to === i);
      if (move) return commit(move);
      if (board[i] > 0) {
        selected = selected === i ? -1 : i;
        Sound.click();
        paint();
      }
    });
    reset();
    return { stop, resume, level: () => level };
  }

  const LEVEL_LABELS = {
    easy: '轻松随意',
    normal: '攻守平衡',
    hard: '步步紧逼',
    master: '大师 · 深度攻防'
  };

  const gomoku = {
    grid: Core.createBoard(),
    moves: [],
    turn: Core.BLACK,
    status: 'playing',
    lastMove: null,
    winningLine: null,
    placing: null,
    hover: null,
    difficulty: ['easy', 'normal', 'hard', 'master'].includes(readStorage(STORAGE.difficulty, 'normal'))
      ? readStorage(STORAGE.difficulty, 'normal')
      : 'normal',
    aiTimer: null,
    aiGeneration: 0,
    rafId: null
  };

  const geometry = { size: 0, margin: 0, cell: 0, dpr: 1 };
  let resizeFrame = null;

  function scheduleResize() {
    if (resizeFrame) return;
    resizeFrame = window.requestAnimationFrame(() => {
      resizeFrame = null;
      resizeBoard();
    });
  }

  function resizeBoard() {
    if (gomokuView.hidden) return;
    const rect = boardFrame.getBoundingClientRect();
    const size = Math.floor(rect.width);
    if (!size) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    boardCanvas.width = Math.round(size * dpr);
    boardCanvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const margin = size * 0.062;
    geometry.size = size;
    geometry.margin = margin;
    geometry.cell = (size - margin * 2) / (Core.SIZE - 1);
    geometry.dpr = dpr;
    drawBoard(performance.now());
  }

  function stonePosition(row, col) {
    return {
      x: geometry.margin + col * geometry.cell,
      y: geometry.margin + row * geometry.cell
    };
  }

  function drawBoardTexture(size) {
    const background = ctx.createLinearGradient(0, 0, size, size);
    background.addColorStop(0, '#f3c580');
    background.addColorStop(0.42, '#edb969');
    background.addColorStop(0.72, '#edbe77');
    background.addColorStop(1, '#d59a55');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size, size);

    const glow = ctx.createRadialGradient(
      size * 0.24,
      size * 0.16,
      0,
      size * 0.24,
      size * 0.16,
      size * 0.85
    );
    glow.addColorStop(0, 'rgba(255,247,213,.40)');
    glow.addColorStop(0.55, 'rgba(255,255,255,.12)');
    glow.addColorStop(1, 'rgba(123,78,32,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    for (let index = -4; index < 180; index += 1) {
      const base = index * size / 176;
      const arc = Math.sin(index * 0.23) * 3 + Math.sin(index * 0.07) * 6;
      ctx.beginPath();
      ctx.moveTo(0, base);
      ctx.bezierCurveTo(size * .38, base + arc, size * .72, base - arc, size, base + Math.cos(index * 0.16) * 6);
      ctx.strokeStyle = index % 3 === 0 ? 'rgba(255,252,224,.12)' : 'rgba(117,64,23,.075)';
      ctx.lineWidth = 0.5 + Math.abs(Math.sin(index * 3.1)) * 0.9;
      ctx.stroke();
    }
    ctx.restore();

    const vignette = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.3,
      size / 2,
      size / 2,
      size * 0.78
    );
    vignette.addColorStop(0, 'rgba(96,57,19,0)');
    vignette.addColorStop(1, 'rgba(96,57,19,.12)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, size, size);
  }

  function drawGrid() {
    const { size, margin, cell } = geometry;
    const end = size - margin;

    for (let index = 0; index < Core.SIZE; index += 1) {
      const position = margin + cell * index;
      const isEdge = index === 0 || index === Core.SIZE - 1;
      ctx.beginPath();
      ctx.strokeStyle = isEdge ? 'rgba(63, 39, 13, .75)' : 'rgba(69, 42, 18, .56)';
      ctx.lineWidth = isEdge ? Math.max(1, size * 0.0019) : Math.max(0.72, size * 0.0011);
      ctx.moveTo(margin, position);
      ctx.lineTo(end, position);
      ctx.moveTo(position, margin);
      ctx.lineTo(position, end);
      ctx.stroke();
    }

    const stars = [
      [3, 3],
      [3, 11],
      [7, 7],
      [11, 3],
      [11, 11]
    ];
    ctx.fillStyle = 'rgba(68, 44, 18, .62)';
    stars.forEach(([row, col]) => {
      const point = stonePosition(row, col);
      ctx.beginPath();
      ctx.arc(point.x, point.y, Math.max(1.7, cell * 0.1), 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawStone(x, y, radius, player, options) {
    const settings = options || {};
    const scale = settings.scale === undefined ? 1 : settings.scale;
    const alpha = settings.alpha === undefined ? 1 : settings.alpha;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    ctx.beginPath();
    ctx.arc(0, radius * 0.13, radius * 1.01, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(54, 34, 12, .24)';
    ctx.fill();

    const gradient = ctx.createRadialGradient(
      -radius * 0.36,
      -radius * 0.4,
      radius * 0.06,
      0,
      0,
      radius * 1.08
    );
    if (player === Core.BLACK) {
      gradient.addColorStop(0, '#78787e');
      gradient.addColorStop(0.28, '#3b3b40');
      gradient.addColorStop(0.68, '#151518');
      gradient.addColorStop(1, '#020203');
    } else {
      gradient.addColorStop(0, '#ffffff');
      gradient.addColorStop(0.46, '#f7f7f8');
      gradient.addColorStop(0.82, '#e1e1e5');
      gradient.addColorStop(1, '#c9c9d0');
    }

    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = gradient;
    ctx.fill();

    ctx.lineWidth = Math.max(0.7, radius * 0.045);
    ctx.strokeStyle =
      player === Core.BLACK ? 'rgba(255,255,255,.13)' : 'rgba(44,44,54,.14)';
    ctx.stroke();

    if (player === Core.BLACK) {
      const shine = ctx.createRadialGradient(
        -radius * 0.34,
        -radius * 0.4,
        0,
        -radius * 0.34,
        -radius * 0.4,
        radius * 0.55
      );
      shine.addColorStop(0, 'rgba(255,255,255,.2)');
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = shine;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    if (settings.last) {
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1.8, radius * 0.24), 0, Math.PI * 2);
      ctx.fillStyle =
        player === Core.BLACK ? 'rgba(255,255,255,.64)' : 'rgba(24,24,30,.4)';
      ctx.fill();
    }

    ctx.restore();
  }

  function drawWinningGlowLine() {
    const line = gomoku.winningLine;
    if (!line || line.length < 2) return;
    const start = stonePosition(line[0][0], line[0][1]);
    const end = stonePosition(line[line.length - 1][0], line[line.length - 1][1]);
    const { cell } = geometry;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.strokeStyle = 'rgba(10, 132, 255, .72)';
    ctx.lineWidth = Math.max(2, cell * 0.09);
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(10, 132, 255, .52)';
    ctx.shadowBlur = cell * 0.46;
    ctx.stroke();
    ctx.restore();
  }

  function drawWinningRings() {
    const line = gomoku.winningLine;
    if (!line) return;
    const { cell } = geometry;

    ctx.save();
    line.forEach(([row, col]) => {
      const point = stonePosition(row, col);
      ctx.beginPath();
      ctx.arc(point.x, point.y, cell * 0.475, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0, 113, 227, .72)';
      ctx.lineWidth = Math.max(1.2, cell * 0.045);
      ctx.stroke();
    });
    ctx.restore();
  }

  const boardSurface = document.createElement('canvas');
  function drawBoard(now) {
    const { size, cell } = geometry;
    if (!size) return;

    // 木纹和网格只在棋盘尺寸改变时重绘。
    if (boardSurface.width !== ctx.canvas.width || boardSurface.height !== ctx.canvas.height || boardSurface.logicalSize !== size) {
      drawBoardTexture(size);
      drawGrid();
      boardSurface.width = ctx.canvas.width;
      boardSurface.height = ctx.canvas.height;
      boardSurface.logicalSize = size;
      boardSurface.getContext('2d').drawImage(ctx.canvas, 0, 0);
    }
    ctx.drawImage(boardSurface, 0, 0, size, size);

    const canPreview =
      gomoku.status === 'playing' && gomoku.turn === Core.BLACK && gomoku.hover;
    if (canPreview) {
      const point = stonePosition(gomoku.hover.row, gomoku.hover.col);
      drawStone(point.x, point.y, cell * 0.43, Core.BLACK, { alpha: 0.2, scale: 0.96 });
    }

    if (gomoku.winningLine) drawWinningGlowLine();

    for (let row = 0; row < Core.SIZE; row += 1) {
      for (let col = 0; col < Core.SIZE; col += 1) {
        const player = gomoku.grid[row][col];
        if (!player) continue;
        const point = stonePosition(row, col);
        let scale = 1;

        if (
          gomoku.placing &&
          gomoku.placing.row === row &&
          gomoku.placing.col === col
        ) {
          const progress = Math.min(1, Math.max(0, (now - gomoku.placing.start) / 175));
          const overshoot = 1 + 2.2 * Math.pow(progress - 1, 3) + 1.2 * Math.pow(progress - 1, 2);
          scale = 0.2 + 0.8 * (progress < 1 ? Math.min(1.06, overshoot) : 1);
        }

        const isLast =
          gomoku.lastMove && gomoku.lastMove.row === row && gomoku.lastMove.col === col;
        drawStone(point.x, point.y, cell * 0.43, player, { scale, last: isLast });
      }
    }

    drawWinningRings();
  }

  function scheduleBoardDraw() {
    if (gomoku.rafId) return;
    gomoku.rafId = window.requestAnimationFrame((now) => {
      gomoku.rafId = null;
      drawBoard(now);
      if (gomoku.placing && now - gomoku.placing.start < 210) {
        scheduleBoardDraw();
      } else if (gomoku.placing) {
        gomoku.placing = null;
        drawBoard(now);
      }
    });
  }

  function cellFromPointer(event) {
    if (!geometry.size) return null;
    const rect = boardCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = ((event.clientX - rect.left) / rect.width) * geometry.size;
    const y = ((event.clientY - rect.top) / rect.height) * geometry.size;
    const col = Math.round((x - geometry.margin) / geometry.cell);
    const row = Math.round((y - geometry.margin) / geometry.cell);

    if (!Core.inBounds(row, col)) return null;
    const point = stonePosition(row, col);
    const tolerance = geometry.cell * 0.52;
    if (Math.abs(point.x - x) > tolerance || Math.abs(point.y - y) > tolerance) {
      return null;
    }
    return { row, col };
  }

  function updateBoardCursor(cell) {
    const playable =
      Boolean(cell) && gomoku.status === 'playing' && gomoku.turn === Core.BLACK;
    boardCanvas.style.cursor = playable ? 'pointer' : 'default';
  }

  function updateGomokuUI() {
    const status = gomoku.status;
    const finished = status === 'won' || status === 'lost' || status === 'draw';
    const thinking = status === 'thinking';

    if (winRecord.date !== localDateKey()) {
      winRecord = { date: localDateKey(), count: 0 };
    }

    thinkingChip.hidden = !thinking;
    boardFrame.classList.toggle('is-waiting', status !== 'playing');
    boardFrame.classList.toggle('is-over', finished);
    boardCanvas.style.cursor =
      status === 'playing' && gomoku.turn === Core.BLACK ? 'pointer' : 'default';

    if (status === 'playing') {
      boardStatus.textContent = '你的回合';
    } else if (thinking) {
      boardStatus.textContent = '小白思考中';
    } else if (status === 'won') {
      boardStatus.textContent = '你赢了';
    } else if (status === 'lost') {
      boardStatus.textContent = '小白胜';
    } else {
      boardStatus.textContent = '和棋';
    }

    turnStone.className = `mini-stone ${
      thinking || status === 'lost' ? 'white' : 'black'
    }`;

    moveBadge.textContent = finished
      ? `共 ${gomoku.moves.length} 手`
      : `第 ${gomoku.moves.length + 1} 手`;

    humanRow.classList.toggle(
      'is-active',
      status === 'playing' && gomoku.turn === Core.BLACK
    );
    aiRow.classList.toggle('is-active', thinking);

    if (status === 'won') {
      humanTurnLabel.textContent = '获胜';
      aiTurnLabel.textContent = '—';
    } else if (status === 'lost') {
      humanTurnLabel.textContent = '—';
      aiTurnLabel.textContent = '获胜';
    } else if (status === 'draw') {
      humanTurnLabel.textContent = '和棋';
      aiTurnLabel.textContent = '和棋';
    } else if (thinking) {
      humanTurnLabel.textContent = '等待';
      aiTurnLabel.textContent = '思考中';
    } else {
      humanTurnLabel.textContent = '落子中';
      aiTurnLabel.textContent = '等待';
    }

    const resultText = {
      playing: '进行中',
      thinking: '进行中',
      won: '你赢了',
      lost: '小白胜',
      draw: '和棋'
    }[status];
    resultBadge.textContent = resultText;
    resultBadge.className = 'result-badge';
    if (status === 'won') resultBadge.classList.add('is-win');
    if (status === 'lost') resultBadge.classList.add('is-loss');
    if (status === 'draw') resultBadge.classList.add('is-draw');


    moveStat.textContent = String(gomoku.moves.length);
    winStat.textContent = String(winRecord.count);

    undoButton.disabled =
      status !== 'playing' || gomoku.turn !== Core.BLACK || gomoku.moves.length < 2;
    restartGomokuButton.disabled = false;

    $$('#difficultyControl button').forEach((button) => {
      const isActive = button.dataset.level === gomoku.difficulty;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
    difficultyHint.textContent = LEVEL_LABELS[gomoku.difficulty];

    if (!finished) boardBanner.hidden = true;
  }

  function recordGomokuWin() {
    if (winRecord.date !== localDateKey()) {
      winRecord = { date: localDateKey(), count: 0 };
    }
    winRecord.count += 1;
    saveWinRecord(winRecord);
    recordWinProgress(
      'gomoku',
      WIN_POINTS.gomoku[gomoku.difficulty] || 10,
      gomoku.difficulty === 'master'
    );
  }

  function finishGomokuGame() {
    const status = gomoku.status;
    recordMatch('gomoku',gomoku.difficulty,status==='won' ? 1 : status==='lost' ? -1 : 0,gomoku.moves);
    if (status === 'won') {
      boardBanner.className = 'board-banner';
      bannerSymbol.textContent = '✦';
      bannerTitle.textContent = '五子连珠';
      bannerText.textContent = '你赢下了这一局';
      recordGomokuWin();
      Sound.win();
    } else if (status === 'lost') {
      boardBanner.className = 'board-banner is-loss';
      bannerSymbol.textContent = '○';
      bannerTitle.textContent = '小白胜出';
      bannerText.textContent = '调整思路，再来一局';
      Sound.lose();
    } else {
      boardBanner.className = 'board-banner is-draw';
      bannerSymbol.textContent = '=';
      bannerTitle.textContent = '势均力敌';
      bannerText.textContent = '棋盘已满，和棋';
      Sound.correct();
    }
    boardBanner.hidden = false;
    updateGomokuUI();
  }

  function commitMove(row, col, player) {
    gomoku.grid[row][col] = player;
    gomoku.moves.push({ row, col, player });
    gomoku.lastMove = { row, col };
    gomoku.hover = null;
    gomoku.placing = { row, col, player, start: performance.now() };
    Sound.stone(player);

    const win = Core.checkWin(gomoku.grid, row, col, player);
    let ended = false;

    if (win) {
      gomoku.status = player === Core.BLACK ? 'won' : 'lost';
      gomoku.winningLine = win.line;
      ended = true;
    } else if (Core.isBoardFull(gomoku.grid)) {
      gomoku.status = 'draw';
      gomoku.winningLine = null;
      ended = true;
    } else {
      gomoku.turn = player === Core.BLACK ? Core.WHITE : Core.BLACK;
      gomoku.status = 'playing';
    }

    if (ended) {
      finishGomokuGame();
    } else {
      updateGomokuUI();
    }
    scheduleBoardDraw();
    updateBoardCursor(null);
    return ended;
  }

  let searchWorker = null;

  function stopSearch() {
    gomoku.aiGeneration++;
    window.clearTimeout(gomoku.aiTimer);
    gomoku.aiTimer = null;
    searchWorker?.terminate();
    searchWorker = null;
  }

  function scheduleAIMove() {
    stopSearch();
    if (windowPaused || activeGame !== 'gomoku' || gomoku.status !== 'thinking') return;
    const generation = gomoku.aiGeneration;
    const valid = () => generation === gomoku.aiGeneration && !windowPaused &&
      activeGame === 'gomoku' && gomoku.status === 'thinking';
    // 搜索立即开始。只给秒算出的落子保留短暂的黑白交替间隔。
    const earliest = performance.now() + 160;
    function receive(move) {
      if (!valid()) return;
      gomoku.aiTimer = window.setTimeout(() => {
        if (!valid()) return;
        stopSearch();
        if (!move) {
          gomoku.status = 'draw';
          gomoku.winningLine = null;
          finishGomokuGame();
          return;
        }
        commitMove(move.row, move.col, Core.WHITE);
        updateBoardCursor(null);
        if (gomoku.status === 'playing') scheduleBoardDraw();
      }, Math.max(0, earliest - performance.now()));
    }
    function fallback() {
      if (valid()) receive(Core.chooseMove(gomoku.grid, Core.WHITE, gomoku.difficulty));
    }
    if (!window.Worker || !['hard', 'master'].includes(gomoku.difficulty)) {
      gomoku.aiTimer = window.setTimeout(fallback, 0);
      return;
    }
    let url;
    try {
      url = URL.createObjectURL(new Blob([Core.gomokuWorkerSource()], { type: 'text/javascript' }));
      searchWorker = new Worker(url);
      searchWorker.onmessage = event => receive(event.data);
      searchWorker.onerror = error => {
        error.preventDefault();
        fallback();
      };
      searchWorker.postMessage({ grid: gomoku.grid, difficulty: gomoku.difficulty });
    } catch {
      fallback();
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }

  function handleBoardClick(event) {
    if (gomoku.status !== 'playing' || gomoku.turn !== Core.BLACK) return;
    const cell = cellFromPointer(event);
    if (!cell || gomoku.grid[cell.row][cell.col] !== Core.EMPTY) return;

    gomoku.turn = Core.BLACK;
    const ended = commitMove(cell.row, cell.col, Core.BLACK);
    if (ended) return;

    gomoku.status = 'thinking';
    updateGomokuUI();
    updateBoardCursor(null);
    scheduleAIMove();
  }

  function handleBoardMove(event) {
    if (gomoku.status !== 'playing' || gomoku.turn !== Core.BLACK) {
      if (gomoku.hover) {
        gomoku.hover = null;
        scheduleBoardDraw();
      }
      updateBoardCursor(null);
      return;
    }

    const cell = cellFromPointer(event);
    const playable = cell && gomoku.grid[cell.row][cell.col] === Core.EMPTY;
    updateBoardCursor(playable ? cell : null);
    const nextHover = playable ? { row: cell.row, col: cell.col } : null;
    const changed =
      (!gomoku.hover && nextHover) ||
      (gomoku.hover && !nextHover) ||
      (gomoku.hover && nextHover && (gomoku.hover.row !== nextHover.row || gomoku.hover.col !== nextHover.col));

    if (changed) {
      gomoku.hover = nextHover;
      scheduleBoardDraw();
    }
  }

  function handleBoardLeave() {
    if (gomoku.hover) {
      gomoku.hover = null;
      scheduleBoardDraw();
    }
    updateBoardCursor(null);
  }

  function resetGomoku(options) {
    const settings = options || {};
    stopSearch();
    gomoku.grid = Core.createBoard();
    gomoku.moves = [];
    gomoku.turn = Core.BLACK;
    gomoku.status = 'playing';
    gomoku.lastMove = null;
    gomoku.winningLine = null;
    gomoku.placing = null;
    gomoku.hover = null;
    boardBanner.hidden = true;
    boardBanner.className = 'board-banner';
    updateGomokuUI();
    scheduleBoardDraw();

    if (settings.announce) {
      showToast('新对局开始，你执黑先行');
    }
  }

  function undoGomoku() {
    if (undoButton.disabled) return;
    stopSearch();

    for (let step = 0; step < 2 && gomoku.moves.length > 0; step += 1) {
      const move = gomoku.moves.pop();
      gomoku.grid[move.row][move.col] = Core.EMPTY;
    }

    gomoku.status = 'playing';
    gomoku.turn = Core.BLACK;
    gomoku.winningLine = null;
    gomoku.placing = null;
    gomoku.hover = null;
    gomoku.lastMove = gomoku.moves.length
      ? { row: gomoku.moves[gomoku.moves.length - 1].row, col: gomoku.moves[gomoku.moves.length - 1].col }
      : null;
    boardBanner.hidden = true;
    updateGomokuUI();
    scheduleBoardDraw();
    showToast('已悔棋，轮到你重新落子');
    Sound.click();
  }

  function changeDifficulty(level) {
    if (!LEVEL_LABELS[level] || level === gomoku.difficulty) return;
    gomoku.difficulty = level;
    writeStorage(STORAGE.difficulty, level);
    updateGomokuUI();
    resetGomoku();
    showToast(`难度切换为「${LEVEL_LABELS[level]}」，新对局开始`);
    Sound.click();
  }

  /* ------------------------------------------------------------------ */
  /* 2048 / 扫雷 / 数字华容道                                            */
  /* ------------------------------------------------------------------ */

  const TILE_SIZE = 4;
  const MINE_ICON = `
    <span class="cell-icon" aria-hidden="true">
      <svg viewBox="0 0 20 20" fill="none">
        <circle cx="10" cy="10" r="4.15" fill="currentColor"/>
        <path d="M10 1.9v3M10 15.1v3M1.9 10h3M15.1 10h3M4.4 4.4l2.1 2.1M13.5 13.5l2.1 2.1M15.6 4.4l-2.1 2.1M6.5 13.5l-2.1 2.1" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>
      </svg>
    </span>`;
  const FLAG_ICON = `
    <span class="cell-icon" aria-hidden="true">
      <svg viewBox="0 0 20 20" fill="none">
        <path d="M6.2 3.2v13.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M7 4.1h7.2l-1.9 3 1.9 3H7z" fill="currentColor"/>
      </svg>
    </span>`;

  function hideMiniResult(element) {
    if (!element) return;
    element.hidden = true;
    element.innerHTML = '';
  }

  function showMiniResult(element, options) {
    if (!element) return;
    const kind = options.kind || 'win';
    const icon = options.icon || (kind === 'win' ? '✓' : kind === 'lose' ? '×' : '✦');
    element.hidden = false;
    element.className = `mini-result is-${kind}`;
    element.innerHTML = `
      <span class="mini-result-icon" aria-hidden="true">${icon}</span>
      <span class="mini-result-copy">
        <strong></strong>
        <small></small>
      </span>
      <span class="mini-result-actions">
        <button class="mini-result-secondary" type="button" hidden></button>
        <button class="mini-result-button" type="button"></button>
      </span>`;
    element.querySelector('.mini-result-copy strong').textContent = options.title || '';
    element.querySelector('.mini-result-copy small').textContent = options.text || '';
    const primary = element.querySelector('.mini-result-button');
    primary.textContent = options.primaryLabel || '再来一局';
    primary.addEventListener('click', options.onPrimary || (() => {}));
    const secondary = element.querySelector('.mini-result-secondary');
    if (options.secondaryLabel) {
      secondary.hidden = false;
      secondary.textContent = options.secondaryLabel;
      secondary.addEventListener('click', options.onSecondary || (() => {}));
    }
  }

  /* 2048 ------------------------------------------------------------------ */

  function tilesTileClass(value) {
    if (value > 2048) return 'tile-super';
    return `tile-${value}`;
  }

  function tilesDigitClass(value) {
    const length = String(value).length;
    if (length >= 4) return 'len-4';
    if (length === 3) return 'len-3';
    return '';
  }

  function renderTiles(spawn) {
    if (!tilesGame) return;
    const spawnIndex = spawn ? spawn.row * TILE_SIZE + spawn.col : -1;
    const cells = [];
    for (let row = 0; row < TILE_SIZE; row += 1) {
      for (let col = 0; col < TILE_SIZE; col += 1) {
        const value = tilesGame.board[row][col];
        const index = row * TILE_SIZE + col;
        let tile = '';
        if (value > 0) {
          const isNew = index === spawnIndex ? ' is-new' : '';
          tile = `<div class="tile ${tilesTileClass(value)} ${tilesDigitClass(value)}${isNew}">${value}</div>`;
        }
        cells.push(`<div class="tile-cell">${tile}</div>`);
      }
    }
    tilesBoard.innerHTML = cells.join('');
  }

  function updateTilesUI() {
    if (!tilesGame) return;
    tilesScoreEl.textContent = String(tilesGame.score);
    tilesMovesEl.textContent = String(tilesGame.moves);
    tilesBestEl.textContent = String(tilesBestScore);
    tilesScoreBadge.innerHTML = `得分 <b>${tilesGame.score}</b>`;

    if (tilesGame.over) {
      tilesStatus.textContent = '本局结束';
      tilesStateBadge.textContent = '本局结束';
      tilesStateBadge.className = 'result-badge is-loss';
    } else if (tilesGame.won && !tilesWinAcknowledged) {
      tilesStatus.textContent = '2048 达成';
      tilesStateBadge.textContent = '已达成';
      tilesStateBadge.className = 'result-badge is-win';
    } else {
      tilesStatus.textContent = '继续挑战';
      tilesStateBadge.textContent = '进行中';
      tilesStateBadge.className = 'result-badge';
    }
  }

  function bumpTilesScore() {
    tilesScoreEl.classList.remove('is-bumped');
    void tilesScoreEl.offsetWidth;
    tilesScoreEl.classList.add('is-bumped');
    window.setTimeout(() => tilesScoreEl.classList.remove('is-bumped'), 320);
  }

  function nudgeTilesBoard() {
    tilesBoard.classList.remove('is-blocked');
    void tilesBoard.offsetWidth;
    tilesBoard.classList.add('is-blocked');
    window.setTimeout(() => tilesBoard.classList.remove('is-blocked'), 260);
  }

  function resetTilesRound(announce) {
    if (!tilesGame) return;
    hideMiniResult(tilesResult);
    tilesGame.reset();
    tilesWinAcknowledged = false;
    renderTiles();
    updateTilesUI();
    if (announce) showToast('新一局开始，滑动合并吧');
  }

  function showTilesWin() {
    recordWinProgress('tiles2048', 45, false);
    showMiniResult(tilesResult, {
      kind: 'win',
      icon: '✓',
      title: '2048 达成！',
      text: `本局得分 ${tilesGame.score}`,
      primaryLabel: '新一局',
      onPrimary: () => resetTilesRound(true),
      secondaryLabel: '继续玩',
      onSecondary: () => {
        tilesWinAcknowledged = true;
        if (tilesGame.over) {
          showTilesOver();
        } else {
          hideMiniResult(tilesResult);
          updateTilesUI();
        }
      }
    });
    Sound.win();
    updateTilesUI();
  }

  function showTilesOver() {
    showMiniResult(tilesResult, {
      kind: 'lose',
      icon: '×',
      title: '没有可移动的方块了',
      text: `本局得分 ${tilesGame.score}`,
      primaryLabel: '再来一局',
      onPrimary: () => resetTilesRound(true)
    });
    Sound.lose();
    updateTilesUI();
  }

  function moveTiles(direction) {
    if (!tilesGame || activeGame !== 'tiles') return;
    if (!tilesResult.hidden && !tilesWinAcknowledged) return;
    if (tilesGame.over) return;
    const result = tilesGame.move(direction);
    if (!result.moved) {
      nudgeTilesBoard();
      return;
    }

    if (tilesGame.score > tilesBestScore) {
      tilesBestScore = tilesGame.score;
      writeStorage(STORAGE.tilesBest, String(tilesBestScore));
    }
    renderTiles(result.spawn);
    updateTilesUI();
    if (result.gained > 0) {
      bumpTilesScore();
      Sound.tile(true);
    } else {
      Sound.tile(false);
    }

    if (result.won && !tilesWinAcknowledged) {
      showTilesWin();
    } else if (result.over) {
      showTilesOver();
    }
  }

  /* 扫雷 ------------------------------------------------------------------ */

  function renderMines() {
    if (!minesGame) return;
    minesBoard.style.setProperty('--cols', String(minesGame.cols));
    minesBoard.classList.toggle('is-dense', minesGame.cols >= 16);
    const cells = [];
    for (let row = 0; row < minesGame.rows; row += 1) {
      for (let col = 0; col < minesGame.cols; col += 1) {
        const index = row * minesGame.cols + col;
        const isMine = minesGame.mines[row][col];
        const isRevealed = minesGame.revealed[row][col];
        const isFlagged = minesGame.flags[row][col];
        const classes = ['mine-cell'];
        let content = '';
        let label = `第 ${row + 1} 行第 ${col + 1} 列`;

        if (isRevealed) {
          classes.push('revealed');
          const count = minesGame.adjacentMines(row, col);
          if (count > 0) {
            classes.push(`n${count}`);
            content = String(count);
            label += `，周围有 ${count} 颗雷`;
          } else {
            label += '，安全';
          }
        } else if (minesGame.over) {
          classes.push('revealed');
          if (isMine) {
            classes.push('mine');
            content = MINE_ICON;
            label += '，地雷';
          } else if (isFlagged) {
            classes.push('wrong');
            content = FLAG_ICON;
            label += '，插错旗';
          }
          if (minesGame.exploded && minesGame.exploded[0] === row && minesGame.exploded[1] === col) {
            classes.push('exploded');
            content = MINE_ICON;
          }
        } else if (isFlagged) {
          classes.push('flagged');
          content = FLAG_ICON;
          label += '，已插旗';
        }

        cells.push(
          `<button class="${classes.join(' ')}" type="button" data-index="${index}" aria-label="${label}">${content}</button>`
        );
      }
    }
    minesBoard.innerHTML = cells.join('');
  }

  function updateMinesUI() {
    if (!minesGame) return;
    const best = minesBest[minesLevel];
    minesTimer.textContent = formatClock(minesElapsed);
    minesRemaining.textContent = String(Math.max(0, minesGame.mineCount - minesGame.flagCount));
    minesBestEl.textContent = typeof best === 'number' ? formatClock(best) : '—';
    minesLevelHint.textContent = `${minesGame.rows} × ${minesGame.cols} · ${minesGame.mineCount} 雷`;

    if (minesGame.over && minesGame.won) {
      minesStatus.textContent = '排雷完成';
      minesStateBadge.textContent = '你赢了';
      minesStateBadge.className = 'result-badge is-win';
    } else if (minesGame.over) {
      minesStatus.textContent = '踩到地雷了';
      minesStateBadge.textContent = '踩雷了';
      minesStateBadge.className = 'result-badge is-loss';
    } else if (minesGame.started) {
      minesStatus.textContent = '排雷中';
      minesStateBadge.textContent = '进行中';
      minesStateBadge.className = 'result-badge';
    } else {
      minesStatus.textContent = '等待第一格';
      minesStateBadge.textContent = '等待开始';
      minesStateBadge.className = 'result-badge';
    }

    $$('#minesDifficulty button').forEach((button) => {
      const isActive = button.dataset.level === minesLevel;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  // 计入有效游玩时长。保留不足一秒的部分，反复收起不会凭空增减秒数。
  function playClock(key, display) {
    let started = false;
    let elapsed = 0;
    let since = null;
    let lastShown = 0;
    let interval;
    function tick() {
      const seconds = Math.floor((elapsed + performance.now() - since) / 1000);
      if (seconds !== lastShown) display(seconds);
      lastShown = seconds;
    }
    function sync() {
      if (started && activeGame === key && !windowPaused) {
        if (since !== null) return;
        since = performance.now();
        interval = window.setInterval(tick, 200);
      } else if (since !== null) {
        elapsed += performance.now() - since;
        since = null;
        window.clearInterval(interval);
        display(Math.floor(elapsed / 1000));
      }
    }
    return {
      start() {
        if (started) return;
        started = true;
        lastShown = 0;
        elapsed = 0;
        sync();
      },
      stop() {
        started = false;
        sync();
      },
      sync
    };
  }

  let hostHidden = false;
  let windowPaused = document.hidden;
  const minesClock = playClock('mines', seconds => {
    minesElapsed = seconds;
    minesTimer.textContent = formatClock(seconds);
  });
  const puzzleClock = playClock('puzzle', seconds => {
    puzzleElapsed = seconds;
    puzzleTimer.textContent = formatClock(seconds);
  });

  function syncWindowVisibility() {
    // WebView2 托盘隐藏时可能仍报告 visible，两个来源都恢复后再继续。
    const paused = hostHidden || document.hidden;
    if (paused === windowPaused) return;
    windowPaused = paused;
    if (paused) matchViews[activeGame]?.stop();
    else matchViews[activeGame]?.resume();
    minesClock.sync();
    puzzleClock.sync();
    if (activeGame==='pool') {
      if (paused) clearPoolAiTimer();
      else schedulePoolAi();
    }
    if (activeGame === 'gomoku' && gomoku.status === 'thinking') {
      if (paused) stopSearch();
      else scheduleAIMove();
    }
  }

  function resetMinesRound(announce) {
    if (!minesGame) return;
    minesClock.stop();
    minesElapsed = 0;
    hideMiniResult(minesResult);
    minesGame.reset();
    minesTimer.textContent = '00:00';
    renderMines();
    updateMinesUI();
    if (announce) showToast(`新一局开始：${Core.MINE_LEVELS[minesLevel].label}模式`);
  }

  function finishMines(won) {
    minesClock.stop();
    let record = false;
    if (won) {
      const previous = minesBest[minesLevel];
      record = typeof previous !== 'number' || minesElapsed < previous;
      if (record) {
        minesBest[minesLevel] = minesElapsed;
        writeStorage(STORAGE.minesBest, JSON.stringify(minesBest));
      }
      recordWinProgress(
        'mines',
        WIN_POINTS.mines[minesLevel] || 15,
        minesLevel === 'hard' || minesLevel === 'master'
      );
      Sound.win();
    } else {
      Sound.lose();
    }
    renderMines();
    updateMinesUI();
    showMiniResult(minesResult, {
      kind: won ? 'win' : 'lose',
      icon: won ? '✓' : '×',
      title: won ? '排雷完成' : '踩到地雷了',
      text: won ? `用时 ${formatClock(minesElapsed)}${record ? ' · 新纪录' : ''}` : '这局先到这里，再来一次。',
      primaryLabel: '再来一局',
      onPrimary: () => resetMinesRound(true)
    });
  }

  function handleMinesReveal(index) {
    if (!minesGame || minesGame.over) return;
    const row = Math.floor(index / minesGame.cols);
    const col = index % minesGame.cols;
    if (minesGame.revealed[row][col]) {
      const chord = minesGame.chord(row, col);
      if (chord.ok) {
        Sound.click();
        if (chord.status === 'lost') {
          finishMines(false);
          return;
        }
        if (chord.status === 'won') {
          finishMines(true);
          return;
        }
        renderMines();
        updateMinesUI();
      }
      return;
    }

    const result = minesGame.reveal(row, col);
    if (!result.ok) return;
    if (minesGame.started && !minesGame.over) minesClock.start();
    Sound.click();
    if (result.status === 'lost') {
      finishMines(false);
      return;
    }
    if (result.status === 'won') {
      finishMines(true);
      return;
    }
    renderMines();
    updateMinesUI();
  }

  function toggleMinesFlag(index) {
    if (!minesGame || minesGame.over) return;
    const row = Math.floor(index / minesGame.cols);
    const col = index % minesGame.cols;
    const result = minesGame.toggleFlag(row, col);
    if (!result.ok) {
      if (result.limit) showToast('旗子已经用完了');
      return;
    }
    Sound.click();
    renderMines();
    updateMinesUI();
  }

  function changeMinesLevel(level) {
    if (!Core.MINE_LEVELS[level] || level === minesLevel) return;
    minesLevel = level;
    writeStorage(STORAGE.minesLevel, level);
    minesGame = new Core.Minesweeper({ level });
    resetMinesRound(false);
    showToast(`扫雷难度：${Core.MINE_LEVELS[level].label}`);
    Sound.click();
  }

  /* 数字华容道 ------------------------------------------------------------ */

  function renderPuzzle() {
    if (!puzzleGame) return;
    const size = puzzleGame.size;
    puzzleBoard.className = `puzzle-board size-${size}`;
    puzzleBoard.style.setProperty('--size', String(size));
    const cells = [];
    for (let index = 0; index < puzzleGame.tiles.length; index += 1) {
      const value = puzzleGame.tiles[index];
      if (value === 0) {
        cells.push('<div class="puzzle-blank" aria-hidden="true"></div>');
      } else {
        const placed = value === index + 1 ? ' is-placed' : '';
        cells.push(
          `<button class="puzzle-tile${placed}" type="button" data-index="${index}" aria-label="数字 ${value}">${value}</button>`
        );
      }
    }
    puzzleBoard.innerHTML = cells.join('');
  }

  function updatePuzzleUI() {
    if (!puzzleGame) return;
    const best = puzzleBest[puzzleSize];
    puzzleMovesEl.textContent = String(puzzleGame.moves);
    puzzleBestEl.textContent = typeof best === 'number' ? String(best) : '—';
    puzzleSizeHint.textContent = `${puzzleSize} × ${puzzleSize} · ${puzzleSize * puzzleSize - 1} 数字`;
    puzzleTimer.textContent = formatClock(puzzleElapsed);

    if (puzzleGame.solved) {
      puzzleStatus.textContent = '完成';
      puzzleStateBadge.textContent = '已完成';
      puzzleStateBadge.className = 'result-badge is-win';
    } else if (puzzleGame.started) {
      puzzleStatus.textContent = '滑动中';
      puzzleStateBadge.textContent = '进行中';
      puzzleStateBadge.className = 'result-badge';
    } else {
      puzzleStatus.textContent = '准备开始';
      puzzleStateBadge.textContent = '进行中';
      puzzleStateBadge.className = 'result-badge';
    }

    $$('#puzzleSizeControl button').forEach((button) => {
      const isActive = Number(button.dataset.size) === puzzleSize;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  function resetPuzzleRound(announce) {
    if (!puzzleGame) return;
    puzzleClock.stop();
    puzzleElapsed = 0;
    hideMiniResult(puzzleResult);
    puzzleGame.reset();
    puzzleTimer.textContent = '00:00';
    renderPuzzle();
    updatePuzzleUI();
    if (announce) showToast('已经重新打乱，开始滑动吧');
  }

  function finishPuzzle() {
    puzzleClock.stop();
    const previous = puzzleBest[puzzleSize];
    const record = typeof previous !== 'number' || puzzleGame.moves < previous;
    if (record) {
      puzzleBest[puzzleSize] = puzzleGame.moves;
      writeStorage(STORAGE.puzzleBest, JSON.stringify(puzzleBest));
    }
    recordWinProgress('puzzle', puzzleSize === 6 ? 90 : puzzleSize === 5 ? 70 : puzzleSize === 4 ? 35 : 15, puzzleSize === 6);
    Sound.win();
    renderPuzzle();
    updatePuzzleUI();
    showMiniResult(puzzleResult, {
      kind: 'win',
      icon: '✓',
      title: '数字全部归位',
      text: `${puzzleGame.moves} 步 · ${formatClock(puzzleElapsed)}${record ? ' · 新纪录' : ''}`,
      primaryLabel: '再来一局',
      onPrimary: () => resetPuzzleRound(true)
    });
  }

  function movePuzzleTile(index) {
    if (!puzzleGame || puzzleGame.solved) return;
    const wasStarted = puzzleGame.started;
    const result = puzzleGame.moveTile(index);
    if (!result.moved) return;
    if (!wasStarted) puzzleClock.start();
    Sound.tile(false);
    renderPuzzle();
    updatePuzzleUI();
    if (result.solved) finishPuzzle();
  }

  function movePuzzleBlank(direction) {
    if (!puzzleGame || puzzleGame.solved) return;
    const wasStarted = puzzleGame.started;
    const result = puzzleGame.moveBlank(direction);
    if (!result.moved) return;
    if (!wasStarted) puzzleClock.start();
    Sound.tile(false);
    renderPuzzle();
    updatePuzzleUI();
    if (result.solved) finishPuzzle();
  }

  function changePuzzleSize(size) {
    if (![3, 4, 5, 6].includes(size) || size === puzzleSize) return;
    puzzleSize = size;
    writeStorage(STORAGE.puzzleSize, String(size));
    puzzleGame = new Core.SlidingPuzzle({ size });
    resetPuzzleRound(false);
    showToast(`棋盘切换为 ${size} × ${size}`);
    Sound.click();
  }

  /* ------------------------------------------------------------------ */
  /* 小说阅读                                                            */
  /* ------------------------------------------------------------------ */

  const READER_DB_NAME = 'leisure-reader';
  const READER_DB_VERSION = 1;

  function openReaderDb() {
    if (readerDbPromise) return readerDbPromise;
    readerDbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('当前环境不支持本地书架存储。'));
        return;
      }
      const request = window.indexedDB.open(READER_DB_NAME, READER_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('books')) {
          db.createObjectStore('books', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('contents')) {
          db.createObjectStore('contents', { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('书架打开失败。'));
    });
    return readerDbPromise;
  }

  function readerDbRequest(storeName, mode, operation) {
    return openReaderDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const store = tx.objectStore(storeName);
          let request;
          try {
            request = operation(store);
          } catch (error) {
            reject(error);
            return;
          }
          tx.onabort = () => reject(tx.error || new Error('书架操作被中止。'));
          if (request) {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          } else {
            tx.oncomplete = () => resolve();
          }
        })
    );
  }

  function getAllReaderBooks() {
    return readerDbRequest('books', 'readonly', (store) => store.getAll()).then((books) =>
      Array.isArray(books) ? books : []
    );
  }

  function getReaderContent(id) {
    return readerDbRequest('contents', 'readonly', (store) => store.get(id));
  }

  function putReaderMeta(meta) {
    return readerDbRequest('books', 'readwrite', (store) => store.put(meta));
  }

  function putReaderBook(meta, content) {
    return openReaderDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(['books', 'contents'], 'readwrite');
          tx.objectStore('books').put(meta);
          tx.objectStore('contents').put(content);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('写入书架失败。'));
          tx.onabort = () => reject(tx.error || new Error('写入书架被中止。'));
        })
    );
  }

  function removeReaderBook(id) {
    return openReaderDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(['books', 'contents'], 'readwrite');
          tx.objectStore('books').delete(id);
          tx.objectStore('contents').delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('删除书籍失败。'));
          tx.onabort = () => reject(tx.error || new Error('删除书籍被中止。'));
        })
    );
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatFileSize(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function readerBookPalette(id) {
    const palettes = [
      ['#6f8cff', '#253575'],
      ['#f0a45d', '#8d3e27'],
      ['#55c6a8', '#126554'],
      ['#b394ff', '#4d358f'],
      ['#f08fa9', '#7a294d'],
      ['#7bb9e8', '#214f79'],
      ['#c2a46a', '#5d4524'],
      ['#8ebc77', '#36572f']
    ];
    let hash = 0;
    const value = String(id);
    for (let index = 0; index < value.length; index += 1) {
      hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
    }
    return palettes[hash % palettes.length];
  }

  function normalizeReaderText(text) {
    return String(text || '')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n');
  }

  function decodeReaderBuffer(buffer, forcedEncoding) {
    const bytes = new Uint8Array(buffer);
    if (!bytes.length) {
      return { text: '', encoding: 'utf-8' };
    }

    if (!forcedEncoding || forcedEncoding === 'auto') {
      if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        return {
          text: new TextDecoder('utf-8').decode(buffer),
          encoding: 'utf-8'
        };
      }
      if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        return {
          text: new TextDecoder('utf-16le').decode(buffer),
          encoding: 'utf-16le'
        };
      }
      if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        return {
          text: new TextDecoder('utf-16be').decode(buffer),
          encoding: 'utf-16be'
        };
      }

      try {
        const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
        if (utf8.indexOf('\uFFFD') === -1) {
          return { text: utf8, encoding: 'utf-8' };
        }
      } catch (error) {
        /* Try the next encoding. */
      }

      try {
        return {
          text: new TextDecoder('gb18030').decode(buffer),
          encoding: 'gb18030'
        };
      } catch (error) {
        return {
          text: new TextDecoder('utf-8').decode(buffer),
          encoding: 'utf-8'
        };
      }
    }

    try {
      return {
        text: new TextDecoder(forcedEncoding).decode(buffer),
        encoding: forcedEncoding
      };
    } catch (error) {
      return decodeReaderBuffer(buffer, 'auto');
    }
  }

  function looksLikeChapterTitle(line) {
    const value = line.trim();
    if (!value || value.length > 44) return false;
    return /^(?:第\s*[〇零一二三四五六七八九十百千万两0-9]+\s*[章节回卷部篇集](?:\s*[：:·.、—-]?\s*.*)?|序章(?:\s*.*)?|楔子(?:\s*.*)?|前言(?:\s*.*)?|引子(?:\s*.*)?|后记(?:\s*.*)?|尾声(?:\s*.*)?|番外(?:\s*.*)?|Chapter\s+\d+(?:\s*.*)?)$/i.test(
      value
    );
  }

  function parseReaderChapters(text) {
    const lines = text.split('\n');
    const chapters = [];
    let offset = 0;
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (looksLikeChapterTitle(line)) {
        chapters.push({ title: line.trim(), start: offset });
      }
      offset += line.length + 1;
    }

    if (chapters.length >= 2) {
      if (chapters[0].start > 0 && text.slice(0, chapters[0].start).trim()) {
        chapters.unshift({ title: '开始', start: 0 });
      }
      for (let index = 0; index < chapters.length; index += 1) {
        chapters[index].end = index + 1 < chapters.length ? chapters[index + 1].start : text.length;
      }
      return chapters;
    }

    if (chapters.length === 1 && chapters[0].start > 0 && text.slice(0, chapters[0].start).trim()) {
      const first = chapters[0];
      chapters.unshift({ title: '开始', start: 0, end: first.start });
      first.end = text.length;
      return chapters;
    }

    if (chapters.length === 1 && text.length < 50000) {
      chapters[0].end = text.length;
      return chapters;
    }

    const chunks = [];
    const chunkSize = 12000;
    let cursor = 0;
    let number = 1;
    while (cursor < text.length) {
      let end = Math.min(text.length, cursor + chunkSize);
      if (end < text.length) {
        const newline = text.indexOf('\n', end);
        if (newline !== -1 && newline - end < 1800) end = newline + 1;
      }
      chunks.push({
        title: chapters.length === 1 && number === 1 ? chapters[0].title : `第 ${number} 节`,
        start: cursor,
        end
      });
      cursor = end;
      number += 1;
    }
    return chunks.length ? chunks : [{ title: '全文', start: 0, end: text.length }];
  }

  function makeReaderMeta(file, text, encoding, chapters) {
    const now = Date.now();
    const id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return {
      id,
      title: file.name.replace(/\.txt$/i, '') || '未命名书籍',
      fileName: file.name,
      size: file.size,
      createdAt: now,
      lastReadAt: now,
      chapterCount: chapters.length,
      encoding,
      progress: { chapterIndex: 0, scrollRatio: 0, percent: 0 }
    };
  }

  async function importReaderFile(file) {
    if (!file) return null;
    const isText = /\.txt$/i.test(file.name) || file.type === 'text/plain';
    if (!isText) {
      showToast('目前只支持 TXT 文档');
      return null;
    }
    if (file.size > 80 * 1024 * 1024) {
      showToast('文件太大了，请选择 80 MB 以内的 TXT');
      return null;
    }

    readerImportButton.disabled = true;
    readerEmptyImport.disabled = true;
    showToast('正在导入 TXT…');
    try {
      const buffer = await file.arrayBuffer();
      const decoded = decodeReaderBuffer(buffer, 'auto');
      const text = normalizeReaderText(decoded.text);
      if (!text.trim()) {
        showToast('这个文件没有可读取的文字');
        return null;
      }
      const chapters = parseReaderChapters(text);
      const meta = makeReaderMeta(file, text, decoded.encoding, chapters);
      const content = {
        id: meta.id,
        text,
        raw: buffer,
        chapters,
        encoding: decoded.encoding
      };
      await putReaderBook(meta, content);
      readerBooks.push(meta);
      readerBooks.sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0));
      renderReaderShelf();
      showToast(`《${meta.title}》已加入书架`);
      return meta;
    } catch (error) {
      console.error(error);
      showToast('导入失败，请换一个 TXT 试试');
      return null;
    } finally {
      readerImportButton.disabled = false;
      readerEmptyImport.disabled = false;
      readerFileInput.value = '';
    }
  }

  async function importReaderFiles(fileList) {
    const files = Array.from(fileList || []).filter((file) => file);
    if (!files.length) return;
    let lastBook = null;
    for (let index = 0; index < files.length; index += 1) {
      const book = await importReaderFile(files[index]);
      if (book) lastBook = book;
    }
    if (files.length === 1 && lastBook) {
      await openReaderBook(lastBook.id);
    }
  }

  function renderReaderShelf() {
    const books = readerBooks.slice().sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0));
    readerBookCount.textContent = String(books.length);
    readerLastBook.textContent = books.length ? books[0].title : '—';

    if (!books.length) {
      readerBooksEl.innerHTML = '';
      readerBooksEl.hidden = true;
      readerEmpty.hidden = false;
      return;
    }

    readerEmpty.hidden = true;
    readerBooksEl.hidden = false;
    readerBooksEl.innerHTML = books
      .map((book) => {
        const palette = readerBookPalette(book.id);
        const progress = book.progress || {};
        const percent = Math.max(0, Math.min(100, Math.round(progress.percent || 0)));
        return `
          <article class="reader-book" data-book-id="${escapeHtml(book.id)}" role="button" tabindex="0" aria-label="打开《${escapeHtml(book.title)}》">
            <button class="reader-book-delete" type="button" data-delete-book="${escapeHtml(book.id)}" aria-label="删除《${escapeHtml(book.title)}》">×</button>
            <div class="reader-book-cover" style="--cover-a:${palette[0]};--cover-b:${palette[1]}">
              <strong>${escapeHtml(book.title)}</strong>
              <small>TXT · ${formatFileSize(book.size)}</small>
            </div>
            <div class="reader-book-meta">
              <strong>${escapeHtml(book.title)}</strong>
              <small>第 ${Math.min((progress.chapterIndex || 0) + 1, book.chapterCount || 1)} / ${book.chapterCount || 1} 章 · ${percent}%</small>
              <div class="reader-book-progress"><i style="width:${percent}%"></i></div>
            </div>
          </article>`;
      })
      .join('');
  }

  function updateReaderPanelState() {
    if (!readerActiveBook || !readerContentData) return;
    const chapters = readerContentData.chapters || [];
    const total = Math.max(1, chapters.length);
    const percent = Math.min(100, Math.round(((readerChapterIndex + readerScrollRatio) / total) * 100));
    readerProgressBar.style.width = `${percent}%`;
    readerProgressText.textContent = `第 ${readerChapterIndex + 1} / ${total} 章 · ${percent}%`;
    readerPrev.disabled = readerChapterIndex <= 0;
    readerNext.disabled = readerChapterIndex >= total - 1;
    readerTocList.querySelectorAll('.reader-toc-item').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.chapterIndex) === readerChapterIndex);
    });
  }

  function renderReaderToc() {
    if (!readerContentData) return;
    const chapters = readerContentData.chapters || [];
    readerTocList.innerHTML = chapters
      .map(
        (chapter, index) =>
          `<button type="button" class="reader-toc-item" data-chapter-index="${index}">${escapeHtml(chapter.title)}</button>`
      )
      .join('');
    updateReaderPanelState();
  }

  function applyReaderSettings() {
    const settings = readerSettings || {};
    const fontSize = Number(settings.fontSize) || 19;
    const lineHeight = Number(settings.lineHeight) || 1.9;
    const width = Number(settings.width) || 720;
    const theme = ['paper', 'white', 'dark'].includes(settings.theme) ? settings.theme : 'paper';
    readerOverlay.classList.remove('theme-paper', 'theme-white', 'theme-dark');
    readerOverlay.classList.add(`theme-${theme}`);
    readerOverlay.style.setProperty('--reader-font-size', `${fontSize}px`);
    readerOverlay.style.setProperty('--reader-line-height', String(lineHeight));
    readerOverlay.style.setProperty('--reader-width', `${width}px`);
    readerFontSize.value = String(fontSize);
    readerLineHeight.value = String(lineHeight);
    readerWidth.value = String(width);
    readerFontSizeValue.textContent = String(fontSize);
    readerLineHeightValue.textContent = String(lineHeight);
    readerWidthValue.textContent = String(width);
    readerThemeButtons.querySelectorAll('button').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.theme === theme);
    });
  }

  function saveReaderSettings() {
    writeStorage(STORAGE.readerSettings, JSON.stringify(readerSettings));
  }

  function updateReaderProgressFromScroll() {
    if (!readerActiveBook || !readerContentData) return;
    const maxScroll = Math.max(1, readerContentWrap.scrollHeight - readerContentWrap.clientHeight);
    readerScrollRatio = Math.max(0, Math.min(1, readerContentWrap.scrollTop / maxScroll));
    updateReaderPanelState();
    scheduleReaderProgressSave();
  }

  function updateReaderProgressMeta() {
    if (!readerActiveBook || !readerContentData) return;
    const total = Math.max(1, readerContentData.chapters.length);
    const percent = Math.min(
      100,
      Math.round(((readerChapterIndex + readerScrollRatio) / total) * 100)
    );
    readerActiveBook.progress = {
      chapterIndex: readerChapterIndex,
      scrollRatio: readerScrollRatio,
      percent
    };
    readerActiveBook.lastReadAt = Date.now();
  }

  function scheduleReaderProgressSave() {
    if (!readerActiveBook) return;
    updateReaderProgressMeta();
    window.clearTimeout(readerSaveTimer);
    readerSaveTimer = window.setTimeout(() => {
      if (!readerActiveBook) return;
      putReaderMeta(readerActiveBook).catch(() => {});
    }, 800);
  }

  async function saveReaderProgressNow() {
    if (!readerActiveBook) return;
    window.clearTimeout(readerSaveTimer);
    readerSaveTimer = null;
    updateReaderProgressMeta();
    try {
      await putReaderMeta(readerActiveBook);
    } catch (error) {
      showToast('阅读进度未保存，请检查本地存储空间', '!');
    }
  }

  function renderReaderChapter(index, ratio) {
    if (!readerActiveBook || !readerContentData) return;
    const chapters = readerContentData.chapters || [];
    if (!chapters.length) return;
    readerChapterIndex = Math.max(0, Math.min(chapters.length - 1, index));
    const chapter = chapters[readerChapterIndex];
    let chapterText = readerContentData.text.slice(chapter.start, chapter.end).replace(/^\n+/, '');
    const firstLine = chapterText.split('\n', 1)[0].trim();
    if (firstLine && firstLine === chapter.title.trim()) {
      const firstNewline = chapterText.indexOf('\n');
      chapterText = firstNewline === -1 ? '' : chapterText.slice(firstNewline + 1).replace(/^\n+/, '');
    }
    readerContent.innerHTML = '';
    const heading = document.createElement('h2');
    heading.className = 'reader-chapter-heading';
    heading.textContent = chapter.title;
    const body = document.createElement('div');
    body.className = 'reader-text';
    body.textContent = chapterText;
    readerContent.appendChild(heading);
    readerContent.appendChild(body);
    readerTitle.textContent = readerActiveBook.title;
    readerChapterTitle.textContent = chapter.title;
    readerPrev.disabled = readerChapterIndex <= 0;
    readerNext.disabled = readerChapterIndex >= chapters.length - 1;

    window.requestAnimationFrame(() => {
      const maxScroll = Math.max(0, readerContentWrap.scrollHeight - readerContentWrap.clientHeight);
      readerContentWrap.scrollTop = maxScroll * Math.max(0, Math.min(1, ratio || 0));
      updateReaderProgressFromScroll();
    });
  }

  async function openReaderBook(id) {
    const meta = readerBooks.find((book) => book.id === id);
    if (!meta) return;
    try {
      const content = await getReaderContent(id);
      if (!content || !content.chapters || !content.chapters.length) {
        showToast('书籍内容读取失败，请重新导入');
        return;
      }
      readerActiveBook = meta;
      readerContentData = content;
      readerChapterIndex = Math.max(
        0,
        Math.min(content.chapters.length - 1, (meta.progress && meta.progress.chapterIndex) || 0)
      );
      readerScrollRatio = Math.max(
        0,
        Math.min(1, (meta.progress && meta.progress.scrollRatio) || 0)
      );
      readerEncoding.value = ['auto', 'utf-8', 'gb18030', 'utf-16le', 'utf-16be'].includes(
        meta.encoding
      )
        ? meta.encoding
        : 'auto';
      applyReaderSettings();
      renderReaderToc();
      renderReaderChapter(readerChapterIndex, readerScrollRatio);
      readerOverlay.hidden = false;
      readerToc.hidden = true;
      readerContentWrap.classList.remove('is-toc-open');
      readerSettingsPanel.hidden = true;
      meta.lastReadAt = Date.now();
      putReaderMeta(meta).catch(() => {});
    } catch (error) {
      console.error(error);
      showToast('打开书籍失败');
    }
  }

  async function closeReader() {
    await saveReaderProgressNow();
    readerOverlay.hidden = true;
    readerActiveBook = null;
    readerContentData = null;
    readerToc.hidden = true;
    readerContentWrap.classList.remove('is-toc-open');
    readerSettingsPanel.hidden = true;
    renderReaderShelf();
  }

  function goReaderChapter(delta) {
    if (!readerActiveBook || !readerContentData) return;
    const next = readerChapterIndex + delta;
    if (next < 0 || next >= readerContentData.chapters.length) return;
    readerScrollRatio = 0;
    renderReaderChapter(next, 0);
    saveReaderProgressNow();
  }

  async function reparseReaderEncoding() {
    if (!readerActiveBook || !readerContentData || !readerContentData.raw) {
      showToast('没有可重新解析的原始文件');
      return;
    }
    const encoding = readerEncoding.value;
    try {
      const decoded = decodeReaderBuffer(readerContentData.raw, encoding);
      const text = normalizeReaderText(decoded.text);
      const chapters = parseReaderChapters(text);
      readerContentData.text = text;
      readerContentData.chapters = chapters;
      readerContentData.encoding = decoded.encoding;
      readerActiveBook.chapterCount = chapters.length;
      readerActiveBook.encoding = decoded.encoding;
      readerChapterIndex = Math.min(readerChapterIndex, chapters.length - 1);
      readerScrollRatio = 0;
      await putReaderBook(readerActiveBook, readerContentData);
      renderReaderToc();
      renderReaderChapter(readerChapterIndex, 0);
      showToast(`已按 ${decoded.encoding} 重新解析`);
    } catch (error) {
      showToast('重新解析失败，请换一个编码试试');
    }
  }

  async function deleteReaderBook(id) {
    const book = readerBooks.find((item) => item.id === id);
    if (!book) return;
    if (!window.confirm(`从书架删除《${book.title}》？`)) return;
    try {
      await removeReaderBook(id);
      readerBooks = readerBooks.filter((item) => item.id !== id);
      renderReaderShelf();
      showToast('已从书架删除');
    } catch (error) {
      showToast('删除失败');
    }
  }

  async function loadReaderBooks() {
    try {
      readerBooks = await getAllReaderBooks();
      readerBooks.sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0));
      renderReaderShelf();
      if (activeGame === 'home') renderHome();
    } catch (error) {
      console.error(error);
      showToast('本地书架暂时不可用');
    }
  }

  function initializeReaderSettings() {
    readerSettings.fontSize = Math.max(15, Math.min(26, Number(readerSettings.fontSize) || 19));
    readerSettings.lineHeight = Math.max(
      1.5,
      Math.min(2.4, Number(readerSettings.lineHeight) || 1.9)
    );
    readerSettings.width = Math.max(540, Math.min(900, Number(readerSettings.width) || 720));
    if (!['paper', 'white', 'dark'].includes(readerSettings.theme)) {
      readerSettings.theme = 'paper';
    }
    applyReaderSettings();
  }

  function handleReaderKeyboard(event) {
    if (!readerOverlay || readerOverlay.hidden) return;
    const target = event.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      closeReader();
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goReaderChapter(-1);
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goReaderChapter(1);
      return;
    }
    if (event.key === 'PageDown' || event.key === ' ') {
      event.preventDefault();
      readerContentWrap.scrollBy({ top: readerContentWrap.clientHeight * 0.82, behavior: 'smooth' });
      return;
    }
    if (event.key === 'PageUp') {
      event.preventDefault();
      readerContentWrap.scrollBy({ top: -readerContentWrap.clientHeight * 0.82, behavior: 'smooth' });
    }
  }

  /* ------------------------------------------------------------------ */
  /* 台球                                                                */
  /* ------------------------------------------------------------------ */

  function poolGroupLabel(group) {
    if (group === 'solids') return '全色球';
    if (group === 'stripes') return '花色球';
    return '待分组';
  }

  function clearPoolAiTimer() {
    poolAiWorker?.terminate();
    poolAiWorker=null;
    poolAiPreview=false;
    poolThinking.hidden=true;
    if (poolAiTimer) {
      window.clearTimeout(poolAiTimer);
      poolAiTimer = null;
    }
  }

  function poolDefaultAngle() {
    if (poolMode === 'practice') return lastPractice?.angle ?? poolGame.startAngle;
    return poolMode === 'snooker' ? 0.02 : 0;
  }

  function resetPoolGame() {
    clearPoolAiTimer();
    cancelPoolCharge();
    replaying = false;
    poolGame = new Core.PoolGame(poolMode, {
      drill: poolMode === 'practice' ? poolDrill : null,
      difficulty: poolDifficultyValue,
      random: Math.random
    });
    poolAimAngle = poolDefaultAngle();
    poolRackChanged = true;
    poolAiPreview = false;
    poolResultShown = false;
    hideMiniResult(poolResult);
    updatePoolUI();
    if (poolActive) {
      window.requestAnimationFrame(() => {
        resizePoolCanvas();
        startPoolLoop();
        if (poolGame.turn === 'ai') schedulePoolAi();
      });
    }
  }

  function initPool3D() {
    if (pool3d) return;
    if (!window.LeisurePool3D || !window.THREE) return;
    try {
      pool3d = window.LeisurePool3D.create(pool3dCanvas, poolGuideCanvas);
      if (!pool3d) return;
      poolGuideCtx = poolGuideCanvas.getContext('2d');
      poolTableWrap.classList.add('is-3d');
    } catch (error) {
      pool3d = null;
      poolGuideCtx = null;
      poolTableWrap.classList.remove('is-3d');
    }
  }

  function initializePool() {
    poolCanvas.width = 2000;
    poolCanvas.height = 1040;
    poolCtx.setTransform(2, 0, 0, 2, 0, 0);
    poolGame = new Core.PoolGame(poolMode, {
      drill: poolMode === 'practice' ? poolDrill : null,
      difficulty: poolDifficultyValue,
      random: Math.random
    });
    initPool3D();
    poolAimAngle = poolDefaultAngle();
    if (window.ResizeObserver) {
      poolResizeObserver = new ResizeObserver(() => {
        if (poolActive) resizePoolCanvas();
      });
      poolResizeObserver.observe(poolTableWrap);
    }
    updatePoolUI();
  }

  function resizePoolCanvas() {
    if (!poolGame || poolView.hidden) return;
    const rect = poolTableWrap.getBoundingClientRect();
    const maxWidth = Math.max(320, rect.width - 2);
    const maxHeight = Math.max(170, rect.height - 2);
    const scale = Math.min(maxWidth / 1000, maxHeight / 520);
    const width = pool3d ? Math.floor(rect.width) : Math.max(320, Math.floor(1000 * scale));
    const height = pool3d ? Math.floor(rect.height) : Math.max(166, Math.floor(520 * scale));
    if (!width || !height) return;
    poolCanvas.style.width = `${width}px`;
    poolCanvas.style.height = `${height}px`;
    poolViewWidth = width;
    poolViewHeight = height;
    poolViewDpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.25), 2);
    if (pool3d && poolGuideCtx) {
      pool3d.resize(width, height, poolViewDpr);
      poolGuideCanvas.width = Math.round(width * poolViewDpr);
      poolGuideCanvas.height = Math.round(height * poolViewDpr);
      poolGuideCtx.setTransform(poolViewDpr, 0, 0, poolViewDpr, 0, 0);
    }
    poolCtx.setTransform(2, 0, 0, 2, 0, 0);
    drawPool();
  }

  function startPoolLoop() {
    if (!poolActive || !poolGame) return;
    if (poolAnimationFrame) window.cancelAnimationFrame(poolAnimationFrame);
    poolLastTime = performance.now();
    const step = (now) => {
      if (!poolActive || !poolGame) return;
      const dt = Math.min(0.05, Math.max(0, (now - poolLastTime) / 1000));
      poolLastTime = now;
      const inMotion = poolGame.phase === 'rolling';
      if (inMotion) {
        const event = poolGame.update(dt);
        const impacts = poolGame.impacts;
        if (impacts.pot) {
          tone(168, { type: 'triangle', duration: 0.14, gain: 0.055, slideTo: 73 });
          tone(110, { type: 'sine', duration: 0.09, gain: 0.025, delay: 0.045 });
        } else if (now - lastClack > 52 && (impacts.contact > 36 || impacts.rail)) {
          const ball = impacts.contact > 36;
          const gain = ball ? Math.min(0.06, 0.012 + impacts.contact / 45000) : 0.027;
          tone(ball ? 1220 : 280, { type: 'triangle', gain, duration: ball ? 0.036 : 0.062, slideTo: ball ? 590 : 140 });
          lastClack = now;
        }
        poolGame.impacts = {};
        if (event) handlePoolShotEvent(event);
      }
      if (poolCharging) updatePoolCharge(now);
      if (inMotion || poolCharging) drawPool();
      poolAnimationFrame = window.requestAnimationFrame(step);
    };
    poolAnimationFrame = window.requestAnimationFrame(step);
  }

  function stopPoolLoop() {
    poolActive = false;
    cancelPoolCharge();
    if (poolAnimationFrame) {
      window.cancelAnimationFrame(poolAnimationFrame);
      poolAnimationFrame = null;
    }
    clearPoolAiTimer();
    poolThinking.hidden = true;
  }

  function schedulePoolAi() {
    if (!poolActive || !poolGame) return;
    if (poolGame.phase !== 'aiming' && poolGame.phase !== 'ball-in-hand') return;
    if (poolGame.turn !== 'ai') return;
    if (windowPaused || poolAiTimer || poolAiWorker) return;
    poolThinking.hidden=false;
    const game=poolGame;
    const current=()=>poolActive && !windowPaused && poolGame===game && game.turn==='ai';
    game.placeAiCueBall();
    let planned=null;
    if (game.difficulty!=='easy') {
      // 在原有瞄准间隔里做物理试杆。重开或切页后旧线程不能提交角度。
      let url;
      try {
        url=URL.createObjectURL(new Blob([Core.poolWorkerSource()],{type:'text/javascript'}));
        const worker=poolAiWorker=new Worker(url);
        worker.onmessage=({data})=>{
          if (poolAiWorker===worker && current()) planned=data;
          worker.terminate();
        };
        worker.onerror=e=>{e.preventDefault(); worker.terminate();};
        const {random,...state}=game;
        worker.postMessage(state);
      } catch { poolAiWorker?.terminate(); poolAiWorker=null; }
      finally { if (url) URL.revokeObjectURL(url); }
    }
    poolAiTimer=window.setTimeout(()=>{
      poolAiTimer=null;
      poolAiWorker?.terminate();
      poolAiWorker=null;
      if (!current() || game.phase!=='aiming') return;
      const shot=planned || game.getAiShot(0);
      if (!shot) {
        updatePoolUI();
        if (poolGame.phase === 'over') showPoolResult();
        return;
      }
      poolAimAngle = shot.angle;
      poolAiPreview = true;
      drawPool();
      poolAiTimer = window.setTimeout(() => {
        poolAiTimer = null;
        poolAiPreview = false;
        if (!current()) return;
        if (poolGame.phase !== 'aiming') return;
        poolGame.shoot(shot.angle, shot.power);
        poolThinking.hidden = true;
        updatePoolUI();
        startPoolLoop();
      }, 520);
    }, 650);
  }

  function handlePoolShotEvent(event) {
    if (event?.type === 'practice') {
      if (!replaying) {
        practiceShots++;
        if (event.hit) {
          practiceHits++;
          awardWin('practice');
        }
      }
      replaying = false;
      updatePoolUI();
      drawPool();
      return;
    }
    updatePoolUI();
    if (event && event.foul) Sound.error();
    if (poolGame.phase === 'over') {
      showPoolResult();
      return;
    }
    if (poolGame.turn === 'ai') {
      schedulePoolAi();
    }
    drawPool();
  }

  function updatePoolUI() {
    if (!poolGame) return;
    const state = poolGame.getState();
    const isHumanTurn = state.turn === 'human' && state.phase !== 'over';
    const canAim = state.phase === 'aiming' && state.turn === 'human';
    const drill = poolMode === 'practice';
    poolDifficulty.hidden = drill;
    $('#poolDrills').hidden = !drill;
    $('#poolReplay').hidden = !drill || !lastPractice || state.phase === 'rolling';
    poolNewButton.textContent = drill ? '重摆' : '新一局';
    $('.pool-scoreboard').hidden = drill;
    $('#practiceBar').hidden = !drill;
    if (drill) {
      $('#practiceInfo').textContent = replaying ? '单杆回放' : '单杆练习';
      $('#practiceStats').textContent = '进球 ' + practiceHits + ' / ' + practiceShots;
      $$('#poolDrills button').forEach(button => {
        const selected = Number(button.dataset.drill) === poolDrill;
        button.classList.toggle('is-active', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
    }

    poolModeControl.querySelectorAll('button[data-mode]').forEach((button) => {
      const active = button.dataset.mode === poolMode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    poolDifficulty.querySelectorAll('button[data-level]').forEach((button) => {
      const active = button.dataset.level === poolDifficultyValue;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    poolHuman.classList.toggle('is-active', state.turn === 'human' && state.phase !== 'over');
    poolAi.classList.toggle('is-active', state.turn === 'ai' && state.phase !== 'over');

    if (state.mode === 'eight') {
      poolHumanDetail.textContent = poolGroupLabel(state.groups.human);
      poolAiDetail.textContent = poolGroupLabel(state.groups.ai);
      poolHumanScore.textContent = state.groups.human ? String(state.remaining.human) : '';
      poolAiScore.textContent = state.groups.ai ? String(state.remaining.ai) : '';
    } else if (state.mode === 'nine') {
      const target = state.lowest == null ? '—' : '目标 ' + state.lowest + ' 号球';
      poolHumanDetail.textContent = isHumanTurn ? target : '';
      poolAiDetail.textContent = isHumanTurn ? '' : target;
      poolHumanScore.textContent = poolAiScore.textContent = '';
    } else {
      const { ballOn, currentBreak, scores } = state.snooker;
      const label = ballOn === 'red' ? '红球' : ballOn === 'color' ? '彩球' : ballOn ? ballOn + '球' : '';
      const detail = [label, currentBreak && '单杆 ' + currentBreak].filter(Boolean).join(' · ');
      poolHumanDetail.textContent = isHumanTurn ? detail : '';
      poolAiDetail.textContent = isHumanTurn ? '' : detail;
      poolHumanScore.textContent = String(scores[0]);
      poolAiScore.textContent = String(scores[1]);
    }

    let status = state.message;
    if (state.phase === 'ball-in-hand') {
      status = state.turn === 'ai' ? '小白摆球中…' :
        state.mode === 'snooker' ? '在左侧 D 区放置母球' : '点击空位放置母球';
    } else if (state.phase === 'over') {
      status = state.message;
    }
    if (poolCharging) {
      status = '蓄力中 · 松开鼠标左键击球';
    }
    poolStatus.textContent = status;

    const waiting = !canAim || state.phase === 'rolling';
    poolShootButton.disabled = (!canAim && state.phase !== 'complete') || poolCharging;
    poolPower.disabled = !canAim || poolCharging;
    poolCanvas.classList.toggle('is-waiting', waiting);
    poolShootButton.textContent = state.phase === 'complete' ? '再试' : state.phase === 'ball-in-hand' ? '先放母球' : '击球';
    poolThinking.hidden = !(state.turn === 'ai' && state.phase !== 'over' && state.phase !== 'rolling');

    if (state.phase === 'over') {
      poolShootButton.disabled = true;
      poolStatus.textContent = state.message;
    }


    if (state.phase !== 'over') {
      poolResultShown = false;
      hideMiniResult(poolResult);
    }
  }

  function showPoolResult() {
    if (!poolGame || poolGame.phase !== 'over' || poolResultShown) return;
    poolResultShown = true;
    const state = poolGame.getState();
    if (state.mode !== 'practice') recordMatch('pool/'+state.mode,poolDifficultyValue,
      state.winner==='human' ? 1 : state.winner==='ai' ? -1 : 0);
    let title = '本局结束';
    let text = '';
    let kind = 'info';
    if (state.mode === 'snooker') {
      const human = state.snooker.scores[0];
      const ai = state.snooker.scores[1];
      text = `你 ${human} : ${ai} 小白`;
      if (state.winner === 'human') {
        title = '你赢下这一局';
        kind = 'win';
        Sound.win();
      } else if (state.winner === 'ai') {
        title = '小白赢下这一局';
        kind = 'lose';
        Sound.lose();
      } else {
        title = '这一局打平了';
      }
    } else if (state.winner === 'human') {
      title = '你赢下这一局';
      text = state.mode === 'nine' ? '9 号球落袋，干净利落。' : '清完自己的球，再把黑 8 收掉。';
      kind = 'win';
      Sound.win();
    } else if (state.winner === 'ai') {
      title = '小白赢下这一局';
      text = state.mode === 'nine' ? '小白先打进了 9 号球。' : '这局被小白收走了。';
      kind = 'lose';
      Sound.lose();
    }
    if (kind === 'win') {
      recordWinProgress(
        'pool',
        WIN_POINTS.pool[poolDifficultyValue] || 20,
        poolDifficultyValue === 'hard' || poolDifficultyValue === 'master'
      );
    }
    showMiniResult(poolResult, {
      kind: kind,
      icon: kind === 'win' ? '✓' : kind === 'lose' ? '×' : '✦',
      title: title,
      text: text,
      primaryLabel: '再来一局',
      onPrimary: resetPoolGame
    });
  }

  function poolRoundRect(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
  }

  function poolDiamond(x, y, size, color) {
    poolCtx.save();
    poolCtx.beginPath();
    poolCtx.moveTo(x, y - size);
    poolCtx.lineTo(x + size * 0.62, y);
    poolCtx.lineTo(x, y + size);
    poolCtx.lineTo(x - size * 0.62, y);
    poolCtx.closePath();
    poolCtx.fillStyle = color;
    poolCtx.shadowColor = 'rgba(0,0,0,0.38)';
    poolCtx.shadowBlur = 2;
    poolCtx.shadowOffsetY = 1;
    poolCtx.fill();
    poolCtx.restore();
  }

  function poolRayEnd(x, y, angle) {
    const r = poolGame.ballRadius;
    const world = POOL_WORLD_UI;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let t = 2000;
    if (cos > 0.0001) t = Math.min(t, (world.right - r - x) / cos);
    if (cos < -0.0001) t = Math.min(t, (world.left + r - x) / cos);
    if (sin > 0.0001) t = Math.min(t, (world.bottom - r - y) / sin);
    if (sin < -0.0001) t = Math.min(t, (world.top + r - y) / sin);
    return { x: x + cos * t, y: y + sin * t, t: t };
  }

  function poolAimHit(x, y, angle) {
    const radius = poolGame.ballRadius;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let best = null;
    poolGame.balls.forEach((ball) => {
      if (!ball.active || ball.id === 0) return;
      const dx = ball.x - x;
      const dy = ball.y - y;
      const projection = dx * cos + dy * sin;
      if (projection <= 0) return;
      const perpendicular = Math.abs(dx * sin - dy * cos);
      if (perpendicular >= radius * 2) return;
      const offset = Math.sqrt(radius * 2 * radius * 2 - perpendicular * perpendicular);
      const distance = projection - offset;
      if (distance < 0) return;
      if (!best || distance < best.distance) {
        best = { x: x + cos * distance, y: y + sin * distance, distance: distance };
      }
    });
    return best;
  }

  const POOL_WORLD_UI = {
    left: 44,
    right: 956,
    top: 44,
    bottom: 476
  };

  function drawPoolBall(ball) {
    const r = poolGame.ballRadius;
    const gradient = poolCtx.createRadialGradient(
      ball.x - r * 0.34,
      ball.y - r * 0.4,
      r * 0.12,
      ball.x,
      ball.y,
      r
    );
    gradient.addColorStop(0, 'rgba(255,255,255,0.68)');
    gradient.addColorStop(0.24, ball.hex);
    gradient.addColorStop(0.76, ball.hex);
    gradient.addColorStop(1, 'rgba(0,0,0,0.45)');

    poolCtx.save();
    poolCtx.globalAlpha = 0.24;
    poolCtx.beginPath();
    poolCtx.ellipse(
      ball.x + r * 0.22,
      ball.y + r * 0.38,
      r * 0.94,
      r * 0.58,
      0,
      0,
      Math.PI * 2
    );
    poolCtx.fillStyle = '#01150f';
    poolCtx.fill();
    poolCtx.restore();

    poolCtx.save();
    poolCtx.shadowColor = 'rgba(0, 0, 0, 0.38)';
    poolCtx.shadowBlur = r * 0.55;
    poolCtx.shadowOffsetX = r * 0.18;
    poolCtx.shadowOffsetY = r * 0.28;
    poolCtx.beginPath();
    poolCtx.arc(ball.x, ball.y, r, 0, Math.PI * 2);
    poolCtx.fillStyle = ball.stripe ? '#f5f0e4' : gradient;
    poolCtx.fill();
    poolCtx.restore();

    if (ball.stripe) {
      poolCtx.save();
      poolCtx.beginPath();
      poolCtx.arc(ball.x, ball.y, r - 0.4, 0, Math.PI * 2);
      poolCtx.clip();
      const band = poolCtx.createLinearGradient(0, ball.y - r * 0.68, 0, ball.y + r * 0.68);
      band.addColorStop(0, ball.hex);
      band.addColorStop(0.5, ball.hex);
      band.addColorStop(1, ball.hex);
      poolCtx.fillStyle = band;
      poolCtx.fillRect(ball.x - r, ball.y - r * 0.64, r * 2, r * 1.28);
      poolCtx.restore();
    }

    const rimShade = poolCtx.createRadialGradient(
      ball.x - r * 0.2,
      ball.y - r * 0.24,
      r * 0.3,
      ball.x,
      ball.y,
      r
    );
    rimShade.addColorStop(0, 'rgba(0,0,0,0)');
    rimShade.addColorStop(0.72, 'rgba(0,0,0,0.04)');
    rimShade.addColorStop(1, 'rgba(0,0,0,0.3)');
    poolCtx.beginPath();
    poolCtx.arc(ball.x, ball.y, r - 0.2, 0, Math.PI * 2);
    poolCtx.fillStyle = rimShade;
    poolCtx.fill();

    poolCtx.save();
    poolCtx.beginPath();
    poolCtx.arc(ball.x, ball.y, r - 0.5, 0, Math.PI * 2);
    poolCtx.strokeStyle = 'rgba(255,255,255,0.24)';
    poolCtx.lineWidth = 0.8;
    poolCtx.stroke();
    poolCtx.beginPath();
    poolCtx.arc(ball.x, ball.y, r * 0.9, Math.PI * 0.18, Math.PI * 0.82);
    poolCtx.strokeStyle = 'rgba(255,255,255,0.1)';
    poolCtx.lineWidth = 1;
    poolCtx.stroke();
    poolCtx.restore();

    if (ball.number != null && poolGame.mode !== 'snooker') {
      poolCtx.save();
      poolCtx.shadowColor = 'rgba(0,0,0,0.18)';
      poolCtx.shadowBlur = 1.5;
      poolCtx.beginPath();
      poolCtx.arc(ball.x, ball.y, r * 0.55, 0, Math.PI * 2);
      poolCtx.fillStyle = '#fffdf7';
      poolCtx.fill();
      poolCtx.restore();
      poolCtx.fillStyle = '#2b2926';
      poolCtx.font = `700 ${Math.max(6, r * 0.86)}px "SF Pro Display", -apple-system, sans-serif`;
      poolCtx.textAlign = 'center';
      poolCtx.textBaseline = 'middle';
      poolCtx.fillText(String(ball.number), ball.x, ball.y + r * 0.03);
    }

    poolCtx.save();
    poolCtx.globalAlpha = 0.5;
    poolCtx.beginPath();
    poolCtx.ellipse(
      ball.x - r * 0.34,
      ball.y - r * 0.42,
      r * 0.24,
      r * 0.14,
      -0.55,
      0,
      Math.PI * 2
    );
    poolCtx.fillStyle = '#ffffff';
    poolCtx.fill();
    poolCtx.restore();
  }

  function drawPool() {
    if (!poolGame || poolView.hidden) return;
    const state = poolGame.getRenderState();
    if (pool3d) {
      drawPoolScene(state);
      return;
    }
    const width = 1000;
    const height = 520;
    poolCtx.setTransform(2, 0, 0, 2, 0, 0);
    poolCtx.clearRect(0, 0, width, height);

    poolCtx.save();
    poolCtx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    poolCtx.shadowBlur = 18;
    poolCtx.shadowOffsetY = 7;
    poolRoundRect(poolCtx, 2, 2, 996, 516, 22);
    poolCtx.fillStyle = '#170d06';
    poolCtx.fill();
    poolCtx.restore();

    const wood = poolCtx.createLinearGradient(0, 0, 0, height);
    wood.addColorStop(0, '#7b5030');
    wood.addColorStop(0.18, '#5a381f');
    wood.addColorStop(0.48, '#4b2d19');
    wood.addColorStop(0.72, '#6b4528');
    wood.addColorStop(1, '#2e1b0f');
    poolRoundRect(poolCtx, 2, 2, 996, 516, 21);
    poolCtx.fillStyle = wood;
    poolCtx.fill();

    poolCtx.save();
    poolRoundRect(poolCtx, 2, 2, 996, 516, 21);
    poolCtx.clip();
    const railLight = poolCtx.createLinearGradient(0, 2, 0, 42);
    railLight.addColorStop(0, 'rgba(255, 232, 190, 0.32)');
    railLight.addColorStop(1, 'rgba(255, 232, 190, 0)');
    poolCtx.fillStyle = railLight;
    poolCtx.fillRect(2, 2, 996, 42);

    const railShade = poolCtx.createLinearGradient(0, 488, 0, 518);
    railShade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    railShade.addColorStop(1, 'rgba(0, 0, 0, 0.52)');
    poolCtx.fillStyle = railShade;
    poolCtx.fillRect(2, 488, 996, 30);

    const rightShade = poolCtx.createLinearGradient(970, 0, 998, 0);
    rightShade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rightShade.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
    poolCtx.fillStyle = rightShade;
    poolCtx.fillRect(970, 2, 28, 516);

    poolCtx.strokeStyle = 'rgba(255, 228, 177, 0.075)';
    poolCtx.lineWidth = 0.8;
    for (let grain = 0; grain < 7; grain += 1) {
      const y = 12 + grain * 3.2;
      poolCtx.beginPath();
      poolCtx.moveTo(20, y);
      poolCtx.bezierCurveTo(280, y + 1.5, 620, y - 1.5, 980, y + 0.6);
      poolCtx.stroke();
      poolCtx.beginPath();
      poolCtx.moveTo(20, 508 - grain * 3.2);
      poolCtx.bezierCurveTo(280, 509 - grain * 3.2, 620, 507 - grain * 3.2, 980, 508 - grain * 3.2);
      poolCtx.stroke();
    }
    for (let grain = 0; grain < 5; grain += 1) {
      const x = 12 + grain * 3.5;
      poolCtx.beginPath();
      poolCtx.moveTo(x, 28);
      poolCtx.bezierCurveTo(x + 1.5, 160, x - 1.5, 360, x + 0.8, 492);
      poolCtx.stroke();
      poolCtx.beginPath();
      poolCtx.moveTo(988 - grain * 3.5, 28);
      poolCtx.bezierCurveTo(989 - grain * 3.5, 160, 987 - grain * 3.5, 360, 988 - grain * 3.5, 492);
      poolCtx.stroke();
    }
    poolCtx.restore();

    poolRoundRect(poolCtx, 20, 20, 960, 480, 16);
    poolCtx.fillStyle = '#160c07';
    poolCtx.fill();

    const innerRail = poolCtx.createLinearGradient(0, 24, 0, 496);
    innerRail.addColorStop(0, '#5d3d25');
    innerRail.addColorStop(0.45, '#402815');
    innerRail.addColorStop(1, '#24150c');
    poolRoundRect(poolCtx, 26, 26, 948, 468, 14);
    poolCtx.fillStyle = innerRail;
    poolCtx.fill();

    poolCtx.save();
    poolRoundRect(poolCtx, 26, 26, 948, 468, 14);
    poolCtx.strokeStyle = 'rgba(255, 226, 176, 0.2)';
    poolCtx.lineWidth = 1;
    poolCtx.stroke();
    poolCtx.restore();

    const cushion = poolCtx.createLinearGradient(0, 33, 0, 487);
    cushion.addColorStop(0, '#0e6048');
    cushion.addColorStop(0.35, '#0a4e3b');
    cushion.addColorStop(1, '#063a2b');
    poolRoundRect(poolCtx, 33, 33, 934, 454, 12);
    poolCtx.fillStyle = cushion;
    poolCtx.fill();

    poolCtx.save();
    poolRoundRect(poolCtx, 33, 33, 934, 454, 12);
    poolCtx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
    poolCtx.lineWidth = 1;
    poolCtx.stroke();
    poolCtx.restore();

    const baize = poolCtx.createRadialGradient(430, 190, 60, 500, 260, 680);
    baize.addColorStop(0, '#178061');
    baize.addColorStop(0.42, '#0f6b51');
    baize.addColorStop(0.74, '#0a5a44');
    baize.addColorStop(1, '#063f30');
    poolRoundRect(poolCtx, 44, 44, 912, 432, 7);
    poolCtx.fillStyle = baize;
    poolCtx.fill();

    poolCtx.save();
    poolRoundRect(poolCtx, 44, 44, 912, 432, 7);
    poolCtx.clip();

    for (let x = 47; x < 953; x += 7) {
      poolCtx.strokeStyle = x % 14 === 0 ? 'rgba(255,255,255,0.014)' : 'rgba(0,0,0,0.014)';
      poolCtx.lineWidth = 0.7;
      poolCtx.beginPath();
      poolCtx.moveTo(x, 44);
      poolCtx.lineTo(x, 476);
      poolCtx.stroke();
    }
    for (let y = 47; y < 473; y += 7) {
      poolCtx.strokeStyle = y % 14 === 0 ? 'rgba(255,255,255,0.012)' : 'rgba(0,0,0,0.012)';
      poolCtx.lineWidth = 0.7;
      poolCtx.beginPath();
      poolCtx.moveTo(44, y);
      poolCtx.lineTo(956, y);
      poolCtx.stroke();
    }

    const tableLight = poolCtx.createRadialGradient(350, 125, 20, 500, 260, 610);
    tableLight.addColorStop(0, 'rgba(255, 250, 226, 0.09)');
    tableLight.addColorStop(0.5, 'rgba(255, 250, 226, 0.025)');
    tableLight.addColorStop(1, 'rgba(255, 250, 226, 0)');
    poolCtx.fillStyle = tableLight;
    poolCtx.fillRect(44, 44, 912, 432);

    const vignette = poolCtx.createRadialGradient(500, 260, 170, 500, 260, 630);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(0.62, 'rgba(0, 0, 0, 0.02)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.19)');
    poolCtx.fillStyle = vignette;
    poolCtx.fillRect(44, 44, 912, 432);
    poolCtx.restore();

    const topEdgeShadow = poolCtx.createLinearGradient(0, 44, 0, 76);
    topEdgeShadow.addColorStop(0, 'rgba(0, 12, 8, 0.34)');
    topEdgeShadow.addColorStop(1, 'rgba(0, 12, 8, 0)');
    poolCtx.fillStyle = topEdgeShadow;
    poolCtx.fillRect(44, 44, 912, 32);

    const bottomEdgeShadow = poolCtx.createLinearGradient(0, 444, 0, 476);
    bottomEdgeShadow.addColorStop(0, 'rgba(0, 12, 8, 0)');
    bottomEdgeShadow.addColorStop(1, 'rgba(0, 12, 8, 0.25)');
    poolCtx.fillStyle = bottomEdgeShadow;
    poolCtx.fillRect(44, 444, 912, 32);

    const leftEdgeShadow = poolCtx.createLinearGradient(44, 0, 74, 0);
    leftEdgeShadow.addColorStop(0, 'rgba(0, 12, 8, 0.3)');
    leftEdgeShadow.addColorStop(1, 'rgba(0, 12, 8, 0)');
    poolCtx.fillStyle = leftEdgeShadow;
    poolCtx.fillRect(44, 44, 30, 432);

    const rightEdgeShadow = poolCtx.createLinearGradient(926, 0, 956, 0);
    rightEdgeShadow.addColorStop(0, 'rgba(0, 12, 8, 0)');
    rightEdgeShadow.addColorStop(1, 'rgba(0, 12, 8, 0.26)');
    poolCtx.fillStyle = rightEdgeShadow;
    poolCtx.fillRect(926, 44, 30, 432);

    poolCtx.strokeStyle = 'rgba(255, 238, 201, 0.24)';
    poolCtx.lineWidth = 1;
    poolRoundRect(poolCtx, 44, 44, 912, 432, 7);
    poolCtx.stroke();

    poolCtx.save();
    poolCtx.strokeStyle = 'rgba(255,255,255,0.115)';
    poolCtx.lineWidth = 1;
    if (poolGame.mode === 'snooker') {
      const baulk = poolGame.spotX.baulk;
      const centerY = (POOL_WORLD_UI.top + POOL_WORLD_UI.bottom) / 2;
      poolCtx.setLineDash([5, 7]);
      poolCtx.beginPath();
      poolCtx.moveTo(baulk, POOL_WORLD_UI.top);
      poolCtx.lineTo(baulk, POOL_WORLD_UI.bottom);
      poolCtx.stroke();
      poolCtx.beginPath();
      poolCtx.arc(baulk, centerY, 72, Math.PI / 2, Math.PI * 1.5);
      poolCtx.stroke();
      poolCtx.setLineDash([]);
      ['yellow', 'green', 'brown', 'blue', 'pink', 'black'].forEach((name) => {
        const spot = poolGame.snookerSpot(name);
        poolCtx.beginPath();
        poolCtx.arc(spot.x, spot.y, 3.2, 0, Math.PI * 2);
        poolCtx.fillStyle = 'rgba(255,255,255,0.18)';
        poolCtx.fill();
        poolCtx.beginPath();
        poolCtx.arc(spot.x, spot.y, 3.2, 0, Math.PI * 2);
        poolCtx.strokeStyle = 'rgba(255,255,255,0.24)';
        poolCtx.stroke();
      });
    } else {
      poolCtx.setLineDash([5, 7]);
      poolCtx.beginPath();
      poolCtx.moveTo(poolGame.headSpot.x, POOL_WORLD_UI.top);
      poolCtx.lineTo(poolGame.headSpot.x, POOL_WORLD_UI.bottom);
      poolCtx.stroke();
      poolCtx.setLineDash([]);
      poolCtx.beginPath();
      poolCtx.arc(
        POOL_WORLD_UI.left + (POOL_WORLD_UI.right - POOL_WORLD_UI.left) * 0.72,
        (POOL_WORLD_UI.top + POOL_WORLD_UI.bottom) / 2,
        2.6,
        0,
        Math.PI * 2
      );
      poolCtx.fillStyle = 'rgba(255,255,255,0.2)';
      poolCtx.fill();
    }
    poolCtx.restore();

    [0.25, 0.5, 0.75].forEach((fraction) => {
      const x = POOL_WORLD_UI.left + (POOL_WORLD_UI.right - POOL_WORLD_UI.left) * fraction;
      poolDiamond(x, POOL_WORLD_UI.top - 16, 3.4, 'rgba(255, 238, 199, 0.64)');
      poolDiamond(x, POOL_WORLD_UI.bottom + 16, 3.4, 'rgba(255, 238, 199, 0.64)');
      const y = POOL_WORLD_UI.top + (POOL_WORLD_UI.bottom - POOL_WORLD_UI.top) * fraction;
      poolDiamond(POOL_WORLD_UI.left - 16, y, 3.4, 'rgba(255, 238, 199, 0.64)');
      poolDiamond(POOL_WORLD_UI.right + 16, y, 3.4, 'rgba(255, 238, 199, 0.64)');
    });

    poolGame.pockets.forEach((pocket) => {
      const radius = poolGame.pocketRadius;
      const rimRadius = radius + 5;
      const rim = poolCtx.createRadialGradient(
        pocket.x - 4,
        pocket.y - 4,
        1,
        pocket.x,
        pocket.y,
        rimRadius
      );
      rim.addColorStop(0, '#8e6945');
      rim.addColorStop(0.45, '#563821');
      rim.addColorStop(1, '#1c1008');
      poolCtx.beginPath();
      poolCtx.arc(pocket.x, pocket.y, rimRadius, 0, Math.PI * 2);
      poolCtx.fillStyle = rim;
      poolCtx.fill();
      poolCtx.lineWidth = 1.4;
      poolCtx.strokeStyle = 'rgba(255, 224, 171, 0.34)';
      poolCtx.stroke();

      const pocketGradient = poolCtx.createRadialGradient(
        pocket.x - 3,
        pocket.y - 3,
        1,
        pocket.x,
        pocket.y,
        radius
      );
      pocketGradient.addColorStop(0, '#020303');
      pocketGradient.addColorStop(0.72, '#080a09');
      pocketGradient.addColorStop(1, '#171a17');
      poolCtx.beginPath();
      poolCtx.arc(pocket.x, pocket.y, radius, 0, Math.PI * 2);
      poolCtx.fillStyle = pocketGradient;
      poolCtx.fill();

      poolCtx.beginPath();
      poolCtx.arc(pocket.x, pocket.y, radius * 0.78, Math.PI * 1.08, Math.PI * 1.86);
      poolCtx.strokeStyle = 'rgba(255,255,255,0.12)';
      poolCtx.lineWidth = 1.2;
      poolCtx.stroke();
    });

    if (state.turn === 'human' && state.phase === 'aiming') {
      const targets = poolGame.legalTargets();
      poolCtx.save();
      poolCtx.setLineDash([3, 4]);
      poolCtx.lineWidth = 1.4;
      poolCtx.strokeStyle = 'rgba(255, 218, 130, 0.7)';
      targets.forEach((ball) => {
        poolCtx.beginPath();
        poolCtx.arc(ball.x, ball.y, poolGame.ballRadius + 3.5, 0, Math.PI * 2);
        poolCtx.stroke();
      });
      poolCtx.restore();
    }

    state.balls.forEach((ball) => {
      if (!ball.active) return;
      drawPoolBall(ball);
    });

    if (state.phase === 'aiming') {
      const cue = state.balls.find((ball) => ball.id === 0 && ball.active);
      if (cue) {
        const human = state.turn === 'human';
        if (human || poolAiPreview) {
          const end = poolRayEnd(cue.x, cue.y, poolAimAngle);
          const hit = poolAimHit(cue.x, cue.y, poolAimAngle);
          const target = hit || end;
          poolCtx.save();
          poolCtx.setLineDash([5, 7]);
          poolCtx.lineWidth = 1.1;
          poolCtx.strokeStyle = human ? 'rgba(255,255,255,0.46)' : 'rgba(255,203,122,0.58)';
          poolCtx.beginPath();
          poolCtx.moveTo(cue.x, cue.y);
          poolCtx.lineTo(target.x, target.y);
          poolCtx.stroke();
          poolCtx.setLineDash([]);
          if (hit) {
            poolCtx.beginPath();
            poolCtx.arc(hit.x, hit.y, poolGame.ballRadius, 0, Math.PI * 2);
            poolCtx.fillStyle = 'rgba(255,255,255,0.16)';
            poolCtx.fill();
            poolCtx.strokeStyle = 'rgba(255,255,255,0.35)';
            poolCtx.lineWidth = 1;
            poolCtx.stroke();
          }
          poolCtx.restore();

          const power = Number(poolPower.value) || 55;
          const back = poolGame.ballRadius + 24 + power * 0.38;
          const dirX = Math.cos(poolAimAngle);
          const dirY = Math.sin(poolAimAngle);
          const tipX = cue.x - dirX * back;
          const tipY = cue.y - dirY * back;
          const buttX = cue.x - dirX * (back + 188);
          const buttY = cue.y - dirY * (back + 188);
          const jointX = tipX + (buttX - tipX) * 0.62;
          const jointY = tipY + (buttY - tipY) * 0.62;

          poolCtx.save();
          poolCtx.lineCap = 'round';
          poolCtx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
          poolCtx.lineWidth = 8;
          poolCtx.beginPath();
          poolCtx.moveTo(tipX + 3.5, tipY + 4);
          poolCtx.lineTo(buttX + 3.5, buttY + 4);
          poolCtx.stroke();

          poolCtx.strokeStyle = '#3a2112';
          poolCtx.lineWidth = 7.2;
          poolCtx.beginPath();
          poolCtx.moveTo(buttX, buttY);
          poolCtx.lineTo(jointX, jointY);
          poolCtx.stroke();

          const cueGradient = poolCtx.createLinearGradient(tipX, tipY, jointX, jointY);
          cueGradient.addColorStop(0, '#f0d7aa');
          cueGradient.addColorStop(0.5, '#d2a675');
          cueGradient.addColorStop(1, '#9b6b42');
          poolCtx.strokeStyle = cueGradient;
          poolCtx.lineWidth = 4.8;
          poolCtx.beginPath();
          poolCtx.moveTo(tipX, tipY);
          poolCtx.lineTo(jointX, jointY);
          poolCtx.stroke();

          poolCtx.strokeStyle = 'rgba(255, 246, 224, 0.5)';
          poolCtx.lineWidth = 1;
          poolCtx.beginPath();
          poolCtx.moveTo(tipX + 1.4, tipY + 1.4);
          poolCtx.lineTo(jointX + 1.4, jointY + 1.4);
          poolCtx.stroke();

          poolCtx.strokeStyle = '#d9d1bd';
          poolCtx.lineWidth = 3.4;
          poolCtx.beginPath();
          poolCtx.moveTo(tipX, tipY);
          poolCtx.lineTo(tipX + dirX * 5, tipY + dirY * 5);
          poolCtx.stroke();

          poolCtx.strokeStyle = 'rgba(255, 255, 255, 0.17)';
          poolCtx.lineWidth = 1;
          poolCtx.beginPath();
          poolCtx.moveTo(jointX + 1, jointY + 1);
          poolCtx.lineTo(buttX + 1, buttY + 1);
          poolCtx.stroke();
          poolCtx.restore();

          if (poolCharging) {
            const ringRadius = poolGame.ballRadius + 13;
            const start = -Math.PI / 2;
            const end = start + Math.PI * 2 * (poolChargePower / 100);
            poolCtx.save();
            poolCtx.lineWidth = 4;
            poolCtx.lineCap = 'round';
            poolCtx.strokeStyle = 'rgba(8, 22, 17, 0.35)';
            poolCtx.beginPath();
            poolCtx.arc(cue.x, cue.y, ringRadius, 0, Math.PI * 2);
            poolCtx.stroke();
            poolCtx.strokeStyle = '#ffca62';
            poolCtx.beginPath();
            poolCtx.arc(cue.x, cue.y, ringRadius, start, end);
            poolCtx.stroke();
            poolCtx.fillStyle = 'rgba(255, 240, 205, 0.96)';
            poolCtx.font = '600 10px "SF Pro Display", -apple-system, sans-serif';
            poolCtx.textAlign = 'center';
            poolCtx.textBaseline = 'top';
            poolCtx.fillText(`${Math.round(poolChargePower)}%`, cue.x, cue.y + ringRadius + 6);
            poolCtx.restore();
          }
        }
      }
    }

    if (state.phase === 'ball-in-hand' && state.turn === 'human' && poolPointer.inside) {
      const valid = poolGame.canPlaceCueBall(poolPointer.x, poolPointer.y);
      poolCtx.save();
      poolCtx.globalAlpha = 0.8;
      poolCtx.beginPath();
      poolCtx.arc(poolPointer.x, poolPointer.y, poolGame.ballRadius, 0, Math.PI * 2);
      poolCtx.fillStyle = valid ? '#f5f2e9' : 'rgba(240,120,110,0.8)';
      poolCtx.fill();
      poolCtx.lineWidth = 2;
      poolCtx.strokeStyle = valid ? 'rgba(255,255,255,0.8)' : 'rgba(255,150,140,0.9)';
      poolCtx.stroke();
      poolCtx.restore();
    }

  }

  function drawPoolScene(state) {
    const pointerInside = state.phase === 'ball-in-hand' && state.turn === 'human' && poolPointer.inside;
    const ghost = pointerInside
      ? {
          inside: true,
          x: poolPointer.x,
          y: poolPointer.y,
          valid: poolGame.canPlaceCueBall(poolPointer.x, poolPointer.y)
        }
      : null;
    pool3d.update(state, {
      ballRadius: poolGame.ballRadius,
      pocketRadius: poolGame.pocketRadius,
      reset: poolRackChanged,
      angle: state.turn === 'human' || poolAiPreview ? poolAimAngle : null,
      pull: poolCharging ? poolChargePower : poolAiPreview ? 35 : 0,
      ghost
    });
    poolRackChanged = false;
    pool3d.render();
    drawPoolGuides(state);
  }

  function drawPoolGuides(state) {
    if (!pool3d || !poolGuideCtx || !poolGuideCanvas) return;
    const ctx = poolGuideCtx;
    const width = poolViewWidth;
    const height = poolViewHeight;
    const dpr = poolViewDpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const r = poolGame.ballRadius;
    const project = (x, y, elevation) => pool3d.project(x, y, elevation == null ? r : elevation);
    const screenRadius = (x, y) => {
      const center = project(x, y, r);
      const edge = project(x + r, y, r);
      return Math.hypot(edge.x - center.x, edge.y - center.y);
    };
    const scale = width / 1000;
    const line = (a, b, color, lineWidth, dash) => {
      ctx.save();
      ctx.beginPath();
      if (dash) ctx.setLineDash(dash);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth * scale;
      ctx.stroke();
      ctx.restore();
    };

    if (state.turn === 'human' && state.phase === 'aiming') {
      const targets = poolGame.legalTargets();
      if (targets.length === 1) {
        const ball = targets[0];
        const center = project(ball.x, ball.y);
        const radius = screenRadius(ball.x, ball.y);
        ctx.save();
        ctx.lineWidth = 1.3 * scale;
        ctx.strokeStyle = 'rgba(255,224,148,0.78)';
        ctx.beginPath();
        ctx.arc(center.x, center.y, radius + 3 * scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (state.phase === 'aiming') {
      const cue = state.balls.find((ball) => ball.id === 0 && ball.active);
      if (!cue) return;
      const human = state.turn === 'human';
      if (human || poolAiPreview) {
        const end = poolRayEnd(cue.x, cue.y, poolAimAngle);
        const hit = poolAimHit(cue.x, cue.y, poolAimAngle);
        const target = hit || end;
        const cuePoint = project(cue.x + Math.cos(poolAimAngle) * (r + 2), cue.y + Math.sin(poolAimAngle) * (r + 2));
        const targetPoint = project(target.x, target.y);
        line(cuePoint, targetPoint, human ? 'rgba(255,255,255,0.58)' : 'rgba(255,203,122,0.6)', 1.15, [4 * scale, 6 * scale]);
        if (hit) {
          const hp = project(hit.x, hit.y, r);
          const radius = screenRadius(hit.x, hit.y);
          ctx.beginPath();
          ctx.arc(hp.x, hp.y, radius, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.14)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.36)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }


        if (poolCharging) {
          const cp = project(cue.x, cue.y, r);
          const radius = screenRadius(cue.x, cue.y) + 13 * scale;
          const start = -Math.PI / 2;
          const end = start + Math.PI * 2 * (poolChargePower / 100);
          ctx.save();
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(8,22,17,0.35)';
          ctx.beginPath();
          ctx.arc(cp.x, cp.y, radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#ffca62';
          ctx.beginPath();
          ctx.arc(cp.x, cp.y, radius, start, end);
          ctx.stroke();
          ctx.fillStyle = 'rgba(255,240,205,0.96)';
          ctx.font = '600 10px "SF Pro Display", -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(`${Math.round(poolChargePower)}%`, cp.x, cp.y + radius + 6);
          ctx.restore();
        }
      }
    }

    if (state.phase === 'ball-in-hand' && state.turn === 'human' && poolPointer.inside) {
      const valid = poolGame.canPlaceCueBall(poolPointer.x, poolPointer.y);
      const center = project(poolPointer.x, poolPointer.y, r);
      const radius = screenRadius(poolPointer.x, poolPointer.y);
      ctx.save();
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = valid ? 'rgba(245,242,233,0.78)' : 'rgba(240,120,110,0.7)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = valid ? 'rgba(255,255,255,0.8)' : 'rgba(255,150,140,0.9)';
      ctx.stroke();
      ctx.restore();
    }
  }

  function pointerToPool(event) {
    const rect = poolCanvas.getBoundingClientRect();
    if (pool3d) {
      const mapped = pool3d.screenToWorld(event.clientX, event.clientY);
      if (mapped) return { x: mapped.x, y: mapped.y, inside: true };
    }
    return {
      x: ((event.clientX - rect.left) / rect.width) * 1000,
      y: ((event.clientY - rect.top) / rect.height) * 520,
      inside: true
    };
  }

  function cancelPoolCharge() {
    const hadCharge = poolCharging;
    poolCharging = false;
    poolCanvas.classList.remove('is-charging');
    if (!hadCharge) return false;
    poolPower.value = String(Math.round(poolPowerBeforeCharge));
    poolPowerValue.textContent = String(Math.round(poolPowerBeforeCharge));
    if (poolPointerId !== null) {
      try {
        poolCanvas.releasePointerCapture(poolPointerId);
      } catch (error) {
        /* Pointer capture may already be gone. */
      }
      poolPointerId = null;
    }
    return true;
  }

  function startPoolCharge(event) {
    if (poolCharging) return;
    if (!poolGame || poolGame.phase !== 'aiming' || poolGame.turn !== 'human') return;
    if (!poolGame.cueBall.active) return;
    if (event.button !== undefined && event.button !== 0) return;
    const point = pointerToPool(event);
    poolPointer = point;
    poolAimAngle = Math.atan2(
      point.y - poolGame.cueBall.y,
      point.x - poolGame.cueBall.x
    );
    poolCharging = true;
    poolChargeStart = performance.now();
    poolChargePower = POOL_CHARGE_MIN;
    poolPowerBeforeCharge = Number(poolPower.value) || 55;
    poolPointerId = event.pointerId != null ? event.pointerId : null;
    if (poolPointerId !== null) {
      try {
        poolCanvas.setPointerCapture(poolPointerId);
      } catch (error) {
        /* Capture is a nicety, not a requirement. */
      }
    }
    poolPower.value = String(POOL_CHARGE_MIN);
    poolPowerValue.textContent = String(POOL_CHARGE_MIN);
    poolShootButton.disabled = true;
    poolPower.disabled = true;
    poolStatus.textContent = '蓄力中 · 松开鼠标左键击球';
    poolCanvas.classList.add('is-charging');
    event.preventDefault();
    drawPool();
  }

  function updatePoolCharge(now) {
    if (!poolCharging) return;
    const elapsed = Math.max(0, now - poolChargeStart);
    const power = Math.min(100, POOL_CHARGE_MIN + (elapsed / POOL_CHARGE_FULL_MS) * (100 - POOL_CHARGE_MIN));
    poolChargePower = power;
    const rounded = Math.round(power);
    if (poolPower.value !== String(rounded)) {
      poolPower.value = String(rounded);
    }
    if (poolPowerValue.textContent !== String(rounded)) {
      poolPowerValue.textContent = String(rounded);
    }
  }

  function releasePoolCharge() {
    if (!poolCharging) return;
    const elapsed = performance.now() - poolChargeStart;
    const power = Math.min(
      100,
      POOL_CHARGE_MIN + (elapsed / POOL_CHARGE_FULL_MS) * (100 - POOL_CHARGE_MIN)
    );
    const duration = elapsed;
    cancelPoolCharge();
    if (duration < 110) {
      showToast('按住鼠标左键蓄力，松开击球');
      updatePoolUI();
      drawPool();
      return;
    }
    executePoolShot(power);
  }

  function executePoolShot(power) {
    if (!poolGame || poolGame.phase !== 'aiming' || poolGame.turn !== 'human') return;
    if (!poolGame.cueBall.active) return;
    const strength = Math.max(1, Math.min(100, Number(power) || 55));
    tone(410, { duration: 0.052, gain: 0.02 + strength * 0.00028, type: 'triangle', slideTo: 155 });
    if (poolMode === 'practice' && !replaying) lastPractice = { angle: poolAimAngle, strength };
    poolAiPreview = false;
    poolPower.value = String(Math.round(strength));
    poolPowerValue.textContent = String(Math.round(strength));
    poolGame.shoot(poolAimAngle, strength);
    updatePoolUI();
    drawPool();
  }

  function shootPool() {
    if (poolGame.phase === 'complete') return resetPoolGame();
    if (poolCharging) return;
    const power = Number(poolPower.value) || 55;
    executePoolShot(power);
  }

  /* 键盘 ------------------------------------------------------------------ */

  function handleGameKeys(event) {
    if ($(".chip-modal-backdrop:not([hidden])") || !helpModal.hidden || $('dialog[open]') || (rankModal && !rankModal.hidden)) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

    if (activeGame === 'tiles') {
      const key = event.key.toLowerCase();
      const direction = {
        arrowleft: 'left',
        a: 'left',
        arrowright: 'right',
        d: 'right',
        arrowup: 'up',
        w: 'up',
        arrowdown: 'down',
        s: 'down'
      }[key];
      if (direction) {
        event.preventDefault();
        moveTiles(direction);
      }
    } else if (activeGame === 'puzzle') {
      const direction = {
        ArrowLeft: 'left',
        ArrowRight: 'right',
        ArrowUp: 'up',
        ArrowDown: 'down'
      }[event.key];
      if (direction) {
        event.preventDefault();
        movePuzzleBlank(direction);
      }
    }
  }

  /* 玩法弹窗                                                            */
  /* ------------------------------------------------------------------ */

  const HELP_CONTENT = {
    xiangqi: [
      { title: '红先黑后', text: '点击红子，再点标记处移动或吃子。将死对方或让对方无合法走法即胜。被将军时必须应将，不能让将帅直接照面。' },
      { title: '车、马、炮', text: '车沿横竖直走。马走日，紧邻起点的直行方向有棋子就蹩马腿。炮移动同车，吃子时必须隔一个炮架。' },
      { title: '帅、仕、相、兵', text: '将帅在九宫内直走一步，仕士斜走一步。相象斜走两格，不能过河或塞象眼。兵卒向前一步，过河后也可横走，不能后退。' },
      { title: '和棋与悔棋', text: '同一局面且同一方走棋出现三次，或连续 120 步未吃子判和。轮到你时可撤回双方上一轮。切换难度会重新开局。' }
    ],
    junqi: [
      { title: '双人明棋与暗棋', text: '每方 25 子，你执红先行。明棋双方可见，暗棋只见自己的子。暗子交战后双方军衔公开，沿铁路转弯的工兵亮明。司令阵亡或最后一颗雷被清除时亮旗。暗棋有雷时两座大本营均不能攻入。' },
      { title: '翻棋', text: '全盘 50 子混排，你执红。每回合点一枚背面翻开，或移动一枚已翻开的己方棋。暗子挡路，不可吃。选中棋子后再点一次可取消选择。翻棋的大本营按普通车站处理。' },
      { title: '四国军棋与四国明棋', text: '每军 25 子。下红、左蓝、上绿、右金顺时针走，红绿对蓝金。四国军棋只看己方及亮明的棋子，四国明棋全公开。中间九站接通四条前线，队友不能互吃。' },
      { title: '胜负与接管', text: '排尽一方三颗地雷再夺旗，或令其无合法行动，该军出局并撤走余子。敌军全部出局即胜。红军先出局时，你接管绿军。三次重复局面或连续 120 步无交战、无翻子判和。' },
      { title: '布阵与悔棋', text: '除翻棋外，可在首步前点「布阵」，选两枚棋交换。军旗在大本营，雷在后两排且不占大本营，炸弹不能上前线。悔棋撤回一轮，翻子、暗棋交战或亮子、出局后不能回退。切换玩法或难度开始新局。' },
      { title: '军衔与交战', text: '司令 ＞ 军长 ＞ 师长 ＞ 旅长 ＞ 团长 ＞ 营长 ＞ 连长 ＞ 排长 ＞ 工兵。大吃小，同级同归于尽。工兵排雷并留下，炸弹与交战棋子一起移除，也能炸雷。其他棋子碰雷阵亡。军旗、地雷固定。' },
      { title: '道路与行营', text: '细线公路一步，铁路直行多站，只有工兵能沿铁路连续转弯。不能越子。帐篷为行营，可斜进斜出，营内不能被攻击。进入大本营后不能再移动。' }
    ],
    home: [
      { title: '快速打开', text: '在首页或左侧栏选择游戏和书架。最近打开按访问顺序排列，点击标题旁的侧栏图标可以腾出更多空间。' },
      { title: '免费赢筹码', text: '点「免费赢筹码」进入深海寻宝。每次通关都有奖励，余额为零也能玩。' },
      { title: '挑战与徽章', text: '从闲趣杯进入每日挑战、月度目标与三关杯赛。牌局尚未结束时，先返回当前牌局。' },
      { title: '设置和备份', text: '在侧栏「设置」切换外观或创建本机备份。补回缺失记录时，已有账目和书籍会保留。' }
    ],
    guess: [
      {
        title: '生成一个秘密数字',
        text: '从 1 到 1000 随机选一个整数，10 次内猜中即胜。重复或无效输入不消耗次数。'
      },
      {
        title: '输入并提交猜测',
        text: '在输入框写下一个数字，按 Enter 或点击「猜一下」。'
      },
      {
        title: '根据提示缩小范围',
        text: '根据提示缩小范围，每次猜中间的数，最多 9 次就能猜中。'
      },
      {
        title: '猜中并刷新纪录',
        text: '猜中后会显示本局次数。最佳成绩会保存在这台电脑上，下次打开仍然有效。'
      }
    ],
    gomoku: [
      {
        title: '你执黑先行',
        text: '点击棋盘的交叉点落子。黑棋永远先手，随后小白执白棋回应。'
      },
      {
        title: '五子连珠获胜',
        text: '15×15 棋盘，横、竖或斜线任意方向先连成五个或以上同色棋子获胜。采用自由规则：无禁手、无提子；棋盘下满且无人连五则和棋。'
      },
      {
        title: '选择你的对手',
        text: '挑战最多推演 8 层，大师最多 12 层，另算必须应答的冲四。最小化、收起到托盘或切走页面时，小白会暂停思考。'
      },
      {
        title: '悔棋与复盘',
        text: '轮到你时可以使用「悔棋」，撤回上一轮双方的落子。切换难度会立即开始新局。'
      }
    ],
    tiles: [
      {
        title: '滑动并合并',
        text: '使用方向键或 W / A / S / D 移动所有方块，相同数字碰撞时会合并成它们的和。'
      },
      {
        title: '目标 2048',
        text: '每次有效移动出现一个新方块，达成目标前每满 12 步有空位就多一个。尽量把最大数字保持在角落，减少来回摇摆。'
      },
      {
        title: '得分与最佳成绩',
        text: '合并得到的数字会加入本局得分，最高分会保存在本机；棋盘无路可走时本局结束。'
      },
      {
        title: '达成后继续',
        text: '第一次拼出 2048 时可以选择「继续玩」，继续挑战 4096 或更高分。'
      }
    ],
    mines: [
      {
        title: '第一格一定安全',
        text: '第一次翻开的位置不会放雷，可以放心从中间开始。'
      },
      {
        title: '翻开与插旗',
        text: '左键翻开格子，右键插旗。数字表示周围八格的地雷数量；在数字上再点一次，若周围旗数正确，会展开相邻格子。'
      },
      {
        title: '四档棋盘',
        text: '轻松 9×9 有 15 雷，标准 12×12 有 35 雷，挑战与大师均为 16×16，分别有 62 和 72 雷。'
      },
      {
        title: '计时与纪录',
        text: '第一次翻格开始计时，清空所有安全格后结束。每个难度的最佳用时都会保存在本机。'
      }
    ],
    puzzle: [
      {
        title: '移动数字',
        text: '点击空格旁边紧邻的数字，把它滑进空格；也可以用方向键移动空格。'
      },
      {
        title: '目标顺序',
        text: '把数字按 1、2、3… 的顺序从左到右、从上到下排好，右下角留空。'
      },
      {
        title: '四种尺寸',
        text: '从 3×3 到 6×6，按合法滑动打乱，切换尺寸会重新开始。'
      },
      {
        title: '步数与最佳纪录',
        text: '每滑动一次计一步，最佳步数会保存在本机；右上角同时记录本局用时。'
      }
    ],
    pool: [
      {
        title: '单杆练习',
        text: '选择直线、薄切或长台，击球后可重摆或回放上一杆。进球且母球未落袋即得 100 / 200 / 300 筹码。回放不发奖、不计次数，练习不影响称号。'
      },
      {
        title: '三种比赛模式',
        text: '中八、九球、斯诺克都采用人机对战。切换模式会立即摆好新的球局。'
      },
      {
        title: '瞄准与击球',
        text: '移动鼠标瞄准，按住鼠标左键蓄力，松开左键击球；也可以拖动底部力度条后点「击球」。犯规后点击球桌放置母球。'
      },
      {
        title: '规则差异',
        text: '中八要清完自己的一组球再打黑 8；九球必须先碰最小号球；斯诺克按红球、彩球顺序计分。'
      },
      {
        title: '对手小白',
        text: '小白会寻找合法目标球和袋口，再根据难度保留不同程度的瞄准误差。'
      }
    ],
    reader: [
      {
        title: '导入 TXT',
        text: '点击「导入 TXT」或把文件拖进书架。文件只保存在本机，不会上传。'
      },
      {
        title: '自动分章',
        text: '程序会尝试识别「第 X 章」等标题；如果识别不到，就按段落拆成小节。'
      },
      {
        title: '阅读与进度',
        text: '点击书籍进入阅读器。左右方向键切换章节，PageUp / PageDown 或空格翻页，Esc 返回书架。'
      },
      {
        title: '排版与编码',
        text: '右上角「排版」可以调字号、行距、版心宽度和背景主题。遇到乱码时可以在排版面板里换编码重新解析。'
      }
    ],
    casino: [
      {
        title: '筹码',
        text: '初始 10,000 筹码。每天可以在牌桌领取 2,000；可用与存款合计低于 500 时还能领取一次 1,000 救济。点击顶部筹码可打开银行，存款不参与下注，牌局结束后可存取。筹码只在本机娱乐，不涉及现金、充值或提现。'
      },
      {
        title: '深海寻宝',
        text: '免费翻牌，每翻两张算一次，找齐相同图案就能获得筹码。浅湾 12 次找 6 对得 1,000，珊瑚礁 14 次找 8 对得 2,000，深海 16 次找 10 对得 4,000，海沟 13 次找 10 对得 6,000。失败不扣筹码，每次通关都能再赚。切换海域会重新发牌。'
      },
      {
        title: '继续牌局',
        text: '切换侧栏或关闭窗口会保留普通牌局。下次点首页的「继续牌局」即可接着打。主动放弃会损失已投入的筹码，骰宝开骰前可撤注。'
      },
      {
        title: '挑战与闲趣杯',
        text: '每日挑战免费，21 点、骰宝、炸金花按日轮换，净赢一局记一天。本月累计完成 5 天获得月度徽章，当天首胜奖励 500 筹码，不改变称号。\n\n每次报名闲趣杯用 1,000 筹码，带 10,000 独立筹码依次过三关，每关净赢一局晋级。低于 50 筹码淘汰，离桌可续赛。杯赛中不能借款、领补给或转出筹码。每次夺冠得 2,000 筹码，首冠另送徽章。'
      },
      {
        title: '信用与桌型',
        text: '九出十三归：借款本金 1,000 到账 900，负债增加 1,300。信用额度按可借本金分为普通 20,000、良好 50,000、优秀 100,000、黑金 200,000；每笔借款全部还清后，本金才计入累计已还本金。累计还本 5,000 / 25,000 / 75,000 升级良好 / 优秀 / 黑金，信用不降级。\n\n普通桌默认开放，最低 50；高额桌需要信用良好 或 小试牛刀，最低 200；豪客桌需要信用优秀 或 一代宗师，最低 1,000。普通桌 21 点 / 炸金花 / 骰宝桌限 50,000，斗地主 / 麻将 10,000；高额桌和豪客桌的桌限更高。'
      },
      {
        title: '自动还款',
        text: '开局后不能新增借款，仍可还款和查看流水。还款从最早一笔开始，整笔还清才累计本金。自动还款默认关闭，开启后用整局净盈利的 10% 还债，分牌和保险合并计算。'
      },
      {
        title: '21 点',
        text: '目标是在不超过 21 点的前提下超过庄家，平点退注。A 作 1 或 11，花牌作 10，可要牌或停牌。庄家软 17 要牌，明牌为 A 时先问保险，再和 10 点牌一样检查黑杰克。保险最多为原注一半，庄家黑杰克时 1 赔 2。天然黑杰克赔 6:5。\n\n首两张同点数可再押一注分牌，最多四手。分 A 后每手只补一张。其他手牌首两张 9–11 点可加倍。分牌后的 21 点赔 1:1。各手依次操作，统一结算后可点「复盘」查看每手盈亏。'
      },
      {
        title: '炸金花',
        text: '与稳守、激进、诈唬三位对手同桌。闷跟只付明牌的一半，也可看牌后跟注、加倍或弃牌。第 5 轮起或只剩两家时，付两倍单注选择对手比牌。牌型从大到小为豹子、顺金、金花、拖拉机、对子、单张。特殊 235 只吃豹子。高额桌和豪客桌的 AI 会参考公开行动调整策略，发牌概率不变。'
      },
      {
        title: '斗地主',
        text: '三人轮流叫 1 到 3 分，最高分为地主，拿三张底牌先出。两位农民组队，任一人出完即获胜。跟牌须同型同张数且更大，也可不出。两家不出后重新领出。支持顺子、连对、飞机、四带二、炸弹和王炸。炸弹与春天翻倍。'
      },
      {
        title: '麻将',
        text: '四人推倒胡。摸一张打一张，可吃上家的顺子、碰同牌、开杠补牌。四组顺子或刻子加一对将即可胡，另支持七对。可自摸或接弃牌胡，清一色、混一色、碰碰胡等按番结算，牌墙摸完流局。'
      },
      {
        title: '骰宝',
        text: '三颗骰子总点数决定大小和单双。小 4–10、大 11–17，大小和单双都 1 赔 1，开豹子全输。押单个点数，出现几次就赔几倍，豹子也计。任意豹子 1 赔 24，指定豹子 1 赔 150。每区和整局均有上限。'
      }
    ]
  };

  const HELP_TITLES = {
    home: '使用闲趣',
    guess: '猜数字',
    gomoku: '五子棋',
    xiangqi: '中国象棋',
    junqi: '军棋',
    tiles: '2048',
    mines: '扫雷',
    puzzle: '数字华容道',
    pool: '台球',
    casino: '牌桌',
    reader: '小说阅读'
  };

  function openHelpModal() {
    lastFocusedElement = document.activeElement;
    const rules = activeGame === 'casino' ? window.LeisureCasino.ruleKey() : activeGame;
    const titles = { blackjack: '21 点', threecard: '炸金花', doudizhu: '斗地主', mahjong: '麻将',
      sicbo: '骰宝', treasure: '深海寻宝', events: '挑战与闲趣杯' };
    let entries = [...HELP_CONTENT[activeGame]];
    if (titles[rules]) {
      const selected = [titles[rules]];
      if (rules !== 'treasure' && rules !== 'events') selected.push('继续牌局','自动还款','挑战与闲趣杯');
      entries = selected.map(title => entries.find(e => e.title === title));
    }
    const prizes = window.CasinoCore.WIN_PRIZES[rules === 'tiles' ? 'tiles2048' : rules];
    if (prizes) {
      const reward = prizes.slice(1).map(n => n.toLocaleString('zh-CN')).join(' / ');
      const label = rules === 'guess' ? '用 10 次、8 至 9 次、7 次以内猜中，分别获得' :
        rules === 'tiles' ? '每局首次合成 2048 获得' : rules === 'puzzle' ? '按 3 至 6 阶分别获得' :
          '轻松、标准、挑战、大师分别获得';
      entries.unshift({ title: '胜局奖励', text: label + ' ' + reward + ' 筹码。' });
    }
    helpTitle.textContent = (titles[rules] || HELP_TITLES[activeGame]) +
      (['home','reader'].includes(activeGame) ? '' : ' · 游戏规则');
    helpBody.scrollTop = 0;
    helpBody.innerHTML = entries
      .map(
        (entry, index) => `
        <div class="help-step">
          <span class="help-step-number">${index + 1}</span>
          <div>
            <strong>${entry.title}</strong>
            <p>${entry.text}</p>
          </div>
        </div>`
      )
      .join('');

    if (activeGame === 'home' && window.chrome && window.chrome.webview) {
      helpBody.innerHTML +=
        '<p class="help-note">桌面版快捷键：按 Ctrl + Shift + H 可快速收起到右下角托盘。</p>';
    }

    helpModal.hidden = false;
    $('.app-shell').inert = true;
    window.setTimeout(() => closeHelpButton.focus(), 30);
  }

  function closeHelpModal() {
    if (helpModal.hidden) return;
    helpModal.hidden = true;
    $('.app-shell').inert = false;
    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
      lastFocusedElement.focus({ preventScroll: true });
    }
  }

  /* ------------------------------------------------------------------ */
  /* 事件绑定与初始化                                                    */
  /* ------------------------------------------------------------------ */

  function bindEvents() {
    bindAppearance();
    bindBackup();
    $('#homeFilter').addEventListener('click', event => {
      const choice = event.target.closest('[data-filter]');
      if (!choice) return;
      recentOnly = choice.dataset.filter === 'recent';
      $$('#homeFilter button').forEach(button => {
        button.classList.toggle('is-active', choice === button);
        button.setAttribute('aria-pressed', String(choice === button));
      });
      renderHome();
    });
    $('#libraryList').addEventListener('click', event => {
      const item = event.target.closest('[data-launch]');
      if (item) setActiveGame(item.dataset.launch);
    });
    $('#homeTreasure').addEventListener('click', () => {
      setActiveGame('casino');
      window.LeisureCasino.openTreasure();
    });
    $('#homeCup').addEventListener('click', () => {
      setActiveGame('casino');
      if (!window.LeisureCasino.pending()) window.LeisureCasino.showEvents();
    });
    $$('.nav-item').forEach((item) => {
      item.addEventListener('click', () => {
        if (item.dataset.game === activeGame) return;
        Sound.click();
        setActiveGame(item.dataset.game);
      });
    });

    guessForm.addEventListener('submit', handleGuessSubmit);

    guessInput.addEventListener('input', () => {
      if (feedback.classList.contains('is-error')) {
        showFeedback('neutral', '', '');
      }
    });

    resetGuessButton.addEventListener('click', () => {
      Sound.click();
      resetGuessRound({ focus: true });
    });

    playAgainButton.addEventListener('click', () => {
      Sound.click();
      resetGuessRound({ focus: true });
    });

    soundToggle.addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      writeStorage(STORAGE.sound, soundEnabled ? 'on' : 'off');
      renderSoundState();
      if (soundEnabled) {
        Sound.click();
        showToast('音效已开启');
      } else {
        showToast('音效已关闭', '—');
      }
    });

    boardCanvas.addEventListener('click', handleBoardClick);
    boardCanvas.addEventListener('pointermove', handleBoardMove);
    boardCanvas.addEventListener('pointerleave', handleBoardLeave);

    restartGomokuButton.addEventListener('click', () => {
      Sound.click();
      resetGomoku({ announce: true });
    });

    bannerAgain.addEventListener('click', () => {
      Sound.click();
      resetGomoku({ announce: true });
    });

    undoButton.addEventListener('click', undoGomoku);

    $$('#difficultyControl button').forEach((button) => {
      button.addEventListener('click', () => {
        changeDifficulty(button.dataset.level);
      });
    });

    tilesNewButton.addEventListener('click', () => {
      Sound.click();
      resetTilesRound(true);
    });

    minesBoard.addEventListener('click', (event) => {
      const cell = event.target.closest('.mine-cell');
      if (!cell) return;
      handleMinesReveal(Number(cell.dataset.index));
    });

    minesBoard.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const cell = event.target.closest('.mine-cell');
      if (!cell) return;
      toggleMinesFlag(Number(cell.dataset.index));
    });

    minesNewButton.addEventListener('click', () => {
      Sound.click();
      resetMinesRound(true);
    });

    minesDifficulty.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-level]');
      if (!button) return;
      changeMinesLevel(button.dataset.level);
    });

    puzzleBoard.addEventListener('click', (event) => {
      const tile = event.target.closest('.puzzle-tile');
      if (!tile) return;
      movePuzzleTile(Number(tile.dataset.index));
    });

    puzzleNewButton.addEventListener('click', () => {
      Sound.click();
      resetPuzzleRound(true);
    });

    puzzleSizeControl.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-size]');
      if (!button) return;
      changePuzzleSize(Number(button.dataset.size));
    });

    if (hideButton) {
      hideButton.addEventListener('click', () => {
        if (window.chrome && window.chrome.webview) {
          window.chrome.webview.postMessage('hide');
        } else {
          showToast('桌面版可用 Ctrl + Shift + H 快速收起');
        }
      });
    }

    readerImportButton.addEventListener('click', () => readerFileInput.click());
    readerEmptyImport.addEventListener('click', () => readerFileInput.click());
    readerFileInput.addEventListener('change', () => {
      if (readerFileInput.files && readerFileInput.files.length) {
        importReaderFiles(readerFileInput.files);
      }
    });

    ['dragenter', 'dragover'].forEach((type) => {
      readerDropzone.addEventListener(type, (event) => {
        event.preventDefault();
        readerDropzone.classList.add('is-dragover');
      });
    });
    readerDropzone.addEventListener('dragleave', (event) => {
      if (event.target === readerDropzone) readerDropzone.classList.remove('is-dragover');
    });
    readerDropzone.addEventListener('drop', (event) => {
      event.preventDefault();
      readerDropzone.classList.remove('is-dragover');
      if (event.dataTransfer && event.dataTransfer.files) {
        importReaderFiles(event.dataTransfer.files);
      }
    });

    readerBooksEl.addEventListener('click', (event) => {
      const deleteButton = event.target.closest('[data-delete-book]');
      if (deleteButton) {
        event.stopPropagation();
        deleteReaderBook(deleteButton.dataset.deleteBook);
        return;
      }
      const book = event.target.closest('[data-book-id]');
      if (book) openReaderBook(book.dataset.bookId);
    });
    readerBooksEl.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const book = event.target.closest('[data-book-id]');
      if (!book) return;
      event.preventDefault();
      openReaderBook(book.dataset.bookId);
    });

    readerBack.addEventListener('click', closeReader);
    readerTocToggle.addEventListener('click', () => {
      readerToc.hidden = !readerToc.hidden;
      readerContentWrap.classList.toggle('is-toc-open', !readerToc.hidden);
      readerSettingsPanel.hidden = true;
    });
    readerTocClose.addEventListener('click', () => {
      readerToc.hidden = true;
      readerContentWrap.classList.remove('is-toc-open');
    });
    readerTocList.addEventListener('click', (event) => {
      const item = event.target.closest('[data-chapter-index]');
      if (!item) return;
      readerScrollRatio = 0;
      renderReaderChapter(Number(item.dataset.chapterIndex), 0);
      saveReaderProgressNow();
      readerToc.hidden = true;
      readerContentWrap.classList.remove('is-toc-open');
    });
    readerSettingsToggle.addEventListener('click', () => {
      readerSettingsPanel.hidden = !readerSettingsPanel.hidden;
      readerToc.hidden = true;
      readerContentWrap.classList.remove('is-toc-open');
    });
    readerSettingsClose.addEventListener('click', () => {
      readerSettingsPanel.hidden = true;
    });

    readerContentWrap.addEventListener('scroll', updateReaderProgressFromScroll, { passive: true });

    readerFontSize.addEventListener('input', () => {
      readerSettings.fontSize = Number(readerFontSize.value);
      applyReaderSettings();
      saveReaderSettings();
    });
    readerLineHeight.addEventListener('input', () => {
      readerSettings.lineHeight = Number(readerLineHeight.value);
      applyReaderSettings();
      saveReaderSettings();
    });
    readerWidth.addEventListener('input', () => {
      readerSettings.width = Number(readerWidth.value);
      applyReaderSettings();
      saveReaderSettings();
    });
    readerThemeButtons.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-theme]');
      if (!button) return;
      readerSettings.theme = button.dataset.theme;
      applyReaderSettings();
      saveReaderSettings();
    });
    readerReimport.addEventListener('click', reparseReaderEncoding);
    readerPrev.addEventListener('click', () => goReaderChapter(-1));
    readerNext.addEventListener('click', () => goReaderChapter(1));
    document.addEventListener('keydown', handleReaderKeyboard);
    document.addEventListener('visibilitychange', () => {
      syncWindowVisibility();
      if (document.hidden && readerActiveBook) saveReaderProgressNow();
    });
    window.chrome?.webview?.addEventListener?.('message', event => {
      if (event.data !== 'window-hidden' && event.data !== 'window-shown') return;
      hostHidden = event.data === 'window-hidden';
      syncWindowVisibility();
    });

    poolModeControl.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-mode]');
      if (!button || button.dataset.mode === poolMode) return;
      poolMode = button.dataset.mode;
      writeStorage(STORAGE.poolMode, poolMode);
      lastPractice = null;
      practiceShots = practiceHits = 0;
      resetPoolGame();
    });
    poolDifficulty.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-level]');
      if (!button || button.dataset.level === poolDifficultyValue) return;
      poolDifficultyValue = button.dataset.level;
      writeStorage(STORAGE.poolDifficulty, poolDifficultyValue);
      resetPoolGame();
      showToast('难度已切换，新一局开始');
    });
    poolNewButton.addEventListener('click', resetPoolGame);
    $('#poolDrills').addEventListener('click', e => {
      const choice = e.target.closest('[data-drill]');
      if (!choice || Number(choice.dataset.drill) === poolDrill) return;
      poolDrill = Number(choice.dataset.drill);
      lastPractice = null;
      practiceShots = practiceHits = 0;
      resetPoolGame();
    });
    $('#poolReplay').addEventListener('click', () => {
      if (!lastPractice || poolMode !== 'practice' || poolGame.phase === 'rolling') return;
      resetPoolGame();
      replaying = true;
      executePoolShot(lastPractice.strength);
    });
    poolShootButton.addEventListener('click', shootPool);
    poolPower.addEventListener('input', () => {
      if (poolCharging) return;
      poolPowerValue.textContent = poolPower.value;
      drawPool();
    });

    poolCanvas.addEventListener('pointerdown', (event) => {
      if (!poolGame || event.button !== 0) return;
      if (poolGame.phase === 'ball-in-hand' && poolGame.turn === 'human') {
        const point = pointerToPool(event);
        if (poolGame.placeCueBall(point.x, point.y)) {
          Sound.low();
          updatePoolUI();
          drawPool();
        } else {
          Sound.error();
          showToast('这个位置不能放母球');
        }
        event.preventDefault();
        return;
      }
      if (poolGame.phase === 'aiming' && poolGame.turn === 'human') {
        startPoolCharge(event);
      }
    });
    poolCanvas.addEventListener('pointermove', (event) => {
      if (!poolGame) return;
      const point = pointerToPool(event);
      poolPointer = point;
      if (poolGame.phase === 'aiming' && poolGame.turn === 'human' && poolGame.cueBall.active) {
        poolAimAngle = Math.atan2(point.y - poolGame.cueBall.y, point.x - poolGame.cueBall.x);
      }
      if (poolGame.turn === 'human' && poolGame.phase !== 'rolling') drawPool();
    });
    poolCanvas.addEventListener('pointerup', releasePoolCharge);
    poolCanvas.addEventListener('pointercancel', () => {
      cancelPoolCharge();
      updatePoolUI();
      drawPool();
    });
    window.addEventListener('pointerup', releasePoolCharge);
    window.addEventListener('blur', () => {
      if (poolCharging) {
        cancelPoolCharge();
        updatePoolUI();
        drawPool();
      }
    });
    poolCanvas.addEventListener('pointerleave', () => {
      poolPointer.inside = false;
      drawPool();
    });

    helpButton.addEventListener('click', openHelpModal);
    closeHelpButton.addEventListener('click', closeHelpModal);
    helpModal.addEventListener('click', (event) => {
      if (event.target === helpModal) closeHelpModal();
    });

    document.addEventListener('keydown', handleGameKeys);

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && rankModal && !rankModal.hidden) {
        $('[data-rank-close]', rankModal).click();
        return;
      }
      if (event.key === 'Escape' && !helpModal.hidden) {
        closeHelpModal();
        return;
      }
      if (event.key !== 'Tab' || helpModal.hidden) return;
      const focusable = $$('button, [href], input, select, textarea', helpModal).filter(
        (element) => !element.disabled
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    window.addEventListener('resize', scheduleResize, { passive: true });
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(scheduleResize);
      observer.observe(boardFrame);
    }
  }

  function init() {
    tilesGame = new Core.Game2048();
    minesGame = new Core.Minesweeper({ level: minesLevel });
    puzzleGame = new Core.SlidingPuzzle({ size: puzzleSize });

    renderSoundState();
    resetGuessRound();
    resetTilesRound(false);
    resetMinesRound(false);
    resetPuzzleRound(false);
    initializeReaderSettings();
    initializePool();
    if (window.LeisureCasino) {
      window.LeisureCasino.init({
        showToast,
        sound: Sound,
        onChips: updateHeaderChips,
        currentTitle
      });
      updateHeaderChips(window.LeisureCasino.getBalance());
    }
    if (chipPill) {
      chipPill.addEventListener('click', () => window.LeisureCasino.bank());
      $('#retryPrize').addEventListener('click', payPrizes);
    }
    const rankCard = $('#rankCard');
    if (rankCard) {
      rankCard.addEventListener('click', openRankModal);
    }
    updateRankUI();
    updateGomokuUI();
    bindEvents();
    loadReaderBooks();

    const hash = window.location.hash.replace('#', '');
    const initialGame = Object.hasOwn(library, hash)
      ? hash
      : 'home';
    setActiveGame(initialGame, { keepFocus: true });
    scheduleResize();

    // 初始化时若游戏区域已经显示，补一次画布尺寸计算。
    window.requestAnimationFrame(() => {
      if (!gomokuView.hidden) resizeBoard();
    });
  }

  init();
});
