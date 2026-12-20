/* 苜苜 · 离线手账
 * 网络优先：在线时总是拿到最新页面和脚本，并在后台更新缓存；
 * 断网时回退到上一次成功加载的版本，已保存的记录仍可查看和编辑。
 * 发布新版本时只需修改 VERSION，激活阶段会自动清理旧缓存。
 */
'use strict';

const VERSION = 'v1.5.2';
const PRECACHE = 'mumu-precache-' + VERSION;
const RUNTIME = 'mumu-runtime-' + VERSION;
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/css/styles.css',
  './assets/css/theme-v2.css',
  './assets/js/data.js',
  './assets/js/logic.js',
  './assets/js/coach.js',
  './assets/js/climate.js',
  './assets/js/auth.js',
  './assets/js/icons.js',
  './assets/js/app.js',
  './assets/img/favicon.svg',
  './assets/img/hero-garden.svg',
  './assets/img/hero-rabbit.svg',
  './assets/img/rabbit-apricot.svg',
  './assets/img/rabbit-sage.svg',
  './assets/img/photo-missing.svg',
  './assets/img/album-apple.svg',
  './assets/img/album-bowl.svg',
  './assets/img/album-dandelion.svg',
  './assets/img/album-haycake.svg',
  './assets/img/album-rain.svg',
  './assets/img/album-sun.svg',
  './assets/img/icon-192.png',
  './assets/img/icon-512.png',
  './assets/img/icon-maskable-512.png',
  './assets/img/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(PRECACHE)
      .then(function (cache) { return cache.addAll(CORE_ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (key) {
          return (key.indexOf('mumu-precache-') === 0 || key.indexOf('mumu-runtime-') === 0) && key !== PRECACHE && key !== RUNTIME;
        }).map(function (key) { return caches.delete(key); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  let url;
  try { url = new URL(request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/docs/') !== -1 || url.pathname.indexOf('/tests/') !== -1) return;
  event.respondWith(networkFirst(request));
});

async function networkFirst(request) {
  const isNavigation = request.mode === 'navigate';
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok && fresh.type === 'basic') {
      const runtime = await caches.open(RUNTIME);
      await runtime.put(request, fresh.clone());
    }
    return fresh;
  } catch (err) {
    const runtime = await caches.open(RUNTIME);
    let cached = await runtime.match(request, { ignoreSearch: true });
    if (!cached) cached = await caches.match(request, { ignoreSearch: true });
    if (!cached && isNavigation) {
      cached = await caches.match('./index.html');
      if (!cached) cached = await caches.match('./');
    }
    if (cached) return cached;
    return new Response('离线状态下暂时找不到这个资源。已保存的手账数据不受影响，请恢复网络后再试。', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}
