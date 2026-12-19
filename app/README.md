# Markdown 预览（独立 Android App）

不依赖 DSH Go 的独立应用：打开手机里的 `.md` / `.txt`，或粘贴、从别的应用分享文字进来，在本机 WebView 里渲染 Markdown，并可导出自包含 HTML。

- 界面：顶部是文档名与保存状态、会话和保存按钮、⋯ 菜单（打开/粘贴/新建/另存为/导出 HTML）；中间是「预览 / 编辑」分段切换；编辑时底部是横向格式栏。深色/浅色跟随系统。
- 包名：`com.dsh.mdviewer`
- 最低 Android 7.0（API 24），目标 API 33
- App 本身只用 Java + 平台 WebView + 平台文件选择器；Markdown 渲染内置了 highlight.js（BSD-3-Clause）和 KaTeX（MIT）

## 使用

- **打开文件**：系统文件选择器，选 `.md` / `.txt`（最大 512 KiB，UTF-8）。
- **粘贴**：渲染剪贴板里的 Markdown。
- **编辑 / 预览**：上方分段切换。编辑模式底部有格式工具栏（标题、粗体、斜体、代码、列表、引用、链接、表格、代码块），新建在右上角 `⋯` 菜单里。
- **保存**：写回刚打开的文件；没有可写文件时弹出系统保存框存成 `.md`。长按「保存」可另存为。
- **导出**：用一个自包含网页保存当前内容（无脚本、内联样式、深浅色自适应）。
- 自动保留草稿；有未保存修改时，退出、打开别的文件或新建前会先提醒。
- **会话**：列出 DSH Go 各个会话里助手生成/保存的 `.md` 文件（标题、所属会话、时间），点一下直接查看。第一次使用时选择 `Download/DSH-Go/dsh-md-index.json`（由本仓库 `plugin/` 的 local-markdown 插件同步生成）；之后点「会话」自动读取最新列表，列表里的「刷新」「换索引」可手动重读或换文件。
- 也支持从文件管理器「打开方式」选择本 App，或其他 App「分享」文本过来。
- 预览样式按 dsh-go 默认会话（雾蓝 / mist）对齐：页面渐变背景、16/1.65 正文、20/18/16.5/16/15/15 标题、链接和引用色、行内代码描边、圆角 14 的代码块（JetBrains Mono 13px）；代码块有语言栏、语法高亮（Mist 配色）和复制按钮；表格、任务清单、GitHub 提示块（注意/提示/重要/警告/小心）、行内与块级公式（KaTeX）都按 dsh-go 的样式显示。随系统深色模式切换。
- 局限：dsh-go 的自定义主题包、强调色、壁纸和对话字号设置读不到，只对齐默认样式；`dsh-ui` / `dsh-app` / `mermaid` 围栏只按代码块显示，原始 HTML 标签按文字显示；“存为 HTML”导出的文件仍是无脚本版本，公式显示 TeX 源码、没有语法高亮。

## 限制

- 不解析本地相对路径的图片（文件选择器只给内容，不给路径）；`data:` 图片和 `https://` 图片可显示，远程图片和链接需要联网。
- 原始 HTML 按文本显示，不执行。
- 文本上限 512 KiB；非 UTF-8 或二进制文件会提示。

## 构建

需要 Android SDK（build-tools 29.0.3，包含 aapt2 / dx / zipalign / apksigner）、JDK 与 Node 22+。仓库不含 `.android.jar`，构建时用环境变量指向 SDK 的 `android.jar`：

```sh
ANDROID_JAR=/path/to/android.jar ./build.sh
```

可选：`VERSION_NAME=1.4 VERSION_CODE=5` 改版本号；设置 `DEST_DIR=/某个目录` 时会把 APK 额外复制一份过去。

产物为 `md-preview-1.4.apk`。

## 结构

```
AndroidManifest.xml    清单：启动、打开文本文件、接收分享
src/.../MainActivity.java  打开/粘贴/导出、深色模式、JS 桥
web/markdown.js        零依赖 Markdown 解析器（与插件同源）
web/html.js            AST → 自包含 HTML（与插件同源）
web/viewer.html        WebView 查看页模板
web/vendor/            highlight.js、KaTeX（含各自许可证）
assets/fonts/          JetBrains Mono 与 KaTeX 字体
tools/make-assets.mjs  把渲染器、高亮和公式库内联进 assets/viewer.html
assets/viewer.html     构建生成的自包含查看页（不入库）
build.sh               aapt2 + javac + dx + zipalign + apksigner
```
