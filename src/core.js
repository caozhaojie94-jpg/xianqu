/*
 * 闲趣 · 游戏核心
 * 纯逻辑，不依赖 DOM；浏览器中挂在 window.LeisureCore，Node 中可 require。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LeisureCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createLeisureCore() {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* 猜数字                                                              */
  /* ------------------------------------------------------------------ */

  class GuessGame {
    constructor(options) {
      const opts = options || {};
      this.min = Number.isInteger(opts.min) ? opts.min : 1;
      this.max = Number.isInteger(opts.max) ? opts.max : 300;
      this.limit = opts.limit || Infinity;
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.reset();
    }

    reset() {
      const span = this.max - this.min + 1;
      const value = Math.floor(Math.max(0, Math.min(0.999999999, this.random())) * span);
      this.secret = this.min + value;
      this.low = this.min;
      this.high = this.max;
      this.attempts = [];
      this.finished = false;
      return this;
    }

    guess(rawValue) {
      if (this.finished) {
        return { ok: false, error: '本局已经结束，再来一局吧。' };
      }

      const value = typeof rawValue === 'number' ? rawValue : Number(rawValue);
      if (!Number.isFinite(value) || !Number.isInteger(value)) {
        return { ok: false, error: '请输入一个整数。' };
      }
      if (value < this.min || value > this.max) {
        return { ok: false, error: `请输入 ${this.min} 到 ${this.max} 之间的整数。` };
      }
      if (this.attempts.some((item) => item.value === value)) {
        return { ok: false, error: '这个数字已经猜过了，换一个试试。' };
      }

      let status;
      if (value === this.secret) {
        status = 'correct';
      } else if (value > this.secret) {
        status = 'high';
        this.high = Math.min(this.high, value - 1);
      } else {
        status = 'low';
        this.low = Math.max(this.low, value + 1);
      }

      const attempt = {
        value,
        status,
        number: this.attempts.length + 1
      };
      this.attempts.push(attempt);

      if (status === 'correct' || this.attempts.length >= this.limit) this.finished = true;

      return {
        ok: true,
        status,
        value,
        attempt,
        attempts: this.attempts.length,
        low: this.low,
        high: this.high,
        finished: this.finished
      };
    }
  }

  /* ------------------------------------------------------------------ */
  /* 五子棋                                                              */
  /* ------------------------------------------------------------------ */

  const SIZE = 15;
  const EMPTY = 0;
  const BLACK = 1;
  const WHITE = 2;
  const DIRECTIONS = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1]
  ];

  const TYPE = {
    none: 0,
    one: 1,
    two: 2,
    openTwo: 3,
    three: 4,
    openThree: 5,
    four: 6,
    openFour: 7,
    five: 8
  };

  const PATTERNS = [
    { type: TYPE.five, score: 10000000, re: /11111/ },
    { type: TYPE.openFour, score: 1000000, re: /011110/ },
    { type: TYPE.four, score: 100000, re: /11110|01111|11011|10111|11101/ },
    { type: TYPE.openThree, score: 12000, re: /011100|001110|010110|011010/ },
    { type: TYPE.three, score: 900, re: /11100|00111|11010|01011|10110|01101|11001|10011/ },
    { type: TYPE.openTwo, score: 340, re: /001100|010100|001010|010010/ },
    { type: TYPE.two, score: 75, re: /11000|00011|10100|00101|10010|01001/ },
    { type: TYPE.one, score: 8, re: /10000|00001|01000|00010/ }
  ];

  function createBoard() {
    return Array.from({ length: SIZE }, function () {
      return new Array(SIZE).fill(EMPTY);
    });
  }

  function inBounds(row, col) {
    return row >= 0 && row < SIZE && col >= 0 && col < SIZE;
  }

  function cloneBoard(board) {
    return board.map(function (row) {
      return row.slice();
    });
  }

  /**
   * 检查落子后是否形成五连。
   * 返回 { winner, line: [[r,c], ...] } 或 null。
   */
  function checkWin(board, row, col, player) {
    if (!inBounds(row, col) || board[row][col] !== player) return null;

    for (let d = 0; d < DIRECTIONS.length; d += 1) {
      const dr = DIRECTIONS[d][0];
      const dc = DIRECTIONS[d][1];
      const line = [[row, col]];

      for (let step = 1; step < SIZE; step += 1) {
        const r = row + dr * step;
        const c = col + dc * step;
        if (!inBounds(r, c) || board[r][c] !== player) break;
        line.push([r, c]);
      }

      for (let step = 1; step < SIZE; step += 1) {
        const r = row - dr * step;
        const c = col - dc * step;
        if (!inBounds(r, c) || board[r][c] !== player) break;
        line.unshift([r, c]);
      }

      if (line.length >= 5) {
        return { winner: player, line };
      }
    }

    return null;
  }

  function isBoardFull(board) {
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        if (board[r][c] === EMPTY) return false;
      }
    }
    return true;
  }

  function lineString(board, row, col, dr, dc, player) {
    let result = '';
    for (let offset = -4; offset <= 4; offset += 1) {
      if (offset === 0) {
        result += '1';
        continue;
      }
      const r = row + dr * offset;
      const c = col + dc * offset;
      if (!inBounds(r, c)) {
        result += '2';
      } else if (board[r][c] === player) {
        result += '1';
      } else if (board[r][c] === EMPTY) {
        result += '0';
      } else {
        result += '2';
      }
    }
    return result;
  }

  function scoreLine(text) {
    for (let i = 0; i < PATTERNS.length; i += 1) {
      const pattern = PATTERNS[i];
      if (pattern.re.test(text)) {
        return { type: pattern.type, score: pattern.score };
      }
    }
    return { type: TYPE.none, score: 0 };
  }

  /**
   * 评估在空位 (row, col) 落子的棋形强度。
   * 假设该点已经放下 player 的棋子。
   */
  function analyzePoint(board, row, col, player) {
    let total = 0;
    let maxType = TYPE.none;
    let threats = 0;
    const lines = [];

    for (let d = 0; d < DIRECTIONS.length; d += 1) {
      const text = lineString(board, row, col, DIRECTIONS[d][0], DIRECTIONS[d][1], player);
      const info = scoreLine(text);
      total += info.score;
      if (info.type > maxType) maxType = info.type;
      if (info.type >= TYPE.openThree) threats += 1;
      lines.push({ text: text, type: info.type, score: info.score });
    }

    return {
      score: total,
      maxType: maxType,
      threats: threats,
      five: maxType === TYPE.five,
      openFour: maxType === TYPE.openFour,
      lines: lines
    };
  }

  function getCandidates(board) {
    const stones = [];
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        if (board[r][c] !== EMPTY) stones.push([r, c]);
      }
    }

    if (stones.length === 0) return [[7, 7]];

    const marked = new Set();
    const candidates = [];
    for (let s = 0; s < stones.length; s += 1) {
      const sr = stones[s][0];
      const sc = stones[s][1];
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const r = sr + dr;
          const c = sc + dc;
          if (!inBounds(r, c) || board[r][c] !== EMPTY) continue;
          const key = r * SIZE + c;
          if (marked.has(key)) continue;
          marked.add(key);
          candidates.push([r, c]);
        }
      }
    }
    return candidates;
  }

  function rankMoves(board, player, randomFn) {
    const opponent = player === BLACK ? WHITE : BLACK;
    const rng = randomFn || Math.random;
    const candidates = getCandidates(board);

    return candidates
      .map(function (cell) {
        const attack = analyzePoint(board, cell[0], cell[1], player);
        const defense = analyzePoint(board, cell[0], cell[1], opponent);
        let score = attack.score * 1.08 + defense.score * 0.92;

        if (attack.five) score += 1e12;
        else if (defense.five) score += 5e11;

        if (attack.openFour) score += 5e9;
        if (defense.openFour) score += 2e9;
        if (attack.threats >= 2) score += 5e7;
        if (defense.threats >= 2) score += 3e7;

        // 轻微偏好中央，让开局更自然。
        score += (14 - Math.abs(cell[0] - 7) - Math.abs(cell[1] - 7)) * 0.35;
        score += rng() * 4;

        return {
          row: cell[0],
          col: cell[1],
          score: score,
          attack: attack,
          defense: defense
        };
      })
      .sort(function (a, b) {
        return b.score - a.score;
      });
  }

  function immediateWinningCells(board, player) {
    const result = [];
    const candidates = getCandidates(board);
    for (let i = 0; i < candidates.length; i += 1) {
      const cell = candidates[i];
      if (hasFiveAt(board, cell[0], cell[1], player)) {
        result.push(cell);
      }
    }
    return result;
  }

  /**
   * 快速扫描某个玩家在当前棋盘上的最大威胁。
   * 返回成五点、最高威胁及双威胁数量。
   */
  function scanThreats(board, player) {
    const candidates = getCandidates(board);
    const wins = [];
    let bestType = TYPE.none;
    let bestScore = 0;
    let doubleThreats = 0;

    for (let i = 0; i < candidates.length; i += 1) {
      const cell = candidates[i];
      const info = analyzePoint(board, cell[0], cell[1], player);
      if (info.five) wins.push(cell);
      if (info.maxType > bestType || (info.maxType === bestType && info.score > bestScore)) {
        bestType = info.maxType;
        bestScore = info.score;
      }
      if (info.threats >= 2) doubleThreats += 1;
    }

    return {
      wins: wins,
      bestType: bestType,
      bestScore: bestScore,
      doubleThreats: doubleThreats
    };
  }

  const GOMOKU_SEARCH_WIN = 1e14;
  const GOMOKU_SEARCH_TIMEOUT = {};

  // 两套 32 位 Zobrist 键，用于置换表，避免单哈希碰撞。
  const ZOBRIST = (function () {
    let seed = 0x9e3779b9;
    const next = function () {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return seed >>> 0;
    };
    const z1 = [];
    const z2 = [];
    for (let r = 0; r < SIZE; r += 1) {
      z1.push([]);
      z2.push([]);
      for (let c = 0; c < SIZE; c += 1) {
        z1[r].push([next(), next()]);
        z2[r].push([next(), next()]);
      }
    }
    return { z1, z2 };
  })();

  function zobristHash(board) {
    let h1 = 0;
    let h2 = 0;
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        const player = board[r][c];
        if (player === EMPTY) continue;
        h1 ^= ZOBRIST.z1[r][c][player - 1];
        h2 ^= ZOBRIST.z2[r][c][player - 1];
      }
    }
    return { h1: h1 >>> 0, h2: h2 >>> 0 };
  }

  function hasFiveAt(board, row, col, player) {
    for (let d = 0; d < DIRECTIONS.length; d += 1) {
      const dr = DIRECTIONS[d][0];
      const dc = DIRECTIONS[d][1];
      let count = 1;
      for (let step = 1; step < 5; step += 1) {
        const r = row + dr * step;
        const c = col + dc * step;
        if (!inBounds(r, c) || board[r][c] !== player) break;
        count += 1;
      }
      for (let step = 1; step < 5; step += 1) {
        const r = row - dr * step;
        const c = col - dc * step;
        if (!inBounds(r, c) || board[r][c] !== player) break;
        count += 1;
      }
      if (count >= 5) return true;
    }
    return false;
  }

  // 一个空点每个方向只需要看两边各四格。两位表示一格，3 表示边界。
  // 查表仍使用 PATTERNS 的原始棋形定义，黑白两种结果分开存放。
  function createGomokuSearch(board, aiPlayer, deadline, unsafe, master) {
    const count = SIZE * SIZE;
    const lines = new Uint16Array(count * 4);
    const near = new Uint8Array(count);
    const changes = [];
    const neighbors = [];
    const typeCache = new Int32Array(65536).fill(-1);
    const scoreByType = new Float64Array(TYPE.five + 1);
    for (const pattern of PATTERNS) scoreByType[pattern.type] = pattern.score;
    const attack = new Float64Array(65536);
    const defense = new Float64Array(65536);
    // 在候选点已经算好的棋形上评估先手、次强威胁与全局厚度。
    // 避免到达每个叶节点时再遍历四个方向的整张棋盘。
    const potential = new Float64Array(65536);
    let leafScore = 0;
    const occupied = new Uint8Array(count);
    const center = new Float64Array(count);
    const table = new Map();
    const root = zobristHash(board);
    const moves = [];
    const scores = [];
    let nodes = 0;

    for (let pos = 0; pos < count; pos++) {
      changes.push([]);
      neighbors.push([]);
    }
    for (let pos = 0; pos < count; pos++) {
      const r = Math.floor(pos / SIZE);
      const c = pos % SIZE;
      center[pos] = (14 - Math.abs(r - 7) - Math.abs(c - 7)) * 0.35;
      for (let i = -2; i <= 2; i++) {
        for (let j = -2; j <= 2; j++) {
          if (inBounds(r + i, c + j)) neighbors[pos].push((r + i) * SIZE + c + j);
        }
      }
      DIRECTIONS.forEach(([dr, dc], d) => {
        const index = pos * 4 + d;
        for (let step = -4; step <= 4; step++) {
          if (!step) continue;
          const rr = r + step * dr;
          const cc = c + step * dc;
          const shift = 2 * (step < 0 ? step + 4 : step + 3);
          if (!inBounds(rr, cc)) lines[index] |= 3 << shift;
          else changes[rr * SIZE + cc].push(index, shift);
        }
      });
    }

    // 一次试走只更新该棋子经过的四条线以及邻域。撤销时复原同一组位。
    function toggle(pos, player) {
      occupied[pos] ^= player;
      const delta = occupied[pos] ? 1 : -1;
      const affected = changes[pos];
      for (let i = 0; i < affected.length; i += 2) {
        lines[affected[i]] ^= player << affected[i + 1];
      }
      const cells = neighbors[pos];
      for (let i = 0; i < cells.length; i++) near[cells[i]] += delta;
    }
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (board[r][c]) toggle(r * SIZE + c, board[r][c]);
      }
    }

    function types(bits) {
      if (typeCache[bits] !== -1) return typeCache[bits];
      let black = '', white = '';
      for (let k = 0; k < 8; k++) {
        if (k === 4) { black += '1'; white += '1'; }
        const v = (bits >> (k * 2)) & 3;
        black += '0122'[v];
        white += '0212'[v];
      }
      const result = scoreLine(black).type | (scoreLine(white).type << 16);
      typeCache[bits] = result;
      return result;
    }

    // 四个方向各占四位。与 rankMoves 使用相同的进攻、防守及双威胁权重。
    function cacheScore(shape) {
      let sum = 0, strongest = 0, threats = 0;
      for (let i = 0; i < 16; i += 4) {
        const type = (shape >> i) & 15;
        sum += scoreByType[type];
        if (type > strongest) strongest = type;
        if (type >= TYPE.openThree) threats++;
      }
      potential[shape] = sum + (threats < 2 ? 0 : strongest >= TYPE.four ? 860000 : 190000);
      attack[shape] = 1 + sum * 1.08 + (strongest === TYPE.five ? 1e12 :
        strongest === TYPE.openFour ? 5e9 : 0) + (threats >= 2 ? 5e7 : 0);
      defense[shape] = 1 + sum * 0.92 + (strongest === TYPE.five ? 5e11 :
        strongest === TYPE.openFour ? 2e9 : 0) + (threats >= 2 ? 3e7 : 0);
    }

    // 只维护当前层原有数量的最佳候选，不再给全部空点分配对象并排序。
    function order(turn, ply, limit, preferred) {
      const list = moves[ply] || (moves[ply] = new Int16Array(16));
      const values = scores[ply] || (scores[ply] = new Float64Array(16));
      let length = 0;
      let first = 0, second = 0, rival = 0, backup = 0, balance = 0;
      for (let p = 0; p < count; p++) {
        if (!near[p] || occupied[p]) continue;
        if (!ply && unsafe.has(p)) continue;
        const i = p * 4;
        const pair = types(lines[i]) | (types(lines[i+1]) << 4) |
          (types(lines[i+2]) << 8) | (types(lines[i+3]) << 12);
        const a = turn === BLACK ? pair & 65535 : pair >>> 16;
        const b = turn === BLACK ? pair >>> 16 : pair & 65535;
        if (!attack[a]) cacheScore(a);
        if (!defense[b]) cacheScore(b);
        if (limit === 1) {
          const own = potential[a], other = potential[b];
          balance += own-other;
          if (own > first) { second = first; first = own; }
          else if (own > second) second = own;
          if (other > rival) { backup = rival; rival = other; }
          else if (other > backup) backup = other;
        }
        const value = attack[a] + defense[b] + center[p];
        if (length === limit && values[limit - 1] >= value) continue;
        let j = Math.min(length, limit - 1);
        while (j && values[j - 1] < value) {
          values[j] = values[j - 1];
          list[j] = list[j - 1];
          j--;
        }
        list[j] = p;
        values[j] = value;
        if (length < limit) length++;
      }
      if (limit === 1) {
        const pressure = first * 1.3 + second * .6 - rival - backup * .55 + balance * .16;
        leafScore = turn === aiPlayer ? pressure : -pressure;
      }
      // 已有一步胜，或对手有唯一成五点时，别的分支都无需再走。
      if (length && values[0] >= 5e11) return 1;
      if (preferred >= 0) {
        const i = list.indexOf(preferred);
        if (i > 0 && i < length) {
          list.copyWithin(1, 0, i);
          list[0] = preferred;
        }
      }
      return length;
    }

    function search(turn, ply, depth, alpha, beta, h1, h2) {
      if ((nodes++ & 127) === 0 && performance.now() >= deadline) throw GOMOKU_SEARCH_TIMEOUT;
      const entry = table.get(h1);
      const hit = entry && entry.h2 === h2 && entry.turn === turn;
      if (hit && entry.depth === depth) {
        if (entry.flag === 'exact') return entry.value;
        if (entry.flag === 'lower') alpha = Math.max(alpha, entry.value);
        if (entry.flag === 'upper') beta = Math.min(beta, entry.value);
        if (alpha >= beta) return entry.value;
      }
      const low = alpha, high = beta;
      const limit = ply === 0 ? (master ? 16 : 12) : depth >= 5 ? 7 : depth >= 3 ? 9 : 7;
      const length = order(turn, ply, limit, hit ? entry.move : -1);
      if (!length) return 0;
      const maximizing = turn === aiPlayer;
      let best = maximizing ? -Infinity : Infinity;
      let bestMove = -1;
      for (let i = 0; i < length; i++) {
        const pos = moves[ply][i];
        const row = Math.floor(pos / SIZE);
        const col = pos % SIZE;
        board[row][col] = turn;
        let value;
        if (hasFiveAt(board, row, col, turn)) {
          value = maximizing ? GOMOKU_SEARCH_WIN - ply : -GOMOKU_SEARCH_WIN + ply;
        } else if (depth === 1) {
          toggle(pos, turn);
          const replies = order(3-turn, ply+1, 1, -1);
          const danger = replies ? scores[ply+1][0] : 0;
          if (danger >= 1e12) {
            value = maximizing ? -GOMOKU_SEARCH_WIN + ply+1 : GOMOKU_SEARCH_WIN - ply-1;
          } else if (danger >= 5e11 && ply < (master ? 16 : 10)) {
            value = search(3-turn, ply+1, 1, alpha, beta,
              h1 ^ ZOBRIST.z1[row][col][turn-1], h2 ^ ZOBRIST.z2[row][col][turn-1]);
          } else if (danger >= 5e9) {
            value = maximizing ? -GOMOKU_SEARCH_WIN + ply+3 : GOMOKU_SEARCH_WIN - ply-3;
          } else value = leafScore;
          toggle(pos, turn);
        } else {
          toggle(pos, turn);
          value = search(3 - turn, ply + 1, depth - 1, alpha, beta,
            h1 ^ ZOBRIST.z1[row][col][turn - 1], h2 ^ ZOBRIST.z2[row][col][turn - 1]);
          toggle(pos, turn);
        }
        board[row][col] = EMPTY;
        if (maximizing ? value > best : value < best) {
          best = value;
          bestMove = pos;
        }
        if (maximizing) alpha = Math.max(alpha, best);
        else beta = Math.min(beta, best);
        if (beta <= alpha) break;
      }
      const flag = best <= low ? 'upper' : best >= high ? 'lower' : 'exact';
      if (table.size >= 180000) table.clear();
      table.set(h1, { h2, turn, depth, value: best, flag, move: bestMove });
      return best;
    }

    return depth => {
      const value = search(aiPlayer, 0, depth, -Infinity, Infinity, root.h1, root.h2);
      const result = table.get(root.h1);
      if (!result) return null;
      return { row: Math.floor(result.move / SIZE), col: result.move % SIZE, value };
    };
  }

  /**
   * VCF（连续冲四）搜索。
   * 只走「冲四 / 活四」这类对手必须应答的棋，能在普通搜索深度之外
   * 找到很长的连续强制胜。返回第一步，找不到则返回 null。
   */
  function vcfSearch(board, player, depth, deadline, rootMoves) {
    if (Date.now() > deadline || depth <= 0) return null;

    const opponent = player === BLACK ? WHITE : BLACK;
    const myWins = immediateWinningCells(board, player);
    if (myWins.length > 0) {
      return { row: myWins[0][0], col: myWins[0][1] };
    }

    // 若对手只有一处成五点，封堵本身也可能形成下一手冲四。
    const must = immediateWinningCells(board, opponent);
    if (must.length > 1) return null;

    const ranked = rootMoves || rankMoves(board, player, () => 0.5);
    const forcing = ranked
      .filter(function (move) {
        return move.attack.maxType >= TYPE.four && (!must.length || move.defense.five);
      })
      .slice(0, 12);

    for (let i = 0; i < forcing.length; i += 1) {
      const move = forcing[i];
      board[move.row][move.col] = player;
      if (hasFiveAt(board, move.row, move.col, player)) {
        board[move.row][move.col] = EMPTY;
        return { row: move.row, col: move.col };
      }

      const winsAfter = immediateWinningCells(board, player);
      if (winsAfter.length >= 2) {
        // 活四：两个成五点，对手无法同时封住。
        board[move.row][move.col] = EMPTY;
        return { row: move.row, col: move.col };
      }

      const opponentWins = immediateWinningCells(board, opponent);
      if (opponentWins.length === 0 && winsAfter.length === 1) {
        const block = winsAfter[0];
        board[block[0]][block[1]] = opponent;
        if (!hasFiveAt(board, block[0], block[1], opponent)) {
          const deeper = vcfSearch(board, player, depth - 1, deadline);
          board[block[0]][block[1]] = EMPTY;
          if (deeper) {
            board[move.row][move.col] = EMPTY;
            return { row: move.row, col: move.col };
          }
        } else {
          board[block[0]][block[1]] = EMPTY;
        }
      }

      board[move.row][move.col] = EMPTY;
    }
    return null;
  }

  /**
   * 双威胁 / 活三延伸搜索（VCT 的保守版）。
   * 只扩展活四、双活三、四三这类对手必须认真处理的棋，
   * 对手应手取防守评分最高的一小组，避免把普通搜索拖成全盘枚举。
   */
  function vctSearch(board, player, depth, deadline, rootMoves) {
    if (Date.now() > deadline || depth <= 0) return null;
    const opponent = player === BLACK ? WHITE : BLACK;
    const wins = immediateWinningCells(board, player);
    if (wins.length > 0) return { row: wins[0][0], col: wins[0][1] };
    const must = immediateWinningCells(board, opponent);
    if (must.length > 1) return null;

    const ranked = rootMoves || rankMoves(board, player, () => 0.5);
    const threats = ranked
      .filter(function (move) {
        return (!must.length || move.defense.five) &&
          (move.attack.maxType >= TYPE.four || move.attack.threats >= 2);
      })
      .slice(0, 10);

    for (let i = 0; i < threats.length; i += 1) {
      const move = threats[i];
      board[move.row][move.col] = player;
      if (hasFiveAt(board, move.row, move.col, player)) {
        board[move.row][move.col] = EMPTY;
        return { row: move.row, col: move.col };
      }

      const myWins = immediateWinningCells(board, player);
      if (myWins.length >= 2) {
        board[move.row][move.col] = EMPTY;
        return { row: move.row, col: move.col };
      }

      let replies = [];
      if (myWins.length === 1) {
        replies = [myWins[0]];
      } else if (move.attack.threats >= 2) {
        replies = rankMoves(board, opponent, function () {
          return 0.5;
        })
          // 高分防点以外，漏算反冲四会把假先手认成必胜。
          .filter((reply,i) => i < 8 || reply.attack.maxType >= TYPE.four || reply.defense.openFour)
          .map(function (reply) {
            return [reply.row, reply.col];
          });
      }

      let allDefensesLose = replies.length > 0;
      for (let r = 0; r < replies.length; r += 1) {
        const reply = replies[r];
        if (board[reply[0]][reply[1]] !== EMPTY) continue;
        board[reply[0]][reply[1]] = opponent;
        let refuted = false;
        if (hasFiveAt(board, reply[0], reply[1], opponent)) {
          refuted = true;
        } else {
          const deeper = vctSearch(board, player, depth - 1, deadline);
          refuted = !deeper;
        }
        board[reply[0]][reply[1]] = EMPTY;
        if (refuted) {
          allDefensesLose = false;
          break;
        }
      }

      board[move.row][move.col] = EMPTY;
      if (allDefensesLose) return { row: move.row, col: move.col };
    }
    return null;
  }

  function chooseHardMove(board, player, master, ranked) {
    const deadline = performance.now() + (master ? 1500 : 650);
    const openFour = ranked.find(function (move) {
      return move.attack.openFour;
    });
    if (openFour) return { row: openFour.row, col: openFour.col };
    // 先查己方的强制胜，再防对手的活四，避免漏掉一步双冲四。
    const vcf = vcfSearch(board, player, master ? 16 : 12, Date.now() + (master ? 320 : 170), ranked);
    if (vcf) return vcf;
    const vct = vctSearch(board, player, master ? 9 : 6, Date.now() + (master ? 280 : 140), ranked);
    if (vct) return vct;

    // 没有强制先手时不能把双活三的交点让给对方。
    const fork = ranked.find(m => m.defense.threats >= 2);
    if (fork && !ranked.some(m => m.attack.maxType >= TYPE.four || m.defense.openFour)) {
      return { row: fork.row, col: fork.col };
    }

    // 双方都可能有连续冲四。对每个候选实际落子，排除已证实会输的应手。
    // 不把“看上去能冲四”当成必走点，同一条线的两端也要分别验证。
    const unsafe = new Set();
    let best = ranked[0];
    if (master) {
      const opponent = 3 - player;
      const until = Date.now() + 210;
      const threat = vcfSearch(board, opponent, 12, Math.min(until, Date.now()+60)) ||
        (fork && vctSearch(board,opponent,6,Math.min(until,Date.now()+45)));
      if (threat) {
        const candidates = ranked.slice(0,16);
        const direct = ranked.find(m => m.row === threat.row && m.col === threat.col);
        if (direct && !candidates.includes(direct)) candidates.push(direct);
        let safe;
        for (const m of candidates) {
          if (Date.now() >= until) break;
          board[m.row][m.col] = player;
          const loses = vcfSearch(board,opponent,12,until) ||
            (fork && vctSearch(board,opponent,6,until));
          board[m.row][m.col] = EMPTY;
          if (loses) unsafe.add(m.row*SIZE+m.col);
          else if (Date.now() < until && !safe) safe = m;
        }
        if (safe) best = safe;
        else if (direct) {
          best = direct;
          unsafe.delete(direct.row*SIZE+direct.col);
        }
      }
    }
    // 从浅到深迭代。跳四和活四强制应答会在叶子继续搜索。
    // 超时会中断递归，搜索副本随之丢弃，永不污染玩家棋盘。
    const search = createGomokuSearch(cloneBoard(board), player, deadline, unsafe, master);
    const maxDepth = master ? 12 : 8;
    for (let depth = 2; depth <= maxDepth; depth += 1) {
      try {
        const result = search(depth);
        if (result) best = result;
        if (result && result.value >= GOMOKU_SEARCH_WIN - depth) break;
      } catch (error) {
        if (error !== GOMOKU_SEARCH_TIMEOUT) throw error;
        break;
      }
      if (performance.now() >= deadline) break;
    }
    return { row: best.row, col: best.col };
  }

  function chooseMove(board, player, difficulty, randomFn) {
    const level = difficulty || 'normal';
    const rng = randomFn || Math.random;
    const ranked = rankMoves(board, player, level === 'easy' || level === 'normal' ? rng : () => 0.5);
    if (ranked.length === 0) return null;

    const winningMove = ranked.find(function (move) {
      return move.attack.five;
    });
    if (winningMove) return { row: winningMove.row, col: winningMove.col };

    // 对方下一手就能成五，必须堵。除非自己能赢（上面已处理）。
    const blocks = ranked.filter(function (move) {
      return move.defense.five;
    });
    if (blocks.length > 0) {
      return { row: blocks[0].row, col: blocks[0].col };
    }

    if (level === 'easy') {
      const poolSize = Math.min(3, ranked.length);
      const pool = ranked.slice(0, poolSize);
      // 偏向排名靠前的选择，但保留变化。
      const index = Math.min(pool.length - 1, Math.floor(Math.pow(rng(), 1.8) * pool.length));
      return { row: pool[index].row, col: pool[index].col };
    }

    if (level === 'normal') {
      const forced = vcfSearch(board,player,4,Date.now()+35,ranked);
      if (forced) return forced;
      const block = ranked.find(move => move.defense.openFour || move.defense.threats >= 2);
      const choice = block || ranked[0];
      return { row: choice.row, col: choice.col };
    }

    return chooseHardMove(board, player, level === 'master', ranked);
  }

  /* ------------------------------------------------------------------ */
  /* 2048                                                                */
  /* ------------------------------------------------------------------ */

  class Game2048 {
    constructor(options) {
      const opts = options || {};
      this.size = opts.size || 4;
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.reset();
    }

    reset() {
      this.board = [];
      for (let row = 0; row < this.size; row += 1) {
        this.board.push(new Array(this.size).fill(0));
      }
      this.score = 0;
      this.moves = 0;
      this.won = false;
      this.over = false;
      this.spawn();
      this.spawn();
      return this;
    }

    emptyCells() {
      const cells = [];
      for (let row = 0; row < this.size; row += 1) {
        for (let col = 0; col < this.size; col += 1) {
          if (this.board[row][col] === 0) cells.push([row, col]);
        }
      }
      return cells;
    }

    spawn() {
      const empty = this.emptyCells();
      if (empty.length === 0) return null;
      const cell = empty[Math.floor(this.random() * empty.length)];
      const value = this.random() < 0.75 ? 2 : 4;
      this.board[cell[0]][cell[1]] = value;
      return { row: cell[0], col: cell[1], value: value };
    }

    canMove() {
      for (let row = 0; row < this.size; row += 1) {
        for (let col = 0; col < this.size; col += 1) {
          if (this.board[row][col] === 0) return true;
          if (col + 1 < this.size && this.board[row][col] === this.board[row][col + 1]) return true;
          if (row + 1 < this.size && this.board[row][col] === this.board[row + 1][col]) return true;
        }
      }
      return false;
    }

    move(direction) {
      const dir = direction;
      if (!['left', 'right', 'up', 'down'].includes(dir) || this.over) {
        return { moved: false, gained: 0, score: this.score, over: this.over, won: this.won };
      }

      const before = this.board.map(function (row) {
        return row.slice();
      });
      const next = [];
      for (let row = 0; row < this.size; row += 1) {
        next.push(new Array(this.size).fill(0));
      }

      let gained = 0;
      for (let line = 0; line < this.size; line += 1) {
        const values = [];
        for (let step = 0; step < this.size; step += 1) {
          let row;
          let col;
          if (dir === 'left') {
            row = line;
            col = step;
          } else if (dir === 'right') {
            row = line;
            col = this.size - 1 - step;
          } else if (dir === 'up') {
            row = step;
            col = line;
          } else {
            row = this.size - 1 - step;
            col = line;
          }
          values.push(this.board[row][col]);
        }

        const compact = values.filter(function (value) {
          return value !== 0;
        });
        const merged = [];
        for (let index = 0; index < compact.length; index += 1) {
          if (index + 1 < compact.length && compact[index] === compact[index + 1]) {
            const value = compact[index] * 2;
            merged.push(value);
            gained += value;
            index += 1;
          } else {
            merged.push(compact[index]);
          }
        }
        while (merged.length < this.size) merged.push(0);

        for (let step = 0; step < this.size; step += 1) {
          let row;
          let col;
          if (dir === 'left') {
            row = line;
            col = step;
          } else if (dir === 'right') {
            row = line;
            col = this.size - 1 - step;
          } else if (dir === 'up') {
            row = step;
            col = line;
          } else {
            row = this.size - 1 - step;
            col = line;
          }
          next[row][col] = merged[step];
        }
      }

      let changed = false;
      for (let row = 0; row < this.size && !changed; row += 1) {
        for (let col = 0; col < this.size; col += 1) {
          if (before[row][col] !== next[row][col]) {
            changed = true;
            break;
          }
        }
      }
      if (!changed) {
        return { moved: false, gained: 0, score: this.score, over: this.over, won: this.won };
      }

      this.board = next;
      this.score += gained;
      this.moves += 1;
      this.won = this.won || this.board.some(function (row) {
        return row.some(function (value) {
          return value >= 2048;
        });
      });

      const spawned = this.spawn();
      if (this.moves % 12 === 0 && !this.won) this.spawn();
      this.over = !this.canMove();

      return {
        moved: true,
        gained: gained,
        score: this.score,
        moves: this.moves,
        board: this.board.map(function (row) {
          return row.slice();
        }),
        spawn: spawned,
        won: this.won,
        over: this.over
      };
    }
  }

  /* ------------------------------------------------------------------ */
  /* 扫雷                                                                */
  /* ------------------------------------------------------------------ */

  const MINE_LEVELS = {
    easy: { rows: 9, cols: 9, mines: 15, label: '轻松' },
    normal: { rows: 12, cols: 12, mines: 35, label: '标准' },
    hard: { rows: 16, cols: 16, mines: 62, label: '挑战' },
    master: { rows: 16, cols: 16, mines: 72, label: '大师' }
  };

  class Minesweeper {
    constructor(options) {
      const opts = options || {};
      this.level = opts.level || 'easy';
      const config = MINE_LEVELS[this.level] || MINE_LEVELS.easy;
      this.rows = config.rows;
      this.cols = config.cols;
      this.mineCount = config.mines;
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.reset();
    }

    reset() {
      this.mines = Array.from({ length: this.rows }, function () {
        return new Array(this.cols).fill(false);
      }, this);
      this.revealed = Array.from({ length: this.rows }, function () {
        return new Array(this.cols).fill(false);
      }, this);
      this.flags = Array.from({ length: this.rows }, function () {
        return new Array(this.cols).fill(false);
      }, this);
      this.started = false;
      this.over = false;
      this.won = false;
      this.exploded = null;
      this.revealedCount = 0;
      this.flagCount = 0;
      return this;
    }

    neighbors(row, col) {
      const result = [];
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const r = row + dr;
          const c = col + dc;
          if (r >= 0 && r < this.rows && c >= 0 && c < this.cols) {
            result.push([r, c]);
          }
        }
      }
      return result;
    }

    placeMines(safeRow, safeCol) {
      const safe = new Set();
      safe.add(safeRow * this.cols + safeCol);
      this.neighbors(safeRow, safeCol).forEach((cell) => {
        safe.add(cell[0] * this.cols + cell[1]);
      });

      let candidates = [];
      for (let row = 0; row < this.rows; row += 1) {
        for (let col = 0; col < this.cols; col += 1) {
          const key = row * this.cols + col;
          if (!safe.has(key)) candidates.push([row, col]);
        }
      }

      if (candidates.length < this.mineCount) {
        candidates = [];
        for (let row = 0; row < this.rows; row += 1) {
          for (let col = 0; col < this.cols; col += 1) {
            if (row === safeRow && col === safeCol) continue;
            candidates.push([row, col]);
          }
        }
      }

      for (let index = candidates.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(this.random() * (index + 1));
        const temp = candidates[index];
        candidates[index] = candidates[swap];
        candidates[swap] = temp;
      }

      for (let index = 0; index < this.mineCount && index < candidates.length; index += 1) {
        const cell = candidates[index];
        this.mines[cell[0]][cell[1]] = true;
      }
      this.started = true;
    }

    adjacentMines(row, col) {
      return this.neighbors(row, col).filter((cell) => this.mines[cell[0]][cell[1]]).length;
    }

    neighborFlags(row, col) {
      return this.neighbors(row, col).filter((cell) => this.flags[cell[0]][cell[1]]).length;
    }

    reveal(row, col) {
      if (this.over || this.revealed[row][col] || this.flags[row][col]) {
        return { ok: false, status: this.won ? 'won' : this.over ? 'lost' : 'idle' };
      }
      if (!this.started) this.placeMines(row, col);

      if (this.mines[row][col]) {
        this.over = true;
        this.exploded = [row, col];
        return { ok: true, status: 'lost', mine: true };
      }

      this.floodReveal(row, col);
      this.checkWin();
      return { ok: true, status: this.won ? 'won' : 'playing', mine: false };
    }

    floodReveal(row, col) {
      const stack = [[row, col]];
      while (stack.length > 0) {
        const cell = stack.pop();
        const r = cell[0];
        const c = cell[1];
        if (r < 0 || r >= this.rows || c < 0 || c >= this.cols) continue;
        if (this.revealed[r][c] || this.flags[r][c] || this.mines[r][c]) continue;
        this.revealed[r][c] = true;
        this.revealedCount += 1;
        if (this.adjacentMines(r, c) === 0) {
          this.neighbors(r, c).forEach(function (next) {
            if (!this.revealed[next[0]][next[1]]) stack.push(next);
          }, this);
        }
      }
    }

    toggleFlag(row, col) {
      if (this.over || this.revealed[row][col]) {
        return { ok: false, flagged: this.flags[row][col] };
      }
      if (!this.flags[row][col] && this.flagCount >= this.mineCount) {
        return { ok: false, flagged: false, limit: true };
      }
      this.flags[row][col] = !this.flags[row][col];
      this.flagCount += this.flags[row][col] ? 1 : -1;
      return { ok: true, flagged: this.flags[row][col] };
    }

    chord(row, col) {
      if (this.over || !this.revealed[row][col]) {
        return { ok: false, status: this.over ? (this.won ? 'won' : 'lost') : 'idle' };
      }
      const count = this.adjacentMines(row, col);
      if (count === 0 || this.neighborFlags(row, col) !== count) {
        return { ok: false, status: 'idle' };
      }
      const targets = this.neighbors(row, col).filter(
        (cell) => !this.revealed[cell[0]][cell[1]] && !this.flags[cell[0]][cell[1]]
      );
      for (let index = 0; index < targets.length; index += 1) {
        const cell = targets[index];
        if (this.mines[cell[0]][cell[1]]) {
          this.over = true;
          this.exploded = cell;
          return { ok: true, status: 'lost', mine: true };
        }
        this.floodReveal(cell[0], cell[1]);
      }
      this.checkWin();
      return { ok: true, status: this.won ? 'won' : 'playing', mine: false };
    }

    checkWin() {
      if (this.revealedCount === this.rows * this.cols - this.mineCount) {
        this.over = true;
        this.won = true;
        this.flags = this.mines.map(function (row) {
          return row.slice();
        });
        this.flagCount = this.mineCount;
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* 数字华容道                                                          */
  /* ------------------------------------------------------------------ */

  class SlidingPuzzle {
    constructor(options) {
      const opts = options || {};
      this.size = opts.size || 4;
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.reset();
    }

    reset() {
      const total = this.size * this.size;
      this.tiles = [];
      for (let index = 1; index < total; index += 1) this.tiles.push(index);
      this.tiles.push(0);
      this.moves = 0;
      this.started = false;
      this.solved = false;
      this.shuffle();
      return this;
    }

    shuffle() {
      // 从多个合法滑动序列中选离终点更远的一局，保留可解性。
      const size = this.size;
      let best, distance = -1, previousBlank = -1;
      for (let sample = 0; sample < 8; sample++) {
        for (let step = 0; step < size*size*24 + 1; step++) {
          const blank = this.tiles.indexOf(0);
          const options = this.neighborsOf(blank).filter(i => i !== previousBlank);
          this.swap(blank, options[Math.floor(this.random()*options.length)]);
          previousBlank = blank;
        }
        const score = this.tiles.reduce((sum,v,i) => v ? sum + Math.abs(i%size - (v-1)%size)
          + Math.abs(Math.floor(i/size)-Math.floor((v-1)/size)) : sum, 0);
        if (score > distance) { distance = score; best = this.tiles.slice(); }
      }
      this.tiles = best;
      this.moves = 0;
      this.started = false;
      this.solved = false;
    }

    neighborsOf(index) {
      const row = Math.floor(index / this.size);
      const col = index % this.size;
      const result = [];
      if (row > 0) result.push(index - this.size);
      if (row + 1 < this.size) result.push(index + this.size);
      if (col > 0) result.push(index - 1);
      if (col + 1 < this.size) result.push(index + 1);
      return result;
    }

    swap(first, second) {
      const temp = this.tiles[first];
      this.tiles[first] = this.tiles[second];
      this.tiles[second] = temp;
    }

    isSolved() {
      const total = this.size * this.size;
      for (let index = 0; index < total - 1; index += 1) {
        if (this.tiles[index] !== index + 1) return false;
      }
      return this.tiles[total - 1] === 0;
    }

    moveTile(index) {
      if (this.solved) return { moved: false, solved: true, moves: this.moves };
      const blank = this.tiles.indexOf(0);
      if (!this.neighborsOf(blank).includes(index)) {
        return { moved: false, solved: false, moves: this.moves };
      }
      this.swap(blank, index);
      this.moves += 1;
      this.started = true;
      this.solved = this.isSolved();
      return {
        moved: true,
        solved: this.solved,
        moves: this.moves,
        tiles: this.tiles.slice()
      };
    }

    moveBlank(direction) {
      const blank = this.tiles.indexOf(0);
      const row = Math.floor(blank / this.size);
      const col = blank % this.size;
      let target = -1;
      if (direction === 'up' && row > 0) target = blank - this.size;
      else if (direction === 'down' && row + 1 < this.size) target = blank + this.size;
      else if (direction === 'left' && col > 0) target = blank - 1;
      else if (direction === 'right' && col + 1 < this.size) target = blank + 1;
      if (target < 0) return { moved: false, solved: this.solved, moves: this.moves };
      return this.moveTile(target);
    }
  }
  /* ------------------------------------------------------------------ */
  /* 台球                                                                */
  /* ------------------------------------------------------------------ */

  const POOL_WORLD = {
    width: 1000,
    height: 520,
    left: 44,
    right: 956,
    top: 44,
    bottom: 476
  };

  const POOL_MODES = {
    eight: { label: '中八', ballRadius: 11.5, pocketRadius: 24 },
    nine: { label: '九球', ballRadius: 11.5, pocketRadius: 24 },
    snooker: { label: '斯诺克', ballRadius: 8.6, pocketRadius: 18 }
  };

  const POOL_COLORS = {
    1: '#f0c52e',
    2: '#2563d9',
    3: '#d74134',
    4: '#7a45b6',
    5: '#e78324',
    6: '#208b51',
    7: '#8f302d',
    8: '#17171a',
    9: '#f0c52e',
    10: '#2563d9',
    11: '#d74134',
    12: '#7a45b6',
    13: '#e78324',
    14: '#208b51',
    15: '#8f302d'
  };

  const SNOOKER_COLORS = {
    red: { value: 1, hex: '#c92b2f' },
    yellow: { value: 2, hex: '#efc72a' },
    green: { value: 3, hex: '#1f8c4f' },
    brown: { value: 4, hex: '#7c4a2a' },
    blue: { value: 5, hex: '#2458c7' },
    pink: { value: 6, hex: '#ec7ea7' },
    black: { value: 7, hex: '#111114' }
  };

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function pointSegmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq === 0) return Math.hypot(px - ax, py - ay);
    let t = ((px - ax) * dx + (py - ay) * dy) / lengthSq;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  class PoolGame {
    constructor(mode, options) {
      const opts = options || {};
      this.mode = POOL_MODES[mode] ? mode : 'eight';
      this.difficulty = opts.difficulty || 'normal';
      this.random = typeof opts.random === 'function' ? opts.random : Math.random;
      this.config = POOL_MODES[this.mode];
      this.ballRadius = this.config.ballRadius;
      this.drill = opts.drill ?? null;
      this.pocketRadius = this.config.pocketRadius;
      this.reset();
    }

    reset() {
      const world = POOL_WORLD;
      const centerX = (world.left + world.right) / 2;
      const centerY = (world.top + world.bottom) / 2;
      this.balls = [];
      this.turn = 'human';
      this.winner = null;
      this.phase = 'aiming';
      this.ballInHand = false;
      this.breakShot = true;
      this.message = '轮到你开球';
      this.shot = null;
      this.settleTime = 0;
      this.rollingTime = 0;
      this.groups = { human: null, ai: null };
      this.snooker = {
        redsRemaining: 15,
        ballOn: 'red',
        scores: [0, 0],
        breaks: [0, 0],
        currentBreak: 0,
        colorOrder: ['yellow', 'green', 'brown', 'blue', 'pink', 'black'],
        frameOver: false
      };
      this.pockets = [
        { x: world.left, y: world.top },
        { x: centerX, y: world.top },
        { x: world.right, y: world.top },
        { x: world.left, y: world.bottom },
        { x: centerX, y: world.bottom },
        { x: world.right, y: world.bottom }
      ];
      this.headSpot = {
        x: world.left + (world.right - world.left) * 0.22,
        y: centerY
      };
      this.spotX = {
        pink: world.left + (world.right - world.left) * 0.75,
        black: world.left + (world.right - world.left) * 0.9,
        blue: centerX,
        baulk: world.left + (world.right - world.left) * 0.2
      };

      if (this.mode === 'snooker') {
        this.buildSnookerRack();
      } else if (this.mode === 'nine') {
        this.buildNineBallRack();
      } else {
        this.buildEightBallRack();
      }
      this.cueBall = this.balls.find(function (ball) {
        return ball.id === 0;
      });
      this.accumulator = 0;
      this.previous = null;
      this.impacts = {};
      if (this.drill !== null) this.setupDrill();
      return this;
    }

    setupDrill() {
      // 三组固定球位与正常比赛共用台面和碰撞规则，仅单杆判定。
      const layouts = [
        [500, 361, 500, 179, '直线中袋'],
        [288, 310, 669, 184, '薄切底袋'],
        [224, 142, 715, 356, '长台走位']
      ];
      const [x, y, tx, ty, label] = layouts[this.drill];
      const target = this.getBall(this.drill + 1);
      Object.assign(this.cueBall, { x, y });
      Object.assign(target, { x: tx, y: ty });
      this.balls = [this.cueBall, target];
      this.startAngle = Math.atan2(ty - y, tx - x);
      this.message = label + ' · 打进 ' + target.id + ' 号球';
    }

    addBall(ball) {
      this.balls.push(ball);
      return ball;
    }

    buildEightBallRack() {
      const world = POOL_WORLD;
      const centerY = (world.top + world.bottom) / 2;
      const radius = this.ballRadius;
      const apexX = world.left + (world.right - world.left) * 0.72;
      const rowStep = Math.sqrt(3) * (radius + 1.2);
      const values = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
      let cursor = 0;
      for (let row = 0; row < 5; row += 1) {
        for (let index = 0; index <= row; index += 1) {
          const value = values[cursor];
          cursor += 1;
          this.addBall({
            id: value,
            value: value,
            color: value === 8 ? 'eight' : `pool-${value}`,
            hex: POOL_COLORS[value],
            stripe: value >= 9,
            number: value,
            x: apexX + row * rowStep,
            y: centerY + (index - row / 2) * (radius * 2 + 2.4),
            vx: 0,
            vy: 0,
            active: true
          });
        }
      }
      this.addBall({
        id: 0,
        value: 0,
        color: 'cue',
        hex: '#f5f2e9',
        stripe: false,
        number: null,
        x: this.headSpot.x,
        y: this.headSpot.y,
        vx: 0,
        vy: 0,
        active: true
      });
    }

    buildNineBallRack() {
      const world = POOL_WORLD;
      const centerY = (world.top + world.bottom) / 2;
      const radius = this.ballRadius;
      const apexX = world.left + (world.right - world.left) * 0.72;
      const rowStep = Math.sqrt(3) * (radius + 1.2);
      const rows = [1, 2, 3, 2, 1];
      const values = [1, 2, 3, 4, 9, 5, 6, 7, 8];
      let cursor = 0;
      let rowIndex = 0;
      rows.forEach((count, row) => {
        for (let index = 0; index < count; index += 1) {
          const value = values[cursor];
          cursor += 1;
          this.addBall({
            id: value,
            value: value,
            color: `pool-${value}`,
            hex: POOL_COLORS[value],
            stripe: value >= 9,
            number: value,
            x: apexX + row * rowStep,
            y: centerY + (index - (count - 1) / 2) * (radius * 2 + 2.4),
            vx: 0,
            vy: 0,
            active: true
          });
        }
        rowIndex += 1;
      });
      this.addBall({
        id: 0,
        value: 0,
        color: 'cue',
        hex: '#f5f2e9',
        stripe: false,
        number: null,
        x: this.headSpot.x,
        y: this.headSpot.y,
        vx: 0,
        vy: 0,
        active: true
      });
    }

    snookerSpot(name) {
      const world = POOL_WORLD;
      const centerY = (world.top + world.bottom) / 2;
      const radius = this.ballRadius;
      if (name === 'yellow') return { x: this.spotX.baulk, y: centerY - radius * 7.2 };
      if (name === 'green') return { x: this.spotX.baulk, y: centerY + radius * 7.2 };
      if (name === 'brown') return { x: this.spotX.baulk, y: centerY };
      if (name === 'blue') return { x: this.spotX.blue, y: centerY };
      if (name === 'pink') return { x: this.spotX.pink, y: centerY };
      return { x: this.spotX.black, y: centerY };
    }

    buildSnookerRack() {
      const world = POOL_WORLD;
      const centerY = (world.top + world.bottom) / 2;
      const radius = this.ballRadius;
      const pinkX = this.spotX.pink;
      const apexX = pinkX + radius * 2 + 12;
      const rowStep = Math.sqrt(3) * (radius + 1.1);
      let nextId = 1;
      for (let row = 0; row < 5; row += 1) {
        for (let index = 0; index <= row; index += 1) {
          this.addBall({
            id: nextId,
            value: 1,
            color: 'red',
            hex: SNOOKER_COLORS.red.hex,
            stripe: false,
            number: null,
            x: apexX + row * rowStep,
            y: centerY + (index - row / 2) * (radius * 2 + 1.5),
            vx: 0,
            vy: 0,
            active: true
          });
          nextId += 1;
        }
      }

      ['yellow', 'green', 'brown', 'blue', 'pink', 'black'].forEach((name, index) => {
        const spot = this.snookerSpot(name);
        this.addBall({
          id: 20 + index,
          value: SNOOKER_COLORS[name].value,
          color: name,
          hex: SNOOKER_COLORS[name].hex,
          stripe: false,
          number: SNOOKER_COLORS[name].value,
          x: spot.x,
          y: spot.y,
          vx: 0,
          vy: 0,
          active: true,
          spot: spot
        });
      });

      this.addBall({
        id: 0,
        value: 0,
        color: 'cue',
        hex: '#f5f2e9',
        stripe: false,
        number: null,
        x: this.spotX.baulk - radius * 5.5,
        y: centerY - radius * 4.2,
        vx: 0,
        vy: 0,
        active: true
      });
    }

    getBall(id) {
      return this.balls.find(function (ball) {
        return ball.id === id;
      });
    }

    activeBalls() {
      return this.balls.filter(function (ball) {
        return ball.active;
      });
    }

    activeObjectBalls() {
      return this.activeBalls().filter(function (ball) {
        return ball.id !== 0;
      });
    }

    lowestBall() {
      const objects = this.activeObjectBalls().filter(function (ball) {
        return ball.id >= 1 && ball.id <= 9;
      });
      if (!objects.length) return null;
      return objects.reduce(function (low, ball) {
        return ball.id < low.id ? ball : low;
      });
    }

    groupOf(ball) {
      if (!ball || ball.id < 1) return null;
      if (ball.id >= 1 && ball.id <= 7) return 'solids';
      if (ball.id >= 9 && ball.id <= 15) return 'stripes';
      return null;
    }

    remainingGroup(player) {
      const group = this.groups[player];
      if (!group) return 7;
      const groupId = group === 'solids' ? 'solids' : 'stripes';
      return this.activeObjectBalls().filter((ball) => this.groupOf(ball) === groupId).length;
    }

    snookerColorBall(name) {
      return this.balls.find(function (ball) {
        return ball.color === name;
      });
    }

    activeSnookerColors() {
      return ['yellow', 'green', 'brown', 'blue', 'pink', 'black']
        .map((name) => this.snookerColorBall(name))
        .filter((ball) => ball && ball.active);
    }

    nextSnookerColor() {
      const colors = this.activeSnookerColors();
      if (!colors.length) return null;
      const order = ['yellow', 'green', 'brown', 'blue', 'pink', 'black'];
      for (let index = 0; index < order.length; index += 1) {
        const ball = this.snookerColorBall(order[index]);
        if (ball && ball.active) return order[index];
      }
      return null;
    }

    legalTargets() {
      if (this.mode === 'snooker') {
        const balls = [];
        if (this.snooker.ballOn === 'red') {
          this.balls.forEach((ball) => {
            if (ball.active && ball.color === 'red') balls.push(ball);
          });
        } else if (this.snooker.ballOn === 'color') {
          this.activeSnookerColors().forEach((ball) => balls.push(ball));
        } else {
          const ball = this.snookerColorBall(this.snooker.ballOn);
          if (ball && ball.active) balls.push(ball);
        }
        return balls;
      }

      if (this.mode === 'nine') {
        const ball = this.lowestBall();
        return ball ? [ball] : [];
      }

      const group = this.groups[this.turn];
      if (!group) {
        return this.activeObjectBalls().filter(function (ball) {
          return ball.id !== 8;
        });
      }
      if (this.remainingGroup(this.turn) === 0) {
        const eight = this.getBall(8);
        return eight && eight.active ? [eight] : [];
      }
      return this.activeObjectBalls().filter((ball) => this.groupOf(ball) === group);
    }

    shoot(angle, power) {
      if (this.phase !== 'aiming' || !this.cueBall || !this.cueBall.active) return false;
      this.accumulator = 0;
      this.previous = null;
      this.impacts = {};
      const strength = clamp(Number(power) || 50, 1, 100);
      const speed =
        (this.mode === 'snooker' ? 300 : 320) +
        (this.mode === 'snooker' ? 3900 : 4280) * Math.pow(strength / 100, 1.8);
      this.cueBall.vx = Math.cos(angle) * speed;
      this.cueBall.vy = Math.sin(angle) * speed;
      this.phase = 'rolling';
      this.ballInHand = false;
      this.settleTime = 0;
      this.rollingTime = 0;
      this.shot = {
        firstContact: null,
        potted: [],
        railAfterContact: false,
        cuePotted: false,
        railHits: 0,
        lowestId: this.lowestBall() ? this.lowestBall().id : null
      };
      this.message = '击球中…';
      return true;
    }

    placeCueBall(x, y) {
      if (this.phase !== 'ball-in-hand') return false;
      const r = this.ballRadius;
      const world = POOL_WORLD;
      if (x < world.left + r || x > world.right - r || y < world.top + r || y > world.bottom - r) {
        return false;
      }
      if (this.mode === 'snooker') {
        const baulk = this.spotX.baulk;
        const centerY = (world.top + world.bottom) / 2;
        if (x > baulk || Math.hypot(x - baulk, y - centerY) > 72) return false;
      }
      for (let index = 0; index < this.balls.length; index += 1) {
        const ball = this.balls[index];
        if (!ball.active || ball.id === 0) continue;
        if (Math.hypot(ball.x - x, ball.y - y) < r * 2 + 2) return false;
      }
      this.cueBall.x = x;
      this.cueBall.y = y;
      this.cueBall.vx = 0;
      this.cueBall.vy = 0;
      this.cueBall.active = true;
      this.ballInHand = false;
      this.phase = 'aiming';
      this.message = this.turn === 'human' ? '轮到你击球' : '小白准备击球';
      return true;
    }

    canPlaceCueBall(x, y) {
      if (this.phase !== 'ball-in-hand') return false;
      const r = this.ballRadius;
      const world = POOL_WORLD;
      if (x < world.left + r || x > world.right - r || y < world.top + r || y > world.bottom - r) {
        return false;
      }
      if (this.mode === 'snooker') {
        const baulk = this.spotX.baulk;
        const centerY = (world.top + world.bottom) / 2;
        if (x > baulk || Math.hypot(x - baulk, y - centerY) > 72) return false;
      }
      for (let index = 0; index < this.balls.length; index += 1) {
        const ball = this.balls[index];
        if (!ball.active || ball.id === 0) continue;
        if (Math.hypot(ball.x - x, ball.y - y) < r * 2 + 2) return false;
      }
      return true;
    }

    pocketCheck(ball) {
      for (let index = 0; index < this.pockets.length; index += 1) {
        const pocket = this.pockets[index];
        if (Math.hypot(ball.x - pocket.x, ball.y - pocket.y) < this.pocketRadius) {
          this.impacts.pot = 1;
          ball.active = false;
          ball.vx = 0;
          ball.vy = 0;
          if (ball.id === 0) {
            this.shot.cuePotted = true;
          } else {
            this.shot.potted.push(ball);
          }
          return true;
        }
      }
      return false;
    }

    stepPhysics(dt) {
      const world = POOL_WORLD;
      const radius = this.ballRadius;
      const friction = this.mode === 'snooker' ? 350 : 320;
      const balls = this.balls;

      for (let index = 0; index < balls.length; index += 1) {
        const ball = balls[index];
        if (!ball.active) continue;
        const speed = Math.hypot(ball.vx, ball.vy);
        if (speed > 0) {
          const nextSpeed = Math.max(0, speed - friction * dt);
          if (nextSpeed <= 2.2) {
            ball.vx = 0;
            ball.vy = 0;
          } else {
            const factor = nextSpeed / speed;
            ball.vx *= factor;
            ball.vy *= factor;
          }
        }
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;

        if (this.pocketCheck(ball)) continue;

        if (ball.x - radius < world.left) {
          ball.x = world.left + radius;
          ball.vx = Math.abs(ball.vx) * 0.82;
          this.markRail();
        } else if (ball.x + radius > world.right) {
          ball.x = world.right - radius;
          ball.vx = -Math.abs(ball.vx) * 0.82;
          this.markRail();
        }
        if (ball.y - radius < world.top) {
          ball.y = world.top + radius;
          ball.vy = Math.abs(ball.vy) * 0.82;
          this.markRail();
        } else if (ball.y + radius > world.bottom) {
          ball.y = world.bottom - radius;
          ball.vy = -Math.abs(ball.vy) * 0.82;
          this.markRail();
        }
      }

      for (let first = 0; first < balls.length; first += 1) {
        const a = balls[first];
        if (!a.active) continue;
        for (let second = first + 1; second < balls.length; second += 1) {
          const b = balls[second];
          if (!b.active) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          if (Math.abs(dx)>=radius*2 || Math.abs(dy)>=radius*2) continue;
          const distance = Math.hypot(dx, dy);
          const minDistance = radius * 2;
          if (distance === 0 || distance >= minDistance) continue;
          const nx = dx / distance;
          const ny = dy / distance;
          const overlap = minDistance - distance;
          a.x -= nx * overlap * 0.5;
          a.y -= ny * overlap * 0.5;
          b.x += nx * overlap * 0.5;
          b.y += ny * overlap * 0.5;

          const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (relative < 0) {
            const impulse = (-(1 + 0.96) * relative) / 2;
            this.impacts.contact = Math.max(this.impacts.contact || 0, -relative);
            a.vx -= impulse * nx;
            a.vy -= impulse * ny;
            b.vx += impulse * nx;
            b.vy += impulse * ny;
          }

          if (this.shot && !this.shot.firstContact) {
            if (a.id === 0) this.shot.firstContact = b;
            else if (b.id === 0) this.shot.firstContact = a;
          }
        }
      }
    }

    markRail() {
      if (!this.shot) return;
      this.shot.railHits += 1;
      this.impacts.rail = 1;
      if (this.shot.firstContact) {
        this.shot.railAfterContact = true;
      }
    }

    allBallsStopped() {
      return this.activeBalls().every(function (ball) {
        return Math.hypot(ball.vx, ball.vy) < 2.4;
      });
    }

    // 保留 v1.25 的 60 Hz 手感，每次物理更新固定十个子步。
    update(dt) {
      if (this.phase !== 'rolling') return null;
      this.accumulator += Math.min(0.05, Math.max(0, Number.isFinite(dt) ? dt : 1 / 60));
      const tick = 1 / 60;
      while (this.accumulator + 1e-12 >= tick) {
        this.accumulator = Math.max(0, this.accumulator - tick);
        this.previous = this.balls.map(b => ({ x: b.x, y: b.y, active: b.active }));
        const event = this.stepFrame();
        if (event || this.phase !== 'rolling') return event;
      }
      return null;
    }

    getRenderState() {
      const state = this.getState();
      if (this.phase !== 'rolling' || !this.previous) return state;
      const alpha = Math.min(1, this.accumulator * 60);
      state.balls.forEach((ball, index) => {
        const old = this.previous[index];
        if (!ball.active || !old.active) return;
        ball.x = old.x + (ball.x - old.x) * alpha;
        ball.y = old.y + (ball.y - old.y) * alpha;
      });
      return state;
    }

    stepFrame() {
      const total = 1 / 60;
      const steps = 10;
      const step = total / steps;
      for (let index = 0; index < steps; index += 1) {
        this.stepPhysics(step);
      }
      this.rollingTime += total;

      if (this.allBallsStopped()) {
        this.settleTime += total;
        if (this.settleTime > 0.12 || this.rollingTime > 9) {
          const event = this.resolveShot();
          return event;
        }
      } else {
        this.settleTime = 0;
      }
      if (this.rollingTime > 9) {
        this.balls.forEach(function (ball) {
          ball.vx = 0;
          ball.vy = 0;
        });
        const event = this.resolveShot();
        return event;
      }
      return null;
    }

    markPot(ball) {
      if (!ball) return;
      ball.active = false;
      ball.vx = 0;
      ball.vy = 0;
    }

    respotSnookerColor(ball) {
      if (!ball || ball.color === 'red') return;
      const spot = ball.spot || this.snookerSpot(ball.color);
      let x = spot.x;
      let y = spot.y;
      let found = false;
      for (let attempt = 0; attempt < 24; attempt += 1) {
        const angle = attempt * 2.399963;
        const radius = attempt === 0 ? 0 : (this.ballRadius * 2.2) * Math.ceil(attempt / 6);
        const px = x + Math.cos(angle) * radius;
        const py = y + Math.sin(angle) * radius;
        if (px < POOL_WORLD.left + this.ballRadius || px > POOL_WORLD.right - this.ballRadius) continue;
        if (py < POOL_WORLD.top + this.ballRadius || py > POOL_WORLD.bottom - this.ballRadius) continue;
        let blocked = false;
        for (let index = 0; index < this.balls.length; index += 1) {
          const other = this.balls[index];
          if (!other.active || other === ball) continue;
          if (Math.hypot(other.x - px, other.y - py) < this.ballRadius * 2 + 1.5) {
            blocked = true;
            break;
          }
        }
        if (!blocked) {
          x = px;
          y = py;
          found = true;
          break;
        }
      }
      if (!found) {
        x = spot.x;
        y = spot.y;
      }
      ball.x = x;
      ball.y = y;
      ball.vx = 0;
      ball.vy = 0;
      ball.active = true;
    }

    switchTurn(foul, message) {
      this.turn = this.turn === 'human' ? 'ai' : 'human';
      this.phase = foul ? 'ball-in-hand' : 'aiming';
      this.ballInHand = Boolean(foul);
      if (foul) {
        if (this.cueBall) {
          this.cueBall.active = false;
          this.cueBall.vx = 0;
          this.cueBall.vy = 0;
          this.cueBall.x = this.headSpot.x;
          this.cueBall.y = this.headSpot.y;
        }
        if (this.mode === 'snooker') {
          this.snooker.currentBreak = 0;
        }
      }
      this.message = message;
    }

    resolveEightBallShot(shot) {
      const shooter = this.turn;
      const opponent = shooter === 'human' ? 'ai' : 'human';
      const potted = shot.potted || [];
      const pottedNumbers = potted.map((ball) => ball.id);
      const first = shot.firstContact;
      const group = this.groups[shooter];
      const eight = this.getBall(8);
      const remaining = group ? this.remainingGroup(shooter) : 7;
      let legalFirst = false;
      if (!group) {
        legalFirst = Boolean(first && first.id !== 8);
      } else {
        legalFirst = Boolean(first && (first.id === 8 ? remaining === 0 : this.groupOf(first) === group));
      }
      const foul = Boolean(shot.cuePotted || !first || !legalFirst);
      const eightPotted = pottedNumbers.indexOf(8) !== -1;

      if (eightPotted) {
        if (this.breakShot && !group) {
          this.respotEight();
          if (foul) {
            this.switchTurn(
              true,
              shooter === 'human' ? '开球犯规，小白获得自由球' : '小白开球犯规，你获得自由球'
            );
          } else {
            this.message = '开球打进黑 8，已重新摆回';
            this.phase = 'aiming';
          }
        } else if (!foul && group && remaining === 0) {
          this.phase = 'over';
          this.winner = shooter;
          this.message = shooter === 'human' ? '你打进黑 8，赢下这一局！' : '小白打进黑 8，赢下这一局';
        } else {
          this.phase = 'over';
          this.winner = opponent;
          this.message = shooter === 'human' ? '黑 8 提前落袋，这局输了' : '小白提前打进黑 8，你赢了！';
        }
        this.breakShot = false;
        return { type: 'shot', foul: foul, winner: this.winner };
      }

      if (foul) {
        this.switchTurn(
          true,
          shooter === 'human' ? '犯规，小白获得自由球' : '小白犯规，你获得自由球'
        );
        this.breakShot = false;
        return { type: 'shot', foul: true };
      }

      if (!group) {
        const pottedSolids = potted.filter((ball) => this.groupOf(ball) === 'solids').length;
        const pottedStripes = potted.filter((ball) => this.groupOf(ball) === 'stripes').length;
        if (pottedSolids > 0 || pottedStripes > 0) {
          const chosen = pottedSolids >= pottedStripes ? 'solids' : 'stripes';
          this.groups[shooter] = chosen;
          this.groups[opponent] = chosen === 'solids' ? 'stripes' : 'solids';
        }
      }

      const ownPotted = potted.filter((ball) => {
        if (this.groups[shooter] && this.groupOf(ball) === this.groups[shooter]) return true;
        return false;
      }).length;
      if (ownPotted > 0 || (!this.groups[shooter] && potted.length > 0)) {
        this.phase = 'aiming';
        this.message = shooter === 'human' ? '进球，继续击球' : '小白进球，继续击球';
      } else {
        this.switchTurn(false, shooter === 'human' ? '没有进球，轮到小白' : '小白没有进球，轮到你');
      }
      this.breakShot = false;
      return { type: 'shot', foul: false };
    }

    respotEight() {
      const eight = this.getBall(8);
      if (!eight) return;
      eight.x = this.spotX.blue;
      eight.y = (POOL_WORLD.top + POOL_WORLD.bottom) / 2;
      eight.vx = 0;
      eight.vy = 0;
      eight.active = true;
      for (let index = 0; index < this.balls.length; index += 1) {
        const other = this.balls[index];
        if (!other.active || other === eight) continue;
        if (Math.hypot(other.x - eight.x, other.y - eight.y) < this.ballRadius * 2 + 1.5) {
          eight.x += this.ballRadius * 2.4;
        }
      }
    }

    resolveNineBallShot(shot) {
      const shooter = this.turn;
      const opponent = shooter === 'human' ? 'ai' : 'human';
      const potted = shot.potted || [];
      const first = shot.firstContact;
      const lowest = this.lowestBall();
      const legalFirst = Boolean(
        first && shot.lowestId !== null && first.id === shot.lowestId
      );
      const foul = Boolean(shot.cuePotted || !first || !legalFirst);
      const ninePotted = potted.some(function (ball) {
        return ball.id === 9;
      });

      if (ninePotted && !foul) {
        this.phase = 'over';
        this.winner = shooter;
        this.message = shooter === 'human' ? '你打进 9 号球，赢下这一局！' : '小白打进 9 号球，赢下这一局';
        return { type: 'shot', foul: false, winner: this.winner };
      }

      if (ninePotted && foul) {
        const nine = this.getBall(9);
        if (nine) {
          nine.active = true;
          nine.x = this.spotX.blue;
          nine.y = (POOL_WORLD.top + POOL_WORLD.bottom) / 2;
          nine.vx = 0;
          nine.vy = 0;
        }
      }

      if (foul) {
        this.switchTurn(
          true,
          shooter === 'human' ? '犯规，小白获得自由球' : '小白犯规，你获得自由球'
        );
        return { type: 'shot', foul: true };
      }

      if (potted.length > 0) {
        this.phase = 'aiming';
        this.message = shooter === 'human' ? '进球，继续击球' : '小白进球，继续击球';
      } else {
        this.switchTurn(false, shooter === 'human' ? '没有进球，轮到小白' : '小白没有进球，轮到你');
      }
      return { type: 'shot', foul: false };
    }

    snookerBallOnValue() {
      if (this.snooker.ballOn === 'red') return 1;
      if (this.snooker.ballOn === 'color') return 4;
      const ball = this.snookerColorBall(this.snooker.ballOn);
      return ball ? ball.value : 4;
    }

    snookerFoulValue(potted) {
      let value = Math.max(4, this.snookerBallOnValue());
      potted.forEach((ball) => {
        value = Math.max(value, ball.value || 0);
      });
      return value;
    }

    scoreSnooker(player, points) {
      const index = player === 'human' ? 0 : 1;
      this.snooker.scores[index] += points;
      this.snooker.currentBreak += points;
      this.snooker.breaks[index] = Math.max(
        this.snooker.breaks[index],
        this.snooker.currentBreak
      );
    }

    resolveSnookerShot(shot) {
      const shooter = this.turn;
      const opponent = shooter === 'human' ? 'ai' : 'human';
      const opponentIndex = opponent === 'human' ? 0 : 1;
      const potted = shot.potted || [];
      const first = shot.firstContact;
      const ballOn = this.snooker.ballOn;
      let legalFirst = false;
      if (ballOn === 'red') {
        legalFirst = Boolean(first && first.color === 'red');
      } else if (ballOn === 'color') {
        legalFirst = Boolean(first && first.color && first.color !== 'red' && first.value > 0);
      } else {
        legalFirst = Boolean(first && first.color === ballOn);
      }
      const pottedReds = potted.filter(function (ball) {
        return ball.color === 'red';
      });
      const pottedColors = potted.filter(function (ball) {
        return ball.color && ball.color !== 'red';
      });
      let foul = Boolean(shot.cuePotted || !first || !legalFirst);

      if (ballOn === 'red' && pottedColors.length > 0) foul = true;
      if (ballOn === 'color' && pottedReds.length > 0) foul = true;
      if (ballOn !== 'red' && ballOn !== 'color' && potted.some((ball) => ball.color !== ballOn)) {
        foul = true;
      }

      if (pottedReds.length > 0) {
        this.snooker.redsRemaining = Math.max(
          0,
          this.snooker.redsRemaining - pottedReds.length
        );
      }

      if (foul) {
        const foulPoints = this.snookerFoulValue(potted);
        this.snooker.scores[opponentIndex] += foulPoints;
        this.snooker.currentBreak = 0;
        pottedColors.forEach((ball) => this.respotSnookerColor(ball));
        if (this.cueBall) {
          this.cueBall.active = false;
          this.cueBall.vx = 0;
          this.cueBall.vy = 0;
          this.cueBall.x = this.spotX.baulk - this.ballRadius * 5.5;
          this.cueBall.y = (POOL_WORLD.top + POOL_WORLD.bottom) / 2 - this.ballRadius * 4.2;
        }
        this.turn = opponent;
        this.phase = 'ball-in-hand';
        this.ballInHand = true;
        this.snooker.ballOn = this.snooker.redsRemaining > 0 ? 'red' : this.nextSnookerColor();
        this.message =
          shooter === 'human'
            ? '犯规，小白获得自由球'
            : '小白犯规，你获得自由球';
        return { type: 'shot', foul: true };
      }

      if (ballOn === 'red') {
        if (pottedReds.length > 0) {
          this.scoreSnooker(shooter, pottedReds.length);
          this.snooker.ballOn = 'color';
          this.phase = 'aiming';
          this.message = shooter === 'human' ? '红球进袋，继续打彩球' : '小白打进红球，继续击球';
        } else {
          this.snooker.currentBreak = 0;
          this.switchTurn(false, shooter === 'human' ? '没有进球，轮到小白' : '小白没有进球，轮到你');
          this.snooker.ballOn = 'red';
        }
        return { type: 'shot', foul: false };
      }

      if (ballOn === 'color') {
        if (pottedColors.length > 0) {
          const points = pottedColors.reduce(function (sum, ball) {
            return sum + (ball.value || 0);
          }, 0);
          this.scoreSnooker(shooter, points);
          pottedColors.forEach((ball) => this.respotSnookerColor(ball));
          this.snooker.ballOn = this.snooker.redsRemaining > 0 ? 'red' : this.nextSnookerColor();
          this.phase = 'aiming';
          this.message = shooter === 'human' ? '彩球进袋，继续击球' : '小白打进彩球，继续击球';
        } else {
          this.snooker.currentBreak = 0;
          pottedColors.forEach((ball) => this.respotSnookerColor(ball));
          this.switchTurn(false, shooter === 'human' ? '没有进球，轮到小白' : '小白没有进球，轮到你');
          this.snooker.ballOn = this.snooker.redsRemaining > 0 ? 'red' : this.nextSnookerColor();
        }
        return { type: 'shot', foul: false };
      }

      const currentColor = this.snooker.ballOn;
      const currentBall = this.snookerColorBall(currentColor);
      const pottedTarget = pottedColors.find(function (ball) {
        return ball.color === currentColor;
      });
      if (pottedTarget) {
        this.scoreSnooker(shooter, currentBall ? currentBall.value : 0);
        const next = this.nextSnookerColor();
        this.snooker.ballOn = next;
        this.phase = 'aiming';
        this.message = shooter === 'human' ? '彩球进袋，继续击球' : '小白打进彩球，继续击球';
        if (!next) {
          this.phase = 'over';
          const humanScore = this.snooker.scores[0];
          const aiScore = this.snooker.scores[1];
          this.winner = humanScore > aiScore ? 'human' : aiScore > humanScore ? 'ai' : 'draw';
          this.message =
            this.winner === 'draw'
              ? '黑球落袋，双方同分'
              : this.winner === 'human'
                ? '你赢下这一局！'
                : '小白赢下这一局';
        }
      } else {
        this.snooker.currentBreak = 0;
        pottedColors.forEach((ball) => this.respotSnookerColor(ball));
        this.switchTurn(false, shooter === 'human' ? '没有进球，轮到小白' : '小白没有进球，轮到你');
        this.snooker.ballOn = this.snooker.redsRemaining > 0 ? 'red' : this.nextSnookerColor();
      }
      return { type: 'shot', foul: false };
    }

    resolveShot() {
      if (!this.shot) return null;
      const shot = this.shot;
      let event;
      if (this.drill !== null) {
        this.phase = 'complete';
        const hit = shot.potted.length > 0 && !shot.cuePotted;
        const dx = Math.round(100 * (this.cueBall.x - POOL_WORLD.left) / (POOL_WORLD.right - POOL_WORLD.left));
        const dy = Math.round(100 * (this.cueBall.y - POOL_WORLD.top) / (POOL_WORLD.bottom - POOL_WORLD.top));
        this.message = shot.cuePotted ? '母球落袋' :
          `${hit ? '进球' : '未进'} · 白球落点 横 ${dx}%  纵 ${dy}%`;
        event = { type: 'practice', hit, foul: shot.cuePotted };
      } else if (this.mode === 'eight') {
        event = this.resolveEightBallShot(shot);
      } else if (this.mode === 'nine') {
        event = this.resolveNineBallShot(shot);
      } else {
        event = this.resolveSnookerShot(shot);
      }
      this.shot = null;
      this.rollingTime = 0;
      this.settleTime = 0;
      this.breakShot = false;
      if (this.mode === 'snooker' && this.snooker.currentBreak === 0 && this.phase === 'aiming' && this.turn === 'ai') {
        // The break stays at zero for the next player.
      }
      this.lastEvent = event;
      return event;
    }

    placeAiCueBall() {
      if (this.phase !== 'ball-in-hand') return;
      const r = this.ballRadius;
      const world = POOL_WORLD;
      if (this.difficulty==='hard' || this.difficulty==='master') {
        // 优先在目标球与袋口连线反向找自由球落点。斯诺克还要服从 D 区限制。
        const targets=this.legalTargets();
        const probe=Object.assign(Object.create(PoolGame.prototype),this,{cueBall:{...this.cueBall}});
        let placement=null;
        const consider=(px,py)=>{
          if (!this.canPlaceCueBall(px,py)) return;
          probe.cueBall.x=px; probe.cueBall.y=py;
          const shot=probe.bestPotShot(targets);
          if (shot && (!placement || shot.score>placement.score)) placement={px,py,score:shot.score};
        };
        if (this.mode==='snooker') {
          for (let dx=0;dx<72;dx+=18) for(let dy=-63;dy<=63;dy+=18) consider(this.spotX.baulk-dx,(world.top+world.bottom)/2+dy);
        } else {
          for (const ball of targets) for (const hole of this.pockets) {
            const dx=ball.x-hole.x,dy=ball.y-hole.y,dist=Math.hypot(dx,dy);
            if (dist>0) for (const length of [5*r,9*r]) consider(ball.x+length*dx/dist,ball.y+length*dy/dist);
          }
        }
        if (placement && this.placeCueBall(placement.px,placement.py)) return;
      }
      let x;
      let y;
      if (this.mode === 'snooker') {
        x = this.spotX.baulk - this.ballRadius * 5.5;
        y = (world.top + world.bottom) / 2 - this.ballRadius * 4.2;
      } else {
        x = this.headSpot.x;
        y = this.headSpot.y;
      }
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const px = x + (attempt % 6) * r * 2.2;
        const py = y + Math.floor(attempt / 6) * r * 2.2 - r * 2.2;
        if (this.canPlaceCueBall(px, py)) {
          this.placeCueBall(px, py);
          return;
        }
      }
      this.cueBall.active = true;
      this.cueBall.x = x;
      this.cueBall.y = y;
      this.cueBall.vx = 0;
      this.cueBall.vy = 0;
      this.ballInHand = false;
      this.phase = 'aiming';
    }

    pathClear(fromX, fromY, toX, toY, ignoreBallIds) {
      const ignore = ignoreBallIds || [];
      for (let index = 0; index < this.balls.length; index += 1) {
        const ball = this.balls[index];
        if (!ball.active || ignore.indexOf(ball.id) !== -1) continue;
        if (pointSegmentDistance(ball.x, ball.y, fromX, fromY, toX, toY) < this.ballRadius * 2 - 0.5) {
          return false;
        }
      }
      return true;
    }

    bestPotShot(targets, options) {
      let best = null;
      const r = this.ballRadius;
      for (let t = 0; t < targets.length; t += 1) {
        const target = targets[t];
        for (let p = 0; p < this.pockets.length; p += 1) {
          const pocket = this.pockets[p];
          const tx = pocket.x - target.x;
          const ty = pocket.y - target.y;
          const targetDistance = Math.hypot(tx, ty);
          if (targetDistance < r * 2) continue;
          const ux = tx / targetDistance;
          const uy = ty / targetDistance;
          const ghostX = target.x - ux * r * 2;
          const ghostY = target.y - uy * r * 2;
          const cue = this.cueBall;
          const cueDx = ghostX - cue.x;
          const cueDy = ghostY - cue.y;
          const cueDistance = Math.hypot(cueDx, cueDy);
          if (cueDistance < r * 1.4) continue;
          if (!this.pathClear(cue.x, cue.y, ghostX, ghostY, [0, target.id])) continue;
          if (!this.pathClear(target.x, target.y, pocket.x, pocket.y, [target.id])) continue;
          const approach = Math.atan2(cueDy, cueDx);
          const targetAngle = Math.atan2(uy, ux);
          let cut = Math.abs(approach - targetAngle);
          while (cut > Math.PI) cut = Math.abs(cut - Math.PI * 2);
          if (cut > 1.24) continue;
          // 用碰撞后的白球切向方向评估落袋风险。
          const tangent = Math.sin(approach-targetAngle);
          const scratch = ['hard','master'].includes(this.difficulty) && Math.abs(tangent) > 0.12 &&
            this.pockets.some(hole => pointSegmentDistance(hole.x,hole.y,ghostX,ghostY,
              ghostX-uy*tangent*430,ghostY+ux*tangent*430) < r*1.65);
          const score = (scratch ? 0.25 : 1) *
            (1 / (1 + cueDistance / 260)) *
            (1 / (1 + targetDistance / 340)) *
            Math.cos(cut) *
            (1 + (target.value || 1) / 20);
          const candidate = {
            score, angle:Math.atan2(ghostY-cue.y,ghostX-cue.x),
            power:clamp(34+targetDistance/18+cueDistance/28,32,82)
          };
          if (options) options.push(candidate);
          if (!best || score>best.score) best=candidate;
        }
      }
      return best;
    }

    // 试杆和实战共用同一套 60 Hz 碰撞与判罚。隔离所有可变球位、分组、局分与音效事件。
    previewShot(angle,power) {
      const trial=Object.assign(Object.create(PoolGame.prototype),this,{
        balls:this.balls.map(b=>({...b})),groups:{...this.groups},
        snooker:{...this.snooker,scores:this.snooker.scores.slice(),breaks:this.snooker.breaks.slice()}
      });
      trial.cueBall=trial.getBall(0);
      trial.shoot(angle,power);
      const shot=trial.shot;
      while (trial.phase==='rolling') trial.stepFrame();
      const foul=trial.lastEvent?.foul;
      if (trial.winner) return trial.winner==='ai' ? 100000 : -100000;
      if (foul) return -5000-(shot.cuePotted ? 1500 : 0);
      const follow=trial.bestPotShot(trial.legalTargets());
      if (trial.turn==='ai') {
        const gain=this.mode==='snooker' ? trial.snooker.scores[1]-this.snooker.scores[1] : shot.potted.length;
        return 1200+gain*(this.mode==='snooker' ? 65 : 32)+(follow ? 95+follow.score*440 : 0);
      }
      // 交出球权时减少对手的直进机会，同时避免将母球留在目标球旁边。
      const nearest=Math.min(1100,...trial.legalTargets().map(b=>Math.hypot(b.x-trial.cueBall.x,b.y-trial.cueBall.y)));
      return (follow ? -120-500*follow.score : 50)+nearest/16;
    }

    planShot(targets,budget) {
      const until=performance.now()+budget;
      const options=[],cue=this.cueBall,r=this.ballRadius;
      this.bestPotShot(targets,options);
      options.sort((a,b)=>b.score-a.score);
      const line=options.slice(0,this.difficulty==='master'?5:3);
      const candidates=[];
      const add=(angle,power)=>candidates.push({angle,power:clamp(power,20,88)});
      // 先试不同线路，再比较力度。挡球时用一库解球，直线无望时保留薄切防守选择。
      for (const m of line) add(m.angle,m.power);
      for (const m of line) add(m.angle,m.power*.69);
      const safety=[],kicks=[];
      const w=POOL_WORLD;
      for (const ball of targets) {
        const dx=ball.x-cue.x,dy=ball.y-cue.y,dist=Math.hypot(dx,dy);
        const aim=Math.atan2(dy,dx);
        if (this.pathClear(cue.x,cue.y,ball.x,ball.y,[0,ball.id])) {
          safety.push({aim,dist});
        } else {
          for (const [x,y] of [[2*(w.left+r)-ball.x,ball.y],[2*(w.right-r)-ball.x,ball.y],
            [ball.x,2*(w.top+r)-ball.y],[ball.x,2*(w.bottom-r)-ball.y]]) {
            const t=x===ball.x ? (y+ball.y-2*cue.y)/(2*(y-cue.y)) : (x+ball.x-2*cue.x)/(2*(x-cue.x));
            const bx=cue.x+t*(x-cue.x),by=cue.y+t*(y-cue.y);
            if (t<=0 || t>=1 || !this.pathClear(cue.x,cue.y,bx,by,[0]) ||
                !this.pathClear(bx,by,ball.x,ball.y,[0,ball.id])) continue;
            kicks.push({angle:Math.atan2(y-cue.y,x-cue.x),dist:Math.hypot(y-cue.y,x-cue.x)});
          }
        }
      }
      safety.sort((a,b)=>a.dist-b.dist);
      for (const m of safety.slice(0,3)) {
        add(m.aim,28+m.dist/42);
        for (const sign of [-1,1]) add(m.aim+sign*Math.asin(1.48*r/Math.max(m.dist,2*r)),28+m.dist/48);
      }
      for (const m of kicks.sort((a,b)=>a.dist-b.dist).slice(0,4)) add(m.angle,42+m.dist/55);
      for (const m of line) add(m.angle,m.power*.84);
      const master=this.difficulty==='master';
      const angleError=(this.random()*2-1)*(master ? .00012 : this.difficulty==='hard' ? .00055 : .0028);
      const powerError=(this.random()*2-1)*(master ? 1 : this.difficulty==='hard' ? 3 : 5);
      let best=null;
      for (const m of candidates) {
        if (best && performance.now()>=until) break;
        const angle=m.angle+angleError, power=clamp(m.power+powerError,18,90);
        const score=this.previewShot(angle,power)-power*.08;
        if (!best || score>best.score) best={angle,power,score};
        if (score>90000) break;
      }
      return best && best.score>-5000 ? {angle:best.angle,power:best.power} : null;
    }

    getAiShot(budget) {
      this.placeAiCueBall();
      if (this.phase !== 'aiming' || this.turn !== 'ai') return null;
      const targets = this.legalTargets();
      if (!targets.length) {
        this.phase = 'over';
        this.winner = 'human';
        return null;
      }
      const limit=budget ?? ({normal:72,hard:170,master:355}[this.difficulty] || 0);
      if (limit>0) {
        const planned=this.planShot(targets,limit);
        if (planned) return planned;
      }
      const best = this.bestPotShot(targets);
      const error = {
        easy: 0.014,
        normal: 0.0028,
        hard: 0.00055,
        master: 0.00012
      }[this.difficulty] || 0.004;
      if (best) {
        const angle = best.angle + (this.random() * 2 - 1) * error;
        const power = clamp(best.power + (this.random() * 2 - 1) * ({ easy: 7, normal: 5, hard: 3, master: 1 }[this.difficulty] || 5), 24, 88);
        return { angle: angle, power: power };
      }

      const cue = this.cueBall;
      let safety = null;
      const legalIds = targets.map(function (ball) {
        return ball.id;
      });
      for (let index = 0; index < targets.length; index += 1) {
        const target = targets[index];
        if (
          this.pathClear(cue.x, cue.y, target.x, target.y, [0].concat(legalIds))
        ) {
          const distance = Math.hypot(target.x - cue.x, target.y - cue.y);
          if (!safety || distance < safety.distance) {
            safety = {
              distance: distance,
              angle: Math.atan2(target.y - cue.y, target.x - cue.x)
            };
          }
        }
      }
      if (safety) {
        return {
          angle: safety.angle + (this.random() * 2 - 1) * error,
          power: clamp(32 + safety.distance / 13 + this.random() * 8, 26, 74)
        };
      }
      const fallback = targets[0];
      const fallbackDistance = Math.hypot(fallback.x - cue.x, fallback.y - cue.y);
      return {
        angle: Math.atan2(fallback.y - cue.y, fallback.x - cue.x) + (this.random() * 2 - 1) * error,
        power: clamp(36 + fallbackDistance / 11, 34, 86)
      };
    }

    getState() {
      return {
        mode: this.mode,
        phase: this.phase,
        turn: this.turn,
        winner: this.winner,
        ballInHand: this.ballInHand,
        message: this.message,
        balls: this.balls.map(function (ball) {
          return {
            id: ball.id,
            value: ball.value,
            color: ball.color,
            hex: ball.hex,
            stripe: ball.stripe,
            number: ball.number,
            x: ball.x,
            y: ball.y,
            active: ball.active
          };
        }),
        groups: this.groups,
        remaining: {
          human: this.remainingGroup('human'),
          ai: this.remainingGroup('ai')
        },
        lowest: this.lowestBall() ? this.lowestBall().id : null,
        snooker: this.mode === 'snooker' ? {
          redsRemaining: this.snooker.redsRemaining,
          ballOn: this.snooker.ballOn,
          scores: this.snooker.scores.slice(),
          breaks: this.snooker.breaks.slice(),
          currentBreak: this.snooker.currentBreak
        } : null
      };
    }
  }

  // 两套规则共享局面表示。正数是先走的红方，负数是电脑，0 表示空位。
  // 规则和搜索封装在同一个工厂中，以便在离线 Worker 中执行。
  function createStrategyGames() {
    const levels = { easy: '轻松', normal: '标准', hard: '挑战', master: '大师' };
    const chinese = ['','帅','仕','相','马','车','炮','兵'];
    const black = ['','将','士','象','马','车','炮','卒'];
    const army = ['','军旗','地雷','炸弹','工兵','排长','连长','营长','团长','旅长','师长','军长','司令'];
    const camps = new Set([11,13,17,21,23,36,38,42,46,48]);
    const bases = new Set([1,3,56,58]);
    const orthogonal = [[-1,0],[1,0],[0,1],[0,-1]];
    const diagonal = [[1,1],[1,-1],[-1,1],[-1,-1]];
    const horse = [[2,1],[2,-1],[-2,1],[-2,-1],[1,2],[-1,2],[1,-2],[-1,-2]];
    const inside = (r,c) => r >= 0 && r < 10 && c >= 0 && c < 9;
    const name = (kind,p) => (kind === 'junqi' ? army : p < 0 ? black : chinese)[Math.abs(p)];

    // 公路与铁路同时用于走子和画线。前线之间仅有左、中、右三条通道。
    const roads = Array.from({ length: 60 }, () => []);
    const rails = roads.map(() => []);
    for (let i = 0; i < 60; i++) {
      const r = Math.floor(i / 5), c = i % 5;
      for (const [dr,dc] of [...orthogonal,...diagonal]) {
        const y = r + dr, x = c + dc, j = y * 5 + x;
        if (y < 0 || y > 11 || x < 0 || x > 4) continue;
        if (dr && dc && !camps.has(i) && !camps.has(j)) continue;
        const bridge = r + y === 11;
        if (bridge && c % 2) continue;
        roads[i].push(j);
        if (bridge || (!dr && [1,5,6,10].includes(r)) ||
            (!dc && (c === 0 || c === 4) && r >= 1 && y >= 1 && r <= 10 && y <= 10)) rails[i].push(j);
      }
    }

    function initial(kind, random = Math.random) {
      const board = Array(kind === 'junqi' ? 60 : 90).fill(0);
      for (const side of [-1,1]) {
        const place = (i,p) => { board[side === 1 ? board.length - 1 - i : i] = p * side; };
        if (kind === 'xiangqi') {
          [5,4,3,2,1,2,3,4,5].forEach((p,i) => place(i,p));
          [19,25].forEach(i => place(i,6));
          [27,29,31,33,35].forEach(i => place(i,7));
        } else {
          const free = Array.from({ length: 30 }, (_,i) => i).filter(i => !camps.has(i));
          const put = (piece, valid) => {
            const options = free.filter(valid);
            const i = options[Math.floor(random() * options.length)];
            free.splice(free.indexOf(i), 1);
            place(i, piece);
          };
          put(1, i => bases.has(i));
          for (let n = 0; n < 3; n++) put(2, i => i < 10 && !bases.has(i));
          put(5, i => bases.has(i));
          for (let n = 0; n < 2; n++) put(3, i => i < 25);
          for (const piece of [4,4,4,5,5,6,6,6,7,7,8,8,9,9,10,10,11,12]) put(piece, () => true);
        }
      }
      return board;
    }

    function checked(b,side) {
      const king = b.indexOf(side);
      if (king < 0) return true;
      const r = Math.floor(king / 9), c = king % 9;
      for (const [dr,dc] of orthogonal) {
        let screen = false;
        for (let d = 1; inside(r + dr*d,c + dc*d); d++) {
          const p = b[king + (9*dr+dc)*d];
          if (!p) continue;
          if (screen) {
            if (p === -6*side) return true;
            break;
          }
          if (p === -5*side || (!dc && p === -side)) return true;
          if (d === 1 && p === -7*side && (dr === -side || !dr)) return true;
          screen = true;
        }
      }
      for (const [dr,dc] of horse) {
        if (inside(r+dr,c+dc) && b[king+dr*9+dc] === -4*side &&
            !b[king + 9*Math.sign(dr) + Math.sign(dc)]) return true;
      }
      return false;
    }

    function chessMoves(b, side, markChecks = false, capturesOnly = false) {
      const moves = [];
      for (let from = 0; from < 90; from++) {
        const piece = b[from];
        if (piece * side <= 0) continue;
        const r = Math.floor(from/9), c = from % 9;
        const ownHalf = y => side > 0 ? y >= 5 : y < 5;
        const add = (y,x) => {
          if (!inside(y,x)) return;
          const to = y*9+x, target = b[to];
          if (target * side > 0 || target === -side) return;
          // 静态搜索仍保留一个合法着法，避免把无吃子的局面错判为困毙。
          if (capturesOnly && !target && moves.length) return;
          b[from] = 0;
          b[to] = piece;
          if (!checked(b,side)) {
            const m = { from,to,piece,target,result: piece };
            if (markChecks) m.check = checked(b,-side);
            moves.push(m);
          }
          b[from] = piece;
          b[to] = target;
        };
        const type = Math.abs(piece);
        if (type <= 2) {
          for (const [dr,dc] of type === 1 ? orthogonal : diagonal) {
            const y = r + dr, x = c + dc;
            if (x >= 3 && x <= 5 && (side > 0 ? y >= 7 : y <= 2)) add(y,x);
          }
        } else if (type === 3) {
          for (const [dr,dc] of diagonal) {
            if (ownHalf(r+2*dr) && !b[from+dr*9+dc]) add(r+2*dr,c+2*dc);
          }
        } else if (type === 4) {
          for (const [dr,dc] of horse) {
            if (!b[from+Math.trunc(dr/2)*9+Math.trunc(dc/2)]) add(r+dr,c+dc);
          }
        } else if (type === 7) {
          add(r-side,c);
          if (!ownHalf(r)) { add(r,c-1); add(r,c+1); }
        } else {
          for (const [dr,dc] of orthogonal) {
            let screen = false;
            for (let y = r+dr,x = c+dc; inside(y,x); y+=dr,x+=dc) {
              if (!b[y*9+x]) {
                if (!screen) add(y,x);
              } else if (type === 5 || screen) {
                add(y,x);
                break;
              } else screen = true;
            }
          }
        }
      }
      return moves;
    }

    // 红、蓝、绿、金按顺时针行动，同号为同盟。0 为空位，13 为暗子，99 为中立背面。
    // 双人保留原有 ±1..12 的棋子与站位编号，四国另外两军使用 ±21..32。
    function createField() {
      const modes = { open:'双人明棋', dark:'双人暗棋', flip:'翻棋', four:'四国军棋', fourOpen:'四国明棋' };
      const colors = ['红','蓝','绿','金'];
      const count = [0,1,3,2,3,3,3,2,2,2,2,1,1];
      const multi = mode => mode === 'four' || mode === 'fourOpen';
      const secret = mode => mode === 'dark' || mode === 'four';
      const code = (s,r) => (s%2 ? -1 : 1) * (r + (s>=2 ? 20 : 0));
      const owner = p => !p || p === 99 ? -1 : (Math.abs(p)>20 ? 2 : 0) + (p<0 ? 1 : 0);
      const rank = p => p === 99 ? 0 : Math.abs(p)%20;
      const label = p => p === 99 ? '待翻' : army[rank(p)] || '暗子';
      const friendly = (s,t) => s%2 === t%2;
      const home = i => [2,0,1,3][Math.floor(i/30)];
      const depth = i => Math.floor((i%60 < 30 ? i%60 : 59-i%60)/5);
      function makeMap(four) {
        const size = four ? 129 : 60;
        const points = Array.from({length:size},(_,i) => {
          if (!four) return [i%5,Math.floor(i/5)+(i>=30 ? .78 : 0)];
          if (i>=120) return [6+(i-120)%3*2,6+Math.floor((i-120)/3)*2];
          const x = i%5+6, y = Math.floor(i%60/5)+(i%60>=30 ? 5 : 0);
          return i<60 ? [x,y] : [y,16-x];
        });
        const lanes = points.map(() => []), tracks = points.map(() => []);
        const tents = new Set(), forts = new Set();
        function link(i,j,track) {
          lanes[i].push(j); lanes[j].push(i);
          if (track) { tracks[i].push(j); tracks[j].push(i); }
        }
        for (let i=0; i<(four ? 120 : 60); i++) {
          if (camps.has(i%60)) tents.add(i);
          if (bases.has(i%60)) forts.add(i);
          for (const n of roads[i%60]) {
            const j = n + i-i%60;
            if (j<=i || (four && home(i)!==home(j))) continue;
            link(i,j,rails[i%60].includes(n));
          }
        }
        if (four) {
          // 九个中枢站连接四条前线。每侧只有左、中、右三处入口。
          for (let i=120; i<129; i++) {
            const [x,y] = points[i];
            if (x<10) link(i,i+1,true);
            if (y<10) link(i,i+3,true);
            if (y===6) link(i,25+x-6,true);
            if (y===10) link(i,30+x-6,true);
            if (x===6) link(i,85+10-y,true);
            if (x===10) link(i,90+10-y,true);
          }
        }
        // 方向用坐标计算，跨过宽站距时仍可直行。工兵单独按铁路网搜索。
        const rays = points.map(([x,y],i) => tracks[i].map(j => {
          const dx = Math.sign(points[j][0]-x), dy = Math.sign(points[j][1]-y);
          const line = [];
          while (j !== undefined) {
            line.push(j);
            const [cx,cy] = points[j];
            j = tracks[j].find(k => Math.sign(points[k][0]-cx)===dx && Math.sign(points[k][1]-cy)===dy);
          }
          return line;
        }));
        return { points, lanes, tracks, tents, forts, rays };
      }
      const pair = makeMap(false), cross = makeMap(true);
      const layout = mode => multi(mode) ? cross : pair;
      function shuffle(a,random) {
        for (let i=a.length-1; i>0; i--) {
          const j = Math.floor(random()*(i+1));
          [a[i],a[j]] = [a[j],a[i]];
        }
        return a;
      }
      function start(mode='open',random=Math.random,seed) {
        if (!Object.hasOwn(modes,mode)) throw Error('军棋模式无效');
        const four = multi(mode), seats = four ? 4 : 2;
        let board = seed ? seed.slice() : initial('junqi',random);
        if (four && !seed) {
          board = board.map(p => p<0 ? code(2,-p) : p)
            .concat(initial('junqi',random).map(p => p>0 ? code(3,p) : p),Array(9).fill(0));
        }
        if (mode==='flip' && !seed) {
          const pool = shuffle(board.filter(Boolean),random);
          board = board.map(p => p ? pool.pop() : 0);
        }
        const state = { mode, board, turn:0, ply:0, quiet:0, result:null,
          seen:board.map(() => !secret(mode) && mode!=='flip'), moved:board.map(() => false),
          alive:Array(seats).fill(true), losses:Array.from({length:seats},()=>count.map(()=>0)),
          recent:[], history:[] };
        state.history.push(position(state));
        return state;
      }
      const player = g => !g.alive[0] && g.alive[2] ? 2 : 0;
      function position(g) {
        return key(g.board,g.turn)+(g.mode==='flip' ? ':'+g.seen.map((v,i)=>g.board[i] && v ? 1 : 0).join('') : '');
      }
      function swap(g,a,b) {
        if (g.ply || g.mode==='flip' || a===b || owner(g.board[a])!==0 || owner(g.board[b])!==0) return null;
        function fits(p,i) {
          if (p===1) return bases.has(i);
          if (p===2) return depth(i)<2 && !bases.has(i);
          return p!==3 || depth(i)<5;
        }
        if (!fits(g.board[a],b) || !fits(g.board[b],a)) return null;
        const next = {...g,board:g.board.slice()};
        [next.board[a],next.board[b]] = [g.board[b],g.board[a]];
        next.history = [position(next)];
        return next;
      }
      // 只传入可见棋盘、公开损失与走子轨迹。历史局面和未翻棋子的归属都不进入 Worker。
      function observe(g,viewer=g.turn) {
        const board = g.board.map((p,i) => {
          if (!p || g.seen[i] || g.result) return p;
          if (g.mode==='flip') return 99;
          return owner(p)===viewer ? p : code(owner(p),13);
        });
        return { mode:g.mode,board,turn:g.turn,alive:g.alive.slice(),moved:g.moved.slice(),
          losses:g.losses.map(a=>a.slice()),recent:g.recent.map(m=>({...m})),quiet:g.quiet };
      }
      function clash(piece,target) {
        const a=rank(piece), d=rank(target);
        if (!target) return piece;
        if (a===3 || d===3 || a===d) return 0;
        return (d===2 ? a!==4 : a<d) ? target : piece;
      }
      function movesFor(mode,b,seat,onlyOne=false) {
        const map=layout(mode), flip=mode==='flip', moves=[];
        const guarded = [0,1,2,3].map(s=>b.includes(code(s,2)));
        const add = (from,to) => {
          const target=b[to], piece=b[from];
          if (target===99 || (target && (friendly(seat,owner(target)) || map.tents.has(to)))) return;
          // 暗棋两座大本营同时封锁，不能通过落点颜色试探军旗位置。
          if (target && guarded[owner(target)] && (rank(target)===1 || (secret(mode) && map.forts.has(to)))) return;
          moves.push({from,to,piece,target,result:clash(piece,target)});
        };
        for (let from=0; from<b.length; from++) {
          const p=b[from], r=rank(p);
          if (p===99) {
            moves.push({from:-1,to:from,flip:true});
          } else if (owner(p)===seat && r>=3 && r<=12 && (flip || !map.forts.has(from))) {
            const targets = new Set(map.lanes[from]);
            if (r===4) {
              const reached = new Set([from]);
              for (const i of reached) {
                for (const j of map.tracks[i]) {
                  if (!b[j]) reached.add(j);
                  targets.add(j);
                }
              }
            } else {
              for (const line of map.rays[from]) {
                for (const j of line) {
                  targets.add(j);
                  if (b[j]) break;
                }
              }
            }
            for (const to of targets) add(from,to);
          }
          if (onlyOne && moves.length) break;
        }
        return moves;
      }
      function actions(g,onlyOne=false) {
        if (g.result) return [];
        const b=g.mode==='flip' ? observe(g).board : g.board;
        const moves=movesFor(g.mode,b,g.turn,onlyOne);
        if (g.mode!=='flip') return moves;
        // 未翻出的雷同样保护军旗。只根据阵亡数限制夺旗，不能获知雷在哪。
        return moves.filter(m=>m.flip || rank(m.target)!==1 || g.losses[owner(m.target)][2]===3);
      }
      function advance(g,action) {
        const m=actions(g).find(x=>x.from===action?.from && x.to===action?.to);
        if (!m) throw Error('不能这样走');
        const n={...g,board:g.board.slice(),moved:g.moved.slice(),seen:g.seen.slice(),
          alive:g.alive.slice(),losses:g.losses.map(a=>a.slice()),ply:g.ply+1,
          quiet:m.flip || m.target ? 0 : g.quiet+1,
          recent:[...g.recent.slice(-31),{seat:g.turn,from:m.from,to:m.to}]};
        const removed=[];
        function eliminate(s) {
          n.alive[s]=false;
          removed.push(s);
          n.board.forEach((p,i)=>{ if (owner(p)===s) n.board[i]=0; });
        }
        if (m.flip) {
          n.seen[m.to]=true;
        } else {
          n.board[m.from]=0;
          n.board[m.to]=m.result;
          n.moved[m.to]=!!m.result && (m.result===m.piece || g.moved[m.to]);
          n.moved[m.from]=false;
          const map=layout(g.mode);
          const bent=rank(m.piece)===4 && !map.lanes[m.from].includes(m.to) &&
            !map.rays[m.from].some(line=>line.includes(m.to));
          n.seen[m.to]=!!m.target || g.seen[m.from] || bent;
          n.seen[m.from]=false;
          for (const p of [m.piece,m.target]) {
            if (!p || m.result===p) continue;
            const s=owner(p), r=rank(p);
            n.losses[s][r]++;
            if (r===1) eliminate(s);
            if (secret(n.mode) && (r===12 || (r===2 && !n.board.includes(code(s,2))))) {
              const flag=n.board.indexOf(code(s,1));
              if (flag>=0) n.seen[flag]=true;
            }
          }
        }
        n.removed=removed;
        for (let k=1; k<=n.alive.length; k++) {
          if (!n.alive.some((yes,s)=>yes && s%2===0) || !n.alive.some((yes,s)=>yes && s%2===1)) break;
          n.turn=(g.turn+k)%n.alive.length;
          if (!n.alive[n.turn]) continue;
          if (actions(n,n.mode!=='flip').length) break;
          eliminate(n.turn);
        }
        for (const team of [0,1]) {
          if (!n.alive.some((yes,s)=>yes && s%2===team)) {
            n.result={winner:team===1 ? 1 : -1,text:rank(m.target)===1 ? '夺取军旗' : '无子可走'};
          }
        }
        const pos=position(n);
        n.history=n.quiet ? g.history.concat(pos) : [pos];
        if (!n.result && (n.quiet>=120 || n.history.filter(x=>x===pos).length>=3)) {
          n.result={winner:0,text:n.quiet>=120 ? '连续 120 步没有交战' : '三次重复局面'};
        }
        return n;
      }

      // 用公开损失、曾经移动的位置和布阵限制重建假想暗子。没有真实牌序作为后备。
      function sample(v,random) {
        const b=v.board.slice(), map=layout(v.mode);
        for (let s=0; s<v.alive.length; s++) {
          if (!v.alive[s] || s===v.turn) continue;
          const left=count.map((n,r)=>n-v.losses[s][r]);
          const holes=[];
          b.forEach((p,i)=>{
            if (owner(p)!==s) return;
            if (rank(p)===13) holes.push(i);
            else left[rank(p)]--;
          });
          shuffle(holes,random);
          const put=(r,test)=>{
            while (left[r]>0) {
              const k=holes.findIndex(test);
              if (k<0) break;
              b[holes.splice(k,1)[0]]=code(s,r);
              left[r]--;
            }
          };
          put(1,i=>map.forts.has(i) && !v.moved[i]);
          put(2,i=>!v.moved[i] && depth(i)<2 && !map.forts.has(i));
          put(3,i=>v.moved[i] || depth(i)<5);
          for (let r=4;r<=12;r++) put(r,()=>true);
        }
        return b;
      }

      // 分值使用行动方视角。重点保护最后的排雷力量，惩罚无意义折返及进大本营自锁。
      function decide(v,level,random=Math.random,options={}) {
        const tier=Math.max(0,Object.keys(levels).indexOf(level));
        const {mode,turn,recent}=v, map=layout(mode);
        const hidden=secret(mode), flip=mode==='flip';
        const budget=options.ms ?? [60,160,360,780][tier];
        const deadline=performance.now()+budget, timeout={};
        const unit=[0,30000,650,635,540,125,155,205,270,360,480,665,920];
        const maxPly=options.depth ?? (hidden ? [1,2,2,3] : [1,2,4,6])[tier];
        // 翻棋中未翻出的雷只计数量。树上已翻明的雷可能被工兵拆掉，逐层重算。
        const buried=v.alive.map((_,s)=>flip ? Math.max(0,3-v.losses[s][2]-
          v.board.filter(p=>p===code(s,2)).length) : 0);
        let nodes=0;
        function orders(b,seat,ply) {
          const candidates=movesFor(mode,b,seat);
          const goals=[], flags=[], dangers=[], mobile=[];
          const mines=buried.slice();
          const tools=mines.map(()=>0);
          for (let i=0; i<b.length; i++) {
            const p=b[i],r=rank(p);
            if (!r) continue;
            const s=owner(p);
            if (r===2) mines[s]++;
            if ((r===3 || r===4) && (flip || !map.forts.has(i))) tools[s]++;
          }
          for (let i=0; i<b.length; i++) {
            const r=rank(b[i]), s=owner(b[i]);
            if (!r) continue;
            if (r===2 && !friendly(s,seat)) goals.push(i);
            if (r>=3 && !friendly(s,seat) && (flip || !map.forts.has(i))) mobile.push(i);
            if (r===1 && !mines[s]) {
              if (friendly(s,seat)) dangers.push(i);
              else { flags.push(i); goals.push(i); }
            }
          }
          const dist=(a,b)=>Math.abs(map.points[a][0]-map.points[b][0])+Math.abs(map.points[a][1]-map.points[b][1]);
          const value=(p,i)=>{
            const r=rank(p), s=owner(p);
            if (!p) return 0;
            if (r===2 && mines[s]===1) return 1100;
            if (r>2 && !flip && map.forts.has(i)) return 24;
            return unit[r]+(r>=3 && r<=4 && tools[s]===1 ? 620 : 0);
          };
          // 四国的第二名对手在第三手之后才行动。先检查他能否沿铁路反吃或直取己方、盟友的旗。
          function farThreat(m) {
            const enemy=(seat+3)%4;
            if (!v.alive[enemy] || (rank(m.target)===1 && owner(m.target)===enemy)) return 0;
            let cost=0;
            for (const reply of movesFor(mode,play(b,m),enemy)) {
              const p=reply.target;
              if (!p || reply.result===p) continue;
              if (rank(p)===1) return 12000;
              if (reply.to!==m.to && !(rank(p)===2 && mines[owner(p)]===1)) continue;
              const loss=value(p,reply.to)-(reply.result ? 0 : value(reply.piece,reply.from));
              cost=Math.max(cost,loss);
            }
            return cost*.52;
          }
          const choices=[];
          for (const m of candidates) {
            const {from,to,piece,target,result}=m;
            const r=rank(piece);
            if (m.flip) {
              if (ply) continue;
              m.score=24+random()*14;
              for (const i of map.lanes[to]) {
                const p=b[i];
                if (rank(p)) m.score+=(friendly(owner(p),seat) ? 1 : -1)*(rank(p)===1 ? -38 : 9);
              }
            } else {
              if (flip && rank(target)===1 && mines[owner(target)]) continue;
              let score=0;
              if (target && result!==target) score+=value(target,to);
              if (result!==piece) score-=value(piece,from);
              else {
                if (!flip && map.forts.has(to)) score-=unit[r]*.94;
                score+=(Number(map.tents.has(to))-Number(map.tents.has(from)))*39;
                score+=(Number(!!map.tracks[to].length)-Number(!!map.tracks[from].length))*(r===4 ? 42 : 12);
                const approach=(places)=>{
                  let a=50,b=50;
                  for (const i of places) {
                    a=Math.min(a,dist(from,i));
                    b=Math.min(b,dist(to,i));
                  }
                  return (a-b)/Math.max(1,Math.abs(a-b))*(1+3/(1+b));
                };
                // 普通部队压制敌方机动兵力，排雷交给工兵与炸弹，避免重兵围着不可吃的雷转圈。
                const flagClose=goals.some(i=>rank(b[i])===1 && map.lanes[to].includes(i));
                const priority=r===3 || r===4 ? goals : flags;
                score+=approach(priority)*(r===4 ? 36 : r===3 ? 21 : 26)+approach(dangers)*13;
                if (flagClose) score+=176;
                if (r>=5 && !target && ply<2) {
                  const prey=mobile.filter(i=>rank(b[i])<r && rank(b[i])!==3);
                  score+=approach(prey.length ? prey : mobile)*(v.quiet>=8 ? 34 : 16);
                }
                if (target && dangers.some(i=>map.lanes[i].includes(to))) score+=1500;
              }
              if (!target) {
                if (!ply) {
                  for (const prev of recent) {
                    if (prev.seat!==seat) continue;
                    if (prev.from===to && prev.to===from) score-=110;
                    if (prev.to===to) score-=v.quiet>6 ? 105 : 34;
                  }
                }
              }
              if (!ply && tier>=2 && multi(mode)) score-=farThreat(m);
              m.score=score;
            }
            choices.push(m);
          }
          return choices.sort((a,b)=>b.score-a.score);
        }

        // 四国各走一手，同盟取同一侧的最优值。攻旗或困死一方后移除其余部队再跳过该席。
        function follow(b,seat,m,alive,depth,ply,alpha,beta) {
          const sign=friendly(turn,seat) ? 1 : -1;
          const gain=sign*m.score;
          let next=b;
          if (!m.flip) {
            next=play(b,m);
            if (rank(m.target)===1) {
              const fallen=owner(m.target);
              alive=alive.slice();
              alive[fallen]=false;
              if (!alive[fallen^2]) return sign*(100000-ply);
              next=next.map(p=>owner(p)===fallen ? 0 : p);
            }
          }
          if (depth<=1) return gain;
          const discount=.94;
          return gain+discount*search(next,seat,alive,depth-1,ply+1,(alpha-gain)/discount,(beta-gain)/discount);
        }
        function search(b,prev,alive,depth,ply,alpha,beta) {
          if ((++nodes&31)===0 && performance.now()>deadline) throw timeout;
          let seat=prev;
          do { seat=(seat+1)%alive.length; } while (!alive[seat]);
          const max=friendly(turn,seat);
          const choices=orders(b,seat,ply);
          if (!choices.length) {
            if (flip && b.includes(99)) return 0;
            if (!alive[seat^2]) return (max ? -1 : 1)*(100000-ply);
            const rest=alive.slice();
            rest[seat]=false;
            return (max ? -30000 : 30000)+search(b.map(p=>owner(p)===seat ? 0 : p),seat,rest,depth,ply, -Infinity,Infinity);
          }
          let best=max ? -Infinity : Infinity;
          // 保留全部直接交战，普通调兵按难度限宽。
          const width=[3,5,8,12][tier];
          let quiet=0;
          for (const m of choices) {
            if (!m.target && ++quiet>width) continue;
            const score=follow(b,seat,m,alive,depth,ply,alpha,beta);
            if (max) { best=Math.max(best,score); alpha=Math.max(alpha,best); }
            else { best=Math.min(best,score); beta=Math.min(beta,best); }
            if (alpha>=beta) break;
          }
          return best;
        }

        // 只采用完整深度或完整样本，避免超时偏向先遍历的棋子。
        const scores=new Map();
        const draws=hidden ? [2,5,12,24][tier] : 1;
        let best=null;
        for (let sampleIndex=0; sampleIndex<draws; sampleIndex++) {
          const b=hidden ? sample(v,random) : v.board;
          const root=orders(b,turn,0);
          if (!root.length) return null;
          if (!best) best=root[0];
          // 暗棋先覆盖几套可能的布阵，避免一套耗时很长的假想布局左右整步棋。
          const startDepth=hidden ? (sampleIndex<3 ? Math.min(2,maxPly) : maxPly) : 1;
          const endDepth=hidden ? startDepth : maxPly;
          for (let d=startDepth; d<=endDepth; d++) {
            let high=-Infinity, pick=null;
            const batch=[];
            try {
              for (const m of root) {
                const score=follow(b,turn,m,v.alive,d,0,hidden ? -Infinity : high,Infinity);
                if (score>high) { high=score; pick=m; }
                batch.push([m,score]);
              }
            } catch (err) {
              if (err!==timeout) throw err;
              return {from:best.from,to:best.to};
            }
            if (hidden) {
              high=-Infinity;
              for (const [m,score] of batch) {
                const id=m.from*200+m.to;
                const sum=(scores.get(id)||0)+score*(d===maxPly ? 2 : 1);
                scores.set(id,sum);
                if (sum>high) { high=sum; pick=m; }
              }
            } else {
              root.splice(root.indexOf(pick),1);
              root.unshift(pick);
            }
            best=pick;
            if (performance.now()>=deadline || (!hidden && high>90000)) break;
          }
          if (performance.now()>=deadline) break;
        }
        return {from:best.from,to:best.to};
      }
      return {modes,colors,multi,secret,layout,code,rank,owner,label,start,swap,player,
        actions,observe,advance,decide,sample,movesFor};
    }
    const field=createField();
    const armyMoves=(b,side)=>field.movesFor('open',b,side===1 ? 0 : 1);

    const legal = (kind,b,side) => kind === 'xiangqi' ? chessMoves(b,side) : armyMoves(b,side);
    function play(b,m) {
      const next = b.slice();
      next[m.from] = 0;
      next[m.to] = m.result;
      return next;
    }
    const key = (b,turn) => turn + ':' + b.join(',');
    function outcome(kind,b,turn,history,quiet) {
      if (!b.includes(turn)) return { winner: -turn, text: '夺取军旗' };
      if (!legal(kind,b,turn).length) return {
        winner: -turn, text: kind === 'xiangqi' ? (checked(b,turn) ? '将死' : '困毙') : '无子可走'
      };
      const position = key(b,turn);
      if (quiet >= 120 || history.filter(item => item === position).length >= 3) {
        return { winner: 0, text: quiet >= 120 ? '连续 120 步未吃子' : '三次重复局面' };
      }
      return null;
    }

    const values = {
      xiangqi: [0,20000,220,235,425,970,460,105],
      junqi: [0,20000,370,590,330,115,145,185,250,335,460,620,840]
    };
    function evaluate(kind,b,turn) {
      const chess = kind === 'xiangqi';
      const value = values[kind];
      let score = 0;
      const redFlag = chess ? -1 : b.indexOf(1), blueFlag = chess ? -1 : b.indexOf(-1);
      let forces = 0;
      if (chess) for (const p of b) if (Math.abs(p)>=4 && Math.abs(p)<=6) forces++;
      const noRedMines = !chess && !b.includes(2), noBlueMines = !chess && !b.includes(-2);
      for (let i = 0; i < b.length; i++) {
        if (!b[i]) continue;
        const side = Math.sign(b[i]), type = Math.abs(b[i]);
        const j = side > 0 ? b.length-1-i : i;
        let v = value[type];
        if (chess) {
          const y = Math.floor(j/9), center = 4-Math.abs(4-j%9);
          if (type === 7) {
            v += y >= 5 ? 75+center*12-Math.abs(7-y)*8 : y*5;
            if (y === 9) v -= 65;
            else if (y >= 5 && forces <= 5) v += 45;
          }
          if (type === 4) {
            v += center*10+Math.min(y,9-y)*9 + (forces<=5 ? 36 : 0);
            for (const [dr,dc] of orthogonal) {
              if (inside(y+dr,j%9+dc) && b[i-side*(9*dr+dc)]) v -= 13;
            }
          }
          if (type === 5 || type === 6) {
            v += center*4+Math.min(y,7)*3;
            // 车的通道与炮架。无炮架的残局不能直接套用开局子力。
            if (type === 6 && forces<=5) v -= 36;
            for (const [dr,dc] of orthogonal) {
              let screen = false;
              for (let a=y+dr,c=j%9+dc; inside(a,c); a+=dr,c+=dc) {
                const target = b[side>0 ? 89-(a*9+c) : a*9+c];
                if (!target) {
                  if (!screen) v += type === 5 ? 4 : 1;
                } else if (type === 6 && !screen) screen = true;
                else {
                  if (target*side<0) v += Math.abs(target)===1 ? 36 : 9;
                  break;
                }
              }
            }
          }
        } else if (type > 2) {
          const target = side > 0 ? blueFlag : redFlag;
          const distance = Math.abs(Math.floor(i/5)-Math.floor(target/5))+Math.abs(i%5-target%5);
          if (bases.has(i)) v = 25;
          else {
            v += (15-distance) * ((side > 0 ? noBlueMines : noRedMines) ? 19 : 6);
            if (camps.has(i)) v += 38;
            if (rails[i].length) v += type === 4 ? 46 : 14;
            if (type === 4 && !(side > 0 ? noBlueMines : noRedMines)) v += 130;
          }
        }
        score += side * v;
      }
      return score * turn;
    }

    function choose(kind,board,side,difficulty,history = []) {
      const tier = Math.max(0,Object.keys(levels).indexOf(difficulty));
      const limit = [2,3,5,7][tier];
      const deadline = performance.now() + [110,260,550,1050][tier];
      const mate = 100000, timeout = {};
      const table = new Map(), path = new Set(), value = values[kind];
      const chess = kind === 'xiangqi';
      const root = chess ? chessMoves(board,side,tier>=2) : legal(kind,board,side);
      if (!root.length) return null;
      // 只匹配完整棋盘的常规中炮、起马和挺兵布局。左右两路等价，偏离谱着立即回到搜索。
      if (chess && tier>=2 && side===-1 && history.length<=6 && !checked(board,side)) {
        const lines = [
          [[70,67],[7,24],[88,69],[1,20],[89,88],[29,38]],
          [[88,69],[7,24],[70,67],[1,20],[60,51],[29,38]],
          [[60,51],[25,24]]
        ];
        for (const mirror of [false,true]) {
          const sq = i => mirror ? i+8-2*(i%9) : i;
          for (const line of lines) {
            const b = initial(kind);
            for (let i=0; i<line.length; i++) {
              const [from,to] = line[i].map(sq);
              if (i%2 && b.every((p,j)=>p===board[j]) && root.some(m=>m.from===from && m.to===to)) {
                return {from,to};
              }
              b[to]=b[from];
              b[from]=0;
            }
          }
        }
      }
      const repetitions = new Map(), killers = [], priority = new Int32Array(90*90);
      for (const p of history) repetitions.set(p,(repetitions.get(p)||0)+1);
      let best = root[0], nodes = 0;
      function search(b,turn,depth,ply,alpha,beta) {
        if ((++nodes & 63) === 0 && performance.now() > deadline) throw timeout;
        if (!b.includes(turn)) return -mate + ply;
        const position = key(b,turn);
        if (ply && (path.has(position) || repetitions.get(position)>=2)) return 0;
        const cached = table.get(position);
        if (cached && cached.depth>=depth) {
          const s = cached.score;
          if (!cached.bound || (cached.bound>0 ? s>=beta : s<=alpha)) return s;
        }
        const inCheck = chess && checked(b,turn);
        const checks = tier>=2 && depth>=0;
        const moves = !ply ? root : chess ? chessMoves(b,turn,checks,depth<=0 && !checks && !inCheck) :
          legal(kind,b,turn);
        if (!moves.length) return -mate + ply;
        // 到达常规深度后先算完吃回和应将，再评估子力，减少贪吃失子。
        let score = -Infinity;
        if (depth <= 0) {
          const stand = evaluate(kind,b,turn);
          if (depth <= -[0,1,3,5][tier]) return stand;
          if (!inCheck) {
            score = stand;
            if (score >= beta) return score;
            alpha = Math.max(alpha, score);
          }
        }
        const preferred = ply ? cached?.move : best;
        for (const m of moves) {
          const gain = m.result === m.target ? 0 : value[Math.abs(m.target)];
          const id = m.from*90+m.to;
          m.order = (preferred?.from === m.from && preferred.to === m.to ? 1000000 : 0)
            + (m.check ? 4200 : 0) + (m.target ? gain*10 - value[Math.abs(m.piece)] :
              killers[ply]===id ? 1100 : Math.min(priority[id],900));
        }
        moves.sort((a,b) => b.order - a.order);
        const start = alpha;
        let move = null;
        path.add(position);
        for (const m of moves) {
          if (depth <= 0 && !inCheck && !m.target && !m.check) continue;
          const next = play(b,m);
          const current = -search(next,-turn,depth-1,ply+1,-beta,-alpha);
          if (current > score) { score = current; move = m; }
          alpha = Math.max(score,alpha);
          if (alpha >= beta) {
            if (!m.target && depth>0) {
              killers[ply] = m.from*90+m.to;
              priority[killers[ply]] += depth*depth;
            }
            break;
          }
        }
        path.delete(position);
        // 将杀距离与当前层数相关，避免异层复用。其余局面保留上下界及最佳着。
        if (depth>0 && Math.abs(score)<mate-100 && (!cached || depth>=cached.depth)) {
          table.set(position,{depth,score,move,bound:score<=start ? -1 : score>=beta ? 1 : 0});
        }
        if (!ply && move) best = move;
        return score;
      }
      for (let depth=1; depth<=limit; depth++) {
        try {
          if (Math.abs(search(board,side,depth,0,-Infinity,Infinity)) > mate-100) break;
        } catch (error) {
          if (error !== timeout) throw error;
          break;
        }
      }
      return { from: best.from, to: best.to };
    }

    function workerSource() {
      return `const engine = (${createStrategyGames.toString()})();
        self.onmessage = e => self.postMessage(e.data.field ?
          engine.field.decide(e.data.field,e.data.level) : engine.choose(...e.data));`;
    }
    return { field, levels, name, initial, legal, play, checked, key, outcome, choose, workerSource, camps, bases, roads, rails };
  }

  return {
    strategy: createStrategyGames(),
    SIZE: SIZE,
    EMPTY: EMPTY,
    BLACK: BLACK,
    WHITE: WHITE,
    TYPE: TYPE,
    MINE_LEVELS: MINE_LEVELS,
    POOL_MODES: POOL_MODES,
    GuessGame: GuessGame,
    Game2048: Game2048,
    Minesweeper: Minesweeper,
    SlidingPuzzle: SlidingPuzzle,
    PoolGame: PoolGame,
    createBoard: createBoard,
    cloneBoard: cloneBoard,
    inBounds: inBounds,
    checkWin: checkWin,
    isBoardFull: isBoardFull,
    analyzePoint: analyzePoint,
    getCandidates: getCandidates,
    rankMoves: rankMoves,
    immediateWinningCells: immediateWinningCells,
    scanThreats: scanThreats,
    vcfSearch: vcfSearch,
    chooseMove: chooseMove,
    poolWorkerSource() {
      return `const rules = (${createLeisureCore.toString()})();
        self.onmessage=({data})=>{
          const game=Object.assign(Object.create(rules.PoolGame.prototype),data,{random:Math.random});
          self.postMessage(game.getAiShot());
        };`;
    },
    // 单文件、file:// 与 WebView2 共用同一搜索实现，无须另载脚本。
    gomokuWorkerSource() {
      return `const rules = (${createLeisureCore.toString()})();
        self.onmessage = ({ data }) => {
          self.postMessage(rules.chooseMove(data.grid, rules.WHITE, data.difficulty));
        };`;
    }
  };
});
