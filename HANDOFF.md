# 闲趣项目交接说明

更新时间：2026-12-20

## 1. 当前状态

- 当前版本：**v1.21.1**
- 最新发布：https://github.com/caozhaojie94-jpg/xianqu/releases/tag/v1.21.1
- 仓库：https://github.com/caozhaojie94-jpg/xianqu
- 本地项目目录：
  `C:\Users\60177\Documents\deepseek-harness\default-workspace\leisure-games`
- 已安装桌面程序：
  `C:\Users\60177\Desktop\闲趣 v1.21.1\闲趣.exe`
- 桌面快捷方式：`C:\Users\60177\Desktop\闲趣.lnk`
- 最新桌面压缩包：`leisure-games\闲趣桌面版-Windows.zip`

v1.21.1 是**完整可玩的稳定版**，不是最终全部功能版。截至本文件更新时：

- 已完成：本金制信用、累计还本升级、三档桌型、自动还款、v1.21.1 的放宽门槛/提高桌限。
- 尚未开发：21 点分牌/保险/多手牌、骰宝单双/点数区、炸金花四人桌、高额桌 AI 强化、每日挑战/徽章、闲趣杯三关、月度挑战。

后续阶段规划（设计已基本确定，尚未写代码）：

- v1.22.0：21 点分牌、保险、多手牌；牌局中禁止新增借款。
- v1.23.0：骰宝单双/点数区；炸金花四人桌；高额桌 AI 强化。
- v1.24.0：每日挑战、徽章、闲趣杯三关、月度挑战。

版本号可能根据实际拆分调整，但未实现的功能不要当成已发布。

## 2. 项目结构

```text
leisure-games/
  src/
    index.html          页面结构与内联脚本入口
    app.js              主界面、称号、其他游戏、帮助文案
    core.js             猜数字、五子棋、2048、扫雷、华容道、台球
    casino-core.js      筹码钱包、借贷、扑克/骰宝/斗地主/麻将核心
    casino-app.js       牌桌界面、桌型、还款界面、游戏交互
    casino.css / casino-v2.css / casino-v3.css
    pool3d.js           台球 WebGL 渲染
    vendor/three.min.js  Three.js r160（MIT，离线内联）
  build-web.js          把 src 内联成 leisure-games.html
  leisure-games.html    构建产物，不要直接改
  desktop/
    build.ps1           生成桌面 exe 和 zip
    src/AssemblyInfo.cs 版本号
    使用说明.txt
  README.md
  CHANGELOG.md
```

重要原则：

- 改源代码文件，不要直接改 `leisure-games.html`，它会被构建覆盖。
- 不要整体覆盖 `src\casino-core.js`；只做局部改动，改完先 `node --check`。
- 文件内容以 UTF-8 为准；PowerShell `Get-Content` 可能显示乱码，用读取工具查看后再修改。

## 3. 构建与测试

Node 路径：

```text
C:\Users\60177\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe
```

构建网页：

```powershell
& $node 'C:\Users\60177\Documents\deepseek-harness\default-workspace\leisure-games\build-web.js'
```

构建桌面版：

```powershell
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'C:\Users\60177\Documents\deepseek-harness\default-workspace\leisure-games\desktop\build.ps1'
```

产物：

- `leisure-games\leisure-games.html`
- `leisure-games\desktop\dist-single\闲趣.exe`
- `leisure-games\闲趣桌面版-Windows.zip`

常用验证：

- `node --check` 检查修改过的 JS。
- 用 Node 配合假 `window.localStorage` 直接测试 `casino-core.js` 的借贷、还本、层级和桌限。
- 可用 Edge 无头模式 + CDP 测试界面；测试浏览器使用独立用户数据目录，不要覆盖真实桌面数据。
- 当前代码没有独立测试框架，也没有 npm 构建。

## 4. 当前关键规则

### 信用

信用等级与可借本金：

| 等级 | 可借本金 | 最大负债 | 累计已还本金门槛 |
|---|---:|---:|---:|
| 普通 | 20,000 | 26,000 | 0 |
| 良好 | 50,000 | 65,000 | 5,000 |
| 优秀 | 100,000 | 130,000 | 25,000 |
| 黑金 | 200,000 | 260,000 | 75,000 |

- 九出十三归：借款本金 `P`，到账 `floor(P×0.9)`，负债增加 `floor(P×1.3)`。
- 每笔借款记录在 `loanLots`。
- 只有一笔借款全部还清后，该笔本金才计入 `repaidPrincipalTotal`；部分还款不计入升级。
- 信用不降级，没有免费免债。
- 自动还款默认关闭；开启后，整手净盈利的 10% 自动还款。
- 当前 v1.21.1 牌局中仍可打开借贷入口；v1.22 计划加入“牌局进行中禁止新增借款”，不要误以为已经完成。

### 桌型（v1.21.1 数值）

| 桌型 | 解锁条件 | 最低底注 | 21点/炸金花/骰宝桌限 | 斗地主/麻将桌限 |
|---|---|---:|---:|---:|
| 普通桌 | 默认 | 50 | 50,000 | 10,000 |
| 高额桌 | 信用良好 或 小试牛刀 | 200 | 100,000 | 30,000 |
| 豪客桌 | 信用优秀 或 一代宗师 | 1,000 | 250,000 | 80,000 |

- 高额桌、豪客桌是“或”条件，不是“且”。
- 骰宝分区上限按桌型提高，定义在 `casino-core.js` 的 `TABLE_TIERS`。
- 梭哈金额 = `min(当前余额, 当前桌限)`；超过桌限的余额留在钱包。
- 当前普通桌底注选项：50–50,000（最高档按各自游戏桌限过滤）。
- 当前借款默认输入最高 20,000；预设包括 1,000 / 5,000 / 10,000 / 20,000 / 50,000 / 100,000（超过可借本金的禁用）。

### 其它固定规则

- 初始筹码 10,000；每日补给 2,000；余额低于 500 时救济 1,000。
- 骰宝：任意豹子 1 赔 24，指定豹子 1 赔 150；大小/豹子等现有规则不变。
- 21 点：庄家软 17 要牌；黑杰克 6:5；仅首两张 9–11 可加倍。
- 台球是 WebGL 3D，Three.js r160 离线内联；不要删除。
- 所有数据仅本地，不涉及真实资金。

## 5. 存档与迁移

关键 localStorage：

- `xianqu.chips.v2`：钱包。
  - `balance`、`debt`、`initialCapital`
  - `creditModelVersion`（当前为 2）
  - `repaidPrincipalTotal`
  - `loanLots`（每笔 `{id, face, debtAdded, debtRemaining, createdAt}`）
  - `autoRepay`
  - `lastDaily`、`lastRescue`、`ledger`
- `xianqu.progress.v1`：称号、积分、高难度挑战、游戏记录。
- `xianqu.data.version`：写入版本号，不用于清空数据。

迁移原则：

- 正常数据、称号、阅读数据必须保留。
- 旧版信用分与旧版 `creditModelVersion` 已迁移到本金制模型。
- 非有限数、负数、非安全整数，或旧模型超过 1,000,000 的异常账目才会重置钱包。
- 异常重置只重置钱包字段，不动称号、阅读、其他游戏数据。
- 不要开启“清空全部数据”作为升级手段。

## 6. 发布流程

1. 更新以下版本位置：
   - `src\index.html` 里 `xianqu.data.version` 和页脚桌面版本号；
   - `desktop\src\AssemblyInfo.cs`；
   - `desktop\使用说明.txt` 版本行；
   - `README.md` 当前版本与下载链接；
   - `CHANGELOG.md` 新增版本说明。
2. 构建网页、桌面 exe、zip。
3. 测试：语法、核心逻辑、界面、迁移、关键边界。
4. Git 提交；推送到 GitHub。
5. 生成发布资源：
   - `Xianqu-Desktop-vX.Y.Z-Windows.zip`
   - `Xianqu.exe`
   - `SHA256SUMS.txt`
   - `notes.md`
6. 使用 GitHub CLI 创建 Release：
   `C:\Program Files\GitHub CLI\gh.exe release create ...`
   GitHub 令牌从本机 `git credential fill` 获取，不要写入文件。
7. 在桌面创建新版本文件夹，复制 exe 和 `使用说明.txt`；确认旧版本文件夹只有旧 exe 和说明时才删除；更新 `闲趣.lnk` 快捷方式；启动确认版本号后关闭。

注意：此前直接 `git push` 不太稳定，采用 GitHub Git Data API 推送（blob、tree、commit、PATCH ref）。创建 tree 前如果刚上传 blob，建议等 1–2 秒再建 tree，避免偶发“sha is not a valid blob”。GitHub 的连通性和本机凭据属于这台机器，接手者需要自己的访问权限时请让用户重新授权，不要索取或保存明文 token。

## 7. 下一步开发提示

### v1.22：21 点分牌与保险

关键规则：

- 两张同点数牌可拆，最多 4 手；
- 分牌 A 只补一张，不能再次分牌、不能再要牌、不能加倍；
- 分牌后的 21 点按 1 赔 1；
- 分牌后两张合计 9–11 可加倍；
- 庄家明牌 A 时先问保险，最多为原始下注一半，保险 1 赔 2；
- 庄家明牌 A 或 10 时，先检查黑杰克；
- 牌局中禁止新增借款；
- 多手牌逐手操作、逐手结算，所有手牌完成后统一结算并触发自动还款。

现有 `casino-core.js` 的 `BlackjackGame` 目前只有单手下注/要牌/停牌/加倍；需要扩展状态，不要只改界面文案。

### v1.23：骰宝、四人炸金花、AI

- 骰宝：单/双 1 赔 1（豹子通吃）；点数 1–6 按出现 1/2/3 次分别 1:1/2:1/3:1；分区域上限。
- 炸金花：玩家 + 3 AI，三种性格（稳守/激进/诈唬/平衡中选），AI 不读取暗牌，不改变发牌概率。
- 高额桌/豪客桌 AI 只增强决策，不改变随机结果。

### v1.24：挑战与杯赛

- 每日挑战免费，只给徽章/记录，不奖励筹码；
- 徽章独立于原称号，不改变称号条件；
- 闲趣杯：报名费 1,000，独立杯赛筹码 10,000，三关，首次通关 2,000 + 徽章，可重玩但不再给筹码；
- 杯赛不能借款、不能领每日补给、不能提现；关闭后可继续；
- 月度挑战只给徽章，无付费通行证、无付费奖励。

## 8. 交接后如何继续

任何模型/开发者接手时，先读本文件、`CHANGELOG.md`、`README.md`，然后 `git status` 和查看 `src/casino-core.js`、`src/casino-app.js`。

不同模型之间不会自动共享聊天记忆；**代码、提交记录、CHANGELOG 和本交接文件是唯一可靠的交接依据**。如果另一位开发者完成新版本，我（或其他接手者）只要仍能访问同一个项目目录或仓库，就可以继续开发；需要确认：

- 最新代码是否已提交/推送；
- 新版本是否更新了 `HANDOFF.md`、`CHANGELOG.md` 和测试结果；
- 是否保留了存档迁移和现有数据。

不要仅凭聊天摘要判断功能已完成，应以仓库最新代码和构建产物为准。
