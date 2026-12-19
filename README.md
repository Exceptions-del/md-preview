# md-preview · Markdown 预览与编写

一个不依赖 DSH 的 Android Markdown 阅读 / 编写 App，外加一个可选的 DSH Go 插件：用浏览器级别的渲染展示 Markdown，同时把 DSH Go 各个会话生成的 `.md` 文件集中到一个列表里直接查看。

> **AI 编写声明**：本项目代码由 AI 编写，详见 [AI-NOTICE.md](AI-NOTICE.md)。

## 下载 APK

已发布版本见 [Releases](https://github.com/Exceptions-del/md-preview/releases)。当前最新：[v1.4 APK](https://github.com/Exceptions-del/md-preview/releases/download/v1.4/md-preview-1.4.apk)。

## 组成

| 目录 | 内容 |
|---|---|
| [`app/`](app/) | 独立 Android App（Java + 平台 WebView，目标 API 33，最低 Android 7.0） |
| [`plugin/`](plugin/) | DSH Go 原生插件 `local-markdown`：预览助手回复、导出 HTML、把各会话生成的 `.md` 同步成索引 |

## 功能

**Android App**

- 打开 `.md` / `.txt`（系统文件选择器、其他应用「打开方式」、分享文本）
- 粘贴剪贴板里的 Markdown 直接预览
- 编写 Markdown：预览 / 编辑分段切换、底部格式栏（标题、粗体、斜体、代码、列表、引用、链接、表格、代码块）、保存与另存为、草稿恢复、未保存提醒
- 导出自包含 HTML（无脚本、内联样式、深浅色自适应、可打印）
- 预览样式按 dsh-go 默认会话样式对齐：渐变背景、字体与字号、代码块（JetBrains Mono、语法高亮 Mist 配色、语言栏、复制）、表格、引用、任务清单、GitHub 提示块、KaTeX 行内与块级公式
- 「会话」列表：查看由 DSH Go 插件同步来的各会话 `.md`（标题、所属会话、时间）

**DSH Go 插件（可选）**

- 长按助手回复 → 「预览 Markdown」
- 输入框加号面板 → 「Markdown」：粘贴、选 `.md` 文件、分页预览、复制 / 存为 `.md` / 存为 HTML
- 「同步会话」：扫描 `$DSH_HOME/sessions` 下所有会话日志，收集助手写出的 `.md` 和共享目录顶层的 `.md`，生成 `Download/DSH-Go/dsh-md-index.json`

## 构建 App

需要：

- JDK（`javac`、`keytool`）
- Android SDK，`build-tools/29.0.3`（`aapt2`、`dx`、`zipalign`、`apksigner`）以及 SDK 的 `android.jar`
- Node 22+（用于把渲染器、highlight.js、KaTeX 内联进查看页）

```sh
cd app
ANDROID_JAR=/path/to/android/android.jar ./build.sh
```

产物是 `md-preview-<版本>.apk`。可选环境变量：

- `VERSION_NAME=1.4`、`VERSION_CODE=5`：改版本
- `DEST_DIR=/some/dir`：构建后额外复制一份 APK 到该目录
- 首次构建会在 `app/` 下生成 `mdviewer.keystore`（签名密钥）。**不要把这个密钥提交或公开**，已加入 `.gitignore`

本仓库不包含 `.android.jar`、APK 和签名密钥。

## 安装 DSH Go 插件

```sh
P="<仓库路径>/plugin"
dsh plugin --profile web add "$P"
```

装好后无需重启即可在 App 里看到入口；修改 `plugin/lib/` 后需要在 DSH Go 的「引擎」页重启引擎。

插件默认把导出文件和会话索引写到 `Download/DSH-Go/`（写不进去时退回 `~/Downloads` 或 `~/.dsh/dsh-go/markdown/exports/`）。

## 让 App 读取会话列表

1. 在 DSH Go 的加号面板点一次「同步会话」（或等插件后台自动同步，默认每 60 秒检查一次）
2. 安装并打开 App，点顶栏「会话」
3. 第一次选择 `Download/DSH-Go/dsh-md-index.json`（系统文件选择器，选一次后会记住）
4. 列表里点条目即可预览；「刷新」「换索引」可手动重读

索引是快照：每个文件最大 512 KiB、最多 200 个、总内容 4 MiB；内容会复制到共享存储，原文件不会被修改。同步逻辑在 [plugin/lib/sessions.js](plugin/lib/sessions.js)。

## 测试

```sh
cd plugin
node --test test/*.test.mjs
```

插件自带检查器（如果安装了 dsh-go-plugin 技能）：

```sh
node "${DSH_HOME:-$HOME/.dsh}/skills/dsh-go-plugin/kit/bin/check.mjs" "$PWD" --load
```

App 没有自动化测试；前端脚本在构建时由 `app/tools/make-assets.mjs` 生成到 `app/assets/viewer.html`。

## 已知限制

- 读不到 dsh-go 的自定义主题包、强调色、壁纸和「对话字号」，所以预览只对齐默认雾蓝主题；深色模式跟随系统
- `dsh-ui` / `dsh-app` / `mermaid` 围栏只显示为代码块，原始 HTML 标签按文字显示
- 导出的 HTML 没有脚本：不含语法高亮，公式显示 TeX 源码
- App 中 `.md` 相对路径的本地图片无法解析，`data:` 与 `https://` 图片可用
- 两个项目都未经过完整的真机测试；使用前请自行验证

## 目录结构

```
app/                      独立 Android App
  src/.../MainActivity.java
  web/                    解析器、HTML 渲染器、查看页模板、vendor 库
  assets/fonts/           JetBrains Mono 与 KaTeX 字体
  tools/make-assets.mjs   把前端资源内联成 assets/viewer.html
  build.sh                aapt2 + javac + dx + zipalign + apksigner
plugin/                   DSH Go 插件 local-markdown
  lib/                    入口、解析器、原生视图、HTML、会话扫描
  test/                   node --test 单元测试
  tools/export.mjs        命令行导出 HTML
licenses/                 第三方许可证全文
samples/demo.md           功能演示用 Markdown
```

## 第三方组件

- [highlight.js](https://highlightjs.org/) 11.13.0 — BSD-3-Clause
- [KaTeX](https://katex.org/) 0.19.1 — MIT（含其 woff2 字体）
- [JetBrains Mono](https://www.jetbrains.com/lp/mono/) — SIL Open Font License 1.1

许可证全文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [`licenses/`](licenses/)。

## 许可证

本项目按 [MIT License](LICENSE) 发布。代码由 AI 编写，声明见 [AI-NOTICE.md](AI-NOTICE.md)。
