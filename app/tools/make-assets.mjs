// 把解析器、HTML 渲染器、highlight.js、KaTeX 内联进查看页，生成 assets/viewer.html。
// 纯 Node 内置模块；由 build.sh 在打包前调用。
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (relative) => readFileSync(path.join(root, relative), 'utf8')

function strip(relative) {
  const source = read(relative)
    .replace(/^import[ \t]+.*$/gm, '')
    .replace(/^export[ \t]+/gm, '')
  if (/^\s*(?:import|export)\s/m.test(source)) {
    throw new Error(`${relative} 里还有未处理的模块语句`)
  }
  return source
}

const markdown = strip('web/markdown.js')
const html = strip('web/html.js')
const template = read('web/viewer.html')
const parts = {
  '/*__KATEX_CSS__*/': read('web/vendor/katex.css'),
  '/*__HIGHLIGHT__*/': read('web/vendor/hljs.js'),
  '/*__KATEX__*/': read('web/vendor/katex.js'),
  '/*__RENDERER__*/': `${markdown}\n${html}`,
}
let output = template
for (const [key, value] of Object.entries(parts)) {
  if (!output.includes(key)) throw new Error(`web/viewer.html 缺少 ${key} 占位`)
  output = output.replace(key, () => value)
}
if (/\/\*__[A-Z_]+__\*\//.test(output)) throw new Error('assets 里还有未替换的占位')
writeFileSync(path.join(root, 'assets', 'viewer.html'), output, 'utf8')
console.log(`assets/viewer.html ${output.length} bytes`)
