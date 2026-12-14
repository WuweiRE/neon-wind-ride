import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const templatePath = resolve(root, 'src/index.template.html');
const entry = resolve(root, 'src/main.js');
const outputPath = resolve(root, 'index.html');

const result = await esbuild.build({
  entryPoints: [entry],
  absWorkingDir: root,
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  charset: 'utf8',
  write: false,
  legalComments: 'none',
  banner: {
    js: '/*!\n' + (await readFile(resolve(root,'node_modules/three/LICENSE'),'utf8')).trim() + '\n*/\n/*! 霓虹追风 · 原创实时三维骑行游戏 | 运行时依赖 three.js r187 (MIT)，许可见 THIRD_PARTY_LICENSES.md */'
  },
  logLevel: 'info'
});

let js = result.outputFiles[0].text;
js = js.replace(/<\/script/gi, '<\\/script');
const template = await readFile(templatePath, 'utf8');
if (!template.includes('<!--APP_BUNDLE-->')) {
  throw new Error('模板缺少 APP_BUNDLE 占位符');
}
// 使用函数替换，避免 JavaScript 代码里的 `$&` 被 String.replace
// 当作替换模式，意外把占位符注入打包脚本。
const html = template.replace(
  '<!--APP_BUNDLE-->',
  () => `<script id="neon-chase-bundle">\n${js}\n</script>`
);
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, html, 'utf8');
const kb = Buffer.byteLength(html) / 1024;
console.log(`index.html 已生成：${kb.toFixed(1)} KiB（含 three.js 与全部游戏代码）`);
