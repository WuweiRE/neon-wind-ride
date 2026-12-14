import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFile(resolve(root, p), 'utf8');
const exists = async (p) => {
  try { await stat(resolve(root, p)); return true; } catch { return false; }
};

const requiredFiles = [
  'index.html', 'README.md', 'THIRD_PARTY_LICENSES.md',
  'src/main.js', 'src/game.js', 'src/config.js', 'src/sim.js', 'src/track.js',
  'src/sky.js', 'src/environment.js', 'src/rider.js', 'src/dragon.js',
  'src/effects.js', 'src/audio.js', 'src/utils.js', 'src/merge.js', 'src/index.template.html',
  'tests/flower-construction.test.mjs', 'tests/canvas-mock.mjs'
];
for (const file of requiredFiles) assert.ok(await exists(file), `缺少 ${file}`);

// 以生产构建参数做一次无写入编译，确认 import 图与语法完整。
const build = await esbuild.build({
  entryPoints: [resolve(root, 'src/main.js')],
  absWorkingDir: root,
  bundle: true, minify: true, format: 'iife', target: ['es2020'],
  charset: 'utf8', write: false, legalComments: 'none', logLevel: 'silent'
});
assert.ok(build.outputFiles[0].text.length > 100000, 'bundle 异常偏小');

const html = await read('index.html');
const js = await read('src/main.js');
assert.ok(html.includes('<title>霓虹追风'), 'HTML 标题不含中文名');
assert.ok(html.includes('id="neon-chase-bundle"'), '未内联游戏 bundle');
const inlineMatch = html.match(/<script id="neon-chase-bundle">\n([\s\S]*?)\n<\/script>/);
assert.ok(inlineMatch, '无法提取内联 bundle');
assert.ok(!inlineMatch[1].includes('<!--APP_BUNDLE-->'), '占位符泄漏进 bundle');
assert.doesNotThrow(() => new Function(inlineMatch[1]), '内联 bundle 语法非法');
assert.ok(html.includes('neon-chase-game') || html.length > 300000);
assert.ok(!/<script[^>]+src=/i.test(html), 'index.html 不应有外部脚本');
assert.ok(!/<link[^>]+href=/i.test(html), 'index.html 不应有外部样式/字体');
const urlAudit = html.replace(/https?:\/\/www\.w3\.org\/[^"'\s]+/g, '');
assert.ok(!/https?:\/\/[^\s"'<>]+/i.test(urlAudit), '不应有网络资源 URL');
assert.ok(!/\/Users\/|\/home\/|[A-Z]:\\\\Users/i.test(html), '不应混入本机绝对路径');
assert.ok(!/original\//.test(html), 'index.html 不应引用 original/');
assert.ok(!/SUNWIND|Sunwind|sunwind/.test(html), '不得使用参考作英文品牌');
assert.ok(!/<video|<source|\.mp4|\.webm/i.test(html), '不得使用预录视频');
assert.ok(!/<img\b/i.test(html), '不得使用外部/静帧图片');
const requiredIds = [
  'game-canvas', 'speedValue', 'speedArc', 'timerValue', 'coreCount', 'minimap',
  'startHint', 'result', 'resultGrade', 'btnView', 'btnReset', 'btnSound', 'btnAgain'
];
for (const id of requiredIds) assert.ok(html.includes(`id="${id}"`), `缺少 UI #${id}`);
assert.ok(/class="touch-controls"/.test(html), '缺少触控层');
assert.ok(/data-action="throttle"/.test(html), '缺少触控油门');
assert.ok(/data-action="brake"/.test(html), '缺少触控刹车');
assert.ok(/data-action="left"/.test(html), '缺少左转');
assert.ok(/data-action="right"/.test(html), '缺少右转');
assert.ok(html.includes('KM/H'), '缺少实时速度单位');

const sourceChecks = {
  'src/game.js': ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyV', 'KeyR', 'stepRide', 'UnrealBloomPass', 'touchPointers'],
  'src/merge.js': ['mergeStaticMeshes', 'mergeGeometries'],
  'src/rider.js': ['scarf.update', 'wheelSpin', 'frontSteer', '外卖箱', '霓虹速运'],
  'src/environment.js': ['Reflector', 'NeonSunflowerField', 'CoolantWetland', '新奥蕾莉亚'],
  'src/dragon.js': ['DataDragon', 'headDirection', 'pearlRoot'],
  'src/sim.js': ['brake', 'maxLateral', 'computeResult']
};
for (const [file, needles] of Object.entries(sourceChecks)) {
  const text = await read(file);
  for (const needle of needles) assert.ok(text.includes(needle), `${file} 缺少 ${needle}`);
}
const license = await read('THIRD_PARTY_LICENSES.md');
assert.ok(license.includes('three.js') && license.includes('esbuild'));
assert.ok(license.includes('MIT'));
assert.ok(!/\/Users\//.test(license));

const bytes = Buffer.byteLength(html);
assert.ok(bytes > 550000 && bytes < 1400000, `index.html 大小异常：${bytes}`);
console.log(`VALIDATION_OK files=${requiredFiles.length} bundle=${(build.outputFiles[0].text.length / 1024).toFixed(1)}KiB html=${(bytes / 1024).toFixed(1)}KiB`);
