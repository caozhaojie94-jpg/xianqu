# 参与贡献

感谢愿意一起完善「闲趣」。

## 先跑起来

需要：

- Windows 10 / 11，64 位；
- .NET Framework 4.x（Windows 自带）；
- Microsoft Edge WebView2 Runtime；
- PowerShell 5.1 或更高版本。

```powershell
git clone https://github.com/caozhaojie94-jpg/xianqu.git
cd xianqu
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\build.ps1
```

构建后双击 `desktop\dist-single\闲趣.exe` 测试。

## 提交改动

1. 从 `main` 建一个分支，例如 `feature/better-ai`；
2. 保持改动聚焦，一次提交解决一个问题；
3. 在 Windows 桌面版里实际点一遍相关游戏，确认文字、窗口尺寸和快捷键没有回归；
4. 提交 Pull Request，说明改了什么、怎么验证。

## 约定

- 这是**单机桌面应用**，不要引入联网、账号、云同步或网页跳转；
- 不新增 CDN、外部字体、远程图片等运行时依赖；
- 界面保持现有的苹果风格，沿用现有的 CSS 变量与卡片体系；
- 小说阅读器的数据只保存在本机；
- 不提交 `desktop/dist-single/`、`*.zip`、`_work/` 等构建或测试产物；
- C# 源文件保留 UTF-8 BOM，避免 `csc` 编译中文时出错；
- 修改 `src/` 后，记得重新生成 `leisure-games.html` 并重新构建 exe。

## 反馈

发现 bug 请附上：

- Windows 版本；
- 出问题的游戏 / 页面；
- 复现步骤；
- 截图或控制台报错（如果方便）。

人人为我，我为人人。
