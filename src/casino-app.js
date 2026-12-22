/*
 * 闲趣 · 牌桌界面
 * 依赖 CasinoCore；由 app.js 在初始化时挂载。
 */
(function (global) {
  'use strict';

  const Core = global.CasinoCore;
  if (!Core) return;

  let host = {};
  let wallet = null;
  let events = null;
  let eventMenu = false;
  let treasure = null;
  let treasureOpen = false;
  let previousTier = 'normal';
  let root = null;
  let activeGame = null;
  let currentBet = 500;
  let currentTier = 'normal';
  let allInBet = false;
  let timer = null;
  let chipModal = null;
  let chipOrigin = null;

  let bj = null;
  let tc = null;
  let ddz = null;
  let mj = null;
  let sicbo = null;
  let sicboRolling = false;
  let ddzSelected = new Set();
  let lastFocus = null;
  let trackedGame = null;

  const GAME_META = {
    mahjong: {
      title: '麻将',
      kicker: 'MAHJONG · 推倒胡',
      tone: 'jade',
      desc: '四人推倒胡',
      note: '推倒胡 · 可吃、碰、杠、胡'
    },
    doudizhu: {
      title: '斗地主',
      kicker: 'DOU DIZHU · 三人局',
      tone: 'coral',
      desc: '三人叫分',
      note: '三人叫分 · 炸弹翻倍'
    },
    blackjack: {
      title: '21 点',
      kicker: 'BLACKJACK · 21',
      tone: 'ink',
      desc: '分牌与保险',
      note: '庄家软 17 要牌 · 黑杰克 6:5 · 首两张 9–11 可加倍'
    },
    threecard: {
      title: '炸金花',
      kicker: 'ZHA JIN HUA · 三张牌',
      tone: 'gold',
      desc: '四人比牌',
      note: '四人桌 · 特殊 235 只吃豹子'
    },
    sicbo: {
      title: '骰宝',
      kicker: 'SIC BO · 三颗骰子',
      tone: 'coral',
      desc: '17 个下注区',
      note: '任意豹子 1 赔 24 · 指定豹子 1 赔 150'
    }
  };

  function money(value) {
    return Number(value || 0).toLocaleString('zh-CN');
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clearTimer() {
    if (timer) {
      global.clearTimeout(timer);
      timer = null;
    }
  }

  function sound(name) {
    if (host.sound && typeof host.sound[name] === 'function') host.sound[name]();
  }

  function toast(message) {
    if (typeof host.showToast === 'function') host.showToast(message, wallet?.storageError === message ? '!' : undefined);
  }

  function chips() {
    return events?.session?.bank.balance ?? wallet?.balance ?? 0;
  }

  // 普通桌以一次玩家/AI 操作为存档边界，赛事继续使用各自的独立钱包。
  function turn(game, action, ...args) {
    if (events.session) return events.play(game, action, ...args);
    return wallet.play(activeGame, currentTier, game, action, ...args);
  }

  function scheduleOpponent() {
    if (tc) scheduleTcAi();
    if (ddz) scheduleDdzAi();
    if (mj) scheduleMjAi();
  }

  function opponentStep(game, action) {
    const result = turn(game, action);
    if (!result?.unsaved) return true;
    const dialog = document.getElementById('turnRetry');
    dialog.querySelector('p').textContent = result.message;
    dialog.onclose = () => {
      if (dialog.returnValue === 'retry') scheduleOpponent();
      else toast('牌局已保留，再次进入牌桌时继续');
    };
    dialog.returnValue = '';
    dialog.showModal();
    return false;
  }

  function leaveTable() {
    if (sicboRolling) return toast('骰子还在摇，稍等一下');
    if (!wallet.round || events.session) return backToLobby();
    const game = wallet.round;
    const exit = () => {
      const result = turn(game, 'leave');
      if (!result.ok) {
        toast(result.message);
        return scheduleOpponent();
      }
      backToLobby();
    };
    if (game === sicbo || !game.stake) return exit();
    clearTimer();
    const dialog = document.getElementById('confirmLeave');
    dialog.querySelector('h3').textContent = `放弃这局${GAME_META[activeGame].title}？`;
    const hands = game === bj ? `${bj.hands.length} 手共` : '本局投入的';
    dialog.querySelector('p').textContent = `放弃后，${hands} ${money(game.stake)} 筹码不退回。切换侧栏或关闭窗口可保留本局。`;
    dialog.onclose = () => dialog.returnValue === 'leave' ? exit() : scheduleOpponent();
    dialog.returnValue = '';
    dialog.showModal();
  }

  function showReview() {
    if (!bj || bj.phase !== 'over') return;
    const dialog = document.getElementById('roundReview');
    const signed = value => (value > 0 ? '+' : '') + money(value);
    const rows = bj.hands.map((hand, i) => [
      `第 ${i + 1} 手 · ${Core.handValue(hand.cards).total} 点`, signed(hand.payout - hand.stake)
    ]);
    if (bj.insurance) rows.push(['保险净额', signed(bj.insurancePayout - bj.insurance)]);
    rows.push(['总投入', money(bj.stake)], ['总赔付', money(bj.net + bj.stake)], ['本局净收益', signed(bj.net)]);
    if (bj.autoRepaid) rows.push(['自动还款', '−' + money(bj.autoRepaid)]);
    rows.push(['本局余额变化', signed(bj.net - (bj.autoRepaid || 0))]);
    dialog.querySelector('.review-lines').innerHTML = rows.map(([label, value]) =>
      `<div><span>${label}</span><b>${value}</b></div>`).join('');
    dialog.querySelector('p').textContent = bj.history.join('  →  ') || '首轮结算';
    dialog.showModal();
  }

  function syncRound(game) {
    if (trackedGame !== game) return;
    if (game.phase !== 'over') return;
    trackedGame = null;
    if (game.autoRepaid) toast(`自动还款 ${money(game.autoRepaid)} · 净盈利的 10%`);
    if (chipModal && !chipModal.hidden) renderChipModal(chipModal.dataset.tab);
  }

  function updateChips() {
    if (!root) return;
    const debt = wallet.debt || 0;
    const net = wallet.netWorth();
    const profit = wallet.profit();
    document.querySelectorAll('[data-chip-balance]').forEach((element) => {
      element.textContent = money(chips());
    });
    document.querySelectorAll('[data-chip-savings]').forEach(element => {
      element.textContent = money(wallet.savings);
    });
    document.querySelectorAll('[data-chip-debt]').forEach((element) => {
      element.textContent = money(debt);
    });
    document.querySelectorAll('[data-chip-net]').forEach((element) => {
      element.textContent = money(net);
      element.classList.toggle('is-negative', net < 0);
    });
    document.querySelectorAll('[data-chip-profit]').forEach((element) => {
      element.textContent = `${profit >= 0 ? '+' : '-'}${money(Math.abs(profit))}`;
      element.classList.toggle('is-negative', profit < 0);
      element.classList.toggle('is-positive', profit >= 0);
    });
    const daily = root.querySelector('[data-action="daily"]');
    if (daily) {
      daily.disabled = !wallet.dailyAvailable();
      daily.textContent = wallet.dailyAvailable() ? '领取每日 2,000' : '今日已领取';
    }
    const rescue = root.querySelector('[data-action="rescue"]');
    if (rescue) {
      rescue.hidden = !wallet.rescueAvailable();
    }
    if (typeof host.onChips === 'function') host.onChips(wallet.balance);
  }

  function ensureChipModal() {
    if (chipModal) return chipModal;
    chipModal = document.createElement('div');
    chipModal.className = 'chip-modal-backdrop';
    chipModal.hidden = true;
    chipModal.addEventListener('click', handleChipModalClick);
    chipModal.addEventListener('input', handleChipModalInput);
    chipModal.addEventListener('keydown', event => {
      if (event.key === 'Escape') closeChipModal();
    });
    document.body.appendChild(chipModal);
    return chipModal;
  }

  function openChipModal(tab) {
    if (events.session) return toast('请先返回挑战页，再打开银行');
    chipOrigin = document.activeElement;
    ensureChipModal();
    chipModal.dataset.tab = tab || 'loan';
    chipModal.dataset.trigger = tab || 'loan';
    chipModal.hidden = false;
    document.querySelector('.app-shell').inert = true;
    renderChipModal(chipModal.dataset.tab);
  }

  function closeChipModal() {
    if (chipModal) chipModal.hidden = true;
    document.querySelector('.app-shell').inert = false;
    if (document.documentElement.dataset.view === 'casino') refreshScreen();
    const origin = chipOrigin?.isConnected ? chipOrigin :
      root.querySelector(`[data-action="${chipModal.dataset.trigger}"]`);
    origin?.focus({ preventScroll: true });
  }

  function refreshScreen() {
    if (treasureOpen) return renderTreasure();
    if (activeGame) renderGame();
    else if (eventMenu) renderEvents();
    else renderLobby();
  }

  function handleChipModalClick(event) {
    const close = event.target.closest('[data-chip-close]');
    if (close || event.target === chipModal) {
      closeChipModal();
      return;
    }
    const tab = event.target.closest('[data-chip-tab]');
    if (tab) {
      chipModal.dataset.tab = tab.getAttribute('data-chip-tab');
      renderChipModal(chipModal.dataset.tab);
      return;
    }
    const presetAmount = event.target.closest('[data-bank-amount]');
    if (presetAmount) {
      const input = chipModal.querySelector('#bankAmount');
      input.value = presetAmount.dataset.bankAmount;
      input.focus();
      return;
    }
    const preset = event.target.closest('[data-loan-preset]');
    if (preset) {
      const input = chipModal.querySelector('#chipLoanAmount');
      if (input) {
        input.value = preset.getAttribute('data-loan-preset');
        const preview = chipModal.querySelector('#chipLoanPreview');
        if (preview) preview.textContent = loanPreview(Number(input.value), wallet.maxBorrowFace());
      }
      return;
    }
    const action = event.target.closest('[data-chip-action]');
    if (!action) return;
    const type = action.getAttribute('data-chip-action');
    if (type === 'deposit' || type === 'withdraw') {
      const raw = chipModal.querySelector('#bankAmount').value.trim();
      const result = wallet.transfer(type, /^\d+$/.test(raw) ? Number(raw) : 0);
      if (!result.ok) {
        chipModal.querySelector('#bankFeedback').textContent = result.message;
        sound('error');
        return;
      }
      sound('click');
      renderChipModal('bank');
      chipModal.querySelector('#bankFeedback').textContent =
        `已${type === 'deposit' ? '存入' : '取出'} ${money(result.amount)} 筹码`;
      if (document.documentElement.dataset.view === 'casino') refreshScreen();
    } else if (type === 'borrow') {
      const input = chipModal.querySelector('#chipLoanAmount');
      const result = wallet.borrow(Number(input ? input.value : 0));
      if (!result.ok) {
        toast(result.message);
        sound('error');
        return;
      }
      toast(`到账 ${result.received}，负债 +${result.debtAdded}`);
      sound('win');
      renderChipModal(chipModal.dataset.tab);
      updateChips();
      refreshScreen();
    } else if (type === 'repay') {
      const input = chipModal.querySelector('#chipRepayAmount');
      performWalletRepay(Number(input ? input.value : 0));
    } else if (type === 'repay-quick') {
      performWalletRepay(Math.min(1000, wallet.debt, wallet.balance));
    } else if (type === 'repay-full') {
      performWalletRepay(Math.min(wallet.debt, wallet.balance));
    } else if (type === 'auto-repay') {
      const result = wallet.setAutoRepay(!wallet.autoRepay);
      if (!result.ok) return toast(result.message);
      toast(result.autoRepay ? '已开启自动还款' : '已关闭自动还款');
      sound('click');
      renderChipModal(chipModal.dataset.tab);
      updateChips();
      refreshScreen();
    }
  }

  function performWalletRepay(amount) {
    const result = wallet.repay(Number(amount));
    if (!result.ok) {
      toast(result.message);
      sound('error');
      return;
    }
    let message = `已还款 ${result.repaid}`;
    if (result.repaidPrincipalGain > 0) message += ` · 累计已还本金 +${result.repaidPrincipalGain}`;
    if (result.creditUp) message += ` · 信用提升为${result.creditLevel}`;
    toast(message);
    sound('click');
    renderChipModal(chipModal.dataset.tab);
    updateChips();
    refreshScreen();
  }

  function handleChipModalInput(event) {
    if (event.target && event.target.id === 'chipLoanAmount') {
      const preview = chipModal.querySelector('#chipLoanPreview');
      if (preview) preview.textContent = loanPreview(Number(event.target.value), wallet.maxBorrowFace());
    }
  }

  function loanPreview(amount, maxFace) {
    const face = Math.max(1, Math.floor(Number(amount) || 0));
    if (Number.isFinite(Number(maxFace)) && face > Number(maxFace)) {
      return `超过可借上限 ${money(Number(maxFace))}`;
    }
    return `到账 ${Math.floor(face * 0.9)} · 负债 +${Math.floor(face * 1.3)}`;
  }

  function renderChipModal(tab) {
    if (!chipModal) return;
    const focused = document.activeElement;
    const debt = wallet.debt || 0;
    const net = wallet.netWorth();
    const activeTab = tab || 'loan';
    const creditLevel = wallet.creditLevel();
    const creditLimit = wallet.creditLimit();
    const maxDebt = wallet.maxDebt();
    const maxFace = wallet.maxBorrowFace();
    const progress = wallet.creditProgress();
    const nextLevel = progress.next;
    const creditLine = `<div class="chip-credit-line">
      <span>信用 <b>${creditLevel}</b> · 累计已还本金 ${money(progress.repaid)}</span>
      <span>可借本金 ${money(creditLimit)} · 最多可借 <b>${money(maxFace)}</b></span>
    </div>
    <div class="chip-credit-progress">
      <span>${nextLevel ? `下一等级：${nextLevel.name}` : '已达最高信用等级'}</span>
      <b>${nextLevel ? `${money(progress.repaid)} / ${money(nextLevel.min)}` : '信用已封顶'}</b>
    </div>`;
    const summary = `<div class="chip-modal-summary">
      <div><span>可用筹码</span><b data-chip-balance>${money(chips())}</b></div>
      <div><span>银行存款</span><b data-chip-savings>${money(wallet.savings)}</b></div>
      <div><span>负债</span><b data-chip-debt>${money(debt)}</b></div>
      <div><span>净资产</span><b data-chip-net class="${net < 0 ? 'is-negative' : ''}">${money(net)}</b></div>
    </div>`;
    const tabs = `<div class="chip-modal-tabs">
      <button type="button" data-chip-tab="bank" class="${activeTab === 'bank' ? 'is-active' : ''}">银行</button>
      <button type="button" data-chip-tab="loan" class="${activeTab === 'loan' ? 'is-active' : ''}">借款</button>
      <button type="button" data-chip-tab="repay" class="${activeTab === 'repay' ? 'is-active' : ''}">还款</button>
      <button type="button" data-chip-tab="ledger" class="${activeTab === 'ledger' ? 'is-active' : ''}">流水</button>
    </div>`;
    let body = '';
    if (activeTab === 'bank') {
      body = `<div class="chip-modal-body">
        <div class="bank-vault">
          <svg viewBox="0 0 110 76" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true">
            <path d="M12 26 55 5l43 21Z M16 64h78M10 71h90M24 32v26m20-26v26m22-26v26m20-26v26" stroke-linejoin="round" stroke-linecap="round"/>
            <circle cx="55" cy="18" r="3"/>
          </svg>
          <span>银行存款</span><strong>${money(wallet.savings)}</strong>
          <small>存款不参与下注</small>
        </div>
        ${wallet.round ? '<p class="chip-modal-note">结算或离桌后可存取筹码。</p>' : `
        <label class="chip-input-label" for="bankAmount">存取金额</label>
        <div class="chip-input-row bank-amount">
          <input id="bankAmount" type="text" inputmode="numeric" maxlength="16" autocomplete="off" placeholder="输入整数" aria-describedby="bankFeedback">
          <button type="button" data-bank-amount="${wallet.balance}" class="secondary-button">全存</button>
          <button type="button" data-bank-amount="${wallet.savings}" class="secondary-button">全取</button>
        </div>
        <div class="bank-choices">
          <button type="button" class="primary-button" data-chip-action="deposit" ${wallet.balance ? '' : 'disabled'}>存入</button>
          <button type="button" class="secondary-button" data-chip-action="withdraw" ${wallet.savings ? '' : 'disabled'}>取出</button>
        </div>
        <p id="bankFeedback" class="chip-modal-note" role="status">存取不计息，不收手续费</p>`}
      </div>`;
    } else if (activeTab === 'loan' && wallet.round) {
      body = `<div class="chip-modal-body">
        <div class="chip-bank-rule"><b>牌局进行中</b><span>结算或离桌后可新增借款。现在仍可还款、查看流水。</span></div>
      </div>`;
    } else if (activeTab === 'loan') {
      const loanValue = Math.max(0, Math.min(20000, maxFace));
      body = `<div class="chip-modal-body">
        <div class="chip-bank-rule"><b>九出十三归</b><span>借 1,000 实际到账 900，负债增加 1,300。一笔借款全部还清后计入累计已还本金。</span></div>
        <div class="chip-loan-presets">
          ${[1000, 5000, 10000, 20000, 50000, 100000]
            .map(
              (value) =>
                `<button type="button" data-loan-preset="${value}" ${
                  value > maxFace ? 'disabled' : ''
                }>${money(value)}</button>`
            )
            .join('')}
        </div>
        <label class="chip-input-label" for="chipLoanAmount">借款本金（最多 ${money(maxFace)}）</label>
        <div class="chip-input-row">
          <input id="chipLoanAmount" type="number" min="1" max="${Math.max(1, maxFace)}" step="100" value="${loanValue}" ${
            maxFace < 1 ? 'disabled' : ''
          }>
          <button class="primary-button" type="button" data-chip-action="borrow" ${
            maxFace < 1 ? 'disabled' : ''
          }>借入</button>
        </div>
        <div class="chip-loan-preview" id="chipLoanPreview">${loanPreview(loanValue, maxFace)}</div>
        <p class="chip-modal-note">${
          maxFace < 1
            ? '可借本金已用尽，先还款恢复额度。'
            : nextLevel
              ? `还清整笔借款后计入升级进度；累计已还本金 ${money(progress.repaid)} / ${money(nextLevel.min)}。`
              : '已达最高信用等级；正常还款即可。'
        }</p>
      </div>`;
    } else if (activeTab === 'repay') {
      const defaultRepay = Math.min(debt, wallet.balance, 10000);
      const canRepay = debt > 0 && wallet.balance > 0;
      body = `<div class="chip-modal-body">
        <div class="chip-bank-rule"><b>当前负债 ${money(debt)}</b><span>还款优先偿还最早一笔借款；一笔借款全部还清后，该笔本金计入累计已还本金。</span></div>
        <div class="chip-repay-presets">
          <button type="button" data-chip-action="repay-quick" ${
            !canRepay ? 'disabled' : ''
          }>还 1,000</button>
          <button type="button" data-chip-action="repay-full" data-chip-repay-full ${
            !canRepay ? 'disabled' : ''
          }>全部还清</button>
        </div>
        <label class="chip-input-label" for="chipRepayAmount">还款金额</label>
        <div class="chip-input-row">
          <input id="chipRepayAmount" type="number" min="1" max="${Math.max(1, debt)}" step="100" value="${defaultRepay}" ${
            !canRepay ? 'disabled' : ''
          }>
          <button class="primary-button" type="button" data-chip-action="repay" ${
            !canRepay ? 'disabled' : ''
          }>还款</button>
        </div>
        <p class="chip-modal-note">${
          debt <= 0
            ? '当前没有负债。'
            : wallet.balance <= 0
              ? '现金不足，暂时无法还款。'
              : `最多可还 ${money(debt)}；现金不足时无法还款。`
        }</p>
        <div class="chip-auto-row">
          <span>自动还款</span>
          <button type="button" class="chip-auto-toggle ${wallet.autoRepay ? 'is-on' : ''}" data-chip-action="auto-repay" aria-pressed="${wallet.autoRepay ? 'true' : 'false'}">${
            wallet.autoRepay ? '已开启' : '已关闭'
          }</button>
        </div>
        <p class="chip-modal-note">开启后，整手牌净盈利的 10% 自动还款；默认关闭。</p>
      </div>`;
    } else {
      const entries = wallet.ledger || [];
      body = `<div class="chip-modal-body">
        <div class="chip-ledger-head"><span>最近流水</span><b>${entries.length} 条</b></div>
        <div class="chip-ledger">
          ${
            entries.length
              ? entries
                  .slice(0, 80)
                  .map((entry) => {
                    const date = new Date(entry.time);
                    const time = Number.isNaN(date.getTime())
                      ? ''
                      : date.toLocaleString('zh-CN', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit'
                        });
                    const amountText = `${entry.amount >= 0 ? '+' : '-'}${money(Math.abs(entry.amount))}`;
                    const debtText = entry.debtDelta
                      ? `负债 ${entry.debtDelta >= 0 ? '+' : '-'}${money(Math.abs(entry.debtDelta))}`
                      : '';
                    return `<div class="chip-ledger-row ${entry.amount >= 0 ? 'is-in' : 'is-out'}">
                      <div class="chip-ledger-main"><strong>${escapeHtml(entry.label)}</strong><small>${time} · 余额 ${money(
                        entry.balance
                      )}${Number.isSafeInteger(entry.savings) ? ' · 存款 ' + money(entry.savings) : ''}</small></div>
                      <div class="chip-ledger-value"><b>${amountText}</b>${debtText ? `<small>${debtText}</small>` : ''}</div>
                    </div>`;
                  })
                  .join('')
              : '<div class="chip-ledger-empty">还没有流水，借一笔或打一局牌就有了。</div>'
          }
        </div>
      </div>`;
    }
    chipModal.innerHTML = `<section class="chip-modal" role="dialog" aria-modal="true" aria-label="筹码账户">
      <button class="chip-modal-close" type="button" data-chip-close aria-label="关闭">×</button>
      <div class="chip-modal-head"><h3>筹码账户</h3></div>
      ${summary}
      ${['loan', 'repay'].includes(activeTab) ? creditLine : ''}
      ${tabs}
      ${body}
      <p class="chip-modal-foot">仅本机虚拟数据。</p>
    </section>`;
    const previous = focused.dataset.chipAction;
    const focusTarget = previous ? chipModal.querySelector(`[data-chip-action="${previous}"]:enabled`) : null;
    (focusTarget || chipModal.querySelector(`[data-chip-tab="${activeTab}"]`)).focus({ preventScroll: true });
  }

  // 入口插画只用内联矢量图，离线可用，颜色和暗牌信息无关。
  function tableArt(key) {
    const suit = {
      diamond: 'M0-15L11 0L0 15L-11 0Z',
      heart: 'M0 12C-5 7-17-1-12-8Q-6-15 0-7Q6-15 12-8C17-1 5 7 0 12Z',
      spade: 'M0-14C-4-9-17-2-12 6Q-7 13-1 5L-5 14H5L1 5Q7 13 12 6C17-2 4-9 0-14Z'
    };
    const card = (x, y, angle, rank, symbol) => `<g transform="translate(${x} ${y}) rotate(${angle})">
      <rect x="-23" y="-31" width="46" height="64" rx="6" fill="#a89374"/>
      <rect x="-23" y="-34" width="46" height="64" rx="6" fill="#fffaf0" stroke="#eee1c2"/>
      <g fill="${symbol === suit.spade ? '#172e4c' : '#e63949'}">
        <text x="-18.5" y="-18" font-family="Georgia,serif" font-size="16" font-weight="bold">${rank}</text>
        <path d="${symbol}" transform="translate(1 1)"/>
        <path d="${symbol}" transform="translate(15 21) rotate(180) scale(.34)"/>
      </g>
    </g>`;
    const tile = (x, y, angle, ink, glyph) => `<g transform="translate(${x} ${y}) rotate(${angle})">
      <rect x="-22" y="-21" width="44" height="59" rx="7" fill="#007060"/>
      <rect x="-22" y="-26" width="44" height="59" rx="7" fill="#29b297"/>
      <rect x="-22" y="-30" width="44" height="59" rx="7" fill="#cfb88e"/>
      <rect x="-22" y="-34" width="44" height="58" rx="7" fill="#fff9e5" stroke="#fff"/>
      <text x="0" y="7" text-anchor="middle" font-size="34" fill="${ink}" font-weight="bold" font-family="KaiTi,serif">${glyph}</text>
    </g>`;
    const die = (x, y, a, red) => `<g transform="translate(${x} ${y}) rotate(${a})">
      <rect x="-25" y="-19" width="50" height="50" rx="12" fill="${red ? '#a92739' : '#dbb88c'}"/>
      <rect x="-25" y="-26" width="50" height="50" rx="12" fill="${red ? '#ff5258' : '#fff6df'}"/>
      <path d="M-22-13Q-21-23-12-23H13" fill="none" stroke="#fffc" stroke-width="2"/>
      <g fill="${red ? '#fff9ea' : '#ea3f48'}">
        <circle cx="-11" cy="-12" r="4.8"/><circle cx="11" cy="-12" r="4.8"/>
        <circle cx="-11" cy="10" r="4.8"/><circle cx="11" cy="10" r="4.8"/>
        ${red ? '<circle cy="-1" r="4.8"/>' : ''}
      </g>
    </g>`;
    const art = {
      mahjong: () => tile(44, 48, -19, '#087a52', '發') + tile(80, 54, 11, '#c13230', '中'),
      blackjack: () => card(43, 45, -17, 'A', suit.spade) + card(80, 54, 13, 'K', suit.heart),
      threecard: () => card(33, 56, -23, '7', suit.heart) + card(60, 47, 0, '7', suit.spade) + card(88, 56, 23, '7', suit.diamond),
      sicbo: () => die(43, 42, -18, false) + die(83, 59, 16, true),
      doudizhu: () => card(41, 53, -18, '2', suit.heart) + card(79, 55, 16, '2', suit.spade) +
        '<path d="M32 10L51 19L61 4L72 19L91 10L82 36H40Z" fill="#ffc34a" stroke="#ffed9a" stroke-width="2"/><path d="M39 31H83L82 37H40Z" fill="#df8722"/><path d="M61 14L66 21L61 28L56 21Z" fill="#be342d"/>',
      events: () => `<g transform="translate(2 0) rotate(9 60 50)">
        <path fill="none" stroke="#ffca51" stroke-width="7" d="M36 22H16Q15 54 47 54M82 22H103Q103 54 71 54"/>
        <path d="M29 13H90Q89 52 67 58H53Q31 52 29 13M54 57L49 75H70L66 57" fill="#ffbc39"/>
        <path d="M84 15Q79 48 53 56Q86 60 90 15M51 62L67 58L68 67Z" fill="#d77919"/>
        <path d="M38 25Q38 35 44 41M29 14H90" fill="none" stroke="#ffef9b" stroke-width="6" stroke-linecap="round"/>
        <path d="M60 21L65 30L75 32L67 39L69 49L60 44L51 49L53 39L45 32L55 30Z" fill="#fff5bb"/>
        <rect x="37" y="73" width="46" height="7" rx="3" fill="#ffcd4b"/>
        <rect x="31" y="80" width="58" height="10" rx="4" fill="#293352"/>
        <rect x="46" y="82" width="28" height="6" rx="1" fill="#ffe293"/>
      </g>`
    };
    return `<svg class="table-art" viewBox="0 0 124 100" aria-hidden="true">${art[key]()}</svg>`;
  }

  function cardHtml(card, hidden, extraClass) {
    if (!card || hidden) {
      return `<span class="pcard back ${extraClass || ''}" aria-label="暗牌">
        <i class="pcard-back-mark">♠</i>
      </span>`;
    }
    const red = card.red ? ' is-red' : '';
    const label = card.label;
    const corner = `<span class="pcard-corner is-top"><b>${escapeHtml(label)}</b><em>${escapeHtml(
      card.suitSymbol || ''
    )}</em></span>`;
    return `<span class="pcard${red}${card.value >= 16 ? ' is-wild' : ''} ${extraClass || ''}" data-suit="${escapeHtml(card.suitSymbol || '')}" aria-label="${escapeHtml(
      label + ' ' + (card.suitSymbol || '')
    )}">
      ${corner}
      ${cardCenter(card)}
      <span class="pcard-corner is-bottom"><b>${escapeHtml(label)}</b><em>${escapeHtml(
        card.suitSymbol || ''
      )}</em></span>
    </span>`;
  }

  function courtFigure(value) {
    const hat = {
      11: '<path d="M12 16Q10 4 25 7Q41 3 47 11L39 17Z" fill="#304974"/><path d="M12 15L41 11L43 16L13 20Z" fill="#e0a646"/>',
      12: '<path d="M13 6L23 11L30 2L37 11L47 6L43 18H17Z" fill="#daa348" stroke="#604921"/><circle cx="30" cy="11" r="3" fill="#cb3543"/>',
      13: '<path d="M11 4L22 10L29 1L36 10L47 4L42 17H16Z" fill="#edbb5b" stroke="#62431c"/><path d="M16 14H43" stroke="#af273d" stroke-width="3"/>'
    }[value];
    const half = `<path fill="currentColor" d="M0 55V42L20 33H37L60 44V55Z"/>
      <path fill="#d5a242" d="M5 40L12 36L45 55H33ZM39 33L47 37L20 55H9Z"/>
      <path d="M13 17Q9 31 14 39L28 34L37 43L46 35L42 15Z" fill="#243752"/>
      <path d="M22 16H39V23L43 28H39Q39 37 30 37L22 30Z" fill="#f6d5a0" stroke="#683e2e" stroke-width="1.25"/>
      <path d="M32 22H38M34 23V25M34 31H39" stroke="#402630" stroke-width="1.6"/>
      <path d="M20 20L17 28L19 34M15 22L13 29" fill="none" stroke="#e7ae4e" stroke-width="1.6"/>
      ${value === 13 ? '<path d="M23 25L31 32L39 34L36 43L25 37Z" fill="#283c58"/>' : ''}
      ${hat}
      <path fill="#d4a348" d="M50 17L55 23L50 29L45 23Z"/>
      <path d="M50 28V48M0 54H60" stroke="#e8b146" stroke-width="2"/>`;
    return `<span class="pcard-center is-court"><svg viewBox="0 0 60 110" aria-hidden="true">${half}<g transform="rotate(180 30 55)">${half}</g></svg></span>`;
  }

  function cardCenter(card) {
    if (card.value >= 16) return '<span class="pcard-center is-joker">★</span>';
    if (card.value >= 11 && card.value <= 13) return courtFigure(card.value);
    if (card.value === 14) {
      return `<span class="pcard-center is-ace">${escapeHtml(card.suitSymbol)}</span>`;
    }
    // 斗地主中的 2 使用排序值 15，牌面仍需绘制两个花色。
    const count = card.value === 15 ? 2 : card.value;
    const positions = [];
    if (count < 4) {
      positions.push([50, 9], [50, 91]);
    } else {
      const rows = count < 6 ? [9, 91] : count < 9 ? [9, 50, 91] : [9, 36, 64, 91];
      for (const y of rows) positions.push([20, y], [80, y]);
    }
    if ([3, 5, 9].includes(count)) positions.push([50, 50]);
    if (count === 7 || count === 8) positions.push([50, 29]);
    if (count === 8) positions.push([50, 71]);
    if (count === 10) positions.push([50, 22], [50, 78]);
    return `<span class="pcard-center pcard-pips">${positions.map(([x, y]) =>
      `<i style="left:${x}%;top:${y}%;rotate:${y > 50 ? 180 : 0}deg">${escapeHtml(card.suitSymbol)}</i>`
    ).join('')}</span>`;
  }

  function suitTile(suit, count) {
    const isDot = suit === '筒';
    const red = '#cb3140', green = '#08856a', blue = '#1655a0';
    let face;
    if (count === 1 && !isDot) {
      // 一索的翠鸟
      face = `<path d="M10 30Q18 25 15 13Q22 4 29 14L34 16L27 18Q22 30 17 31L7 46L11 31Z" fill="${green}"/>
        <path d="M7 35Q10 19 21 20L15 30L4 40Z" fill="${blue}"/>
        <path d="M13 13Q18 3 26 9L27 12Z" fill="${red}"/>
        <circle cx="24" cy="14" r="1.7" fill="#fff"/><path d="M18 31L22 36L18 38" fill="none" stroke="${red}" stroke-width="2.4"/>`;
    } else if (count === 1) {
      face = `<circle cx="18" cy="25" r="14" fill="none" stroke="${blue}" stroke-width="3"/>
        <circle cx="18" cy="25" r="9.5" fill="none" stroke="${green}" stroke-width="5" stroke-dasharray="2 1.6"/>
        <circle cx="18" cy="25" r="5.5" fill="${red}"/><circle cx="18" cy="25" r="2.5" fill="#fff4d6"/>`;
    } else {
      const groups = {
        2: [[18, 13], [18, 37]],
        3: [[8, 10], [18, 25], [28, 40]],
        4: [[8, 12], [28, 12], [8, 38], [28, 38]],
        5: [[8, 10], [28, 10], [18, 25], [8, 40], [28, 40]],
        6: [[8, 9], [28, 9], [8, 25], [28, 25], [8, 41], [28, 41]],
        7: [[6, 6], [18, 12], [30, 18], [9, 29], [27, 29], [9, 43], [27, 43]],
        8: [[9, 6], [27, 6], [9, 18.5], [27, 18.5], [9, 31.5], [27, 31.5], [9, 44], [27, 44]],
        9: [9, 25, 41].flatMap(y => [6, 18, 30].map(x => [x, y]))
      };
      const size = count < 4 ? 7.4 : count < 7 ? 6.6 : 5.4;
      face = groups[count].map(([x, y], i) => {
        const accent = count === 5 && i === 2 || count === 7 && i < 3 || count === 9 && i >= 6;
        const ink = accent ? red : isDot ? [blue, green, red][count === 9 ? Math.floor(i / 3) : i % 2] : i % 3 === 2 ? blue : green;
        return isDot
          ? `<circle cx="${x}" cy="${y}" r="${size}" fill="${ink}"/><circle cx="${x}" cy="${y}" r="${size * 0.51}" stroke="#fff7df" stroke-width="1.7" fill="none"/>`
          : `<g transform="translate(${x} ${y}) scale(${size / 6})" fill="${ink}"><rect x="-2.8" y="-5.6" width="5.6" height="11.2" rx="2"/><rect x="-4.5" y="-1" width="9" height="2" rx="1"/><path stroke="#fff9" d="M-1-4V-1M-1 1V4"/></g>`;
      }).join('');
    }
    return `<svg viewBox="0 0 36 50" aria-hidden="true">${face}</svg>`;
  }

  function mjFaceHtml(tile) {
    if (tile.suit === '万') {
      const numerals = '一二三四五六七八九';
      return `<span class="mj-wan"><b>${numerals[tile.num - 1]}</b><em>萬</em></span>`;
    }
    if (tile.suit === '筒' || tile.suit === '条') return suitTile(tile.suit, tile.num);
    if (tile.suit === '风') {
      return `<span class="mj-honor is-wind">${escapeHtml(tile.label)}</span>`;
    }
    if (tile.suit === '箭') {
      if (tile.label === '白') {
        return '<span class="mj-honor is-white"><i></i></span>';
      }
      const tone = tile.label === '中' ? 'is-red' : 'is-green';
      return `<span class="mj-honor ${tone}">${escapeHtml(tile.label)}</span>`;
    }
    return `<span class="mj-honor">${escapeHtml(tile.label)}</span>`;
  }

  function tileHtml(tile, options) {
    const opts = options || {};
    const className = [
      'mj-tile',
      tile.honor ? 'is-honor' : '',
      tile.suit === '万' ? 'is-wan' : '',
      tile.suit === '筒' ? 'is-tong' : '',
      tile.suit === '条' ? 'is-tiao' : '',
      opts.selected ? 'is-selected' : '',
      opts.small ? 'is-small' : ''
    ]
      .filter(Boolean)
      .join(' ');
    const face = `<span class="mj-tile-face">${mjFaceHtml(tile)}</span>`;
    if (opts.small) return `<span class="${className}" role="img" aria-label="${escapeHtml(tile.label)}">${face}</span>`;
    return `<button class="${className}" type="button" data-tile-id="${escapeHtml(tile.id)}"
      aria-label="${escapeHtml(tile.label)}">${face}</button>`;
  }

  function rowCards(cards, options) {
    const opts = options || {};
    return `<div class="pcard-row ${opts.className || ''}">${cards
      .map((card) => cardHtml(card, opts.hidden, opts.extraClass))
      .join('')}</div>`;
  }

  function tierConfig(tier) {
    return (Core.TABLE_TIERS && Core.TABLE_TIERS[tier]) || Core.TABLE_TIERS.normal;
  }

  function tableLimit(gameKey, tier) {
    const config = tierConfig(tier || currentTier);
    return (config.limits && config.limits[gameKey]) || { maxBet: 20000 };
  }

  function playerTitle() {
    try {
      return typeof host.currentTitle === 'function' ? host.currentTitle() : null;
    } catch (error) {
      return null;
    }
  }

  function tierUnlocked(tier) {
    if (tier === 'normal') return true;
    const level = wallet.creditLevelInfo().id;
    const title = playerTitle();
    const titleIndex = title && Number.isFinite(title.index) ? title.index : 0;
    if (tier === 'high') return level !== 'normal' || titleIndex >= 1;
    if (tier === 'whale') return level === 'great' || level === 'black' || titleIndex >= 5;
    return false;
  }

  function tierRequirement(tier) {
    if (tier === 'high') return '信用良好 或 小试牛刀';
    if (tier === 'whale') return '信用优秀 或 一代宗师';
    return '';
  }

  function ensureTier() {
    if (!tierUnlocked(currentTier)) currentTier = 'normal';
    return currentTier;
  }

  function tierTabsHtml() {
    return `<div class="table-tier-tabs" role="group" aria-label="桌型">
      ${['normal', 'high', 'whale']
        .map((tier) => {
          const config = tierConfig(tier);
          const unlocked = tierUnlocked(tier);
          return `<button type="button" class="table-tier-button ${
            currentTier === tier ? 'is-active' : ''
          }" data-table-tier="${tier}" ${unlocked ? '' : 'disabled'} title="${
            unlocked ? `${config.name} · 最低 ${money(config.minBet)}` : `${config.name}需要 ${tierRequirement(tier)}`
          }">${config.name}${unlocked ? '' : ' · 未解锁'}</button>`;
        })
        .join('')}
    </div>`;
  }

  function betButtons(actionPrefix) {
    const limit = tableLimit(actionPrefix);
    const tier = tierConfig(currentTier);
    const maxBet = limit.maxBet || tier.minBet || 50;
    const chipValues = tier.chips || [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
    const allInValue = Math.min(chips(), maxBet);
    return `<div class="bet-options" role="group" aria-label="底注">
      ${chipValues
        .filter(value => value <= maxBet && value >= tier.minBet)
        .map(
          (value) =>
            `<button class="bet-chip ${
              !allInBet && value === currentBet ? 'is-active' : ''
            }" type="button" data-bet="${value}" ${
              chips() < value || value > maxBet || value < tier.minBet ? 'disabled' : ''
            }>${money(value)}</button>`
        )
        .join('')}
      <button class="bet-chip bet-chip-allin ${
        allInBet && chips() > 0 && currentBet === allInValue ? 'is-active' : ''
      }" type="button" data-action="bet-allin" ${chips() <= 0 ? 'disabled' : ''}>${
        chips() > maxBet ? `梭哈 ${money(maxBet)}` : '梭哈'
      }</button>
    </div>
    <p class="bet-allin-note">底注 ${money(tier.minBet)} – ${money(maxBet)} · 梭哈以桌限为准</p>`;
  }

  function startPanel(gameKey) {
    const meta = GAME_META[gameKey];
    ensureTier();
    const tier = tierConfig(currentTier);
    const limit = tableLimit(gameKey);
    const maxBet = limit.maxBet || 20000;
    const minBet = tier.minBet || 50;
    const canStart = chips() >= currentBet && currentBet >= minBet && currentBet <= maxBet;
    return `<section class="casino-start">
      <div class="casino-start-icon">${tableArt(gameKey)}</div>
      <div class="casino-start-copy">
        <h3>选择底注</h3>
        <p class="casino-start-note">${meta.note}</p>
      </div>
      <div class="casino-start-actions">
        ${events.session ? '' : tierTabsHtml()}
        <div class="bet-label">本局底注 <b>${money(currentBet)}</b></div>
        ${betButtons(gameKey)}
        <div class="casino-entry-row">
        <button class="primary-button casino-start-button" type="button" data-action="${gameKey}-start" ${
          canStart ? '' : 'disabled'
        }>开始牌局</button>
        ${events.session ? '' : '<button class="secondary-button casino-start-loan" type="button" data-action="loan">账户</button>'}
        </div>
        ${canStart ? '' : `<p class="casino-start-hint" role="status">${
          chips() < minBet ? `余额不足，最低需要 ${money(minBet)}` : '请选择余额范围内的底注'
        }${events.session ? '' : treasureLink()}</p>`}
      </div>
    </section>`;
  }

  function accountButton() {
    return events.session ? '' : '<button class="secondary-button casino-loan-button" type="button" data-action="loan">账户</button>';
  }

  function roundButtons(action) {
    const session = events.session;
    if (!session) {
      const minimum = action === 'sicbo-again' ? currentBet : tierConfig(currentTier).minBet;
      const again = chips() < minimum
        ? '<button class="primary-button" type="button" data-action="treasure">免费赢筹码</button>'
        : `<button class="primary-button" type="button" data-action="${action}">再来一局</button>`;
      return `${again}<button class="secondary-button" type="button" data-action="back">回牌桌</button>`;
    }
    const result = session.result;
    const label = session.mode === 'daily' ? '免费再试' : result?.won ? '下一关' : '再战本关';
    return `${result?.next ? `<button class="primary-button" type="button" data-action="event-next">${label}</button>` : ''}
      <button class="secondary-button" type="button" data-action="back">返回挑战</button>`;
  }

  function shell(title, kicker, body) {
    const session = events.session;
    const cup = session?.mode === 'cup';
    const mode = cup ? `闲趣杯 · 第 ${session.stage + 1} / 3 关` : '每日挑战';
    return `<div class="casino-game-view">
      <div class="casino-game-bar">
        <button class="casino-back" type="button" data-action="back">← ${session || (treasureOpen && eventMenu) ? '返回挑战' : treasureOpen && activeGame ? '返回' + GAME_META[activeGame].title : '返回牌桌'}</button>
        <div class="casino-game-title">
          ${session ? `<span class="casino-kicker">${mode}</span>` : ''}
          <h3>${title}</h3>
        </div>
        <div class="casino-mini-wallet">${session ? (cup ? '杯赛' : '练习') : ''}筹码 <b data-chip-balance>${money(chips())}</b></div>
      </div>
      ${session?.result ? `<div class="event-result" role="status">${session.result.message}</div>` : ''}
      ${session?.saveFailed ? '<div class="event-result" role="alert">未能保存进度，请检查本机存储空间。</div>' : ''}
      ${body}
    </div>`;
  }

  function renderLobby() {
    if (!root) return;
    const credit = wallet.creditProgress();
    const progressText = credit.next
      ? `距${credit.next.name}还需还本 ${money(credit.target - credit.repaid)}` : '已达最高信用等级';
    const progress = credit.next ? (credit.repaid - credit.level.min) / (credit.target - credit.level.min) : 1;
    const cards = Object.keys(GAME_META)
      .map((key) => {
        const meta = GAME_META[key];
        return `<button class="casino-card tone-${meta.tone}" type="button" data-casino="${key}">
          ${tableArt(key)}
          <span class="casino-card-body"><strong>${meta.title}</strong><small>${meta.desc}</small></span>
        </button>`;
      })
      .join('');

    root.innerHTML = `<div class="casino-lobby">
      <section class="casino-hero">
        <div class="chip-wallet">
          <span class="wallet-emblem" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="chip-wallet-label">我的筹码</span>
          <b class="chip-wallet-value" data-chip-balance>${money(chips())}</b>
          <div class="chip-wallet-debt">
            存款 <b data-chip-savings>${money(wallet.savings)}</b><span>·</span>
            负债 <b data-chip-debt>${money(wallet.debt || 0)}</b>
            <span>·</span>
            净资产 <b data-chip-net>${money(wallet.netWorth())}</b>
          </div>
          <div class="chip-wallet-profit">净资产变化 <b data-chip-profit>${wallet.profit() >= 0 ? '+' : '-'}${money(
            Math.abs(wallet.profit())
          )}</b></div>
        </div>
        <div class="casino-hero-copy">
          <div class="wallet-credit"><strong>${wallet.creditLevel()}信用</strong><span>可借本金 ${money(wallet.maxBorrowFace())}</span></div>
          <progress value="${progress}" max="1" aria-label="信用升级进度"></progress>
          <p>${progressText}</p>
          <div class="chip-wallet-actions">
            <button class="chip-wallet-button" type="button" data-action="bank">银行</button>
            <button class="chip-wallet-button is-ghost" type="button" data-action="loan">借款</button>
            <button class="chip-wallet-button is-ghost" type="button" data-action="repay">还款</button>
            <button class="chip-wallet-button is-ghost" type="button" data-action="ledger">流水</button>
            <button class="chip-wallet-button" type="button" data-action="daily">${
              wallet.dailyAvailable() ? '每日 2,000' : '今日已领'
            }</button>
            <button class="chip-wallet-button is-ghost" type="button" data-action="rescue" ${
              wallet.rescueAvailable() ? '' : 'hidden'
            }>救济 1,000</button>
          </div>
        </div>
      </section>
      <div class="casino-section-head">
        <h3>游戏与赛事</h3>
        ${treasureLink()}
      </div>
      <div class="casino-grid">${cards}
        <button class="casino-card event-card" type="button" data-action="events" aria-label="挑战与闲趣杯">
          ${tableArt('events')}
          <span class="casino-card-body">
            <strong>闲趣杯</strong>
            <small>${events.data.cup ? `继续第 ${events.data.cup.stage + 1} 关` : '每日挑战与徽章'}</small>
          </span>
        </button>
      </div>
    </div>`;
    updateChips();
  }

  // 翻开后才创建对应图案，盖住的牌不含牌面信息。
  const seaIcons = [
    ['小丑鱼', `<path fill="#ea611e" d="M69 48Q94 17 90 51T69 55M32 32Q44 10 63 32M33 67Q46 90 62 68"/>
      <path fill="#ff912e" d="M6 50C17 19 57 18 79 50C59 85 15 77 6 50"/>
      <path fill="#fff9dd" d="M27 30Q39 49 27 70L40 74Q53 51 40 27M58 32Q64 49 56 70L66 64Q73 51 67 39"/>
      <circle cx="21" cy="46" r="6" fill="#202f42"/><circle cx="19" cy="44" r="2" fill="white"/> `],
    ['螃蟹', `<g stroke="#d04a2f" stroke-width="6" stroke-linecap="round" fill="none">
      <path d="M31 55L13 38M69 55L87 38M30 58L12 63L7 70M32 65L19 73L17 80M70 58L88 63L93 70M68 65L81 73L83 80"/></g>
      <path fill="#ef553b" d="M11 18Q13 31 24 27L30 16C47 42 10 57 5 35Q3 25 11 18M89 18Q87 31 76 27L70 16C53 42 90 57 95 35Q97 25 89 18"/>
      <rect x="20" y="36" width="60" height="41" rx="20" fill="#ff674c"/>
      <path d="M37 34V44M63 34V44" stroke="#ef553b" stroke-width="8"/>
      <circle cx="37" cy="33" r="6" fill="#243244"/><circle cx="63" cy="33" r="6" fill="#243244"/>
      <path d="M43 55Q50 62 57 55" stroke="#8d2c26" stroke-width="3" fill="none" stroke-linecap="round"/>`],
    ['海龟', `<g transform="rotate(32 50 50)"><path fill="#73bc71" d="M35 35Q-3 21 7 59L35 48M65 35Q103 21 93 59L65 48M35 68Q9 84 28 89L49 72M65 68Q91 84 72 89L51 72"/>
      <circle cx="50" cy="20" r="14" fill="#8cca64"/><path stroke="#15394a" stroke-width="5" stroke-linecap="round" d="M42 17h.2M58 17h.2"/>
      <ellipse cx="50" cy="55" rx="26" ry="31" fill="#128269" stroke="#abe375" stroke-width="5"/>
      <path fill="#47ba74" stroke="#9adc76" stroke-width="3" d="M37 49L50 39L63 49L58 65H42ZM50 39V27M37 49L26 45M63 49L74 45M42 65L32 75M58 65L68 75"/></g>`],
    ['鲸鱼', `<path d="M31 25Q30 13 21 14M37 23Q41 12 48 14" stroke="#58c7eb" stroke-width="6" stroke-linecap="round" fill="none"/>
      <path d="M7 54C9 24 47 19 59 45Q73 63 77 46Q60 42 68 24L81 36Q88 23 97 29Q97 43 86 47Q84 78 48 83Q7 85 7 54" fill="#4387d6"/>
      <path d="M8 60Q45 77 80 58Q67 86 33 82Q14 80 8 60" fill="#a5e3ef"/>
      <path d="M38 58Q43 78 56 69L49 59" fill="#2462a3"/><circle cx="24" cy="48" r="5" fill="#162e52"/>`],
    ['海星', `<path d="M46 9Q51 0 55 9L65 33L92 38Q100 40 93 48L72 64L76 88Q76 98 67 91L49 79L26 90Q16 94 19 82L25 60L6 41Q0 33 13 34L37 32Z" fill="#f57d35"/>
      <path fill="#ffa532" d="M50 8L56 41L92 42L59 54L71 86L49 62L24 84L40 53L10 38L44 41Z"/>
      <path stroke="#fff0a2" stroke-linecap="round" stroke-width="5" d="M50 22v.1M50 33v.1M65 45h.1M76 43h.1M59 64h.1M65 74h.1M39 63h.1M32 72h.1M32 43h.1M23 40h.1"/>
      <circle cx="50" cy="50" r="7" fill="#ffed91"/>`],
    ['水母', `<path stroke="#da67ae" stroke-width="6" d="M24 48C7 76 36 66 21 83M41 44C26 65 58 71 39 91M58 48C45 60 77 70 59 89M75 46C62 62 92 69 76 80" fill="none" stroke-linecap="round"/>
      <path fill="#f88dc0" d="M11 46A39 36 0 0 1 89 46Q88 67 70 55Q60 68 50 56Q39 68 30 55Q11 66 11 46"/>
      <path stroke="#ffd4ec" stroke-linecap="round" fill="none" stroke-width="6" d="M24 33Q29 22 40 21"/>
      <path stroke="#722555" stroke-linecap="round" stroke-width="6" d="M36 43h.1M65 43h.1"/>`],
    ['章鱼', `<path fill="none" d="M35 53Q24 87 11 67M43 50Q41 93 29 81M57 50Q59 93 71 81M65 53Q76 87 89 67" stroke="#9266ca" stroke-width="12" stroke-linecap="round"/>
      <ellipse cx="50" cy="38" rx="32" ry="30" fill="#aa84e1"/>
      <path d="M31 29L35 25" stroke="#decdf8" stroke-width="6" stroke-linecap="round"/>
      <path stroke="#38235a" stroke-width="7" stroke-linecap="round" d="M36 43h.1M64 43h.1"/>
      <circle cx="50" cy="54" r="5" stroke="#834aa9" stroke-width="4" fill="#f4bedc"/>`],
    ['灯塔', `<path fill="#ffd450" d="M41 26L2 15V47L41 33M59 26L98 15V47L59 33"/>
      <path fill="#fff0ce" stroke="#365273" stroke-width="4" d="M37 36V20H63V36L73 88H27Z"/>
      <path fill="#ed5644" d="M35 47L65 39L68 52L32 63M30 72L69 60L72 74L28 87M28 21L50 5L72 21Z"/>
      <path d="M29 37H71M18 89H82" stroke="#253d58" stroke-width="6" stroke-linecap="round"/>
      <path d="M43 89V78Q50 70 57 78V89" fill="#253d58"/>`],
    ['船锚', `<g stroke="#c07e22" stroke-width="12" fill="none" stroke-linecap="round"><circle cx="50" cy="21" r="12"/>
      <path d="M50 34V83M30 45H70M16 65Q47 101 84 65"/></g>
      <path fill="#f1ab2b" d="M7 48L38 64L10 77M93 48L62 64L90 77"/>
      <path stroke="#ffd057" stroke-width="5" d="M48 34V80M30 43H70M19 66Q50 94 81 66M38 20Q40 6 54 9" fill="none" stroke-linecap="round"/>`],
    ['蓝宝石', `<path fill="#1170ae" d="M5 39L25 13H75L95 39L50 91Z"/><path fill="#43cef1" d="M25 13L33 39L50 13L67 39L75 13Z"/>
      <path fill="#8debf7" d="M5 39L25 13L33 39L50 13L67 39Z"/><path fill="#1ea4e1" d="M33 39H67L50 91ZM75 13L67 39H95Z"/>
      <path fill="#23569e" d="M67 39H95L50 91Z"/><path d="M15 37L26 22L30 36Z" fill="#e3ffff"/>`]
  ];

  const treasureChest = `<svg viewBox="0 0 164 118" aria-hidden="true" class="dive-chest">
    <defs><linearGradient id="diveGold" x2=".4" y2="1"><stop stop-color="#fff5a6"/><stop offset=".46" stop-color="#ffcb4b"/><stop offset="1" stop-color="#dc761d"/></linearGradient></defs>
    <ellipse cx="82" cy="103" rx="65" ry="7" fill="#104856" opacity=".14"/>
    <g transform="rotate(-7 80 63)">
      <path d="M30 55L23 31Q21 16 38 12H111Q130 12 132 31L136 54Z" fill="#733416" stroke="#ea9321" stroke-width="5"/>
      <path d="M32 34Q28 19 43 19H108Q122 19 124 34V51H36Z" fill="#48252b"/>
      <g fill="url(#diveGold)" stroke="#e28e16" stroke-width="2">
        <circle cx="51" cy="49" r="14"/><circle cx="71" cy="41" r="13"/><circle cx="109" cy="43" r="15"/>
        <circle cx="90" cy="47" r="14"/><circle cx="123" cy="56" r="14"/><circle cx="39" cy="61" r="12"/>
        <circle cx="63" cy="56" r="13"/><circle cx="98" cy="59" r="13"/>
      </g>
      <path d="M31 57H139L133 93Q131 101 118 101H48Q36 100 36 91Z" fill="#b4531d" stroke="#793819" stroke-width="4"/>
      <path d="M34 78H134" stroke="#78341c" stroke-width="3"/>
      <path d="M48 60L52 101H64L60 60M106 60L105 101H117L119 60" fill="url(#diveGold)"/>
      <rect x="27" y="54" width="116" height="11" rx="5" fill="url(#diveGold)"/><rect x="69" y="57" width="29" height="29" rx="7" stroke="#ffe589" stroke-width="2" fill="url(#diveGold)"/>
      <path d="M79 78L81 72A5 5 0 1 1 86 72L88 78Z" fill="#693521"/>
    </g>
    <g stroke="#c87c23" fill="url(#diveGold)"><rect x="114" y="95" width="34" height="10" rx="5"/><rect x="118" y="88" width="34" height="10" rx="5"/><rect x="116" y="81" width="34" height="10" rx="5"/><circle cx="27" cy="90" r="16"/></g>
    <circle cx="27" cy="90" r="11" fill="#eba128" stroke="#ffed96" stroke-width="2"/>
    <path fill="#ffeb80" d="M27 82L34 90L27 98L20 90Z"/>
    <path fill="#ffd055" d="M13 21Q14 32 25 33Q14 34 13 45Q12 34 1 33Q12 32 13 21M137 0Q139 14 151 15Q139 17 137 30Q135 17 123 15Q135 14 137 0M152 44L155 51L162 54L155 57L152 64L149 57L142 54L149 51Z"/>
  </svg>`;

  const seaFloor = `<svg class="dive-sea" aria-hidden="true" viewBox="0 0 600 500" preserveAspectRatio="none">
    <path fill="#cdfdee" opacity=".07" d="M160 0H242L0 430V280ZM268 0H290L28 485ZM337 0H494L215 500H128Z"/>
    <g fill="none" stroke="#8ae4e2" stroke-width="2" opacity=".32">
      <circle cx="39" cy="94" r="8"/><circle cx="51" cy="75" r="3"/><circle cx="24" cy="205" r="4"/>
      <circle cx="567" cy="341" r="8"/><circle cx="575" cy="320" r="4"/><circle cx="582" cy="128" r="5"/>
    </g>
    <path fill="#083550" opacity=".55" d="M0 388Q70 430 135 454T320 462Q450 416 510 436Q567 433 600 365V500H0Z"/>
    <path fill="#072a43" opacity=".75" d="M0 421Q132 498 230 477T410 468Q525 485 600 412V500H0Z"/>
    <g fill="#1a7c83"><path id="diveWeed" d="M0 497Q33 403 7 340Q37 369 28 433Q28 367 56 344Q38 390 44 433Q47 390 77 384Q59 412 51 479ZM14 450Q7 372 0 369V448Z"/>
      <use href="#diveWeed" transform="translate(600 27) scale(-1 1)" opacity=".7"/></g>
    <path fill="#0a3948" d="M0 428Q90 477 142 500H0ZM600 444L486 500H600Z"/>
  </svg>`;

  const diveBack = `<svg viewBox="0 0 80 80" aria-hidden="true">
    <g stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none">
      <path d="M40 67Q25 56 13 43Q5 30 17 26Q18 16 28 17Q33 9 40 14Q47 9 52 17Q62 16 63 26Q75 30 67 43Q55 56 40 67Z"/>
      <path d="M29 58L27 66Q32 69 40 67Q48 69 53 66L51 58M40 15V60M28 18L37 60M52 18L43 60M17 27L34 59M63 27L46 59"/>
    </g>
    <path fill="currentColor" d="M8 9L10 14L15 16L10 18L8 23L6 18L1 16L6 14ZM68 54L70 59L75 61L70 63L68 68L66 63L61 61L66 59Z"/>
  </svg>`;

  function treasureLink() {
    return `<button type="button" class="dive-link" data-action="treasure">${diveBack}深海寻宝 · 免费赢筹码</button>`;
  }

  function openTreasure() {
    if (wallet.round || events.session || sicboRolling) return toast('请先结束当前牌局或退出赛事');
    if (!treasure.state) {
      const result = treasure.start();
      if (!result.ok) return toast(result.message);
    }
    clearTimer();
    treasureOpen = true;
    renderTreasure();
    root.closest('.view').scrollTop = 0;
    root.querySelector(treasure.over ? '[data-action="dive-again"]' : '.dive-card:not(.is-open)')?.focus({ preventScroll: true });
    sound('click');
  }

  function renderTreasure() {
    const { level, deck } = treasure.state;
    clearTimer();
    root.innerHTML = shell('深海寻宝', '', `<section class="dive">
      <div class="dive-water">
        ${seaFloor}
        <div class="dive-grid" role="group" aria-label="寻宝翻牌" style="--cols:${level >= 2 ? 5 : 4};--rows:${level === 0 ? 3 : 4}">
          ${deck.map((_, i) => `<button type="button" class="dive-card" data-action="dive-flip" data-index="${i}">
            <span class="dive-cover">${diveBack}</span><span class="dive-face" aria-hidden="true"></span>
          </button>`).join('')}
        </div>
      </div>
      <aside class="dive-info">
        <div class="dive-levels" role="group" aria-label="选择海域，切换后重新发牌">
          ${Core.TREASURE_LEVELS.map((l,i) => `<button type="button" data-action="dive-level" data-index="${i}"
            aria-pressed="${i === level}" title="${l.pairs} 对 · ${l.turns} 次 · 奖励 ${money(l.prize)} 筹码">${l.name}</button>`).join('')}
        </div>
        <div class="dive-prize">${treasureChest}
          <div><span id="diveReward">通关奖励</span><strong>+${money(treasure.level.prize)} <small>筹码</small></strong></div>
        </div>
        <div class="dive-counts">
          <div>已配对<b id="divePairs"></b></div><div>剩余次数<b id="diveTurns"></b></div>
        </div>
        <p id="diveHint" aria-live="polite"></p>
        <div class="dive-choices">
          <button type="button" class="secondary-button" data-action="dive-again">重新发牌</button>
          <button type="button" class="primary-button" data-action="dive-lobby" hidden>去牌桌</button>
        </div>
      </aside>
    </section>`);
    paintTreasure();
  }

  function paintTreasure(miss = []) {
    const { first, found, deck, turns } = treasure.state;
    const { pairs, turns: total } = treasure.level;
    const over = treasure.over;
    const won = treasure.won;
    root.querySelectorAll('.dive-card').forEach((card, i) => {
      const done = found.includes(deck[i]);
      const open = done || first === i || miss.includes(i);
      const [name, art] = seaIcons[deck[i]];
      if (open !== card.classList.contains('is-open')) {
        card.querySelector('.dive-face').innerHTML = open ? `<svg viewBox="0 0 100 100">${art}</svg>` : '';
      }
      card.classList.toggle('is-open', open);
      card.classList.toggle('is-paired', done);
      card.setAttribute('aria-label', `第 ${i + 1} 张，${open ? name : '未翻开'}${done ? '，已配对' : ''}`);
      card.setAttribute('aria-disabled', String(over || open || !!miss.length));
      card.tabIndex = done || over ? -1 : 0;
    });
    root.querySelector('#divePairs').textContent = `${found.length} / ${pairs}`;
    root.querySelector('#diveTurns').textContent = String(total - turns);
    root.querySelector('#diveReward').textContent = won ? '寻宝成功 · 已到账' : '通关奖励';
    root.querySelector('.dive-info').classList.toggle('is-won', won);
    root.querySelector('#diveHint').textContent = won ? `用 ${turns} 次找齐 ${pairs} 对，再赢还能获得筹码。` :
      over ? `还差 ${pairs - found.length} 对，未扣筹码。` :
      miss.length ? '两张不同，记住它们的位置。' :
      first !== null ? `找出另一张${seaIcons[deck[first]][0]}。` :
      `每翻两张算一次，找齐 ${pairs} 对相同图案即可通关。`;
    root.querySelector('[data-action="dive-again"]').textContent = over ? '再来一局' : '重新发牌';
    root.querySelector('[data-action="dive-lobby"]').hidden = !won;
  }

  function playTreasure(action, index) {
    if (action === 'back' || action === 'dive-lobby') {
      clearTimer();
      treasureOpen = false;
      if (action === 'dive-lobby') backToLobby();
      else refreshScreen();
      root.querySelector('[data-action="treasure"]')?.focus({ preventScroll: true });
      return;
    }
    if (action === 'dive-level' || action === 'dive-again') {
      if (action === 'dive-level' && index === treasure.state.level) return;
      const result = treasure.start(action === 'dive-level' ? index : treasure.state.level);
      if (!result.ok) return toast(result.message);
      sound('click');
      renderTreasure();
      root.querySelector('.dive-card').focus({ preventScroll: true });
      return;
    }
    const { first, found, deck } = treasure.state;
    if (action !== 'dive-flip' || timer || treasure.over || first === index || found.includes(deck[index])) return;
    const result = treasure.flip(index);
    if (!result.ok) {
      sound('error');
      root.querySelector('#diveHint').textContent = result.message;
      return;
    }
    if (result.match === false) {
      paintTreasure([first, index]);
      timer = global.setTimeout(() => {
        timer = null;
        paintTreasure();
      }, 800);
    } else {
      paintTreasure();
    }
    sound(treasure.won ? 'win' : treasure.over ? 'lose' : result.match ? 'correct' : 'tile');
    if (treasure.over) root.querySelector('[data-action="dive-again"]').focus({ preventScroll: true });
  }

  function renderEvents() {
    eventMenu = true;
    const s = events.status();
    const { cup, badges } = s;
    const name = GAME_META[s.dailyGame].title;
    const progress = Math.min(s.monthCount, s.monthGoal);
    const stages = Core.CUP_STAGES.map((key, i) => {
      const done = cup && i < cup.stage;
      return `<li class="${done ? 'is-done' : i === cup?.stage ? 'is-current' : ''}">
        <b>${done ? '✓' : i + 1}</b>${GAME_META[key].title}</li>`;
    }).join('');
    const awards = [
      ['daily', '初露锋芒', '首胜每日挑战', '日'],
      ['cup', '闲趣杯冠军', '首次连过三关', '冠'],
      [s.month, '月度达人', '本月完成 5 天挑战', '月']
    ];
    const pastMonths = Object.keys(badges).filter(k => /^\d{4}-\d{2}$/.test(k) && k !== s.month).sort().reverse();
    root.innerHTML = shell('挑战与闲趣杯', 'CHALLENGES', `<section class="event-board">
      ${treasureLink()}
      <div class="event-daily">
        <div><span class="casino-kicker">${s.day}</span>
          <h4>每日挑战 · ${name}</h4>
          <p>用 10,000 练习筹码净赢一局。每天首胜奖励 500 筹码。</p>
        </div>
        <button class="primary-button" type="button" data-action="event-daily">${s.completed ? '已完成 · 再练一次' : '免费挑战'}</button>
      </div>
      <div class="event-month">
        <strong>月度挑战</strong>
        <span>${s.month} · 累计完成 ${s.monthCount} 天</span>
        <progress value="${progress}" max="${s.monthGoal}" aria-label="本月完成天数"></progress>
        <b>${progress} / ${s.monthGoal}</b>
      </div>
      <div class="event-cup">
        <div class="event-cup-heading"><h4>闲趣杯</h4><span>已夺冠 ${s.cupWins} 次</span></div>
        <ol>${stages}</ol>
        <p>每关净赢一局晋级。带 10,000 独立筹码入场，低于 50 淘汰。可随时续玩，不能借款、领补给或转出筹码。</p>
        <div class="event-cup-entry">
          <span>${cup ? `剩余 ${money(cup.balance)} 杯赛筹码` : '每次夺冠奖励 2,000 筹码，首冠获得徽章'}</span>
          <button class="primary-button" type="button" data-action="event-cup" ${!cup && !wallet.canBet(1000) ? 'disabled' : ''}>
            ${cup ? `继续第 ${cup.stage + 1} 关` : wallet.canBet(1000) ? '报名 · 1,000 筹码' : '报名需要 1,000 筹码'}
          </button>
        </div>
      </div>
      <div class="event-awards"><h4>我的徽章</h4><span>累计挑战成功 ${s.totalDays} 天 · 徽章独立于称号</span></div>
      <div class="event-medals">${awards.map(([id, title, hint, icon]) =>
        `<div class="${badges[id] ? 'earned' : ''}"><b>${icon}</b><span><strong>${title}</strong>
          <small>${badges[id] ? escapeHtml(badges[id]) + ' 获得' : hint}</small></span></div>`).join('')}</div>
      ${pastMonths.length ? `<p>往期月度达人 · ${pastMonths.join('、')}</p>` : ''}
    </section>`);
    updateChips();
  }

  function openEvent(mode) {
    const result = events.open(mode);
    if (!result.ok) return toast(result.message);
    previousTier = currentTier;
    currentTier = 'normal';
    openGame(result.key, result.game);
  }

  function renderGame() {
    if (!root) return;
    if (activeGame === 'blackjack') renderBlackjack();
    else if (activeGame === 'threecard') renderThreeCard();
    else if (activeGame === 'sicbo') renderSicBo();
    else if (activeGame === 'doudizhu') renderDdz();
    else if (activeGame === 'mahjong') renderMahjong();
  }

  function openGame(key, restored) {
    if (!GAME_META[key]) return;
    clearTimer();
    activeGame = key;
    lastFocus = document.activeElement;
    ensureTier();
    currentBet = Math.min(Math.max(500, tierConfig(currentTier).minBet), tableLimit(key).maxBet || 20000);
    allInBet = false;
    ddzSelected = new Set();
    bj = null;
    tc = null;
    ddz = null;
    mj = null;
    sicbo = null;
    sicboRolling = false;
    if (restored) {
      if (key === 'blackjack') bj = restored;
      if (key === 'threecard') tc = restored;
      if (key === 'sicbo') sicbo = restored;
      if (key === 'doudizhu') ddz = restored;
      if (key === 'mahjong') mj = restored;
      trackedGame = restored;
      currentBet = restored.bet;
    }
    renderGame();
    scheduleOpponent();
    const first = bj ? '.casino-actionbar button:not(:disabled)' : '[data-action="back"]';
    root.querySelector(first)?.focus({ preventScroll: true });
  }

  function backToLobby() {
    clearTimer();
    if (wallet.round) return;
    trackedGame = null;
    activeGame = null;
    bj = null;
    tc = null;
    ddz = null;
    mj = null;
    sicbo = null;
    sicboRolling = false;
    ddzSelected = new Set();
    if (events.session) {
      events.close();
      currentTier = previousTier;
      renderEvents();
    } else {
      eventMenu = false;
      renderLobby();
    }
    const lastKey = lastFocus?.dataset.casino;
    const focus = lastKey ? root.querySelector(`[data-casino="${lastKey}"]`) : root.querySelector('[data-action="back"]');
    focus?.focus({ preventScroll: true });
  }

  /* ------------------------------------------------------------------ */
  /* 21 点                                                               */
  /* ------------------------------------------------------------------ */

  function renderBlackjack() {
    if (!bj) {
      root.innerHTML = shell('21 点', GAME_META.blackjack.kicker, startPanel('blackjack'));
      updateChips();
      return;
    }
    const state = bj.state();
    syncRound(bj);
    const dealerCards = state.dealer.map((card) => cardHtml(card, !card));
    const over = state.phase === 'over';
    const insurance = state.phase === 'insurance';
    const labels = { blackjack: '黑杰克', win: '胜', lose: '负', push: '和' };
    const hands = state.hands.map((hand, index) => {
      const active = !over && state.activeHand === index;
      const net = hand.payout - hand.stake;
      const label = over ? `${labels[hand.result]} ${net > 0 ? '+' : ''}${money(net)}`
        : hand.total > 21 ? '爆牌' : hand.done ? '已停牌' : '';
      return `<div class="bj-side bj-hand ${active ? 'is-active' : ''}" ${active ? 'aria-current="true"' : ''}>
        <span class="bj-side-label">${state.hands.length > 1 ? `第 ${index + 1} 手` : '你'} <b>${hand.total} 点</b></span>
        ${rowCards(hand.cards, { className: state.hands.length > 1 || hand.cards.length > 5 ? 'is-compact' : '' })}
        <span class="bj-hand-note">${money(hand.stake)}${label ? ' · ' + label : ''}</span>
      </div>`;
    }).join('');
    let status = over ? state.message : '';
    if (insurance) status = '保险上限为半注 · 庄家黑杰克赔 2 倍';
    if (state.insurance) status += `${status ? ' · ' : ''}保险 ${money(state.insurance)}，${state.insurancePayout ? '赔付 ' + money(state.insurancePayout) : '未中'}`;

    root.innerHTML = shell(
      '21 点',
      GAME_META.blackjack.kicker,
      `<section class="blackjack-table">
        <div class="bj-felt">
          <div class="bj-side">
            <span class="bj-side-label">庄家 <b>${state.dealerTotal}</b></span>
            <div class="pcard-row">${dealerCards.join('')}</div>
          </div>
          <div class="bj-arc" aria-hidden="true"><span>♠　♥　♣　♦</span></div>
          <div class="bj-hands">${hands}</div>
          <div role="status" class="bj-message ${over ? 'is-result' : ''}">${escapeHtml(status)}</div>
        </div>
        <div class="casino-actionbar">
          ${
            insurance
              ? `<button class="primary-button" type="button" data-action="bj-decline">不投保</button>
                 ${state.insuranceLimit ? `<label class="bj-insure">保险 <input id="bjPremium" type="number" min="1" max="${state.insuranceLimit}" step="1" value="${state.insuranceLimit}"></label>
                 <button class="secondary-button" type="button" data-action="bj-insure">投保</button>` : '<span class="casino-thinking">无可用保险筹码</span>'}`
              : state.phase === 'player'
              ? `<button class="primary-button" type="button" data-action="bj-hit">要牌</button>
                 <button class="secondary-button" type="button" data-action="bj-stand">停牌</button>
                 <button class="secondary-button" type="button" data-action="bj-double" ${
                   state.canDouble ? '' : 'disabled'
                 }>加倍</button>
                 <button class="secondary-button" type="button" data-action="bj-split" ${state.canSplit ? '' : 'disabled'}>分牌</button>`
              : roundButtons('bj-again')
          }
          ${over ? '<button class="secondary-button" type="button" data-action="bj-review">复盘</button>' : ''}
          ${state.hands.length > 1 || state.insurance ? `<span class="casino-bet-note">总投入 ${money(state.stake)}</span>` : ''}
          ${accountButton()}
        </div>
      </section>`
    );
    updateChips();
    if (document.activeElement === document.body && !root.closest('[hidden]')) {
      root.querySelector('.casino-actionbar button:not(:disabled)')?.focus({ preventScroll: true });
    }
  }

  function startBlackjack() {
    bj = new Core.BlackjackGame(events.session?.bank || wallet, {
      bet: currentBet,
      maxBet: tableLimit('blackjack').maxBet
    });
    const result = turn(bj, 'start');
    if (!result.ok) {
      bj = null;
      toast(result.message);
      sound('error');
      return;
    }
    trackedGame = bj;
    sound('click');
    renderBlackjack();
  }

  /* ------------------------------------------------------------------ */
  /* 三张牌                                                              */
  /* ------------------------------------------------------------------ */

  function renderThreeCard() {
    if (!tc) {
      root.innerHTML = shell('炸金花', GAME_META.threecard.kicker, startPanel('threecard'));
      updateChips();
      return;
    }
    const state = tc.state();
    syncRound(tc);
    const showdown = state.phase === 'over';
    const player = state.players[0];
    const humanReveal = !player.folded && (showdown || state.humanSeen);
    const isTurn = state.phase === 'betting' && state.current === 0;
    const callCost = state.callCost;
    const raiseCost = state.raiseCost;
    const compareCost = state.compareCost;
    const aiCards = state.players
      .slice(1)
      .map((player, index) => {
        const visible = showdown && !player.folded;
        const label = player.folded ? '已弃牌' : visible ? player.hand.name : '';
        return `<div class="tc-seat${player.folded ? ' is-folded' : ''}${!showdown && state.current === index + 1 ? ' is-turn' : ''}">
          <span class="tc-seat-name">${escapeHtml(player.name)} · ${player.style}</span>
          <div class="pcard-row is-compact">${player.cards
            .map((card) => cardHtml(card, !visible))
            .join('')}</div>
          <small>${label}</small>
        </div>`;
      })
      .join('');
    const status = showdown ? state.message : '';
    const compareButton = isTurn && state.canCompare ? state.players.map((item, index) =>
      index && !item.folded ? `<button class="secondary-button" type="button" data-action="tc-compare" data-target="${index}"
        ${chips() < compareCost ? 'disabled' : ''}>比${item.name} ${money(compareCost)}</button>` : ''
    ).join('') : '';
    root.innerHTML = shell(
      '炸金花',
      GAME_META.threecard.kicker,
      `<section class="tc-table">
        <div class="tc-felt">
          <div class="tc-ai-row">${aiCards}</div>
          <div class="tc-vs">第 ${state.round} 轮 <i aria-hidden="true"></i> 底池 <b>${money(state.pot)}</b></div>
          <div class="tc-player">
            <span class="tc-seat-name">你 · ${
              player.folded ? '已弃牌' : humanReveal ? player.hand.name : '闷牌中'
            }</span>
            <div class="pcard-row">${player.cards.map((card) => cardHtml(card, !humanReveal)).join('')}</div>
          </div>
          <div class="tc-message ${state.phase === 'over' ? 'is-result' : ''}">${escapeHtml(status)}</div>
        </div>
        <div class="casino-actionbar">
          ${
            isTurn
              ? `${
                  state.humanSeen
                    ? ''
                    : '<button class="secondary-button" type="button" data-action="tc-peek">看牌</button>'
                }<button class="primary-button" type="button" data-action="tc-call" ${
                  chips() < callCost ? 'disabled' : ''
                }>${state.humanSeen ? '跟注' : '闷跟'} ${callCost}</button>
                 <button class="secondary-button" type="button" data-action="tc-raise" ${
                   chips() < raiseCost || raiseCost > tc.maxStake ? 'disabled' : ''
                 }>加倍 ${raiseCost}</button>
                 ${compareButton}
                 <button class="secondary-button" type="button" data-action="tc-fold">弃牌</button>`
              : state.phase === 'over'
              ? roundButtons('tc-again')
              : `<span class="casino-thinking">${escapeHtml(
                  state.players[state.current] ? state.players[state.current].name : '其他玩家'
                )}思考中…</span>`
          }
          <span class="casino-bet-note">已投入 ${money(state.humanPaid)}</span>
          ${accountButton()}
        </div>
      </section>`
    );
    updateChips();
  }

  function scheduleTcAi() {
    clearTimer();
    if (!tc || tc.phase !== 'betting' || tc.current === 0) return;
    timer = global.setTimeout(() => {
      timer = null;
      if (!tc || tc.phase !== 'betting' || tc.current === 0) return;
      if (!opponentStep(tc, 'aiAct')) return;
      sound('click');
      renderThreeCard();
      scheduleTcAi();
    }, 750);
  }

  function startThreeCard() {
    tc = new Core.ThreeCardGame(events.session?.bank || wallet, {
      bet: currentBet,
      tier: events.session?.mode === 'cup' ? 'high' : currentTier,
      maxStake: tableLimit('threecard').maxStake
    });
    const result = turn(tc, 'start');
    if (!result.ok) {
      tc = null;
      toast(result.message);
      sound('error');
      return;
    }
    trackedGame = tc;
    sound('click');
    renderThreeCard();
    scheduleTcAi();
  }

  /* ------------------------------------------------------------------ */
  /* 骰宝                                                                */
  /* ------------------------------------------------------------------ */

  const SICBO_PIPS = {
    1: [4],
    2: [0, 8],
    3: [0, 4, 8],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8]
  };

  function sicboDieHtml(value, extraClass) {
    if (!value) {
      return `<span class="sb-die is-empty ${extraClass || ''}" aria-label="未开骰"><i></i></span>`;
    }
    const on = SICBO_PIPS[value] || [];
    let cells = '';
    for (let i = 0; i < 9; i += 1) {
      cells += `<i class="${on.indexOf(i) >= 0 ? 'is-on' : ''}"></i>`;
    }
    return `<span class="sb-die ${extraClass || ''}" aria-label="${value}点">${cells}</span>`;
  }

  function renderSicBo() {
    if (!sicbo) {
      root.innerHTML = shell('骰宝', GAME_META.sicbo.kicker, startPanel('sicbo'));
      updateChips();
      return;
    }
    const state = sicbo.state();
    syncRound(sicbo);
    const rolling = sicboRolling;
    const phase = rolling ? 'rolling' : state.phase;
    const canBet = phase === 'betting' && !rolling;
    const dice = phase === 'over' ? state.dice : rolling ? [6, 3, 5] : [0, 0, 0];
    const dieClass = rolling ? 'is-rolling' : '';
    const area = (type, title, sub, odds, cls) => {
      const amount = state.bets[type] || 0;
      return `<button class="sb-area ${cls} ${amount ? 'is-bet' : ''}" type="button" data-action="sicbo-place" data-bet="${type}" ${
        canBet ? '' : 'disabled'
      }>
        <span class="sb-area-title">${title}</span>
        <small>${sub}</small>
        <em>${amount ? '已押 ' + money(amount) : odds}</em>
      </button>`;
    };
    const limits = sicbo.limits;
    const cells = (group) => [1, 2, 3, 4, 5, 6]
      .map((n) => {
        const type = group + n;
        const amount = state.bets[type] || 0;
        return `<button class="sb-triple-cell ${amount ? 'is-bet' : ''}" type="button" data-action="sicbo-place" data-bet="${type}" ${
          canBet ? '' : 'disabled'
        }>
          <b>${sicboDieHtml(n, 'is-mini-die')}${n}${group === 'face' ? ' 点' : ' 豹'}</b>
          <small>${amount ? '已押 ' + money(amount) : group === 'face' ? '1赔1–3' : '1赔150'}</small>
        </button>`;
      })
      .join('');
    const result = phase === 'over'
      ? `<div class="sb-result ${state.result}">
          <span>${state.triple ? '豹子' : (state.total >= 11 ? '大' : '小') + (state.total % 2 ? '单' : '双')}</span>
          <strong>${state.net >= 0 ? '+' : '-'}${money(Math.abs(state.net))} 筹码</strong>
        </div>`
      : '';
    const actions = phase === 'over'
      ? roundButtons('sicbo-again')
      : `<button class="primary-button" type="button" data-action="sicbo-roll" ${
          canBet && state.stake > 0 ? '' : 'disabled'
        }>摇骰子</button>
         <button class="secondary-button" type="button" data-action="sicbo-clear" ${
           canBet && state.stake > 0 ? '' : 'disabled'
         }>清空下注</button>`;
    root.innerHTML = shell(
      '骰宝',
      GAME_META.sicbo.kicker,
      `<section class="sb-table">
        <div class="sb-felt">
          <div class="sb-tray">
            <div class="sb-dice">${dice.map((value) => sicboDieHtml(value, dieClass)).join('')}</div>
            <div class="sb-tray-total">
              <span>${phase === 'over' ? '开骰结果' : rolling ? '摇骰中' : '本局下注'}</span>
              <b>${phase === 'over' ? state.total + ' 点' : money(state.stake)}</b>
              <small>总限额 ${money(limits.maxTotal)} · 豹子通吃大小和单双</small>
            </div>
          </div>
          <div class="sb-areas">
            ${area('small', '小', '4–10 点', '1赔1', 'is-small')}
            ${area('big', '大', '11–17 点', '1赔1', 'is-big')}
            ${area('odd', '单', '奇数', '1赔1', 'is-small')}
            ${area('even', '双', '偶数', '1赔1', 'is-big')}
            ${area('triple', '任意豹子', '限 ' + money(limits.maxAnyTriple), '1赔24', 'is-triple')}
          </div>
          <div class="sb-triples-head"><span>点数</span><small>按出现次数赔付 · 每区限 ${money(limits.maxFace)}</small></div>
          <div class="sb-triples">${cells('face')}</div>
          <div class="sb-triples-head"><span>指定豹子</span><small>每区限 ${money(limits.maxSpecificTriple)}</small></div>
          <div class="sb-triples">${cells('triple')}</div>
          ${result}
          <div class="sb-message">${phase === 'over' ? escapeHtml(state.message.split('；').slice(1).join('；')) : ''}</div>
        </div>
        <div class="casino-actionbar">
          ${actions}
          ${accountButton()}
          <span class="casino-bet-note">每注 ${money(state.bet)}</span>
        </div>
      </section>`
    );
    updateChips();
  }

  function startSicBo() {
    sicbo = new Core.SicBoGame(events.session?.bank || wallet, {
      bet: currentBet,
      limits: tableLimit('sicbo')
    });
    const result = turn(sicbo, 'start');
    if (!result.ok) {
      sicbo = null;
      return toast(result.message);
    }
    trackedGame = sicbo;
    sicboRolling = false;
    sound('click');
    renderSicBo();
  }

  function rollSicBo() {
    if (!sicbo || sicboRolling) return;
    if (sicbo.state().phase !== 'betting') return;
    if (sicbo.state().stake <= 0) {
      toast('先选一个区域下注');
      sound('error');
      return;
    }
    // 先落账再播放动画，动画期间关闭也不能重掷或撤销。
    const result = turn(sicbo, 'roll');
    if (!result.ok) return toast(result.message);
    sicboRolling = true;
    renderSicBo();
    clearTimer();
    timer = global.setTimeout(() => {
      timer = null;
      if (!sicbo) return;
      sicboRolling = false;
      sound(result.state.result === 'win' ? 'win' : 'lose');
      renderSicBo();
    }, 850);
  }

  /* ------------------------------------------------------------------ */
  /* 斗地主                                                              */
  /* ------------------------------------------------------------------ */

  function ddzCard(card, selectable, selected) {
    const html = cardHtml(card, false, `ddz-card ${selected ? 'is-selected' : ''}`);
    if (!selectable) return `<span class="ddz-slot">${html}</span>`;
    return `<button class="ddz-card-button" type="button" data-card-id="${escapeHtml(
      card.id
    )}" aria-pressed="${selected ? 'true' : 'false'}">${html}</button>`;
  }

  function renderDdz() {
    if (!ddz) {
      root.innerHTML = shell('斗地主', GAME_META.doudizhu.kicker, startPanel('doudizhu'));
      updateChips();
      return;
    }
    const state = ddz.state();
    syncRound(ddz);
    if (state.phase === 'bidding') {
      const hand = state.hands[0].map((card) => ddzCard(card, false, false)).join('');
      const isTurn = state.bidder === 0;
      const bidLog = state.bids
        .map((entry) => `${escapeHtml(state.players[entry.player])}${entry.value === 0 ? '不叫' : `叫 ${entry.value} 分`}`)
        .join(' · ');
      const actions = isTurn
        ? `<button class="primary-button" type="button" data-action="ddz-bid" data-value="1">叫 1 分</button>
           <button class="secondary-button" type="button" data-action="ddz-bid" data-value="2" ${
             state.highestBid >= 2 ? 'disabled' : ''
           }>叫 2 分</button>
           <button class="secondary-button" type="button" data-action="ddz-bid" data-value="3" ${
             state.highestBid >= 3 ? 'disabled' : ''
           }>叫 3 分</button>
           <button class="secondary-button" type="button" data-action="ddz-pass-bid">不叫</button>`
        : `<span class="casino-thinking">${escapeHtml(state.players[state.bidder])}正在叫分…</span>`;
      root.innerHTML = shell(
        '斗地主',
        GAME_META.doudizhu.kicker,
        `<section class="ddz-bid">
          <div class="ddz-bid-head"><h3>叫地主</h3></div>
          <div class="ddz-bid-hand">${hand}</div>
          <div class="ddz-bid-status">
            ${state.highestBid ? `<span>最高 <b>${state.highestBid} 分</b></span>` : ''}
            <span>${bidLog}</span>
          </div>
          <div class="casino-actionbar ddz-actionbar">${actions}${accountButton()}
            <span class="casino-bet-note">底注 ${money(state.stake)}</span>
          </div>
        </section>`
      );
      updateChips();
      return;
    }

    const selectedCards = state.hands[0].filter((card) => ddzSelected.has(card.id));
    const last = state.lastPlay;
    const lastCards = last
      ? `<div class="ddz-last"><span>${escapeHtml(state.players[last.player])} · ${last.pattern.label}</span><div class="pcard-row is-compact">${last.cards
          .map((card) => `<span class="ddz-slot">${cardHtml(card)}</span>`)
          .join('')}</div></div>`
      : '<div class="ddz-last is-empty">等待领出</div>';

    const seat = (index, position) => {
      const isLandlord = state.landlord === index;
      const isCurrent = state.current === index && state.phase === 'playing';
      const backs =
        index === 0
          ? ''
          : `<span class="ddz-seat-backs" aria-hidden="true">${Array.from(
              { length: Math.min(5, state.handCounts[index]) },
              () => '<i></i>'
            ).join('')}</span>`;
      return `<div class="ddz-seat ${position} ${isCurrent ? 'is-current' : ''}">
        <span class="ddz-avatar">${index === 0 ? '你' : index === 1 ? '岚' : '满'}</span>
        <span class="ddz-seat-copy"><strong>${state.players[index]}${isLandlord ? ' · 地主' : index === 0 ? ' · 农民' : ''}</strong><small>${state.handCounts[index]} 张${isCurrent ? ' · 出牌中' : ''}</small></span>
        ${backs}
      </div>`;
    };

    const hand = state.hands[0]
      .map((card) => ddzCard(card, state.phase === 'playing' && state.current === 0, ddzSelected.has(card.id)))
      .join('');

    let actionBar = '';
    if (state.phase === 'over') {
      const wins = /你赢下/.test(state.message);
      actionBar = `<div class="ddz-result ${wins ? 'is-win' : 'is-lose'}">${escapeHtml(state.message)}</div>
        ${roundButtons('ddz-again')}`;
    } else if (state.current === 0) {
      actionBar = `<button class="primary-button" type="button" data-action="ddz-play" ${
        selectedCards.length ? '' : 'disabled'
      }>出牌${selectedCards.length ? ` (${selectedCards.length})` : ''}</button>
        <button class="secondary-button" type="button" data-action="ddz-pass" ${
          last ? '' : 'disabled'
        }>不出</button>
        <button class="secondary-button" type="button" data-action="ddz-hint">提示</button>`;
    } else {
      actionBar = `<span class="casino-thinking">${escapeHtml(state.players[state.current])}思考中…</span>`;
    }

    root.innerHTML = shell(
      '斗地主',
      GAME_META.doudizhu.kicker,
      `<section class="ddz-table">
        <div class="ddz-top-row">${seat(1, 'left')}${seat(2, 'right')}</div>
        <div class="ddz-center">
          ${lastCards}
          <div class="ddz-bottom-cards"><span>底牌</span>${state.bottom
            .map((card) => cardHtml(card, false, 'is-mini'))
            .join('')}</div>
        </div>
        <div class="ddz-player-area">
          ${seat(0, 'bottom')}
          <div class="ddz-hand">${hand}</div>
        </div>
        <div class="casino-actionbar ddz-actionbar">${actionBar}
          <button class="secondary-button casino-loan-button" type="button" data-action="loan">账户</button>
          <span class="casino-bet-note">底注 ${money(state.stake)} · ${state.multiplier} 倍</span>
        </div>
      </section>`
    );
    updateChips();
  }

  function startDdz() {
    ddz = new Core.DouDizhuGame(wallet, {
      bet: currentBet,
      tier: currentTier,
      maxBet: tableLimit('doudizhu').maxBet
    });
    const result = turn(ddz, 'start');
    if (!result.ok) {
      ddz = null;
      toast(result.message);
      sound('error');
      return;
    }
    trackedGame = ddz;
    ddzSelected = new Set();
    sound('click');
    renderDdz();
  }

  function scheduleDdzAi() {
    clearTimer();
    if (!ddz) return;
    if (ddz.phase === 'bidding' && ddz.bidder !== 0) {
      timer = global.setTimeout(() => {
        timer = null;
        if (!ddz || ddz.phase !== 'bidding' || ddz.bidder === 0) return;
        if (!opponentStep(ddz, 'aiBid')) return;
        sound('click');
        renderDdz();
        scheduleDdzAi();
      }, 650);
      return;
    }
    if (ddz.phase !== 'playing' || ddz.current === 0) return;
    timer = global.setTimeout(() => {
      timer = null;
      if (!ddz || ddz.phase !== 'playing' || ddz.current === 0) return;
      if (!opponentStep(ddz, 'aiTurn')) return;
      sound('click');
      renderDdz();
      scheduleDdzAi();
    }, 700);
  }

  /* ------------------------------------------------------------------ */
  /* 麻将                                                                */
  /* ------------------------------------------------------------------ */

  function mjSeat(index, position) {
    const isDealer = index === 0;
    const meldCount = mj.melds[index] ? mj.melds[index].length : 0;
    const rack =
      index === 0
        ? ''
        : `<span class="mj-ai-rack" aria-hidden="true">${Array.from(
            { length: Math.min(13, mj.hands[index].length) },
            () => '<i></i>'
          ).join('')}</span>`;
    return `<div class="mj-seat ${position}">
      <span class="mj-avatar">${index === 0 ? '你' : ['', '岚', '满', '周'][index]}</span>
      <span class="mj-seat-copy">
        <strong>${escapeHtml(mj.players[index])}</strong>
        <small>${mj.hands[index].length} 张${meldCount ? ` · ${meldCount} 副露` : ''}${
          isDealer ? ' · 庄' : ''
        }</small>
            ${rack}
      </span>
    </div>`;
  }

  function renderMahjong() {
    if (!mj) {
      root.innerHTML = shell('麻将', GAME_META.mahjong.kicker, startPanel('mahjong'));
      updateChips();
      return;
    }
    const state = mj.state();
    syncRound(mj);
    const playerTiles = state.hands[0].map((tile) => tileHtml(tile)).join('');
    const river = state.discards
      .slice(-28)
      .map((item) => tileHtml(item.tile, { small: true }))
      .join('');
    const melds = state.melds[0]
      .map(
        (meld) =>
          `<div class="mj-meld">${meld
            .map((tile) => tileHtml(tile, { small: true }))
            .join('')}</div>`
      )
      .join('');
    const aiSeats = [1, 2, 3]
      .map((index) => mjSeat(index, `mj-seat-${index}`))
      .join('');

    let actions = '';
    if (state.phase === 'claim' && state.pendingClaim) {
      actions = `<div class="mj-claim">
        <span class="mj-claim-tile">${escapeHtml(state.pendingClaim.tile.label)}</span>
        <strong>${escapeHtml(mj.players[state.pendingClaim.from])}打出，你可以操作</strong>
        <div class="casino-actionbar">
          ${state.pendingClaim.canWin ? '<button class="primary-button" type="button" data-action="mj-win">胡</button>' : ''}
          ${state.pendingClaim.canKong ? '<button class="secondary-button" type="button" data-action="mj-kong">杠</button>' : ''}
          ${state.pendingClaim.canPong ? '<button class="secondary-button" type="button" data-action="mj-pong">碰</button>' : ''}
          ${state.pendingClaim.canChi ? '<button class="secondary-button" type="button" data-action="mj-chi">吃</button>' : ''}
          <button class="secondary-button" type="button" data-action="mj-pass-claim">过</button>
          <button class="secondary-button casino-loan-button" type="button" data-action="loan">账户</button>
        </div>
      </div>`;
    } else if (state.phase === 'over') {
      const wins = state.winner === 0;
      actions = `<div class="ddz-result ${wins ? 'is-win' : 'is-lose'}">${escapeHtml(state.message)}</div>
        ${roundButtons('mj-again')}`;
    } else if (state.current === 0) {
      const kongButtons = (state.concealedKongs || [])
        .map((kind) => {
          const tile = state.hands[0].find((item) => item.kind === kind);
          return `<button class="secondary-button" type="button" data-action="mj-concealed-kong" data-kind="${kind}">暗杠${escapeHtml(
            tile ? tile.label : ''
          )}</button>`;
        })
        .join('');
      actions = `<span class="mj-turn-hint">请选择出牌</span>${kongButtons}`;
    } else {
      actions = `<span class="casino-thinking">${escapeHtml(mj.players[state.current])}摸牌 / 出牌中…</span>`;
    }

    root.innerHTML = shell(
      '麻将',
      GAME_META.mahjong.kicker,
      `<section class="mj-table">
        <div class="mj-top">${aiSeats}</div>
        <div class="mj-middle">
          <div class="mj-wall"><span>牌墙</span><b>${state.wallCount}</b><small>张</small></div>
          <div class="mj-river">${river}</div>
        </div>
        <div class="mj-player">
          <div class="mj-player-head">${mjSeat(0, 'mj-seat-0')}<div class="mj-melds">${melds}</div></div>
          <div class="mj-hand">${playerTiles}</div>
        </div>
        <div class="mj-actionbar">${actions}
          <button class="secondary-button casino-loan-button" type="button" data-action="loan">账户</button>
          <span class="casino-bet-note">底注 ${money(state.stake)}</span>
        </div>
      </section>`
    );
    updateChips();
  }

  function startMahjong() {
    mj = new Core.MahjongGame(wallet, {
      bet: currentBet,
      tier: currentTier,
      maxBet: tableLimit('mahjong').maxBet
    });
    const result = turn(mj, 'start');
    if (!result.ok) {
      mj = null;
      toast(result.message);
      sound('error');
      return;
    }
    trackedGame = mj;
    sound('click');
    renderMahjong();
    scheduleMjAi();
  }

  function scheduleMjAi() {
    clearTimer();
    if (!mj || mj.phase !== 'discard' || mj.current === 0) return;
    timer = global.setTimeout(() => {
      timer = null;
      if (!mj || mj.phase !== 'discard' || mj.current === 0) return;
      if (!opponentStep(mj, 'aiDiscard')) return;
      sound('click');
      renderMahjong();
      scheduleMjAi();
    }, 650);
  }

  /* ------------------------------------------------------------------ */
  /* 事件                                                                */
  /* ------------------------------------------------------------------ */

  function handleClick(event) {
    const tierButton = event.target.closest('[data-table-tier]');
    if (tierButton && root.contains(tierButton)) {
      const tier = tierButton.getAttribute('data-table-tier');
      if (!tierUnlocked(tier)) {
        toast(`${tierConfig(tier).name}需要 ${tierRequirement(tier)}`);
        sound('error');
        return;
      }
      currentTier = tier;
      allInBet = false;
      const config = tierConfig(tier);
      const maxBet = tableLimit(activeGame, tier).maxBet || 20000;
      currentBet = Math.min(Math.max(currentBet, config.minBet), maxBet);
      sound('click');
      renderGame();
      return;
    }
    const actionElement = event.target.closest('[data-action]');
    if (actionElement && root.contains(actionElement)) {
      const action = actionElement.getAttribute('data-action');
      if (treasureOpen) return playTreasure(action, Number(actionElement.dataset.index));
      if (action === 'treasure') return openTreasure();
      if (action === 'events') return renderEvents();
      if (action === 'event-daily') return openEvent('daily');
      if (action === 'event-cup') return openEvent('cup');
      if (action === 'event-next' && events.session?.result?.next) {
        const mode = events.session.mode;
        backToLobby();
        return openEvent(mode);
      }
      if (action === 'bet-allin') {
        if (chips() <= 0) {
          toast('没有可用筹码，无法梭哈');
          return sound('error');
        }
        const limit = tableLimit(activeGame).maxBet || 20000;
        currentBet = Math.min(chips(), limit);
        allInBet = true;
        sound('click');
        renderGame();
        return;
      }
      if (action === 'back') return leaveTable();
      if (action === 'bj-review') return showReview();
      if (action === 'daily') {
        const result = wallet.claimDaily();
        toast(result.ok ? `领取 ${result.amount} 筹码` : result.message);
        if (result.ok) sound('win');
        renderLobby();
        return;
      }
      if (action === 'rescue') {
        const result = wallet.claimRescue();
        toast(result.ok ? `领取 ${result.amount} 筹码救济` : result.message);
        if (result.ok) sound('win');
        renderLobby();
        return;
      }
      if (action === 'bank') return openChipModal('bank');
      if (action === 'loan') {
        sound('click');
        return openChipModal('loan');
      }
      if (action === 'repay') {
        sound('click');
        return openChipModal('repay');
      }
      if (action === 'ledger') {
        sound('click');
        return openChipModal('ledger');
      }
      if (action === 'blackjack-start') return startBlackjack();
      if (action === 'bj-insure' || action === 'bj-decline' || action === 'bj-split') {
        const premium = root.querySelector('#bjPremium');
        if (action === 'bj-insure' && (!premium?.value || !premium.reportValidity())) return;
        const result = action === 'bj-split' ? turn(bj, 'split') : turn(bj, 'insure', action === 'bj-decline' ? 0 : premium.valueAsNumber);
        if (!result.ok) return toast(result.message);
        sound('click');
        return renderBlackjack();
      }
      if (action === 'bj-hit') {
        const result = turn(bj, 'hit');
        if (!result.ok) return toast(result.message);
        sound('click');
        return renderBlackjack();
      }
      if (action === 'bj-stand') {
        const result = turn(bj, 'stand');
        if (!result.ok) return toast(result.message);
        sound('click');
        return renderBlackjack();
      }
      if (action === 'bj-double') {
        const result = turn(bj, 'double');
        if (!result.ok) return toast(result.message);
        sound('click');
        return renderBlackjack();
      }
      if (action === 'bj-again') {
        bj = null;
        return renderBlackjack();
      }
      if (action === 'sicbo-start') return startSicBo();
      if (action === 'sicbo-place') {
        if (!sicbo) return;
        const type = actionElement.getAttribute('data-bet');
        const result = turn(sicbo, 'placeBet', type, sicbo.bet);
        if (!result.ok) {
          toast(result.message);
          sound('error');
          return;
        }
        sound('click');
        return renderSicBo();
      }
      if (action === 'sicbo-clear') {
        if (!sicbo) return;
        const result = turn(sicbo, 'clearBets');
        if (!result.ok) return toast(result.message);
        sound('click');
        return renderSicBo();
      }
      if (action === 'sicbo-roll') return rollSicBo();
      if (action === 'sicbo-again') return startSicBo();
      if (action === 'threecard-start') return startThreeCard();
      if (action === 'tc-peek') {
        const result = turn(tc, 'peek');
        if (!result.ok) return toast(result.message);
        sound('click');
        return renderThreeCard();
      }
      if (action === 'tc-call') {
        const result = turn(tc, 'call', 0);
        if (!result.ok) return toast(result.message);
        sound(result.state.result === 'win' ? 'win' : 'click');
        renderThreeCard();
        return scheduleTcAi();
      }
      if (action === 'tc-raise') {
        const result = turn(tc, 'raise', 0);
        if (!result.ok) return toast(result.message);
        sound(result.state.result === 'win' ? 'win' : 'click');
        renderThreeCard();
        return scheduleTcAi();
      }
      if (action === 'tc-compare') {
        const target = Number(actionElement.dataset.target);
        if (target < 0) return toast('没有可比的玩家');
        const result = turn(tc, 'compareWith', 0, target);
        if (!result.ok) return toast(result.message);
        sound('click');
        renderThreeCard();
        return scheduleTcAi();
      }
      if (action === 'tc-fold') {
        const result = turn(tc, 'fold', 0);
        if (!result.ok) return toast(result.message);
        sound('lose');
        return renderThreeCard();
      }
      if (action === 'tc-again') {
        tc = null;
        return renderThreeCard();
      }
      if (action === 'doudizhu-start') return startDdz();
      if (action === 'ddz-bid') {
        const value = Number(actionElement.getAttribute('data-value'));
        const result = turn(ddz, 'bid', value);
        if (!result.ok) return toast(result.message);
        sound('click');
        renderDdz();
        return scheduleDdzAi();
      }
      if (action === 'ddz-pass-bid') {
        const result = turn(ddz, 'bid', 0);
        if (!result.ok) return toast(result.message);
        sound('click');
        renderDdz();
        return scheduleDdzAi();
      }
      if (action === 'ddz-play') {
        if (!ddz || ddz.current !== 0) return;
        const cards = ddz.hands[0].filter((card) => ddzSelected.has(card.id));
        const result = turn(ddz, 'play', 0, cards);
        if (!result.ok) {
          sound('error');
          return toast(result.message);
        }
        ddzSelected = new Set();
        sound('click');
        renderDdz();
        return scheduleDdzAi();
      }
      if (action === 'ddz-pass') {
        const result = turn(ddz, 'pass', 0);
        if (!result.ok) return toast(result.message);
        sound('click');
        renderDdz();
        return scheduleDdzAi();
      }
      if (action === 'ddz-hint') {
        if (!ddz || ddz.current !== 0) return;
        const move = Core.chooseDdzMove(ddz.hands[0], ddz.lastPlay ? ddz.lastPlay.pattern : null);
        if (!move) return toast('没有能管上的牌，只能不出');
        ddzSelected = new Set(move.cards.map((card) => card.id));
        renderDdz();
        return;
      }
      if (action === 'ddz-again') {
        ddz = null;
        ddzSelected = new Set();
        return renderDdz();
      }
      if (action === 'mahjong-start') return startMahjong();
      if (action === 'mj-pong') {
        const result = turn(mj, 'claimPong');
        if (!result.ok) return toast(result.message);
        sound('click');
        renderMahjong();
        return;
      }
      if (action === 'mj-chi') {
        const result = turn(mj, 'claimChi');
        if (!result.ok) return toast(result.message);
        sound('click');
        renderMahjong();
        return;
      }
      if (action === 'mj-kong') {
        const result = turn(mj, 'claimKong');
        if (!result.ok) return toast(result.message);
        sound('click');
        renderMahjong();
        return;
      }
      if (action === 'mj-concealed-kong') {
        const kind = Number(actionElement.getAttribute('data-kind'));
        const result = turn(mj, 'claimConcealedKong', kind);
        if (!result.ok) return toast(result.message);
        sound('click');
        renderMahjong();
        return;
      }
      if (action === 'mj-win') {
        const result = turn(mj, 'claimWin');
        if (!result.ok) return toast(result.message);
        sound('win');
        return renderMahjong();
      }
      if (action === 'mj-pass-claim') {
        const result = turn(mj, 'passClaim');
        if (!result.ok) return toast(result.message);
        sound('click');
        renderMahjong();
        return scheduleMjAi();
      }
      if (action === 'mj-again') {
        mj = null;
        return renderMahjong();
      }
    }

    const betElement = event.target.closest('[data-bet]');
    if (betElement && root.contains(betElement)) {
      const value = Number(betElement.dataset.bet);
      if (Number.isFinite(value)) {
        currentBet = value;
        allInBet = false;
        sound('click');
        renderGame();
      }
      return;
    }

    const lobbyCard = event.target.closest('[data-casino]');
    if (lobbyCard && root.contains(lobbyCard)) {
      openGame(lobbyCard.getAttribute('data-casino'));
      return;
    }

    const ddzCardElement = event.target.closest('[data-card-id]');
    if (ddzCardElement && ddz && ddz.phase === 'playing' && ddz.current === 0) {
      const id = ddzCardElement.getAttribute('data-card-id');
      if (ddzSelected.has(id)) ddzSelected.delete(id);
      else ddzSelected.add(id);
      sound('click');
      renderDdz();
      return;
    }

    const tileElement = event.target.closest('[data-tile-id]');
    if (tileElement && mj && mj.phase === 'discard' && mj.current === 0) {
      const result = turn(mj, 'discard', 0, tileElement.getAttribute('data-tile-id'));
      if (!result.ok) return toast(result.message);
      sound('click');
      renderMahjong();
      return scheduleMjAi();
    }
  }

  function init(options) {
    host = options || {};
    wallet = new Core.ChipWallet();
    events = new Core.TableEvents(wallet);
    treasure = new Core.TreasureGame(wallet);
    root = document.getElementById('casinoRoot');
    if (!root) return;
    root.addEventListener('click', handleClick);
    wallet.onChange(updateChips);
    renderLobby();
    if (wallet.storageError) {
      global.setTimeout(() => toast(wallet.storageError), 350);
    } else if (wallet.migrated) {
      global.setTimeout(() => toast('检测到异常账目，钱包已重置'), 400);
    }
  }

  global.LeisureCasino = {
    init,
    bank() { openChipModal('bank'); },
    awardWin(game, level) { return wallet.awardWin(game, level); },
    ruleKey() {
      return treasureOpen ? 'treasure' : activeGame || (eventMenu ? 'events' : 'casino');
    },
    pending() {
      if (!wallet?.table) return null;
      const g = wallet.round;
      const detail = wallet.table.key === 'blackjack'
        ? (g.phase === 'insurance' ? '待选保险' : `第 ${g.activeHand + 1} 手`)
        : tierConfig(wallet.table.tier).name;
      return { title: GAME_META[wallet.table.key].title, detail: `${detail} · 已投入 ${money(g.stake)}` };
    },
    backupStatus() {
      return {
        blocked: !!wallet.readOnly || !!wallet.storageError,
        inEvent: !!events.session,
        balance: wallet.balance, savings: wallet.savings, debt: wallet.debt, raw: wallet.lastRaw
      };
    },
    eventStatus() {
      return events.status();
    },
    openTreasure,
    showEvents() {
      if (events.session) return;
      if (treasureOpen) {
        treasureOpen = false;
        clearTimer();
      }
      if (wallet.round) return toast('当前牌局尚未结束，结算或离桌后可查看挑战');
      if (activeGame) backToLobby();
      renderEvents();
    },
    enter() {
      if (!root) return;
      if (!activeGame && wallet.table) {
        currentTier = wallet.table.tier;
        return openGame(wallet.table.key, wallet.round);
      }
      refreshScreen();
      updateChips();
      if (!treasureOpen) scheduleOpponent();
    },
    leave() {
      if (!sicboRolling) clearTimer();
    },
    getBalance() {
      return wallet?.balance || 0;
    },
    reset() {
      leaveTable();
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
