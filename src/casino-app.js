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
  let root = null;
  let activeGame = null;
  let currentBet = 500;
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

  const GAME_META = {
    mahjong: {
      title: '麻将',
      kicker: 'MAHJONG · 推倒胡',
      icon: '東',
      tone: 'jade',
      desc: '四人单机推倒胡，可吃、碰、杠、胡。',
      note: '休闲规则：可吃、碰、杠、胡，带基础番型。'
    },
    doudizhu: {
      title: '斗地主',
      kicker: 'DOU DIZHU · 三人局',
      icon: '斗',
      tone: 'coral',
      desc: '叫分抢地主、出牌、管牌，和两个 AI 打完一副。',
      note: '支持飞机、四带二、炸弹、王炸与春天；AI 农民会配合让牌。'
    },
    blackjack: {
      title: '21 点',
      kicker: 'BLACKJACK · 21',
      icon: '21',
      tone: 'ink',
      desc: '要牌、停牌、加倍，和庄家比谁更接近 21。',
      note: '庄家软 17 点要牌；黑杰克按 6:5 赔付；仅首两张 9–11 点可加倍。'
    },
    threecard: {
      title: '炸金花',
      kicker: 'ZHA JIN HUA · 三张牌',
      icon: '炸',
      tone: 'gold',
      desc: '闷牌、看牌、跟注、加倍、比牌，最后亮牌。',
      note: '特殊235只吃豹子；AI 更积极加注和比牌。'
    },
    sicbo: {
      title: '骰宝',
      kicker: 'SIC BO · 三颗骰子',
      icon: '骰',
      tone: 'coral',
      desc: '猜大小、押豹子，三颗骰子一把定输赢。',
      note: '小 4–10、大 11–17 均 1 赔 1；豹子通吃大小；任意豹子 1 赔 18，指定豹子 1 赔 100。'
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
    return wallet ? wallet.balance : 0;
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
    if (typeof host.onChips === 'function') host.onChips(chips());
  }

  function ensureChipModal() {
    if (chipModal) return chipModal;
    chipModal = document.createElement('div');
    chipModal.className = 'chip-modal-backdrop';
    chipModal.hidden = true;
    chipModal.addEventListener('click', handleChipModalClick);
    chipModal.addEventListener('input', handleChipModalInput);
    document.body.appendChild(chipModal);
    return chipModal;
  }

  function openChipModal(tab) {
    ensureChipModal();
    chipModal.dataset.tab = tab || 'loan';
    chipModal.hidden = false;
    renderChipModal(chipModal.dataset.tab);
  }

  function closeChipModal() {
    if (chipModal) chipModal.hidden = true;
    refreshScreen();
  }

  function refreshScreen() {
    if (activeGame) renderGame();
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
        if (preview) preview.textContent = loanPreview(Number(input.value));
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
      const result = wallet.repay(Number(input ? input.value : 0));
      if (!result.ok) {
        toast(result.message);
        sound('error');
        return;
      }
      toast(`已还款 ${result.repaid}`);
      sound('click');
      renderChipModal(chipModal.dataset.tab);
      updateChips();
      refreshScreen();
    }
  }

  function handleChipModalInput(event) {
    if (event.target && event.target.id === 'chipLoanAmount') {
      const preview = chipModal.querySelector('#chipLoanPreview');
      if (preview) preview.textContent = loanPreview(Number(event.target.value));
    }
  }

  function loanPreview(amount) {
    const face = Math.max(1, Math.floor(Number(amount) || 0));
    return `到账 ${Math.floor(face * 0.9)} · 负债 +${Math.floor(face * 1.3)}`;
  }

  function renderChipModal(tab) {
    if (!chipModal) return;
    const debt = wallet.debt || 0;
    const net = wallet.netWorth();
    const profit = wallet.profit();
    const activeTab = tab || 'loan';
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
    if (activeTab === 'loan') {
      body = `<div class="chip-modal-body">
        <div class="chip-bank-rule"><b>九出十三归</b><span>借 1,000 实际到账 900，负债增加 1,300；可无限借款，纯虚拟筹码。</span></div>
        <div class="chip-loan-presets">
          ${[1000, 5000, 10000, 50000]
            .map((value) => `<button type="button" data-loan-preset="${value}">${money(value)}</button>`)
            .join('')}
        </div>
        <label class="chip-input-label" for="chipLoanAmount">借款金额</label>
        <div class="chip-input-row">
          <input id="chipLoanAmount" type="number" min="1" step="100" value="10000">
          <button class="primary-button" type="button" data-chip-action="borrow">借入</button>
        </div>
        <div class="chip-loan-preview" id="chipLoanPreview">${loanPreview(10000)}</div>
        <p class="chip-modal-note">每次借款单独记账，不自动扣款；可随时还款。借款没有总额上限。</p>
      </div>`;
    } else if (activeTab === 'repay') {
      body = `<div class="chip-modal-body">
        <div class="chip-bank-rule"><b>当前负债 ${money(debt)}</b><span>用现金筹码还款；还款后负债和净资产立即更新。</span></div>
        <label class="chip-input-label" for="chipRepayAmount">还款金额</label>
        <div class="chip-input-row">
          <input id="chipRepayAmount" type="number" min="1" step="100" value="${Math.min(debt, 10000)}">
          <button class="primary-button" type="button" data-chip-action="repay" ${
            debt <= 0 ? 'disabled' : ''
          }>还款</button>
        </div>
        <p class="chip-modal-note">${debt > 0 ? `最多可还 ${money(debt)}；现金不足时无法还款。` : '当前没有负债。'}</p>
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
      ${tabs}
      ${body}
      <p class="chip-modal-foot">所有筹码、借贷和流水只在本机；不涉及现金、充值、提现或真实债务。</p>
    </section>`;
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

  function betButtons(actionPrefix) {
    return `<div class="bet-options" role="group" aria-label="底注">
      ${[50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]
        .map(
          (value) =>
            `<button class="bet-chip ${
              !allInBet && value === currentBet ? 'is-active' : ''
            }" type="button" data-bet="${value}" ${
              chips() < value ? 'disabled' : ''
            }>${value}</button>`
        )
        .join('')}
      <button class="bet-chip bet-chip-allin ${
        allInBet && chips() > 0 && currentBet === chips() ? 'is-active' : ''
      }" type="button" data-action="bet-allin" ${chips() <= 0 ? 'disabled' : ''}>梭哈</button>
    </div>
    <p class="bet-allin-note">更多注码可选；按「梭哈」会把当前全部筹码作为本局底注。</p>`;
  }

  function startPanel(gameKey, extraNote, extraHtml) {
    const meta = GAME_META[gameKey];
    return `<section class="casino-start">
      <div class="casino-start-icon tone-${meta.tone}">${meta.icon}</div>
      <div class="casino-start-copy">
        <span class="casino-kicker">${meta.kicker}</span>
        <h3>${meta.title}</h3>
        <p>${meta.desc}</p>
        <p class="casino-start-note">${extraNote || meta.note}</p>
        ${extraHtml || ''}
      </div>
      <div class="casino-start-actions">
        <div class="bet-label">本局底注 <b>${currentBet}</b> 筹码 · 余额 <span data-chip-balance>${money(chips())}</span></div>
        ${betButtons(gameKey)}
        <button class="primary-button casino-start-button" type="button" data-action="${gameKey}-start" ${
          chips() < currentBet ? 'disabled' : ''
        }>开始牌局</button>
        <p class="casino-start-hint">${chips() < currentBet ? '筹码不足，先回牌桌领补给。' : '输赢只影响本机筹码，不涉及现金。'}</p>
      </div>
    </section>`;
  }

  function shell(title, kicker, body) {
    return `<div class="casino-game-view">
      <div class="casino-game-bar">
        <button class="casino-back" type="button" data-action="back">← 返回牌桌</button>
        <div class="casino-game-title">
          <span class="casino-kicker">${kicker}</span>
          <h3>${title}</h3>
        </div>
        <div class="casino-mini-wallet">筹码 <b data-chip-balance>${money(chips())}</b></div>
      </div>
      ${body}
    </div>`;
  }

  function renderLobby() {
    if (!root) return;
    const cards = Object.keys(GAME_META)
      .map((key) => {
        const meta = GAME_META[key];
        return `<button class="casino-card tone-${meta.tone}" type="button" data-casino="${key}">
          <span class="casino-card-icon">${meta.icon}</span>
          <span class="casino-card-body">
            <span class="casino-kicker">${meta.kicker}</span>
            <strong>${meta.title}</strong>
            <small>${meta.desc}</small>
          </span>
          <span class="casino-card-arrow">↗</span>
        </button>`;
      })
      .join('');

    root.innerHTML = `<div class="casino-lobby">
      <section class="casino-hero">
        <div class="casino-hero-copy">
          <span class="casino-kicker">THE CARD ROOM</span>
          <h2>牌桌</h2>
          <p>五张桌子，一副骰盅，一点筹码。全部单机，随时开一局。</p>
          <div class="casino-hero-tags"><span>单机 AI</span><span>筹码仅本机</span><span>无需联网</span></div>
        </div>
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
          <div class="chip-wallet-actions">
            <button class="chip-wallet-button" type="button" data-action="loan">借款</button>
            <button class="chip-wallet-button is-ghost" type="button" data-action="repay">还款</button>
            <button class="chip-wallet-button is-ghost" type="button" data-action="ledger">流水</button>
          </div>
          <div class="chip-wallet-actions chip-wallet-daily">
            <button class="chip-wallet-button" type="button" data-action="daily">${
              wallet.dailyAvailable() ? '每日 2,000' : '今日已领'
            }</button>
            <button class="chip-wallet-button is-ghost" type="button" data-action="rescue" ${
              wallet.rescueAvailable() ? '' : 'hidden'
            }>救济 1,000</button>
          </div>
          <small>九出十三归 · 可无限借款 · 纯虚拟筹码。</small>
        </div>
      </section>
      <div class="casino-section-head">
        <div><span class="casino-kicker">CHOOSE A TABLE</span><h3>选一张桌子</h3></div>
        <span class="casino-fair-note">单机 · 不涉及现金</span>
      </div>
      <div class="casino-grid">${cards}</div>
      <p class="casino-footnote">所有筹码、输赢、借贷和流水只保存在本机。没有充值、提现或联网排行；每日可领 2,000，余额低于 500 时还可领 1,000 救济。虚拟借款按「九出十三归」记账，不涉及任何真实借贷。</p>
    </div>`;
    updateChips();
  }

  function renderGame() {
    if (!root) return;
    if (activeGame === 'blackjack') renderBlackjack();
    else if (activeGame === 'threecard') renderThreeCard();
    else if (activeGame === 'sicbo') renderSicBo();
    else if (activeGame === 'doudizhu') renderDdz();
    else if (activeGame === 'mahjong') renderMahjong();
  }

  function openGame(key) {
    if (!GAME_META[key]) return;
    clearTimer();
    activeGame = key;
    lastFocus = document.activeElement;
    currentBet = 500;
    allInBet = false;
    ddzSelected = new Set();
    bj = null;
    tc = null;
    ddz = null;
    mj = null;
    sicbo = null;
    sicboRolling = false;
    renderGame();
    root.querySelector('[data-action="back"]')?.focus({ preventScroll: true });
  }

  function backToLobby() {
    clearTimer();
    activeGame = null;
    bj = null;
    tc = null;
    ddz = null;
    mj = null;
    sicbo = null;
    sicboRolling = false;
    ddzSelected = new Set();
    renderLobby();
    if (lastFocus && typeof lastFocus.focus === 'function') {
      lastFocus.focus({ preventScroll: true });
    }
  }

  function newGame(coreGame) {
    return coreGame;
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
    const dealerCards = state.dealer.map((card) => cardHtml(card, !card));
    const playerCards = state.player.map((card) => cardHtml(card));
    let status = '要牌、停牌，还是加倍？';
    if (state.phase === 'over') status = state.message;
    else if (state.playerTotal > 21) status = '爆牌了';

    root.innerHTML = shell(
      '21 点',
      GAME_META.blackjack.kicker,
      `<section class="blackjack-table">
        <div class="bj-felt">
          <div class="bj-side">
            <span class="bj-side-label">庄家 <b>${state.dealerTotal}</b></span>
            <div class="pcard-row">${dealerCards.join('')}</div>
          </div>
          <div class="bj-vs">♠</div>
          <div class="bj-side is-player">
            <span class="bj-side-label">你 <b>${state.playerTotal}</b></span>
            <div class="pcard-row">${playerCards.join('')}</div>
          </div>
          <div class="bj-message ${state.phase === 'over' ? 'is-result' : ''}">${escapeHtml(status)}</div>
        </div>
        <div class="casino-actionbar">
          ${
            state.phase === 'player'
              ? `<button class="primary-button" type="button" data-action="bj-hit">要牌</button>
                 <button class="secondary-button" type="button" data-action="bj-stand">停牌</button>
                 <button class="secondary-button" type="button" data-action="bj-double" ${
                   state.player.length !== 2 || state.playerTotal < 9 || state.playerTotal > 11 || chips() < state.bet ? 'disabled' : ''
                 }>加倍</button>`
              : `<button class="primary-button" type="button" data-action="bj-again">再来一局</button>
                 <button class="secondary-button" type="button" data-action="back">回牌桌</button>`
          }
          <span class="casino-bet-note">本局底注 ${state.stake} · 余额 <b data-chip-balance>${money(chips())}</b></span>
          <button class="secondary-button casino-loan-button" type="button" data-action="loan">借贷</button>
        </div>
      </section>`
    );
    updateChips();
  }

  function startBlackjack() {
    bj = new Core.BlackjackGame(wallet, { bet: currentBet });
    const result = bj.start();
    if (!result.ok) {
      toast(result.message);
      sound('error');
      return;
    }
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
          <span class="tc-seat-name">${escapeHtml(player.name)}${player.folded ? ' · 已弃牌' : ''}</span>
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
    const target = state.players.findIndex((item, index) => index !== 0 && !item.folded);
    const compareButton =
      isTurn && state.canCompare && target > 0
        ? `<button class="secondary-button" type="button" data-action="tc-compare" ${
            chips() < compareCost ? 'disabled' : ''
          }>比牌 ${compareCost}</button>`
        : '';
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
                   chips() < raiseCost ? 'disabled' : ''
                 }>加倍 ${raiseCost}</button>
                 ${compareButton}
                 <button class="secondary-button" type="button" data-action="tc-fold">弃牌</button>`
              : state.phase === 'over'
              ? `<button class="primary-button" type="button" data-action="tc-again">再来一局</button>
                 <button class="secondary-button" type="button" data-action="back">回牌桌</button>`
              : `<span class="casino-thinking">${escapeHtml(
                  state.players[state.current] ? state.players[state.current].name : '其他玩家'
                )}思考中…</span>`
          }
          <span class="casino-bet-note">已投入 ${state.humanPaid} · 余额 <b data-chip-balance>${money(
            chips()
          )}</b></span>
          <button class="secondary-button casino-loan-button" type="button" data-action="loan">借贷</button>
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
    tc = new Core.ThreeCardGame(wallet, { bet: currentBet });
    const result = tc.start();
    if (!result.ok) {
      toast(result.message);
      sound('error');
      return;
    }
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
    const rolling = sicboRolling;
    const phase = state.phase;
    const canBet = phase === 'betting' && !rolling;
    const dice = phase === 'over' ? state.dice : rolling ? [6, 3, 5] : [0, 0, 0];
    const dieClass = rolling ? 'is-rolling' : '';
    const area = (type, title, sub, odds, cls) => {
      const amount = state.bets[type] || 0;
      return `<button class="sb-area ${cls}" type="button" data-action="sicbo-place" data-bet="${type}" ${
        canBet ? '' : 'disabled'
      }>
        <span class="sb-area-title">${title}</span>
        <small>${sub}</small>
        <em>${amount ? '已押 ' + money(amount) : odds}</em>
      </button>`;
    };
    const triples = [1, 2, 3, 4, 5, 6]
      .map((n) => {
        const type = `triple${n}`;
        const amount = state.bets[type] || 0;
        return `<button class="sb-triple-cell ${amount ? 'is-bet' : ''}" type="button" data-action="sicbo-place" data-bet="${type}" ${
          canBet ? '' : 'disabled'
        }>
          <b>${n}豹</b>
          <small>${amount ? '已押 ' + money(amount) : '1赔100'}</small>
        </button>`;
      })
      .join('');
    const result = phase === 'over'
      ? `<div class="sb-result ${state.result}">
          <span>${state.triple ? '豹子通吃' : state.total >= 11 ? '大' : '小'} · 总点数 <b>${state.total}</b></span>
          <strong>${state.net >= 0 ? '+' : '-'}${money(Math.abs(state.net))} 筹码</strong>
        </div>`
      : `<div class="sb-result is-waiting">
          <span>${rolling ? '骰盅摇晃中…' : '选好下注区域，再摇骰子'}</span>
          <strong>${state.stake ? '本局已下注 ' + money(state.stake) : '大小 1 赔 1 · 豹子 1 赔 18'}</strong>
        </div>`;
    const actions = phase === 'over'
      ? `<button class="primary-button" type="button" data-action="sicbo-again">再来一局</button>
         <button class="secondary-button" type="button" data-action="back">回牌桌</button>`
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
              <small>${phase === 'over' ? state.triple ? '豹子 · 大小通吃' : state.total >= 11 ? '大 · 11–17' : '小 · 4–10' : '大 11–17 · 小 4–10'}</small>
            </div>
          </div>
          <div class="sb-areas">
            ${area('small', '小', '4–10 点 · 1赔1', '1赔1', 'is-small')}
            ${area('big', '大', '11–17 点 · 1赔1', '1赔1', 'is-big')}
            ${area('triple', '任意豹子', '三颗点数相同 · 1赔18', '1赔18', 'is-triple')}
          </div>
          <div class="sb-triples-head"><span>指定豹子</span><small>三颗都是指定点数 · 1赔100</small></div>
          <div class="sb-triples">${triples}</div>
          ${result}
          <div class="sb-message">${escapeHtml(state.message)}</div>
        </div>
        <div class="casino-actionbar">
          ${actions}
          <button class="secondary-button casino-loan-button" type="button" data-action="loan">借贷</button>
          <span class="casino-bet-note">本局下注 ${money(state.stake)} · 每注 ${money(state.bet)} · 余额 <b data-chip-balance>${money(
            chips()
          )}</b></span>
        </div>
        <p class="sb-note">骰宝规则：小 4–10，大 11–17，大小均 1 赔 1；开豹子时大小通吃；任意豹子 1 赔 18，指定豹子 1 赔 100。每点一次下注区域押 1 份当前注码，可同时押多个区域。</p>
      </section>`
    );
    updateChips();
  }

  function startSicBo() {
    sicbo = new Core.SicBoGame(wallet, { bet: currentBet });
    sicbo.start();
    sicboRolling = false;
    sound('click');
    renderSicBo();
  }

  function rollSicBo() {
    if (!sicbo || sicboRolling) return;
    if (sicbo.state().phase !== 'betting') return;
    if (sicbo.state().stake <= 0) {
      toast('先选大小或豹子下注');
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
    ddz = new Core.DouDizhuGame(wallet, { bet: currentBet });
    const result = ddz.start();
    if (!result.ok) {
      toast(result.message);
      sound('error');
      return;
    }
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
        <p class="mj-note">休闲推倒胡：可吃、碰、杠、胡；带基础番型，不计完整番表。</p>
      </section>`
    );
    updateChips();
  }

  function startMahjong() {
    mj = new Core.MahjongGame(wallet, { bet: currentBet });
    const result = mj.start();
    if (!result.ok) {
      toast(result.message);
      sound('error');
      return;
    }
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
    const actionElement = event.target.closest('[data-action]');
    if (actionElement && root.contains(actionElement)) {
      const action = actionElement.getAttribute('data-action');
      if (action === 'bet-allin') {
        if (chips() <= 0) {
          toast('没有可用筹码，无法梭哈');
          return sound('error');
        }
        currentBet = chips();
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
          if (sicbo.state().phase === 'betting' && sicbo.state().stake > 0) {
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
        const target = tc.state().players.findIndex((player, index) => index !== 0 && !player.folded);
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
    root = document.getElementById('casinoRoot');
    if (!root) return;
    root.addEventListener('click', handleClick);
    wallet.onChange(updateChips);
    renderLobby();
  }

  global.LeisureCasino = {
    init,
    enter() {
      if (!root) return;
      if (activeGame) renderGame();
      else renderLobby();
      updateChips();
      if (activeGame === 'threecard') scheduleTcAi();
      if (activeGame === 'doudizhu') scheduleDdzAi();
      if (activeGame === 'mahjong') scheduleMjAi();
    },
    leave() {
      clearTimer();
    },
    getBalance() {
      return chips();
    },
    reset() {
      backToLobby();
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
