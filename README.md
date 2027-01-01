# StickBlock · 火柴人广告拦截器（完整版）

让火柴人用火球烧掉网页上的广告。支持 Chrome 和 Edge（Chromium 119+），可以拖着铁球移动火柴人，也可以自己点选拦截目标。

[**下载 v1.8.0 完整版**](https://github.com/TheLittilecat/StickBlock/releases/download/v1.8.0/StickBlock-1.8.0.zip) · [发布说明和校验文件](https://github.com/TheLittilecat/StickBlock/releases/tag/v1.8.0) · [不含原片素材的 v1.7.0](https://github.com/TheLittilecat/StickBlock/releases/tag/v1.7.0)

> **完整版免费，含原片素材，不得用于盈利。** 项目代码按 [GPL-3.0-only](LICENSE) 开源。影片、声音、图像及动作数据适用单独的[素材授权说明](StickBlock/art/NOTICE.txt)。

![StickBlock 完整版离线练习场：火柴人向弹窗发射火球](docs/practice.png)

*练习场实拍。普通网页上，火柴人只瞄准网页里已有的元素，不会插入影片中的弹窗。*

## 安装

1. 下载 `StickBlock-1.8.0.zip`，解压到长期保留的目录。也可以在 GitHub 选择 **Code → Download ZIP**。
2. 打开 `chrome://extensions/` 或 `edge://extensions/`，开启**开发者模式**。
3. 点**加载已解压的扩展程序**，选择直接包含 `manifest.json` 的 **`StickBlock` 子目录**。仓库已包含构建结果，安装无需 Node.js 或 Python。
4. 打开普通网页，或右键扩展图标 → **选项**，进入离线练习场。未安装时，直接打开 `StickBlock/practice.html` 即可试射。

升级时先替换原目录中的扩展文件，再到扩展管理页点**重新加载**。保留相同目录可避免产生新的扩展 ID；请勿同时启用多个版本。

## 操作

| 想做什么 | 操作 |
| --- | --- |
| 自动过滤 | 安装后默认开启，支持动态插入的广告和获准访问的内嵌页面 |
| 手动拦截 | 点击工具栏图标，打开「手动拦截」，或按 `Alt+Shift+X`，再点击橙框内的元素 |
| 撤销、退出 | 手动模式下按 `Ctrl+Z`（macOS 用 `⌘Z`）逐个恢复；`Esc` 退出。刷新网页会清除本次手动隐藏记录 |
| 移动火柴人 | 拖住铁球，快速甩动后松手。拖动期间仍能连续拦截 |
| 离线练习 | 点击画面投放弹窗，`R` 重播三连发，`Esc` 停止。将鼠标移到顶部可开启音效，再按 `R` 从入场开始听完整音轨 |
| 原片回放 | 在练习场顶部点击「原片回放」，或打开 `StickBlock/replay.html`。空格播放或暂停，`←` / `→` 逐帧，`F` 全屏，`M` 静音，`1` 切换原始像素 |

完整版包含原片 **03:00.180 至 03:20.200** 的 480 帧片段（1484 × 1080）和练习场的 170 帧三连发。网页上的火球会根据广告位置重新瞄准，拖动铁球、抛起或落下时也可以连续射击。网页音效默认关闭。

**为什么有时看不到火球？** 被网络规则提前挡住的请求没有可见目标，只会计数。空广告位会静默收起；长网页里的目标滚动到约一半可见时才开始处理。后台标签页回到前台后继续处理。

**为什么开关是灰色的？** 设置页、扩展商店、内置 PDF 阅读器等页面受浏览器保护。普通网页请检查扩展的网站访问权限；本地 HTML 还需单独允许访问文件网址。快捷键冲突可在浏览器的扩展快捷键页修改。

**范围和限制：** 过滤器可能误判或漏掉广告。`localhost`、`127.0.0.1` 等站点有通用隐藏例外。手动操作只改变当前页面显示，无法撤销网络层拦截。遇到误拦可暂时停用扩展并刷新页面。

## 本地处理

网页地址、元素匹配和拦截计数在浏览器内处理。扩展没有遥测、账号或后台订阅下载，规则随版本更新。权限用途与清理方式见 [隐私说明](PRIVACY.md)。

## 开发与验证

构建和集成测试使用桌面版 Microsoft Edge，Playwright 会启动临时配置。建议使用 Node.js 24.22.1 以上的 24.x 版本、npm 和 Python 3.10+。常规打包只用 Python 标准库。仓库自带全部运行素材，无需准备影片。

```sh
npm ci
npm run build
npm test
npm run package
```

- `npm run build` 从 `lists/` 的固定快照重建规则、索引和过滤脚本。只改扩展源码时，直接在扩展管理页重新加载即可。
- `npm test` 使用隔离的 Edge 配置、回环服务器和内存页面，覆盖网络规则、元素识别、拖动连发、手动撤销、练习场、音画同步、回放和升级。可设置 `TEST_EXTENSION` 指向解压后的扩展目录，或用 `TEST_PREVIOUS` 指向旧版目录进行升级测试。默认升级测试用当前源码的低版本号副本。
- `npm run package` 在 `dist/` 生成安装 ZIP、源码 ZIP 和 `SHA256SUMS.txt`。打包只读取明确列出的文件，不会执行构建。
- 维护者可运行 `npm run rules -- --update` 从上游更新快照。更新后请检查 `lists/`、[规则统计](StickBlock/filters/sources.json) 和生成文件的差异，重新运行测试。

| 路径 | 用途 |
| --- | --- |
| `StickBlock/manifest.json`、`worker.js` | 权限、网络规则、后台查询和页面间通信 |
| `content.js`、`detector.js`、`targets.js`、`picker.js` | 广告识别、目标队列、手动选择与撤销 |
| `motion.js`、`rig.js`、`effects.js`、`performer.js` | 拖动物理、Canvas 绘制、特效和时序 |
| `StickBlock/art/`、`practice.html`、`replay.html` | 单独授权的素材与数据、练习场及逐帧播放器 |
| `StickBlock/filters/`、`lists/` | 运行时规则、许可证声明和上游快照 |
| `tools/`、`tests/` | 构建打包脚本和自动化测试 |

**可选：重建素材。** 请先阅读[素材授权说明](StickBlock/art/NOTICE.txt)，在工作副本中操作。另需 FFmpeg（含 `libopus`）及 `python -m pip install numpy opencv-python-headless Pillow`。这些操作会覆盖对应的生成文件。

- `python tools/extract.py` 使用仓库中的 `ending.mp4` 和 `tools/mattes/`，重建角色与火焰轮廓、碎片、火焰图集、三段练习场图集及索引、练习场连续音轨和发射、铁链音效。图标、背景、单张弹窗、入场和分段音效为随仓库提供的静态输入。
- `python tools/gestures.py "影片路径.mp4"` 仅用于重建 `art/gestures.js`。这些动作来自片段之外，需自行具备相应授权及同版影片（1484 × 1080，24000/1001 fps）。仓库不含整部影片。

提交问题时，请附浏览器版本、扩展版本、最小复现步骤及预期结果，先移除网址参数、个人信息与登录状态。请勿上传整部影片、个人录屏或未经许可的素材。

## 授权

原作：Alan Becker《Animator vs. Animation II》。本项目使用《火柴人 VS 动画师 第二集【高清重制版】》中的素材。

据项目维护者转述，原作者对本项目的授权为：“可以进行素材提取，和开源活动，但是不得盈利”。

- 自有程序代码、构建脚本及测试：[GNU GPL v3.0 only](LICENSE)。
- 原片片段、音效、画面、图标、动作和轮廓数据、底图及练习场截图：详见[素材授权说明](StickBlock/art/NOTICE.txt)。这些素材不适用 GPL。**不得利用包含这些素材的完整版盈利。** 该条件不改变程序代码本身的 GPL 许可。

- AdGuard 基础和中文过滤器（含 EasyList、EasyList China）：[来源及修改说明](StickBlock/filters/NOTICE.txt)，GPL v3。
- Ghostery、Remusao 和 tldts 系列库保留各自的 MPL-2.0 或 MIT 许可：[版本、源码及许可证全文](StickBlock/filters/LIBRARIES.txt)。

版本变化见 [CHANGELOG.md](CHANGELOG.md)。
