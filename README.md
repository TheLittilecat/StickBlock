# StickBlock · 火柴人广告拦截器

给 Chrome 和 Edge 用的 Manifest V3 扩展。浏览器先按本地规则拦截广告请求；对网页上已经显示的广告，火柴人会瞄准、发射火球，等广告烧黑再让碎片落下。你也可以自己选目标。

![StickBlock 离线练习场：火柴人朝模拟广告发射火球](docs/practice.png)

*截图来自插件自带的练习场。浏览普通网页时，火柴人只会瞄准页面里已有的元素。*

## 安装

1. 在 GitHub 选择 **Code → Download ZIP**，或下载 Releases 中的 `StickBlock-1.7.0.zip`。解压到长期保留的目录。
2. 打开 `chrome://extensions/` 或 `edge://extensions/`，开启**开发者模式**。
3. 点**加载已解压的扩展程序**，选择直接包含 `manifest.json` 的 **`StickBlock` 子目录**。仓库已包含构建结果，安装无需 Node.js 或 Python。
4. 打开普通网页。也可以右键扩展图标，选择**选项**，进入离线练习场试射。未安装时，直接打开 `StickBlock/practice.html` 也能体验动画。

升级时先替换原目录中的扩展文件，再到扩展管理页点**重新加载**。保留相同目录可避免产生新的扩展 ID；请勿同时启用多个版本。

## 操作

| 想做什么 | 操作 |
| --- | --- |
| 自动过滤 | 安装后默认开启，支持动态插入的广告和获准访问的内嵌页面 |
| 手动拦截 | 点击工具栏图标，打开「手动拦截」，或按 `Alt+Shift+X`，再点击橙框内的元素 |
| 撤销、退出 | 手动模式下按 `Ctrl+Z`（macOS 用 `⌘Z`）逐个恢复；`Esc` 退出。刷新网页会清除本次手动隐藏记录 |
| 移动火柴人 | 拖住铁球，快速甩动后松手。拖动期间仍能连续拦截 |
| 离线练习 | 点击空白处放置模拟广告；`R` 重新试射，`Esc` 停止，可单独开启音效 |

**为什么有时看不到火球？** 被网络规则提前挡住的请求没有可见目标，只会计数。空广告位会静默收起；长网页里的目标滚动到约一半可见时才开始处理。后台标签页回到前台后继续处理。

**为什么开关是灰色的？** 设置页、扩展商店、内置 PDF 阅读器等页面受浏览器保护。普通网页请检查扩展的网站访问权限；本地 HTML 还需单独允许访问文件网址。快捷键冲突可在浏览器的扩展快捷键页修改。

**范围和限制：** 过滤器可能误判或漏掉广告。`localhost`、`127.0.0.1` 等站点有通用隐藏例外。手动操作只改变当前页面显示，无法撤销网络层拦截。遇到误拦可暂时停用扩展并刷新页面。

## 本地处理

网页地址、元素匹配和拦截计数在浏览器内处理。扩展没有遥测、账号或后台订阅下载，规则随版本更新。权限用途与清理方式见 [隐私说明](PRIVACY.md)。

## 开发与验证

构建和集成测试使用桌面版 Microsoft Edge，Playwright 会启动临时配置。建议使用 Node.js 24.22.1 以上的 24.x 版本、npm 和 Python 3.10+。Python 仅用于打包，使用标准库。

```sh
npm ci
npm run build
npm test
npm run package
```

- `npm run build` 从 `lists/` 的固定快照重建规则、索引、浏览器脚本及图标。只改扩展源码时，直接在扩展管理页重新加载即可。
- `npm test` 使用隔离的 Edge 配置、回环服务器和内存页面，覆盖网络规则、元素识别、拖动连发、手动撤销、练习场和升级。可设置 `TEST_EXTENSION` 指向解压后的扩展目录，或用 `TEST_PREVIOUS` 指向旧版目录进行升级测试。默认升级测试用当前源码的低版本号副本。
- `npm run package` 在 `dist/` 生成安装 ZIP、源码 ZIP 和 `SHA256SUMS.txt`。打包只读取明确列出的文件，不会执行构建。
- 维护者可运行 `npm run rules -- --update` 从上游更新快照。更新后请检查 `lists/`、[规则统计](StickBlock/filters/sources.json) 和生成文件的差异，重新运行测试。

| 路径 | 用途 |
| --- | --- |
| `StickBlock/manifest.json`、`worker.js` | 权限、网络规则、后台查询和页面间通信 |
| `content.js`、`detector.js`、`targets.js`、`picker.js` | 广告识别、目标队列、手动选择与撤销 |
| `motion.js`、`rig.js`、`effects.js`、`performer.js` | 拖动物理、Canvas 绘制、特效和时序 |
| `StickBlock/filters/`、`lists/` | 运行时规则、许可证声明和上游快照 |
| `tools/`、`tests/` | 构建打包脚本和自动化测试 |

提交问题时，请附浏览器版本、扩展版本、最小复现步骤及预期结果，先移除网址参数、个人信息与登录状态。修改生成文件时，请同时提交对应的脚本或快照。

## 授权

StickBlock 自有代码、图标和练习场按 [GNU GPL v3.0 only](LICENSE) 提供。开源版采用程序绘制和合成音效，不含影片、提取帧、原声或个人录屏。

- AdGuard 基础和中文过滤器（含 EasyList、EasyList China）：[来源及修改说明](StickBlock/filters/NOTICE.txt)，GPL v3。
- Ghostery、Remusao 和 tldts 系列库保留各自的 MPL-2.0 或 MIT 许可：[版本、源码及许可证全文](StickBlock/filters/LIBRARIES.txt)。

版本变化见 [CHANGELOG.md](CHANGELOG.md)。
