# 闲趣项目交接说明

更新时间为 2026-12-22

## 1. 当前状态

- 当前版本 **v1.34.0**
- [最新发布](https://github.com/caozhaojie94-jpg/xianqu/releases/tag/v1.34.0)
- 仓库：https://github.com/caozhaojie94-jpg/xianqu
- 本地项目目录：
  `C:\Users\60177\Documents\deepseek-harness\default-workspace\leisure-games`
- 已安装桌面程序：
  `C:\Users\60177\Desktop\闲趣版本\闲趣 v1.34.0\闲趣.exe`
- 桌面快捷方式：`C:\Users\60177\Desktop\闲趣.lnk`
- 最新桌面压缩包：`leisure-games\闲趣桌面版-Windows.zip`

**升级保留当前玩家数据。** 从 v1.33.0 或更早版本可直接升级到 v1.34.0。请从托盘退出旧版，不要先运行 v1.31.0 过渡。可用筹码、银行存款、负债、还款与信用、称号、战绩、未完牌局、挑战、书架和阅读进度沿用原存档。

- 已完成 21 点多手和保险、局中借款限制、骰宝 17 区、四人炸金花、高额桌 AI、每日挑战、月度徽章和可续赛的三关闲趣杯。
- 默认入口为「今天」，保留旧页面的哈希链接。参考 iOS 更新了侧栏、各游戏、牌桌、账户、称号、外观和阅读界面。
- v1.21.1 放宽的信用升级门槛、额度、桌限和「或」解锁条件全部沿用。后续调整应保持这一体验。

## 2. 项目结构

```text
leisure-games/
  src/
    index.html          页面结构与内联脚本入口
    app.js              主界面、称号、其他游戏、帮助文案
    core.js             猜数字、五子棋、象棋、军棋、2048、扫雷、华容道、台球
    install-desktop.ps1  将已校验的桌面产物安装到「闲趣版本」并更新快捷方式
    casino-core.js      筹码钱包、借贷、扑克/骰宝/斗地主/麻将核心
    casino-app.js       牌桌界面、桌型、还款界面、游戏交互
    casino.css / casino-v2.css / casino-v3.css
    styles.css / rank.css  外观、侧栏、各游戏、阅读器与称号
    tests/casino.test.js、tests/pool.test.js、tests/gomoku.test.js  Node 核心测试
    tests/army.test.js、tests/army-arena.js  军棋测试与交换先后手的对测工具
    tests/strength.test.js、tests/ai-arena.js  决策测试与版本间同局面对比
    tests/browser.js    可选 Playwright + Edge 隔离交互测试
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

在项目根目录用 PowerShell 执行语法和逻辑检查。

```powershell
$node = 'C:\Users\60177\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
foreach ($file in Get-ChildItem -Path '.\src\*.js','.\src\tests\*.js','.\build-web.js') {
  & $node --check $file.FullName
  if ($LASTEXITCODE -ne 0) { throw $file.Name }
}
& $node --test .\src\tests\casino.test.js .\src\tests\pool.test.js .\src\tests\gomoku.test.js .\src\tests\strategy.test.js .\src\tests\army.test.js .\src\tests\strength.test.js
if ($LASTEXITCODE -ne 0) { throw '核心测试失败' }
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

本机发版时，确认 `desktop/dist-single` 是本次发布的同一份产物后，在仓库根目录执行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\src\install-desktop.ps1`。所有版本统一放入 `桌面\闲趣版本\闲趣 v版本号`，桌面根目录只保留这一个版本文件夹和 `闲趣.lnk`。打包验证可用 `-DesktopDirectory` 指向隔离目录。

常用验证：

- `node --check` 检查修改过的 JS。
- 用 Node 配合假 `window.localStorage` 直接测试 `casino-core.js` 的借贷、还本、层级和桌限。
- 可用 Edge 无头模式 + CDP 测试界面；测试浏览器使用独立用户数据目录，不要覆盖真实桌面数据。
- 核心测试只用 Node 内置模块。v1.34.0 通过 68 组测试，包含棋类战术、牌局决策、台球试杆、五种军棋、暗子隔离、夺旗与救旗、盟友接管、银行与奖励、两套棋规与离线搜索、寻宝配对与奖励、全部 216 种骰子与 17 个区域、杯赛奖励、写入失败、五桌恢复、三种台球比赛的固定开球和五子棋攻防与超时。
- 完成网页构建后，在可加载 `playwright` 的 Node 环境执行 `& $node .\src\tests\browser.js`。需要 Microsoft Edge，测试运行时拦截虚拟地址 `https://xianqu.test`，不访问桌面玩家存档。
- 十五组隔离 Edge 场景覆盖军棋五玩法、四国结算、银行、各游戏规则、对弈、胜局结算、直接升级保留旧存档、旧清零中断标记、钱包、牌桌、书架、寻宝、窗口暂停、台球后台试杆取消和分档统计。寻宝使用零余额、补给与救济已领的存档，通关后验证流水、余额与重新上桌。
- v1.28.0 使用隔离 Edge 在 1240×810、900×600 检查各入口、明暗外观、键盘弹窗、书架导入与重载，并在牌局中验证保险、四手、信用或称号独立解锁、三关逐关重载和 WebGL 3D。使用模拟存档，不读取玩家数据。
- v1.28.0 增测 760×540 下摇骰按钮、20 张牌首尾选择及出牌、五子棋长考切页、无 WebGL 的 2D 回退和 TXT 恢复。60 组开球在 30、60、120、144 Hz 下的进球、犯规、换手等结果与 v1.25.0 的 60 Hz 基线一致。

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
- 五张常规桌从开局至结算或离桌均禁止新增借款，仍可还款、切换自动还款和查看流水。`wallet.round` 仅存在于内存。`settleRound` 按总赔付减总投入计算净盈利，避免把手动还款算入牌局。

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

- 初始筹码 10,000；每日补给 2,000；可用筹码与存款合计低于 500 时救济 1,000。
- 骰宝：任意豹子 1 赔 24，指定豹子 1 赔 150；大小/豹子等现有规则不变。
- 21 点：庄家软 17 要牌；黑杰克 6:5；仅首两张 9–11 可加倍。
- 台球是 WebGL 3D，Three.js r160 离线内联；不要删除。
- 所有数据仅本地，不涉及真实资金。

## 5. 存档与迁移

关键 localStorage：

- `xianqu.chips.v2`：钱包。
  - `balance`、`savings`、`debt`、`initialCapital`
  - `creditModelVersion`（当前为 2）
  - `repaidPrincipalTotal`
  - `loanLots`（每笔 `{id, face, debtAdded, debtRemaining, createdAt}`）
  - `autoRepay`
  - `lastDaily`、`lastRescue`、`ledger`
  - `table` 保存未完成的普通牌局，包括 `id`、`key`、`tier` 和 `state`。结束时为 `null`。加载后通过对应的游戏类恢复 `wallet.round`，炸金花的 `acted` 还原为 Set。
  - `events` 包含 `days`、`badges`、`cup`、`cupWins` 和可选的 `treasure`。报名费、通关奖励与赛事记录在同一个存档内写入。`cup.round` 存放未完成的杯赛局面，包含牌堆、操作轮次或可撤回的骰注。
- `xianqu.appearance.v1` 保存主题、减少动态效果和紧凑侧栏。`xianqu.recent.v1` 保存最近打开的入口。
- `xianqu.progress.v1`：称号、积分、高难度挑战、游戏记录。
- `xianqu.data.version` 在获得活动窗口权限后写入，不用于清空数据。
- 升级旧信用模型前，原始钱包保存在 `xianqu.chips.v2.before-migration`。读取失败或不能识别牌局时禁止覆盖。
- `xianqu.backup.v1` 是独立的 IndexedDB 数据库。`manual` 仓库的 `preview` 与 `books` 一次提交，备份包含可选的书籍和阅读进度。只向缺失的键补写，已有钱包整条跳过。保留原书架 `leisure-reader`。清除桌面用户目录会同时丢失本机备份。

迁移原则：

- 现有游戏存档、称号、筹码、负债和阅读数据全部保留。没有旧存档的新玩家才使用初始额度。
- 兼容旧版信用分和本金制模型，旧钱包迁移前保留原始副本，不缩放余额，不因余额较大或标记缺失清零。
- 货币数据无法识别时仅允许读取，保留原始数据，禁止用默认值写回。
- 不要开启“清空全部数据”作为升级手段。

## 6. 发布流程

1. 更新以下版本位置：
   - `src\app.js` 里 `xianqu.data.version` 和 `src\index.html` 页脚桌面版本号，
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
   - `Xianqu-Home.png`、`Xianqu-Dark.png`、`Xianqu-Lobby.png`、`Xianqu-Pool.png`、`Xianqu-Army.png`、`Xianqu-Hidden.png`、`Xianqu-Flip.png`、`Xianqu-Four.png`、`Xianqu-FourOpen.png`、`Xianqu-Chess.png`、`Xianqu-Bank.png`、`Xianqu-Treasure.png`，从隔离测试存档截图。
6. 使用 GitHub CLI 创建 Release：
   `C:\Program Files\GitHub CLI\gh.exe release create ...`
   GitHub 令牌从本机 `git credential fill` 获取，不要写入文件。
7. 用 `src\install-desktop.ps1` 安装本次发布的程序和说明，保留「闲趣版本」中的历史子目录。核对桌面 `闲趣.lnk` 的目标、工作目录和图标，再用独立 WebView2 测试目录验证启动与退出。重复安装会校验相同版本的文件，遇到不同内容时保留原件。

注意：此前直接 `git push` 不太稳定，采用 GitHub Git Data API 推送（blob、tree、commit、PATCH ref）。创建 tree 前如果刚上传 blob，建议等 1–2 秒再建 tree，避免偶发“sha is not a valid blob”。GitHub 的连通性和本机凭据属于这台机器，接手者需要自己的访问权限时请让用户重新授权，不要索取或保存明文 token。

## 7. 已实现的规则与回归要点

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

`BlackjackGame` 按点值判断分牌，10、J、Q、K 互相可分。庄家明牌为 10 点值时立即检查黑杰克，亮 A 时等待保险选择。分牌与保险共享一次整局结算。

### v1.23：骰宝、四人炸金花、AI

- 骰宝：单/双 1 赔 1（豹子通吃）；点数 1–6 按出现 1/2/3 次分别 1:1/2:1/3:1；分区域上限。
- 炸金花包含稳守、激进、诈唬三名对手。AI 根据自己已看的牌和公开行动决策，不读取对手暗牌。
- 骰宝单双上限同整局桌限，单个点数区上限按普通、高额、豪客依次为 25,000、50,000、125,000。
- 高额桌/豪客桌 AI 只增强决策，不改变随机结果。

### v1.24：挑战与杯赛

- 每日挑战免费，每个本地日期首胜奖励 500，重复净赢只练习。
- 徽章独立于原称号，不改变称号条件；
- 闲趣杯报名费 1,000，独立杯赛筹码 10,000。每次过完三关奖励 2,000，首冠有徽章。
- 杯赛不能借款、不能领每日补给、不能提现；关闭后可继续；
- `TableEvents` 用本地日期按每月第几天轮换每日挑战，按日去重，同月完成 5 天只给徽章。杯赛依次为 21 点、骰宝、四人炸金花，每关净赢一局晋级，余额不足 50 出局。报名写入失败会回滚扣费，比赛中写入失败会提示玩家。
- 版本更新后优先回归三关的中途重载、自动还款一次性和每次通关只结算一次。保持桌面虚拟域名 `xianqu.local` 与数据目录不变。

### v1.25 界面与台球

- 牌面、牌背和大厅插图由 `src/casino-app.js` 生成，样式在 `casino-v2.css` 和 `casino-v3.css`。暗牌不向 DOM 写入实际点数。检查多手、叫地主与出牌时，优先确认 900×600 下的边牌可操作。
- 台球的 3D 台呢、库边、球体旋转、球杆、摄像机与瞄准投影在 `src/pool3d.js`。球心投影要与鼠标反投影使用同一高度。渲染只读取物理状态，切换模式时重置纹理朝向。`src/app.js` 保留 2D 绘制和输入。
- 首页与牌桌大厅图形均为内联矢量图。五子棋缓存木纹与棋盘网格，尺寸变化时重绘。常驻说明已精简，帮助和重要结算提示需继续保留。

### v1.28 续局、备份和单杆练习

- UI 走 `turn` 调用 `ChipWallet.play` 或 `TableEvents.play`。在操作边界提交钱包与牌局，渲染函数不能顺便扣费或发奖。写入失败时回滚资金与牌序，玩家重试或让 AI 重新行动。骰宝先结算再播动画，未开骰离桌可撤注。
- `navigator.locks` 限制同源的第二个活动窗口。钱包写入前再核对 `lastRaw`，兼容不支持 Web Locks 的环境。不要从旧窗口盲目覆盖。
- 台球以每秒 60 次、每次 10 个子步推进，绘制取 `getRenderState`。练习使用中八的碰撞模型，单杆进球且母球未落袋有奖励，回放不发奖。回放使用固定球位、上一杆角度和力度。
- 五子棋由 `gomokuWorkerSource` 创建离线 Worker。重开、悔棋与切换页面需要使旧的搜索结果失效。阅读器切章和隐藏时及时提交进度。
- 下一轮可优先收集不同显卡与缩放设置下的表现、单杆练习的难度和玩家对复盘的反馈。保持存档保护和既有桌限。

### v1.29 五子棋与窗口暂停

- 桌面端通过 `Resize`、`VisibleChanged` 和导航完成事件同步可见性。托盘收起时 WebView2 可能仍报告页面可见。宿主与页面都可见且仍在五子棋页时才允许落子。
- `stopSearch` 取消延时与 Worker，并使旧回调失效。恢复时若仍轮到白方，基于未变的棋盘重新搜索。快棋的 160 毫秒最短间隔与计算重叠。扫雷和华容道用 `playClock` 累计前台时间。
- `createGomokuSearch` 在副本上增量更新四个方向的棋形，使用双键置换表和上一轮最佳落点排序。超时取最后完成的迭代结果。挑战和大师常规搜索分别最高 8 和 12 层，时间预算 650 和 1500 毫秒，强制应手另算层数。大师对候选防点验证对手的连续冲四。
- 复测时，在黑方第一手后立刻最小化或收起到托盘，停留到足够 AI 落子。隐藏期间应仍为 1 手，恢复后应只增加到 2 手。测试重开、改难度与切页，确认旧结果不会串入新局。

### v1.30 深海寻宝

- 入口在首页、牌桌大厅、挑战页和余额不足时的选注与结算区。普通桌未结束或正在进行每日挑战、杯赛时，不能开始寻宝或翻牌。退出赛事后可正常游玩并保留待续杯赛。
- `TreasureGame` 使用 `TREASURE_LEVELS` 决定配对数、尝试次数和奖额。浅湾 6 对 / 12 次 / 1,000，珊瑚礁 8 对 / 14 次 / 2,000，深海 10 对 / 16 次 / 4,000，海沟 10 对 / 13 次 / 6,000。翻两张不同位置的牌才消耗一次。免费且不限次数，奖励不抵债，不计牌局净利或称号积分。
- `events.treasure` 可缺省。复用同一钱包键保存海域、牌序、已配对图案、第一张位置和已用次数。加载时检查成对数量、图案范围与已翻牌状态。最后一次有效翻牌连同奖励和流水一次提交。禁止在渲染、恢复、动画或返回页面时发奖。失败时恢复上一步，可重试。
- 回归要覆盖零余额且补给与救济已领、第一张牌后重载、结算重试、旧窗口写入、在途牌局保护，以及通关后可直接开桌。

### 跨版本存档保护

- v1.32 已移除 v1.31 的重置流程。先获取 `xianqu.active.v1` 写入权。不论 `xianqu.gameReset.v131` 缺失、为 `pending` 或为 `done`，都保留已有存档。仅为防止旧版意外启动时清除进度，兼容标记写作 `done`，标记写入失败也不影响读取。禁止用旧版写回新钱包。
- 手动备份预览只读，不因缺少 `gameEpoch` 更改内容。恢复仅补回缺失项。v1.31 已处理过的个人备份仍兼容。已实际清除且无备份的历史数据无法恢复。
- 回归覆盖无标记、旧标记写入失败、两窗口互斥、零余额与超过百万的余额、异常数据只读和游戏进度随版本保留。

### v1.32 银行、胜局奖励、棋类和视觉

- `ChipWallet.transfer` 同步修改 `balance`、`savings` 和流水。普通牌局与活动赛事不能存取，梭哈、还款和下注仅使用可用余额。旧钱包缺少存款按 0 读取，异常存款只读保护。不要用 v1.31 回写新钱包。
- `WIN_PRIZES` 是休闲游戏奖励表。每个胜局从 `recordWinProgress` 进入 `awardWin`，练习命中单独发奖。固定奖励与银行转账不进入 `settleRound`。待重试的奖励仅存在当前运行的内存里，写入失败要在关闭应用前重试。
- `createStrategyGames` 供主线程、Worker 与 Node 测试共用。双人对局正数为红方，棋盘为一维数组。军棋铁路图 `rails` 和道路图 `roads` 同时负责走法和 SVG 路线。象棋初始 perft 前三层为 44 / 1920 / 79666。两种棋的局面在切页时保留，重启不续局。难度键为 `xianqu.xiangqi.level.v1`、`xianqu.junqi.level.v1`。
- 游戏规则从 `HELP_CONTENT` 读取，牌桌使用 `LeisureCasino.ruleKey()` 定位本桌。优先使用本机 Noto Sans SC 和 Noto Serif SC，缺少时回退系统字体，未打包第三方字体。
- 升级验证要分别从 v1.30.0 和 v1.31.0 产生带借款、自动还款、称号、寻宝和普通牌局的数据。先检查原钱包未被改写，再存入 2,500 并重启，核对存款、余额及借据。

### v1.33 五种军棋和难度复测

- `strategy.field` 是军棋规则入口。双人沿用 0–59，四国为 0–119 加 120–128 九个中枢站。红、蓝、绿、金按座次 0–3 行动，偶数同盟。双人用 ±1–12，绿金为 ±21–32。走法和 SVG 共用 `layout`。红方先出局后接管绿方，队伍获胜时只经 `recordWinProgress` 结算一次。
- `start`、`swap`、`actions`、`advance` 在主线程处理真实棋局。传给军棋 Worker 的必须是 `observe` 产生的可见棋盘和公开信息，不能传含暗子的历史。暗子用阵营加 13，未翻子为 99。DOM、放大镜、行动记录和读屏文本同样遵循可见性。交战亮子、翻子或出局后清除此前悔棋快照。
- 新键 `xianqu.junqi.mode.v1` 保存玩法。各模式共用原等级键、四档奖励和称号记录。切玩法或等级开新局，切页和窗口隐藏通过停止 Worker、取消计时和校验回合编号暂停。关闭程序后棋类不续局。v1.30、v1.31、v1.32 旧页面生成的模拟存档均已直接升级并重启核对，覆盖原有存款、借款、自动还款、寻宝和牌局。
- `node src/tests/army-arena.js open` 默认固定 6 个开局，每个开局交换先后手。模式名可换成 `dark`、`flip`、`four`、`fourOpen`。固定深度便于重放，明棋双人和翻棋用 4 层对 2 层，其他模式 3 层对 2 层。另用 `--full --pairs=2` 检验真实时间预算。达到测试步数上限单列，不能记作胜或和。
- 本机基线为双人明棋 9 胜 2 和 1 局达上限，翻棋 10 胜 2 负。四国明棋固定深度两组开局为 2 胜 1 和 1 负。双人明棋按正式预算两组开局 4 胜，229 次大师决策的 P95 约 414 ms。以上均为程序对程序的小样本，仅用于回归。真人体验应按玩法、难度与熟练度分开评估。复现玩家提供的战术先加棋局测试，再在不同开局验证，不能通过改发牌、透视暗子或收紧桌限调难度。

### v1.34 对手决策与复测

- 沿用现有四档按钮和时间预算。五子棋在候选排序时复用四向棋形，连续冲四搜索允许挡中反击。象棋开局按完整棋盘匹配常见中炮、起马、挺兵，脱谱后使用将军、吃回和应将搜索，置换表区分上下界。军棋 Worker 仍只接收 `observe`。翻棋在搜索树内按未翻雷数量和当前盘面重算夺旗条件，四国额外检查另一名敌军的回吃与攻旗。
- 斗地主 `playedRanks` 只累计公开出牌。v1.33 及更早的未完牌局缺少该字段时由构造器补零，保留原手牌、桌号和筹码。麻将先胡后碰杠再吃，杠后手牌数按 14 减去固定面子数的三倍判断。炸金花估值用自己的三张牌扣除可用花色，特殊 235、A23 和对子已逐手穷举核对。
- 台球的 `previewShot` 在独立球桌上跑真实物理。浏览器将副本交给 Worker，650 ms 到点未收到结果时用原几何瞄准，保留 520 ms 出杆预览。切页、隐藏、重开均撤销线程和定时器。原 60 组开球回归仍须通过。
- `xianqu.matches.v1` 随本机备份保存。仅在五子棋、象棋、军棋和台球正式比赛终局更新，每种玩法和难度累计玩家视角的 win、draw、loss。棋类只留最近一局末尾最多 12 步公开坐标，五子棋为行列，其他棋为起终点，翻子起点为 -1。无盘面、暗子、身份、时间和网络上报。重试奖励、重绘与重开不重复记账，AI 不读取这些统计。
- 版本对测使用可信的 v1.33.0 源码副本，执行 `node src/tests/ai-arena.js ../xianqu-v133/src 1200`。逐局核对起手和球位。高额斗地主以旧版策略固定地主，种子 10001–11200 的 1,200 局农民胜场 587 → 622，其中 141 局转胜、106 局转负。大师台球每种模式各 40 个散球局面，首杆续打或获胜依次为中八 35 → 40、九球 16 → 28、斯诺克 32 → 40。合计犯规或直接输局 16 → 2。限时搜索的结果可能随设备负载波动。
- 军棋固定深度大师对标准，双人明棋 9 胜 2 和 1 局达上限，翻棋 10 胜 2 负，四国明棋两组开局 2 胜 2 和。上述模拟值用于定位回退，不能推算真人胜率。
- 已从 v1.30.0、v1.31.0、v1.32.0、v1.33.0 的隔离页面直接升级至 v1.34.0 并重启。另测旧斗地主无出牌计数时的续打，以及 Edge 中后台试杆隐藏、恢复、切页和单次结算。

## 8. 交接后如何继续

任何模型/开发者接手时，先读本文件、`CHANGELOG.md`、`README.md`，然后 `git status` 和查看 `src/casino-core.js`、`src/casino-app.js`。

不同模型之间不会自动共享聊天记忆；**代码、提交记录、CHANGELOG 和本交接文件是唯一可靠的交接依据**。如果另一位开发者完成新版本，我（或其他接手者）只要仍能访问同一个项目目录或仓库，就可以继续开发；需要确认：

- 最新代码是否已提交/推送；
- 新版本是否更新了 `HANDOFF.md`、`CHANGELOG.md` 和测试结果；
- 是否保留了存档迁移和现有数据。

不要仅凭聊天摘要判断功能已完成，应以仓库最新代码和构建产物为准。
