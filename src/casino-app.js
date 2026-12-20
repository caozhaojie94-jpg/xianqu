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
  let previousTier = 'normal';
  let root = null;
  let activeGame = null;
  let currentBet = 500;
  let currentTier = 'normal';
  let allInBet = false;
  let timer = null;
  let chipModal = null;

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
      icon: '東',
      tone: 'jade',
      desc: '四人推倒胡，可吃、碰、杠、胡。',
      note: '休闲推倒胡，带基础番型。'
    },
    doudizhu: {
      title: '斗地主',
      kicker: 'DOU DIZHU · 三人局',
      icon: '斗',
      tone: 'coral',
      desc: '叫分抢地主，和两个 AI 打完一副。',
      note: 'AI 农民会配合让牌。'
    },
    blackjack: {
      title: '21 点',
      kicker: 'BLACKJACK · 21',
      icon: '21',
      tone: 'ink',
      desc: '同点可分至四手，庄家亮 A 可投保。',
      note: '软 17 要牌；黑杰克 6:5；9–11 可加倍。'
    },
    threecard: {
      title: '炸金花',
      kicker: 'ZHA JIN HUA · 三张牌',
      icon: '炸',
      tone: 'gold',
      desc: '四人局，闷跟或看牌比大小。',
      note: '特殊235只吃豹子。'
    },
    sicbo: {
      title: '骰宝',
      kicker: 'SIC BO · 三颗骰子',
      icon: '骰',
      tone: 'coral',
      desc: '猜大小、单双，押点数或豹子。',
      note: '任意豹子 1赔24；指定豹子 1赔150。'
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
    if (typeof host.showToast === 'function') host.showToast(message);
  }

  function chips() {
    return events?.session?.bank.balance ?? wallet?.balance ?? 0;
  }

  function syncRound(game) {
    if (trackedGame !== game) return;
    if (events.session) events.checkpoint(game);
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
    if (events.session) return;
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
    refreshScreen();
    root.querySelector(`[data-action="${chipModal.dataset.trigger}"]`)?.focus({ preventScroll: true });
  }

  function refreshScreen() {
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
    if (type === 'borrow') {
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
    const profit = wallet.profit();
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
      <div><span>现金</span><b data-chip-balance>${money(chips())}</b></div>
      <div><span>负债</span><b data-chip-debt>${money(debt)}</b></div>
      <div><span>净资产</span><b data-chip-net class="${net < 0 ? 'is-negative' : ''}">${money(net)}</b></div>
      <div><span>当前盈亏</span><b data-chip-profit class="${profit >= 0 ? 'is-positive' : 'is-negative'}">${
        profit >= 0 ? '+' : '-'
      }${money(Math.abs(profit))}</b></div>
    </div>`;
    const tabs = `<div class="chip-modal-tabs">
      <button type="button" data-chip-tab="loan" class="${activeTab === 'loan' ? 'is-active' : ''}">借款</button>
      <button type="button" data-chip-tab="repay" class="${activeTab === 'repay' ? 'is-active' : ''}">还款</button>
      <button type="button" data-chip-tab="ledger" class="${activeTab === 'ledger' ? 'is-active' : ''}">流水</button>
    </div>`;
    let body = '';
    if (activeTab === 'loan' && wallet.round) {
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
                      )}</small></div>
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
      <div class="chip-modal-head"><span class="casino-kicker">CHIP BANK</span><h3>筹码账户</h3><p>虚拟借贷 · 九出十三归</p></div>
      ${summary}
      ${creditLine}
      ${tabs}
      ${body}
      <p class="chip-modal-foot">仅本机虚拟数据。</p>
    </section>`;
    const previous = focused.dataset.chipAction;
    const focusTarget = previous ? chipModal.querySelector(`[data-chip-action="${previous}"]:enabled`) : null;
    (focusTarget || chipModal.querySelector(`[data-chip-tab="${activeTab}"]`)).focus({ preventScroll: true });
  }

  function cardHtml(card, hidden, extraClass) {
    if (!card || hidden) {
      return `<span class="pcard back ${extraClass || ''}" aria-label="暗牌">
        <i class="pcard-back-mark">♠</i>
      </span>`;
    }
    const red = card.red ? ' is-red' : '';
    const label = card.label === '10' ? '10' : card.label;
    const corner = `<span class="pcard-corner is-top"><b>${escapeHtml(label)}</b><em>${escapeHtml(
      card.suitSymbol || ''
    )}</em></span>`;
    return `<span class="pcard${red} ${extraClass || ''}" aria-label="${escapeHtml(
      label + ' ' + (card.suitSymbol || '')
    )}">
      ${corner}
      ${cardCenter(card)}
      <span class="pcard-corner is-bottom"><b>${escapeHtml(label)}</b><em>${escapeHtml(
        card.suitSymbol || ''
      )}</em></span>
    </span>`;
  }

  function cardCenter(card) {
    if (!card) return '';
    if (card.value >= 16) {
      return `<span class="pcard-center is-joker">${escapeHtml(card.label)}</span>`;
    }
    if (card.value >= 11 && card.value <= 13) {
      return `<span class="pcard-center is-court"><b>${escapeHtml(card.label)}</b><em>${escapeHtml(
        card.suitSymbol
      )}</em></span>`;
    }
    if (card.value === 14) {
      return `<span class="pcard-center is-ace">${escapeHtml(card.suitSymbol)}</span>`;
    }
    const layouts = {
      2: [[1, 2], [5, 2]],
      3: [[1, 2], [3, 2], [5, 2]],
      4: [[1, 1], [1, 3], [5, 1], [5, 3]],
      5: [[1, 1], [1, 3], [3, 2], [5, 1], [5, 3]],
      6: [[1, 1], [1, 3], [3, 1], [3, 3], [5, 1], [5, 3]],
      7: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3], [5, 1], [5, 3]],
      8: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3], [4, 2], [5, 1], [5, 3]],
      9: [[1, 1], [1, 2], [1, 3], [3, 1], [3, 2], [3, 3], [5, 1], [5, 2], [5, 3]],
      10: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3], [4, 2], [5, 1], [5, 3], [2, 1], [4, 3]]
    };
    const positions = layouts[card.value] || [];
    return `<span class="pcard-center pcard-pips">${positions
      .map(
        (position) =>
          `<i style="grid-row:${position[0]};grid-column:${position[1]}">${escapeHtml(
            card.suitSymbol
          )}</i>`
      )
      .join('')}</span>`;
  }

  function mjPipLayout(kind) {
    if (kind === 1) return [[2, 2]];
    if (kind === 2) return [[1, 2], [3, 2]];
    if (kind === 3) return [[1, 1], [2, 2], [3, 3]];
    if (kind === 4) return [[1, 1], [1, 3], [3, 1], [3, 3]];
    if (kind === 5) return [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]];
    if (kind === 6) return [[1, 1], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3]];
    if (kind === 7) return [[1, 1], [1, 2], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3]];
    if (kind === 8) return [[1, 1], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3], [2, 2], [3, 2]];
    return [[1, 1], [1, 2], [1, 3], [2, 1], [2, 2], [2, 3], [3, 1], [3, 2], [3, 3]];
  }

  function mjFaceHtml(tile) {
    if (tile.suit === '万') {
      const numerals = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
      return `<span class="mj-wan"><b>${numerals[tile.num - 1]}</b><em>萬</em></span>`;
    }
    if (tile.suit === '筒') {
      const pips = mjPipLayout(tile.num)
        .map(
          (position) =>
            `<i class="mj-pip" style="grid-row:${position[0]};grid-column:${position[1]}"></i>`
        )
        .join('');
      return `<span class="mj-pips">${pips}</span>`;
    }
    if (tile.suit === '条') {
      const pips = mjPipLayout(tile.num)
        .map(
          (position) =>
            `<i class="mj-bamboo" style="grid-row:${position[0]};grid-column:${position[1]}"></i>`
        )
        .join('');
      return `<span class="mj-bamboos">${pips}</span>`;
    }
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
    return `<button class="${className}" type="button" data-tile-id="${escapeHtml(
      tile.id
    )}" aria-label="${escapeHtml(tile.label)}"><span class="mj-tile-face">${mjFaceHtml(
      tile
    )}</span></button>`;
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
            }>${value}</button>`
        )
        .join('')}
      <button class="bet-chip bet-chip-allin ${
        allInBet && chips() > 0 && currentBet === allInValue ? 'is-active' : ''
      }" type="button" data-action="bet-allin" ${chips() <= 0 ? 'disabled' : ''}>${
        chips() > maxBet ? `梭哈 ${money(maxBet)}` : '梭哈'
      }</button>
    </div>
    <p class="bet-allin-note">${tier.name} · 最低 ${money(tier.minBet)} · 桌限 ${money(maxBet)}；梭哈仅押桌限内，超出余额留在钱包。</p>`;
  }

  function startPanel(gameKey, extraNote, extraHtml) {
    const meta = GAME_META[gameKey];
    ensureTier();
    const tier = tierConfig(currentTier);
    const limit = tableLimit(gameKey);
    const maxBet = limit.maxBet || 20000;
    const minBet = tier.minBet || 50;
    const canStart = chips() >= currentBet && currentBet >= minBet && currentBet <= maxBet;
    return `<section class="casino-start">
      <div class="casino-start-icon tone-${meta.tone}">${meta.icon}</div>
      <div class="casino-start-copy">
        <h3>选择底注</h3>
        <p>${meta.desc}</p>
        <p class="casino-start-note">${meta.note}</p>
        ${extraHtml || ''}
      </div>
      <div class="casino-start-actions">
        ${events.session ? '' : tierTabsHtml()}
        <div class="bet-label">本局底注 <b>${currentBet}</b> 筹码 · 余额 <span data-chip-balance>${money(chips())}</span></div>
        ${betButtons(gameKey)}
        <div class="casino-entry-row">
        <button class="primary-button casino-start-button" type="button" data-action="${gameKey}-start" ${
          canStart ? '' : 'disabled'
        }>开始牌局</button>
        ${events.session ? '' : '<button class="secondary-button casino-start-loan" type="button" data-action="loan">借贷</button>'}
        </div>
        <p class="casino-start-hint">${
          events.session ? '使用独立筹码，净赢一局即可过关。'
            : chips() < minBet
              ? `最少需要 ${money(minBet)} 筹码，当前 ${money(chips())}。可以先回牌桌领取补给。`
            : chips() < currentBet || currentBet < minBet || currentBet > maxBet
              ? `本桌底注范围 ${money(minBet)}–${money(maxBet)}。`
              : '开局后可还款，新增借款须等本局结束。'
        }</p>
      </div>
    </section>`;
  }

  function accountButton() {
    return events.session ? '' : '<button class="secondary-button casino-loan-button" type="button" data-action="loan">借贷</button>';
  }

  function roundButtons(action) {
    const session = events.session;
    if (!session) return `<button class="primary-button" type="button" data-action="${action}">再来一局</button>
      <button class="secondary-button" type="button" data-action="back">回牌桌</button>`;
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
        <button class="casino-back" type="button" data-action="back">← ${session ? '返回挑战' : '返回牌桌'}</button>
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
          <span class="casino-card-icon" aria-hidden="true">${meta.icon}</span>
          <span class="casino-card-body">
            <strong>${meta.title}</strong>
            <small>${meta.desc}</small>
          </span>
          <span class="casino-card-arrow">↗</span>
        </button>`;
      })
      .join('');

    root.innerHTML = `<div class="casino-lobby">
      <section class="casino-hero">
        <div class="chip-wallet">
          <span class="chip-wallet-label">我的筹码</span>
          <b class="chip-wallet-value" data-chip-balance>${money(chips())}</b>
          <div class="chip-wallet-debt">
            负债 <b data-chip-debt>${money(wallet.debt || 0)}</b>
            <span>·</span>
            净资产 <b data-chip-net>${money(wallet.netWorth())}</b>
          </div>
          <div class="chip-wallet-profit">当前盈亏 <b data-chip-profit>${wallet.profit() >= 0 ? '+' : '-'}${money(
            Math.abs(wallet.profit())
          )}</b></div>
        </div>
        <div class="casino-hero-copy">
          <div class="wallet-credit"><strong>${wallet.creditLevel()}信用</strong><span>可借本金 ${money(wallet.maxBorrowFace())}</span></div>
          <progress value="${progress}" max="1" aria-label="信用升级进度"></progress>
          <p>${progressText}</p>
          <div class="chip-wallet-actions">
            <button class="chip-wallet-button" type="button" data-action="loan">借款</button>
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
        <span class="casino-fair-note">每日补给 2,000 · 低于 500 可领救济</span>
      </div>
      <div class="casino-grid">${cards}
        <button class="casino-card event-card" type="button" data-action="events">
          <span class="casino-card-icon" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
              <path d="M8 5h16c0 11-3 16-8 16S8 16 8 5ZM8 8H4q0 9 7 9m13-9h4q0 9-7 9M16 21v5m-5 1h10"/>
            </svg>
          </span>
          <span class="casino-card-body">
            <strong>挑战与闲趣杯</strong>
            <small>${events.data.cup ? `继续第 ${events.data.cup.stage + 1} 关` : '每日挑战 · 月度目标 · 徽章'}</small>
          </span>
          <span class="casino-card-arrow">↗</span>
        </button>
      </div>
    </div>`;
    updateChips();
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
      <div class="event-daily">
        <div><span class="casino-kicker">${s.day}</span>
          <h4>每日挑战 · ${name}</h4>
          <p>用 10,000 练习筹码净赢一局。免费重试，只记成绩和徽章。</p>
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
          <span>${cup ? `剩余 ${money(cup.balance)} 杯赛筹码` : s.cupWins ? '首通奖已领取，重玩只记成绩' : '首次通关奖励 2,000 筹码和冠军徽章'}</span>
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
      trackedGame = restored;
      currentBet = restored.bet;
    }
    renderGame();
    if (tc) scheduleTcAi();
    root.querySelector('[data-action="back"]')?.focus({ preventScroll: true });
  }

  function backToLobby() {
    clearTimer();
    wallet.round = null;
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
        : hand.total > 21 ? '爆牌' : hand.done ? '已停牌' : active ? '当前手牌' : '待操作';
      return `<div class="bj-side bj-hand ${active ? 'is-active' : ''}" ${active ? 'aria-current="true"' : ''}>
        <span class="bj-side-label">第 ${index + 1} 手 · <b>${hand.total} 点</b></span>
        ${rowCards(hand.cards, { className: state.hands.length > 1 || hand.cards.length > 5 ? 'is-compact' : '' })}
        <span class="bj-hand-note">注 ${money(hand.stake)} · ${label}</span>
      </div>`;
    }).join('');
    let status = over ? state.message : `第 ${state.activeHand + 1} 手 · 要牌或停牌，首两张 9–11 点可加倍`;
    if (insurance) status = '庄家明牌为 A，是否投保？最多半注，庄家黑杰克时 1 赔 2';
    if (state.insurance) status += ` · 保险 ${money(state.insurance)}，${state.insurancePayout ? '赔付 ' + money(state.insurancePayout) : '未中'}`;

    root.innerHTML = shell(
      '21 点',
      GAME_META.blackjack.kicker,
      `<section class="blackjack-table">
        <div class="bj-felt">
          <div class="bj-side">
            <span class="bj-side-label">庄家 <b>${state.dealerTotal}</b></span>
            <div class="pcard-row">${dealerCards.join('')}</div>
          </div>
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
          <span class="casino-bet-note">总投入 ${money(state.stake)} · 余额 <b data-chip-balance>${money(chips())}</b></span>
          ${accountButton()}
        </div>
      </section>`
    );
    updateChips();
  }

  function startBlackjack() {
    bj = new Core.BlackjackGame(events.session?.bank || wallet, {
      bet: currentBet,
      maxBet: tableLimit('blackjack').maxBet
    });
    const result = bj.start();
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
      .map((player) => {
        const visible = showdown && !player.folded;
        const label = player.folded ? '已弃牌' : visible ? player.hand.name : '暗牌';
        return `<div class="tc-seat">
          <span class="tc-seat-name">${escapeHtml(player.name)} · ${player.style}</span>
          <div class="pcard-row is-compact">${player.cards
            .map((card) => cardHtml(card, !visible))
            .join('')}</div>
          <small>${label}</small>
        </div>`;
      })
      .join('');
    let status = state.message;
    if (state.phase === 'betting') {
      if (state.current === 0) {
        status = state.humanSeen
          ? `第 ${state.round} 手 · 已看牌 · 跟注 ${callCost} · 加倍 ${raiseCost}`
          : `第 ${state.round} 手 · 你正在闷牌 · 闷跟只要 ${callCost}`;
      } else {
        status = `第 ${state.round} 手 · ${state.players[state.current].name}思考中…`;
      }
    }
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
          <div class="tc-vs">底池 <b>${state.pot}</b></div>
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
          <span class="casino-bet-note">已投入 ${state.humanPaid} · 余额 <b data-chip-balance>${money(
            chips()
          )}</b></span>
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
      tc.aiAct();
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
    const result = tc.start();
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
      return `<span class="sb-die is-empty ${extraClass || ''}"><i>?</i></span>`;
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
    const phase = state.phase;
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
          <b>${n}${group === 'face' ? ' 点' : ' 豹'}</b>
          <small>${amount ? '已押 ' + money(amount) : group === 'face' ? '1赔1–3' : '1赔150'}</small>
        </button>`;
      })
      .join('');
    const result = phase === 'over'
      ? `<div class="sb-result ${state.result}">
          <span>${state.triple ? '豹子 · 大小单双通吃' : (state.total >= 11 ? '大' : '小') + (state.total % 2 ? '单' : '双')} · 总点数 <b>${state.total}</b></span>
          <strong>${state.net >= 0 ? '+' : '-'}${money(Math.abs(state.net))} 筹码</strong>
        </div>`
      : `<div class="sb-result is-waiting">
          <span>${rolling ? '骰盅摇晃中…' : '选好下注区域，再摇骰子'}</span>
          <strong>${state.stake ? '本局已下注 ' + money(state.stake) : '大小 1 赔 1 · 任意豹子 1 赔 24'}</strong>
        </div>`;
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
              <span>${phase === 'over' ? '开骰结果' : rolling ? '摇骰中' : '等待下注'}</span>
              <b>${phase === 'over' ? state.total + ' 点' : rolling ? '…' : '3 颗骰子'}</b>
              <small>总限额 ${money(limits.maxTotal)} · 豹子吃大小和单双</small>
            </div>
          </div>
          <div class="sb-areas">
            ${area('small', '小', '4–10 点', '1赔1', 'is-small')}
            ${area('big', '大', '11–17 点', '1赔1', 'is-big')}
            ${area('odd', '单', '总点数为奇数', '1赔1', 'is-small')}
            ${area('even', '双', '总点数为偶数', '1赔1', 'is-big')}
            ${area('triple', '任意豹子', '限 ' + money(limits.maxAnyTriple), '1赔24', 'is-triple')}
          </div>
          <div class="sb-triples-head"><span>点数</span><small>出现几次赔几倍 · 每区限 ${money(limits.maxFace)}</small></div>
          <div class="sb-triples">${cells('face')}</div>
          <div class="sb-triples-head"><span>指定豹子</span><small>三颗都是指定点数 · 每区限 ${money(limits.maxSpecificTriple)}</small></div>
          <div class="sb-triples">${cells('triple')}</div>
          ${result}
          <div class="sb-message">${escapeHtml(state.message)}</div>
        </div>
        <div class="casino-actionbar">
          ${actions}
          ${accountButton()}
          <span class="casino-bet-note">本局下注 ${money(state.stake)} · 每注 ${money(state.bet)} · 余额 <b data-chip-balance>${money(
            chips()
          )}</b></span>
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
    sicbo.start();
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
    sicboRolling = true;
    renderSicBo();
    clearTimer();
    timer = global.setTimeout(() => {
      timer = null;
      if (!sicbo) return;
      const result = sicbo.roll();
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
    if (!selectable) return html;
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
          <div class="ddz-bid-head"><span class="casino-kicker">AUCTION · CALL THE LANDLORD</span><h3>叫地主</h3><p>按顺序叫 1 / 2 / 3 分，最高分成为地主；三家都不叫则重新发牌。</p></div>
          <div class="ddz-bid-hand">${hand}</div>
          <div class="ddz-bid-status">
            <span>当前最高 <b>${state.highestBid} 分</b></span>
            <span>${bidLog || '还没有人叫分'}</span>
          </div>
          <div class="casino-actionbar">${actions}<button class="secondary-button casino-loan-button" type="button" data-action="loan">借贷</button></div>
          <p class="casino-bet-note">底注 ${state.stake} · 你当前 ${state.hands[0].length} 张牌 · 倍率 ${state.multiplier}</p>
        </section>`
      );
      updateChips();
      return;
    }

    const selectedCards = state.hands[0].filter((card) => ddzSelected.has(card.id));
    const last = state.lastPlay;
    const lastCards = last
      ? `<div class="ddz-last"><span>${escapeHtml(state.players[last.player])} · ${last.pattern.label}</span><div class="pcard-row is-compact">${last.cards
          .map((card) => cardHtml(card))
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
        <span class="ddz-seat-copy"><strong>${state.players[index]}${isLandlord ? ' · 地主' : ''}</strong><small>${state.handCounts[index]} 张${isCurrent ? ' · 出牌中' : ''}</small></span>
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
        <button class="primary-button" type="button" data-action="ddz-again">再来一局</button>
        <button class="secondary-button" type="button" data-action="back">回牌桌</button>`;
    } else if (state.current === 0) {
      actionBar = `<button class="primary-button" type="button" data-action="ddz-play" ${
        selectedCards.length ? '' : 'disabled'
      }>出牌${selectedCards.length ? ` (${selectedCards.length})` : ''}</button>
        <button class="secondary-button" type="button" data-action="ddz-pass" ${
          last ? '' : 'disabled'
        }>不出</button>
        <button class="secondary-button" type="button" data-action="ddz-hint">提示</button>`;
    } else {
      actionBar = `<span class="casino-thinking">阿岚 / 小满思考中…</span>`;
    }

    root.innerHTML = shell(
      '斗地主',
      GAME_META.doudizhu.kicker,
      `<section class="ddz-table">
        <div class="ddz-top-row">${seat(1, 'left')}${seat(2, 'right')}</div>
        <div class="ddz-center">
          <div class="ddz-center-label">${last ? '上一手' : '新一轮'}</div>
          ${lastCards}
          <div class="ddz-bottom-cards"><span>底牌</span>${state.bottom
            .map((card) => cardHtml(card, false, 'is-mini'))
            .join('')}</div>
          <div class="ddz-landlord-note">${
            state.landlord === null ? '' : state.landlord === 0 ? '你是地主' : '你是农民'
          }</div>
        </div>
        <div class="ddz-player-area">
          ${seat(0, 'bottom')}
          <div class="ddz-hand">${hand}</div>
        </div>
        <div class="casino-actionbar ddz-actionbar">${actionBar}
          <button class="secondary-button casino-loan-button" type="button" data-action="loan">借贷</button>
          <span class="casino-bet-note">底注 ${state.stake} · ${state.multiplier} 倍 · 余额 <b data-chip-balance>${money(chips())}</b></span>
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
    const result = ddz.start();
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
        ddz.aiBid();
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
      ddz.aiTurn();
      sound('click');
      renderDdz();
      scheduleDdzAi();
    }, 700);
  }

  /* ------------------------------------------------------------------ */
  /* 麻将                                                                */
  /* ------------------------------------------------------------------ */

  function mjSeat(index, position) {
    const isLandlord = index === 0;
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
        <small>${index === 0 ? '本家' : 'AI'} · ${mj.hands[index].length} 张${meldCount ? ` · ${meldCount} 副露` : ''}${
          isLandlord ? ' · 庄' : ''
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
          <button class="secondary-button casino-loan-button" type="button" data-action="loan">借贷</button>
        </div>
      </div>`;
    } else if (state.phase === 'over') {
      const wins = state.winner === 0;
      actions = `<div class="ddz-result ${wins ? 'is-win' : 'is-lose'}">${escapeHtml(state.message)}</div>
        <button class="primary-button" type="button" data-action="mj-again">再来一局</button>
        <button class="secondary-button" type="button" data-action="back">回牌桌</button>`;
    } else if (state.current === 0) {
      const kongButtons = (state.concealedKongs || [])
        .map((kind) => {
          const tile = state.hands[0].find((item) => item.kind === kind);
          return `<button class="secondary-button" type="button" data-action="mj-concealed-kong" data-kind="${kind}">暗杠${escapeHtml(
            tile ? tile.label : ''
          )}</button>`;
        })
        .join('');
      actions = `<span class="mj-turn-hint">轮到你 · 点一张手牌打出</span>${kongButtons}`;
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
          <div class="mj-river">${river || '<span class="mj-river-empty">牌河还没有牌</span>'}</div>
        </div>
        <div class="mj-player">
          <div class="mj-player-head">${mjSeat(0, 'mj-seat-0')}<div class="mj-melds">${melds}</div></div>
          <div class="mj-hand">${playerTiles}</div>
        </div>
        <div class="mj-actionbar">${actions}
          <button class="secondary-button casino-loan-button" type="button" data-action="loan">借贷</button>
          <span class="casino-bet-note">底注 ${state.stake} · 余额 <b data-chip-balance>${money(chips())}</b></span>
        </div>
        <p class="mj-note">休闲推倒胡 · 可吃、碰、杠、胡</p>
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
    const result = mj.start();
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
      mj.aiDiscard();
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
      if (action === 'back') {
        if (activeGame === 'sicbo' && sicbo) {
          if (sicboRolling) {
            toast('骰子还在摇，稍等一下');
            return;
          }
          if (!events.session && sicbo.state().phase === 'betting' && sicbo.state().stake > 0) {
            sicbo.clearBets();
          }
        }
        return backToLobby();
      }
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
        const result = action === 'bj-split' ? bj.split() : bj.insure(action === 'bj-decline' ? 0 : premium.valueAsNumber);
        if (!result.ok) return toast(result.message);
        sound('click');
        return renderBlackjack();
      }
      if (action === 'bj-hit') {
        const result = bj.hit();
        if (!result.ok) return toast(result.message);
        sound('click');
        return renderBlackjack();
      }
      if (action === 'bj-stand') {
        bj.stand();
        sound('click');
        return renderBlackjack();
      }
      if (action === 'bj-double') {
        const result = bj.double();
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
        const result = sicbo.placeBet(type, sicbo.bet);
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
        const result = sicbo.clearBets();
        if (!result.ok) return toast(result.message);
        sound('click');
        return renderSicBo();
      }
      if (action === 'sicbo-roll') return rollSicBo();
      if (action === 'sicbo-again') {
        if (!sicbo) return startSicBo();
        sicbo.start();
        trackedGame = sicbo;
        sicboRolling = false;
        sound('click');
        return renderSicBo();
      }
      if (action === 'threecard-start') return startThreeCard();
      if (action === 'tc-peek') {
        const result = tc.peek();
        if (!result.ok) return toast(result.message);
        sound('click');
        return renderThreeCard();
      }
      if (action === 'tc-call') {
        const result = tc.call(0);
        if (!result.ok) return toast(result.message);
        sound(result.state.result === 'win' ? 'win' : 'click');
        renderThreeCard();
        return scheduleTcAi();
      }
      if (action === 'tc-raise') {
        const result = tc.raise(0);
        if (!result.ok) return toast(result.message);
        sound(result.state.result === 'win' ? 'win' : 'click');
        renderThreeCard();
        return scheduleTcAi();
      }
      if (action === 'tc-compare') {
        const target = Number(actionElement.dataset.target);
        if (target < 0) return toast('没有可比的玩家');
        const result = tc.compareWith(0, target);
        if (!result.ok) return toast(result.message);
        sound('click');
        renderThreeCard();
        return scheduleTcAi();
      }
      if (action === 'tc-fold') {
        tc.fold(0);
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
        const result = ddz.bid(value);
        if (!result.ok) return toast(result.message);
        sound('click');
        renderDdz();
        return scheduleDdzAi();
      }
      if (action === 'ddz-pass-bid') {
        const result = ddz.bid(0);
        if (!result.ok) return toast(result.message);
        sound('click');
        renderDdz();
        return scheduleDdzAi();
      }
      if (action === 'ddz-play') {
        if (!ddz || ddz.current !== 0) return;
        const cards = ddz.hands[0].filter((card) => ddzSelected.has(card.id));
        const result = ddz.play(0, cards);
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
        const result = ddz.pass(0);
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
        const result = mj.claimPong();
        if (!result.ok) return toast(result.message);
        sound('click');
        renderMahjong();
        return;
      }
      if (action === 'mj-chi') {
        const result = mj.claimChi();
        if (!result.ok) return toast(result.message);
        sound('click');
        renderMahjong();
        return;
      }
      if (action === 'mj-kong') {
        const result = mj.claimKong();
        if (!result.ok) return toast(result.message);
        sound('click');
        renderMahjong();
        return;
      }
      if (action === 'mj-concealed-kong') {
        const kind = Number(actionElement.getAttribute('data-kind'));
        const result = mj.claimConcealedKong(kind);
        if (!result.ok) return toast(result.message);
        sound('click');
        renderMahjong();
        return;
      }
      if (action === 'mj-win') {
        mj.claimWin();
        sound('win');
        return renderMahjong();
      }
      if (action === 'mj-pass-claim') {
        mj.passClaim();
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
      const result = mj.discard(0, tileElement.getAttribute('data-tile-id'));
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
    root = document.getElementById('casinoRoot');
    if (!root) return;
    root.addEventListener('click', handleClick);
    wallet.onChange(updateChips);
    renderLobby();
    if (wallet.migrated) {
      global.setTimeout(() => toast('检测到异常账目，钱包已重置'), 400);
    }
  }

  global.LeisureCasino = {
    init,
    eventStatus() {
      return events.status();
    },
    showEvents() {
      if (events.session) return;
      if (wallet.round) return toast('当前牌局尚未结束，结算或离桌后可查看挑战');
      if (activeGame) backToLobby();
      renderEvents();
    },
    enter() {
      if (!root) return;
      refreshScreen();
      updateChips();
      if (activeGame === 'threecard') scheduleTcAi();
      if (activeGame === 'doudizhu') scheduleDdzAi();
      if (activeGame === 'mahjong') scheduleMjAi();
    },
    leave() {
      if (!sicboRolling) clearTimer();
    },
    getBalance() {
      return wallet?.balance || 0;
    },
    reset() {
      backToLobby();
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
