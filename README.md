# 闲趣 · 单机游戏与阅读（Windows 桌面版）

一个苹果风格的 Windows 桌面小合集：六种游戏，加上一个本地 TXT 小说阅读器。单文件 `exe`，双击即开，不经过浏览器，不需要安装，也完全不需要联网。

当前版本：**1.4.1**（台球满蓄力再次增强，空桌测试中八约可翻库 9 次）。

项目地址：<https://github.com/caozhaojie94-jpg/xianqu>

![闲趣桌面版](screenshots/desktop.png)

## 包含内容

| 内容 | 玩法 |
|---|---|
| **猜数字** | 1–100 随机数字，根据大小提示缩小范围，挑战最少次数 |
| **五子棋** | 15×15 棋盘，和本地 AI「小白」对弈，支持三档难度与悔棋 |
| **2048** | 用方向键或 WASD 滑动合并数字，挑战更高分 |
| **扫雷** | 9×9 / 12×12 / 16×16 三档棋盘，首点安全，支持插旗 |
| **数字华容道** | 3×3 / 4×4 滑动数字归位，记录步数与最佳成绩 |
| **台球** | 中八 / 九球 / 斯诺克三种模式，单机对战 AI |
| **小说阅读** | 导入本地 TXT，自动分章，书架、目录、进度与排版设置 |

## 单机台球

台球只占一个入口，进入后切换三种模式，全部是单机人机对战：

- **中八**：1–7 全色、8 号黑球、9–15 花色；开球后确定分组，先清完自己的一组，最后打黑 8。
- **九球**：10 球菱形摆球，必须先碰当前最小号球；合法打进 9 号球获胜。
- **斯诺克**：15 颗红球 + 6 颗彩球；红球 1 分，彩球 2–7 分；红球—彩球交替，彩球复位，红球清完后按黄、绿、棕、蓝、粉、黑顺序清彩。

操作：

- 移动鼠标瞄准，按住鼠标左键蓄力，松开击球；也可以拖动底部力度条后点击「击球」；
- 按住时仍可移动鼠标微调方向，蓄力环和力度条会同步显示当前力度；
- 满蓄力可以连续翻库：空桌测试中八约 9 次，斯诺克约 8 次；
- 球桌采用木框、库边、袋口深度、布料纹理和球体高光/投影的立体绘制；
- 犯规后点击球桌放置母球，斯诺克只能在左侧 D 区内摆放；
- 右上角切换 AI 难度：轻松 / 标准 / 挑战；
- 采用休闲规则：不要求每杆碰库，不设自由球和 Miss 重摆。

![按住左键蓄力](screenshots/pool-charge.png)

![中八](screenshots/pool-eight.png)

![九球](screenshots/pool-nine.png)

![斯诺克](screenshots/pool-snooker.png)

## 本地小说阅读

- 点击「导入 TXT」或把文件拖进书架；
- 自动识别 UTF-8、UTF-16、GBK / GB18030，常见中文 TXT 不会变乱码；
- 自动识别「第 X 章 / 第 X 回 / 卷 / 番外」等标题，识别不到时按段落拆成小节；
- 书架显示阅读进度，支持删除与继续阅读；
- 阅读器支持目录、上一章 / 下一章、字号、行距、版心宽度、纸张 / 白纸 / 夜间主题；
- 自动记住章节与滚动位置；
- 文件、正文和进度只保存在本机，不会上传到任何服务器。

阅读器快捷键：

- `←` / `→`：上一章 / 下一章；
- `PageUp` / `PageDown` 或空格：翻页；
- `Esc`：返回书架；
- `Ctrl + Shift + H`：随时把整个应用收起到系统托盘。

![小说书架](screenshots/reader-shelf.png)

![阅读器](screenshots/reader.png)

## 下载与运行

1. 打开 [Releases](https://github.com/caozhaojie94-jpg/xianqu/releases/latest)；
2. 下载 `Xianqu-Desktop-v1.4.1-Windows.zip` 并完整解压到一个文件夹；
3. 双击 `闲趣.exe`。

直接下载：

- [Xianqu-Desktop-v1.4.1-Windows.zip](https://github.com/caozhaojie94-jpg/xianqu/releases/download/v1.4.1/Xianqu-Desktop-v1.4.1-Windows.zip)
- [Xianqu.exe](https://github.com/caozhaojie94-jpg/xianqu/releases/download/v1.4.1/Xianqu.exe)

压缩包内只有两个文件：

- `闲趣.exe`：主程序，图标、界面、六种游戏和阅读器都在里面；
- `使用说明.txt`：给收到文件的人看的简短说明。

这是独立的 Windows 应用窗口，不会打开浏览器标签页或地址栏，也不会在系统中安装服务、驱动或后台常驻程序。

> 源码仓库不提交构建产物；可执行文件统一放在 GitHub Releases，方便校验版本和下载。

## 快速收起

- 按 **`Ctrl + Shift + H`** 把整个应用收起到屏幕右下角的系统托盘；
- 再按一次，或单击 / 双击右下角托盘图标即可恢复；
- 也可以点击窗口右上角的「收起」图标；
- 托盘图标右键菜单包含「恢复闲趣」和「退出」。

## 系统要求

- Windows 10 / 11，64 位；
- 使用系统自带的 Microsoft Edge WebView2 Runtime 渲染界面，Windows 10 / 11 通常已经内置；
- 如果电脑缺少该组件，程序会给出提示，安装 WebView2 Runtime 后即可使用。

## 桌面应用特性

- 原生窗口、标题栏和任务栏均使用「闲趣」应用图标；
- 窗口大小和位置自动记住；
- 跟随系统的浅色 / 深色模式；
- 禁用浏览器右键菜单、开发者工具和浏览器快捷键；
- 完全离线，无 CDN、无外部字体、无网络请求；
- 数据只保存在本机用户目录，不写入注册表，不上传服务器。

## 数据位置

在正常 Windows 环境中，游戏记录、书架、阅读进度、窗口位置和 WebView2 缓存保存在：

```
%LOCALAPPDATA%\XianQu
```

删除 `闲趣.exe` 即可移除应用；如需彻底清理书架与游戏记录，再删除上述 `XianQu` 文件夹。

## 开发与重新构建

桌面外壳使用 C# / .NET Framework 4.8 + WebView2 编写，界面使用同一套本地 HTML/CSS/JS，并作为资源嵌入 exe。

```
leisure-games/
├── 闲趣.ico                  # Windows 应用图标
├── leisure-games.html        # 嵌入 exe 的界面构建产物
├── build-web.js              # 把 src/ 内联成 leisure-games.html
├── assets/                   # 图标源文件与多尺寸 PNG / ICO
├── screenshots/              # 桌面版截图
├── src/                      # 游戏与阅读器界面源码
└── desktop/
    ├── build.ps1             # 一键编译单文件 exe 并打包
    ├── 使用说明.txt
    ├── assets/app.ico
    ├── lib/                  # WebView2 SDK 引用程序集
    ├── src/                  # C# 桌面宿主
    └── dist-single/          # 本地构建产物（不提交）
```

构建命令（需要 Windows 自带的 .NET Framework 4.x 编译器；修改 `src/` 时需要 Node.js 18+）：

```powershell
git clone https://github.com/caozhaojie94-jpg/xianqu.git
cd xianqu
node .\build-web.js
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\build.ps1
```

构建脚本会重新生成 `leisure-games.html`、`desktop/dist-single/闲趣.exe` 和根目录的 `闲趣桌面版-Windows.zip`。

## 小提示

- 猜数字使用二分法，几乎 7 次以内一定能猜中；
- 五子棋「挑战」难度会做一步前瞻，注意不要同时露出两个活三；
- 2048 尽量把最大数字固定在一个角落；
- 扫雷第一次点击一定安全，数字上再点一次可快速展开；
- 数字华容道先完成第一行，再逐行向下；
- 台球先瞄准目标球与袋口的假想球位置，力度过小可能连球都碰不到；
- 小说支持 GBK，导入老 TXT 如果出现乱码，在「排版」里手动换编码重新解析即可；
- 首次运行如果 Windows 提示未知发布者，可选择「更多信息」→「仍要运行」。

## 参与贡献

欢迎提交 Issue、改进玩法和修复问题。提交前请先看一下 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

本项目使用 MIT License，详见 [LICENSE](LICENSE)。

> 人人为我，我为人人。愿这个小软件能给更多人的摸鱼时间添一点乐趣。

