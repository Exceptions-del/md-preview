# local-markdown · Markdown 预览与便携导出

给 dsh-go 手机 App 用的本地小插件：在 App 原生界面里预览 Markdown，并把内容存成 `.md` 或单个自包含 HTML。整个插件只有一个目录、零 npm 依赖、无需构建，可整体拷到另一台手机继续用。

## 入口

- **长按助手回复** → 「预览 Markdown」：载入这条回复并打开预览。
- **输入框加号面板** → 「Markdown」，或在对话插件面板 / 「全部功能」里找到「Markdown 预览」。
- 面板里：
  - 粘贴或输入 Markdown（最多 2000 字），点「预览」；
  - 「选择 .md 文件」：用系统选择器选手机里的文本文件（最大 512 KiB，UTF-8）；
  - 预览按页显示（上一页 / 下一页）；
  - 「复制 Markdown」「存为 .md」「存为 HTML」。

## 同步会话里生成的 Markdown

插件会在后台扫描 `$DSH_HOME/sessions` 下所有会话的日志（按文件修改时间和大小缓存，默认每 60 秒检查一次），收集助手通过写文件、改文件、apply_patch 或「展示结果」产生的 `.md` 文件，以及 `Download/DSH-Go` 顶层的 `.md`。存在的文件会连同内容写进共享索引：

`Download/DSH-Go/dsh-md-index.json`

- 加号面板里新增「同步会话」，点一下立刻重扫（在等结果时可取消），完成后提示同步了多少个文件。
- 每个文件上限 512 KiB，最多 200 个、总内容 4 MiB；超过、已删除或不是 UTF-8 文本的文件会跳过。
- 索引只是快照，不会修改原文件；内容被复制到共享存储，方便独立 Markdown App 直接读取。
- 独立 App 的「会话」按钮读取这个索引；第一次使用时选择一次这个 JSON 文件即可。

## 导出

- 默认存到手机存储 `Download/DSH-Go/`；写不进去时依次退回 `~/Downloads` 或插件数据目录 `~/.dsh/dsh-go/markdown/exports/`。面板会显示实际路径。
- 文件名取自选中的文件名，或 `回复-日期-时间` / `markdown-日期-时间`；同名不覆盖，自动加 `-2`。
- 导出的 HTML 是**单个文件**：内联样式、无脚本、无外部依赖，自动适配深浅色和打印，离线也能打开。配色和排版按 dsh-go 默认会话样式（页面渐变、16/1.65 正文、标题 20 / 18 / 16.5 / 16 / 15、代码块 / 引用 / 表格 / 提示块），但导出文件不含脚本，代码没有语法高亮、公式显示为 TeX 源码；独立 App 内的预览才带高亮、复制和公式渲染。远程图片仍指向原地址，需要联网才能显示。

## 限制

- 原生预览按当前 App 会话的 Markdown 样式对齐：标题 h1 = 20、h2–h6 = 16、字重 600（App 只提供语义字号，h2 的 18 和 h5/h6 的 15 用 16 近似）；粗体、行内代码（等宽 + 灰底）；代码块使用 App 自带的 `codeBlock`（与会话同一套高亮、语言栏和复制按钮）；列表标记用次要色；引用画成左侧竖条 + 次要文字；表格（≤8 列）、分隔线，以及内嵌的 `data:` 图片（≤64 KiB，实际再受面板预算限制）。
- 局限：斜体和删除线只在整段都是该强调时生效，混在句子中间时按普通文字显示；链接只着主题色、暂不能点；公式、远程图片、HTML 标签不渲染。App 没有向插件视图开放会话的 Markdown 渲染器，所以无法做到逐像素一致；完整排版请「存为 HTML」。
- 不抓取远程图片；原始 HTML 一律按文本显示，不执行。
- 预览内容是内存状态，重启引擎后清空。
- 面板里粘贴的文字受 App 输入框 2000 字限制；更长的内容请选文件或长按回复。

## 安装

```sh
P="${DSH_HOME:-$HOME/.dsh}/dsh-go/plugins/local-markdown"
dsh plugin --profile web add "$P"
```

装好后在 App 里就能看到入口，不用重启。改了 `lib/` 里的代码后，需要在 App 的「引擎」页重启引擎才生效。

## 搬到另一台手机

1. 把整个 `local-markdown/` 目录（或便携 zip 解压出的目录）放到目标设备的 `$DSH_HOME/dsh-go/plugins/` 下，例如 `~/.dsh/dsh-go/plugins/local-markdown/`。
2. 在目标设备上运行：
   ```sh
   dsh plugin --profile web add "${DSH_HOME:-$HOME/.dsh}/dsh-go/plugins/local-markdown"
   ```
3. 打开 App，检查「加号 → Markdown」和长按回复菜单。

迁移不需要 npm install，也不依赖其他插件。卸载：

```sh
dsh plugin --profile web remove local-markdown
```

卸载后再自行删除目录即可。

## 在电脑上导出 HTML

`tools/export.mjs` 只用 Node 内置模块，不需要 DSH：

```sh
node tools/export.mjs note.md -o note.html
```

默认输出到输入文件旁边的同名 `.html`；目标已存在时加 `--force` 覆盖。导出的文件与 App 里「存为 HTML」是同一个渲染器生成的。

## 自检与测试

```sh
node --test test/*.test.mjs
node "${DSH_HOME:-$HOME/.dsh}/skills/dsh-go-plugin/kit/bin/check.mjs" "$PWD" --load
```

## 文件结构

```
package.json        清单（dshGo 贡献项、能力）
cordis.patch.yml    组合包补丁
lib/index.js        插件入口：处理函数、面板、导出动作
lib/markdown.js     零依赖 Markdown 解析器（AST）
lib/native.js       AST → 原生视图，分页与预算控制
lib/html.js         AST → 自包含 HTML
lib/files.js        导出目录选择、文件名净化、去重写入
tools/export.mjs    命令行导出 HTML
test/               node --test 单元测试
```
