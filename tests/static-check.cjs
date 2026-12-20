'use strict';

// 零依赖静态检查：供本地与 GitHub Actions 使用，不需要安装 npm 包。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const checks = [];
function ok(condition, message) {
  if (!condition) throw new Error('静态检查失败：' + message);
  checks.push(message);
}
function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}
function exists(rel) {
  return fs.existsSync(path.join(root, rel));
}

// 1. PWA 清单与其中的图标/快捷方式
const manifest = JSON.parse(read('manifest.webmanifest'));
ok(manifest.name && manifest.short_name && manifest.start_url === './#/today', 'manifest 名称与入口');
ok(manifest.display === 'standalone' && manifest.theme_color && manifest.background_color, 'manifest 显示模式与主题色');
ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3, 'manifest 图标列表');
for (const icon of manifest.icons) ok(exists(icon.src), 'manifest 图标存在：' + icon.src);
ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 4, 'manifest 快捷方式');
for (const shortcut of manifest.shortcuts) {
  ok(shortcut.url && shortcut.url.startsWith('./#/'), '快捷方式为应用内相对路径：' + shortcut.name);
  for (const icon of shortcut.icons || []) ok(exists(icon.src), '快捷方式图标存在：' + icon.src);
}

// 2. Service Worker 缓存列表与版本
const sw = read('sw.js');
const versionMatch = sw.match(/const VERSION = '([^']+)'/);
ok(versionMatch && versionMatch[1], 'sw.js 声明 VERSION');
const version = versionMatch[1];
const coreMatch = sw.match(/const CORE_ASSETS = \[([\s\S]*?)\];/);
ok(coreMatch, 'sw.js 声明 CORE_ASSETS');
const assets = [...coreMatch[1].matchAll(/'([^']+)'/g)].map((item) => item[1]);
ok(assets.length >= 20, '预缓存资源数量');
for (const asset of assets) {
  if (asset === './') continue;
  ok(asset.startsWith('./'), '预缓存使用相对路径：' + asset);
  ok(exists(asset.slice(2)), '预缓存资源存在：' + asset);
}

// 3. index.html 的本地资源引用与统一版本参数
const html = read('index.html');
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((item) => item[1]);
for (const ref of refs) {
  if (/^(https?:|mailto:|tel:|#|data:)/.test(ref)) continue;
  const clean = ref.split(/[?#]/)[0];
  if (clean) ok(exists(clean), 'index.html 引用存在：' + ref);
}
const versionRefs = [...html.matchAll(/\?v=([^"'&]+)/g)].map((item) => item[1]);
ok(versionRefs.length >= 5, 'index.html 为脚本与主题样式带版本参数');
ok(versionRefs.every((item) => item.replace(/^v/, '') === version.replace(/^v/, '')), 'index.html 版本参数与 sw.js VERSION 一致（' + version + '）');

// 4. 所有 JavaScript（含 Service Worker）语法检查
const scripts = ['sw.js'];
for (const name of fs.readdirSync(path.join(root, 'assets', 'js'))) {
  if (name.endsWith('.js')) scripts.push(path.join('assets', 'js', name));
}
for (const rel of scripts) {
  let parsed = true;
  try {
    new vm.Script(read(rel), { filename: rel });
  } catch (error) {
    parsed = false;
    console.error(String(error));
  }
  ok(parsed, '语法检查通过：' + rel);
}

// 5. 必要文档与截图资产
for (const rel of ['README.md', 'LICENSE', '.nojekyll', 'docs/ARCHITECTURE.md', 'docs/ROADMAP.md']) {
  ok(exists(rel), '项目文件存在：' + rel);
}
for (const name of ['01-today.png', '02-weight.png', '03-feeding.png', '04-food-lab.png', '05-health.png', '06-album.png', '07-reminders.png', '08-coach.png', '09-switch.png', '10-auth.png', '11-temperature.png', '12-mobile.png']) {
  ok(exists(path.join('docs', 'screenshots', name)), '文档截图存在：' + name);
}

console.log(`静态检查通过：${checks.length} 项断言；PWA 版本 ${version}，预缓存 ${assets.length} 个入口。`);
