# Third-Party Notices / 第三方组件

本项目内置了以下第三方组件，它们各自保留原有许可证：

| 组件 | 版本 | 用途 | 许可证 | 许可证文本 |
|---|---|---|---|---|
| highlight.js | 11.13.0 | 代码语法高亮 | BSD-3-Clause | [licenses/highlight.js-LICENSE.txt](licenses/highlight.js-LICENSE.txt) |
| KaTeX（含字体） | 0.19.1 | 数学公式渲染 | MIT | [licenses/KaTeX-LICENSE.txt](licenses/KaTeX-LICENSE.txt) |
| JetBrains Mono | 2020 版字体文件 | 代码等宽字体 | SIL Open Font License 1.1 | [licenses/JetBrainsMono-OFL.txt](licenses/JetBrainsMono-OFL.txt) |

- highlight.js 与 KaTeX 以压缩后的分发文件形式放在 `app/web/vendor/`，随 `app/tools/make-assets.mjs` 内联进查看页。
- KaTeX 使用的 woff2 字体文件来自 KaTeX 发行包，放在 `app/assets/fonts/`。
- JetBrains Mono 字体文件来自 dsh-go 项目打包的字体资源，许可证文本随字体一同保存。

本项目自身代码按 MIT 许可证发布，见 [LICENSE](LICENSE)。
