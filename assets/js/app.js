/* 苜苜 · 科学养兔手账 —— 应用层（状态、视图、交互）
 * 单页应用，无第三方依赖；数据只保存在当前浏览器本地。
 */
(function () {
  'use strict';

  const D = window.BunnyData;
  const L = window.BunnyLogic;
  const C = window.BunnyCoach;
  const T = window.BunnyClimate;
  const A = window.BunnyAuth;
  const ICONS = window.BunnyIcons.paths;
  const STORAGE_KEY = 'mumu-rabbit-care-v1';
  const WELCOME_KEY = 'mumu-welcomed-v1';
  const GUEST_FLAG = 'mumu-guest-mode-v1';
  const DB_NAME = 'mumu-rabbit-care';
  const DB_STORE = 'media';
  const PHOTO_TAGS = ['第一次', '里程碑', '日常', '干饭', '撒欢', '睡颜', '健康'];
  const RABBIT_THEMES = {
    apricot: { label: '杏桃', color: '#D8996C' },
    sage: { label: '鼠尾草', color: '#7E9A76' },
    sky: { label: '雾蓝', color: '#82A4B4' },
    plum: { label: '梅子', color: '#A68A9E' }
  };
  const STATUS_META = {
    growing: { label: '正在长大', tone: 'good', icon: 'trendUp' },
    steady: { label: '平稳', tone: 'good', icon: 'check' },
    loss: { label: '需要留意', tone: 'warn', icon: 'trendDown' },
    gain: { label: '增长较快', tone: 'warn', icon: 'trendUp' }
  };
  const MIME_BY_EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

  /* ------------------------------------------------------------------ *
   * 基础工具
   * ------------------------------------------------------------------ */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function icon(name, cls) {
    const path = ICONS[name] || '';
    return '<svg class="icon' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + path + '</svg>';
  }
  function greetWord(hour) {
    if (hour < 5) return '夜深了';
    if (hour < 11) return '早上好';
    if (hour < 14) return '中午好';
    if (hour < 18) return '下午好';
    return '晚上好';
  }
  function kgText(n) {
    if (n == null || !isFinite(Number(n))) return '—';
    return (Math.round(Number(n) * 100) / 100).toFixed(2);
  }
  function signedKg(n) {
    if (n == null || !isFinite(Number(n))) return '—';
    const v = Math.round(Number(n) * 1000) / 1000;
    return (v >= 0 ? '+' : '') + Math.round(v * 1000) + ' g';
  }
  function signedPct(n) {
    if (n == null || !isFinite(Number(n))) return '';
    return '(' + (Number(n) >= 0 ? '+' : '') + Number(n).toFixed(1) + '%)';
  }
  function fullDate(iso) {
    const d = L.fromISO(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · ' + L.weekdayShort(iso);
  }
  function cnDate(iso) {
    const d = L.fromISO(iso);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  }
  function newId(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }
  function debounce(fn, wait) {
    let t = 0;
    return function () { const args = arguments; clearTimeout(t); t = setTimeout(() => fn.apply(null, args), wait); };
  }
  function plural(n, unit) { return n + ' ' + unit; }

  /* ------------------------------------------------------------------ *
   * 状态与本地持久化
   * ------------------------------------------------------------------ */
  function storageKeyFor(owner) {
    return owner === 'guest' ? STORAGE_KEY : STORAGE_KEY + ':' + owner;
  }
  function dbNameFor(owner) {
    return owner === 'guest' ? DB_NAME : DB_NAME + ':' + owner.replace(/[^a-z0-9_-]/gi, '-');
  }
  let currentOwner = 'guest';
  let storageKey = STORAGE_KEY;
  let dbName = DB_NAME;
  let authVisible = false;
  let authDraft = { tab: 'login', name: '' };
  let authError = '';
  let guestMode = false;

  function loadInitialState(owner) {
    try {
      const raw = localStorage.getItem(storageKeyFor(owner || 'guest'));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.empty === true && Array.isArray(parsed.rabbits) && !parsed.rabbits.length) return blankState();
        const checked = L.validateBackup(parsed);
        if (checked.ok) return checked.state;
      }
    } catch (err) { console.warn('读取本地数据失败，已载入示例数据。', err); }
    return (owner || 'guest') === 'guest' ? L.seedState() : blankState();
  }
  function blankState() {
    return { version: L.APP_VERSION, empty: true, activeRabbitId: null, rabbits: [], weights: [], reminders: [], reminderLogs: {}, checkins: {}, foods: [], album: [], foodSwitches: [], dailyChecks: [], climateLogs: [], settings: { notifications: true } };
  }
  let state = blankState();
  let media = {};              // key -> dataURL，持久化在 IndexedDB
  let dbAvailable = true;
  let dbPromise = null;

  function switchOwnerData(owner) {
    currentOwner = owner || 'guest';
    storageKey = storageKeyFor(currentOwner);
    dbName = dbNameFor(currentOwner);
    try { if (dbPromise) dbPromise.then(db => { try { db.close(); } catch (err) { /* ignore */ } }).catch(() => {}); } catch (err) { /* ignore */ }
    dbPromise = null;
    dbAvailable = true;
    media = {};
    state = loadInitialState(currentOwner);
    healthCategory = '全部'; foodFilter = 'all'; albumFilter = '全部'; albumView = 'grid'; calcSelectedFood = null;
    triageSelected = new Set(); currentLightboxId = null; coachDraftKey = ''; coachDate = ''; coachEditing = false; coachDraft = {}; coachDraftNote = ''; photoDraft = null;
  }

  function saveState() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch (err) {
      toast('保存失败：浏览器存储空间可能已满，请先导出备份并清理照片。');
      console.warn('保存状态失败', err);
    }
  }
  function getActive() {
    return state.rabbits.find(r => r.id === state.activeRabbitId) || state.rabbits[0] || null;
  }
  function getWeightsFor(rabbitId) { return L.sortedWeights(state.weights, rabbitId); }

  function openDb() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB 不可用'));
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        let req;
        try { req = indexedDB.open(dbName, 1); } catch (err) { reject(err); return; }
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
        req.onblocked = () => reject(new Error('IndexedDB 被占用'));
      });
    }
    return dbPromise;
  }
  async function loadMediaFromDb() {
    try {
      const db = await openDb();
      const tx = db.transaction(DB_STORE, 'readonly');
      const store = tx.objectStore(DB_STORE);
      const keysReq = store.getAllKeys();
      const valsReq = store.getAll();
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
      const next = {};
      (keysReq.result || []).forEach((k, i) => { if (valsReq.result && valsReq.result[i]) next[k] = valsReq.result[i]; });
      // 保留本次会话中在数据库加载前已写入内存的照片
      media = Object.assign({}, next, media);
    } catch (err) {
      dbAvailable = false;
      console.warn('IndexedDB 不可用，照片仅保存在本次会话内存中，可通过导出备份保存。', err);
    }
  }
  async function dbPutMedia(key, dataUrl) {
    media[key] = dataUrl;
    if (!dbAvailable) return;
    try {
      const db = await openDb();
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(dataUrl, key);
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
    } catch (err) { dbAvailable = false; console.warn('照片未能写入 IndexedDB，仅保存在当前会话内存。', err); }
  }
  async function dbDeleteMedia(key) {
    delete media[key];
    if (!dbAvailable) return;
    try {
      const db = await openDb();
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(key);
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
    } catch (err) { console.warn('删除 IndexedDB 照片失败', err); }
  }
  async function dbReplaceMedia(map) {
    media = Object.assign({}, map || {});
    if (!dbAvailable) return;
    try {
      const db = await openDb();
      const tx = db.transaction(DB_STORE, 'readwrite');
      const store = tx.objectStore(DB_STORE);
      store.clear();
      Object.keys(media).forEach(k => store.put(media[k], k));
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
    } catch (err) { dbAvailable = false; console.warn('写入 IndexedDB 失败，已保留内存中的照片。', err); }
  }
  function photoSrc(photo) {
    if (!photo) return 'assets/img/photo-missing.svg';
    if (String(photo.img || '').startsWith('idb:')) return media[photo.img.slice(4)] || 'assets/img/photo-missing.svg';
    return photo.img || 'assets/img/photo-missing.svg';
  }
  function rabbitImage(rabbit) {
    const theme = rabbit && rabbit.theme;
    return (theme === 'sage' || theme === 'plum') ? 'assets/img/rabbit-sage.svg' : 'assets/img/rabbit-apricot.svg';
  }

  /* ------------------------------------------------------------------ *
   * 轻提示、弹窗、确认框
   * ------------------------------------------------------------------ */
  let toastTimer = 0;
  function toast(message) {
    const root = $('#toastRoot');
    if (!root) return;
    root.innerHTML = '<div class="toast" role="status">' + icon('check') + '<span>' + esc(message) + '</span></div>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      const el = $('.toast', root);
      if (el) el.classList.add('is-leaving');
      setTimeout(() => { if (root.firstElementChild === el) root.innerHTML = ''; }, 260);
    }, 2800);
  }
  function syncBodyLock() {
    document.body.classList.toggle('overlay-open', !!($('#modalRoot') && $('#modalRoot').innerHTML) || !!($('#lightboxRoot') && $('#lightboxRoot').innerHTML));
  }
  function openModal(html, options) {
    options = options || {};
    const root = $('#modalRoot');
    root.innerHTML = '<div class="modal-backdrop" data-backdrop="1"><section class="modal-panel ' + (options.size || 'modal-md') + '" role="dialog" aria-modal="true" aria-labelledby="modalTitle">' + html + '</section></div>';
    syncBodyLock();
    setTimeout(() => {
      const panel = $('.modal-panel', root);
      if (!panel) return;
      const first = panel.querySelector('[autofocus]') || panel.querySelector('input:not([type=hidden]):not([type=file]), select, textarea, button:not(.modal-close)') || panel.querySelector('button');
      if (first) { try { first.focus({ preventScroll: true }); } catch (err) { first.focus(); } }
    }, 40);
  }
  function closeModal() {
    const root = $('#modalRoot');
    if (root) root.innerHTML = '';
    confirmCallback = null;
    syncBodyLock();
  }
  function modalHead(eyebrow, title) {
    return '<div class="modal-head"><div>' + (eyebrow ? '<p class="modal-eyebrow">' + esc(eyebrow) + '</p>' : '') +
      '<h2 id="modalTitle">' + esc(title) + '</h2></div><button type="button" class="icon-btn modal-close" data-action="close-modal" aria-label="关闭弹窗">' + icon('close') + '</button></div>';
  }
  let confirmCallback = null;
  function openConfirm(opts) {
    confirmCallback = opts.onConfirm || null;
    openModal(
      '<div class="confirm-body"><span class="confirm-mark tone-' + (opts.tone || 'warn') + '">' + icon(opts.tone === 'danger' ? 'alert' : 'info') + '</span>' +
      '<h2 id="modalTitle">' + esc(opts.title) + '</h2><p>' + esc(opts.text) + '</p></div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="cancel-confirm">再想想</button>' +
      '<button type="button" class="btn ' + (opts.tone === 'danger' ? 'btn-danger' : 'btn-primary') + '" data-action="confirm-modal">' + esc(opts.confirmLabel || '确认') + '</button></div>',
      { size: 'modal-sm' }
    );
  }

  /* ------------------------------------------------------------------ *
   * 折线图（纯 SVG，无图表库）
   * ------------------------------------------------------------------ */
  function chartPoints(records, width, height, padX, padY) {
    const list = records || [];
    if (!list.length) return { points: [], min: 0, max: 0, yMin: 0, yMax: 1 };
    const values = list.map(r => Number(r.weightKg));
    const min = Math.min.apply(null, values), max = Math.max.apply(null, values);
    const span = max - min;
    const margin = span > 0 ? span * 0.22 : Math.max(max * 0.025, 0.08);
    const yMin = Math.max(0, min - margin), yMax = max + margin;
    const innerW = width - padX * 2, innerH = height - padY * 2;
    const points = list.map((r, i) => ({
      x: list.length === 1 ? width / 2 : padX + (i / (list.length - 1)) * innerW,
      y: padY + (1 - (Number(r.weightKg) - yMin) / (yMax - yMin)) * innerH,
      record: r
    }));
    return { points, min, max, yMin, yMax };
  }
  function smoothPath(points) {
    if (!points.length) return '';
    if (points.length === 1) return 'M ' + points[0].x.toFixed(1) + ' ' + points[0].y.toFixed(1);
    let d = 'M ' + points[0].x.toFixed(1) + ' ' + points[0].y.toFixed(1);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const cx = ((a.x + b.x) / 2).toFixed(1);
      d += ' C ' + cx + ' ' + a.y.toFixed(1) + ', ' + cx + ' ' + b.y.toFixed(1) + ', ' + b.x.toFixed(1) + ' ' + b.y.toFixed(1);
    }
    return d;
  }
  function sparklineSVG(records) {
    const w = 260, h = 82, padX = 10, padY = 14;
    const geo = chartPoints(records, w, h, padX, padY);
    if (!geo.points.length) return '';
    const line = smoothPath(geo.points);
    const last = geo.points[geo.points.length - 1];
    const area = geo.points.length > 1 ? line + ' L ' + last.x.toFixed(1) + ' ' + (h - 4) + ' L ' + geo.points[0].x.toFixed(1) + ' ' + (h - 4) + ' Z' : '';
    return '<svg class="sparkline" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="近期体重趋势">' +
      '<defs><linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D98A9D" stop-opacity=".28"/><stop offset="1" stop-color="#D98A9D" stop-opacity="0"/></linearGradient></defs>' +
      (area ? '<path d="' + area + '" fill="url(#sparkFill)"/>' : '') +
      '<path class="spark-line" d="' + line + '" fill="none"/>' +
      '<circle class="spark-dot-halo" cx="' + last.x.toFixed(1) + '" cy="' + last.y.toFixed(1) + '" r="8"/>' +
      '<circle class="spark-dot" cx="' + last.x.toFixed(1) + '" cy="' + last.y.toFixed(1) + '" r="4"/></svg>';
  }
  function weightChartSVG(records) {
    const w = 720, h = 292, padL = 58, padR = 28, padT = 28, padB = 46;
    const geo = chartPoints(records, w, h, padL, padT);
    geo.points.forEach(p => { p.y = padT + (1 - (Number(p.record.weightKg) - geo.yMin) / (geo.yMax - geo.yMin)) * (h - padT - padB); });
    const pts = geo.points;
    const line = smoothPath(pts);
    const last = pts[pts.length - 1], first = pts[0];
    const baseY = h - padB;
    const area = pts.length > 1 ? line + ' L ' + last.x.toFixed(1) + ' ' + baseY + ' L ' + first.x.toFixed(1) + ' ' + baseY + ' Z' : '';
    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const val = geo.yMax - (geo.yMax - geo.yMin) * (i / 4);
      const y = padT + (h - padT - padB) * (i / 4);
      grid += '<line class="chart-grid" x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + y.toFixed(1) + '"/>' +
        '<text class="chart-axis" x="' + (padL - 12) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end">' + val.toFixed(3).replace(/\.?0+$/, '') + '</text>';
    }
    // 横轴日期：最多标注 6 个，始终包含首尾
    const labelIdx = new Set();
    if (pts.length <= 6) pts.forEach((p, i) => labelIdx.add(i));
    else { labelIdx.add(0); labelIdx.add(pts.length - 1); for (let k = 1; k <= 4; k++) labelIdx.add(Math.round(k * (pts.length - 1) / 5)); }
    let xLabels = '';
    labelIdx.forEach(i => {
      const p = pts[i]; if (!p) return;
      const anchor = i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle';
      xLabels += '<text class="chart-axis" x="' + p.x.toFixed(1) + '" y="' + (h - 14) + '" text-anchor="' + anchor + '">' + esc(cnDate(p.record.date)) + '</text>';
    });
    let dots = '';
    pts.forEach((p, i) => {
      const isLast = i === pts.length - 1;
      dots += (isLast ? '<circle class="chart-dot-halo" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="11"/>' : '') +
        '<circle class="chart-dot' + (isLast ? ' is-last' : '') + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (isLast ? 5.5 : 4) + '"><title>' + esc(cnDate(p.record.date) + ' · ' + kgText(p.record.weightKg) + ' kg') + '</title></circle>';
    });
    // 最后一个点的数值气泡
    const bubbleW = 88, bubbleX = Math.min(w - padR - bubbleW, Math.max(padL, last.x - bubbleW / 2));
    const bubbleY = Math.max(4, last.y - 40);
    return '<svg class="weight-chart" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="体重变化趋势图，共 ' + pts.length + ' 条记录">' +
      '<defs><linearGradient id="weightFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D98A9D" stop-opacity=".26"/><stop offset="1" stop-color="#D98A9D" stop-opacity=".02"/></linearGradient></defs>' +
      grid + xLabels + (area ? '<path d="' + area + '" fill="url(#weightFill)"/>' : '') +
      (pts.length > 1 ? '<path class="chart-line" d="' + line + '" fill="none"/>' : '') + dots +
      '<g class="chart-bubble"><rect x="' + bubbleX.toFixed(1) + '" y="' + bubbleY.toFixed(1) + '" width="' + bubbleW + '" height="26" rx="9"/><text x="' + (bubbleX + bubbleW / 2).toFixed(1) + '" y="' + (bubbleY + 17.5).toFixed(1) + '" text-anchor="middle">' + kgText(last.record.weightKg) + ' kg</text></g>' +
      '</svg>';
  }

  /* ------------------------------------------------------------------ *
   * 全局界面：侧栏、顶栏、路由
   * ------------------------------------------------------------------ */
  const PAGES = ['today', 'coach', 'weight', 'feeding', 'food', 'health', 'album', 'reminders'];
  const PAGE_NAMES = { today: '今日照护', coach: '每日问卷', weight: '体重手账', feeding: '每日喂养', food: '兔粮成分', health: '健康观察室', album: '成长相册', reminders: '喂草提醒' };
  let route = { page: 'today', param: '' };
  let foodFilter = 'all';
  let healthCategory = '全部';
  let albumFilter = '全部';
  let albumView = 'grid';
  let triageSelected = new Set();
  let currentLightboxId = null;
  let photoDraft = null;
  let calcSelectedFood = null;
  let coachDate = '';
  let coachEditing = false;
  let coachDraft = {};
  let coachDraftNote = '';
  let coachDraftKey = '';

  function parseRoute() {
    const raw = String(location.hash || '').replace(/^#\/?/, '');
    const parts = raw.split('/');
    let page = parts[0] || 'today';
    if (!PAGES.includes(page)) page = 'today';
    let param = '';
    try { param = decodeURIComponent(parts.slice(1).join('/')); } catch (err) { param = parts.slice(1).join('/'); }
    return { page, param };
  }
  function setActiveNav(page) {
    $$('[data-nav]').forEach(el => {
      const on = el.dataset.nav === page;
      el.classList.toggle('is-active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
  }
  function updateChrome() {
    const rabbit = getActive();
    const today = L.todayISO();
    $('#topbarContext').textContent = PAGE_NAMES[route.page] || '今日照护';
    $('#topbarDate').textContent = cnDate(today) + ' ' + L.weekdayShort(today);
    const side = $('#sidebarRabbit');
    const mobile = $('#mobileRabbit');
    if (rabbit) {
      const stage = L.rabbitStage(rabbit, today);
      side.innerHTML = '<button type="button" class="rabbit-switcher" data-action="open-rabbit-switcher" aria-label="切换或管理兔兔档案">' +
        '<span class="switch-avatar"><img src="' + rabbitImage(rabbit) + '" alt=""></span>' +
        '<span class="switch-copy"><small>当前照护对象</small><strong>' + esc(rabbit.name) + '</strong><span>' + esc(rabbit.breed) + ' · ' + esc(stage.label) + '</span></span>' +
        icon('chevronDown', 'switch-caret') + '</button>';
      mobile.innerHTML = '<button type="button" class="mobile-rabbit" data-action="open-rabbit-switcher" aria-label="切换兔兔档案"><img src="' + rabbitImage(rabbit) + '" alt=""><span>' + esc(rabbit.name) + '</span>' + icon('chevronDown') + '</button>';
    } else {
      side.innerHTML = '<button type="button" class="rabbit-switcher is-empty" data-action="add-rabbit" aria-label="添加我的第一只兔兔" title="添加我的第一只兔兔"><span class="switch-copy"><small>还没有档案</small><strong>添加我的第一只兔兔</strong></span>' + icon('plus') + '</button>';
      mobile.innerHTML = '';
    }
    // 顶栏铃铛：今天还有多少项到点未完成
    let pending = 0;
    if (rabbit) {
      const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
      pending = L.remindersToday(state, rabbit.id, today).filter(r => !L.isReminderDone(state, r.id, today) && L.minutesOf(r.time) <= nowMin && state.settings.notifications !== false).length;
    }
    const dot = $('#bellDot');
    if (dot) dot.hidden = pending === 0;
    updateAccountChip();
    document.title = (PAGE_NAMES[route.page] || '今日照护') + ' · 苜苜科学养兔手账';
  }
  function renderApp() {
    route = parseRoute();
    const main = $('#mainContent');
    if (!main) return;
    if (!state.rabbits.length) {
      updateChromeEmpty();
      main.innerHTML = renderWelcome();
      syncBodyLock();
      return;
    }
    const rabbit = getActive();
    if (!rabbit) { state.activeRabbitId = state.rabbits[0].id; }
    const active = getActive();
    const today = L.todayISO();
    let html = '';
    if (route.page === 'today') html = renderToday(active, today);
    else if (route.page === 'coach') html = renderCoach(active, today);
    else if (route.page === 'weight') html = renderWeight(active, today);
    else if (route.page === 'feeding') html = renderFeeding(active, today);
    else if (route.page === 'food') html = renderFood(active, today);
    else if (route.page === 'health') html = route.param ? renderHealthDetail(route.param) : renderHealth(active, today);
    else if (route.page === 'album') html = renderAlbum(active, today);
    else if (route.page === 'reminders') html = renderReminders(active, today);
    main.innerHTML = html;
    updateChrome();
    setActiveNav(route.page);
    syncBodyLock();
    afterRender(route.page);
  }
  function updateChromeEmpty() {
    $('#topbarContext').textContent = '开始使用';
    $('#topbarDate').textContent = cnDate(L.todayISO()) + ' ' + L.weekdayShort(L.todayISO());
    $('#sidebarRabbit').innerHTML = '<button type="button" class="rabbit-switcher is-empty" data-action="add-rabbit" aria-label="添加我的第一只兔兔" title="添加我的第一只兔兔"><span class="switch-copy"><small>还没有档案</small><strong>添加我的第一只兔兔</strong></span>' + icon('plus') + '</button>';
    $('#mobileRabbit').innerHTML = '';
    const dot = $('#bellDot'); if (dot) dot.hidden = true;
    $$('[data-nav]').forEach(el => { el.classList.remove('is-active'); el.removeAttribute('aria-current'); });
    updateAccountChip();
    document.title = '苜苜 · 科学养兔手账';
  }
  function afterRender(page) {
    if (page === 'food') updatePortionPreview();
    if (page === 'coach') syncCoachFormUI();
    if (page === 'health' && !route.param) updateTriageUI();
    if (page === 'album' && currentLightboxId) renderLightbox();
  }
  function go(page) { location.hash = '#/' + page; }

  function pageHead(opts) {
    return '<header class="page-head">' +
      '<div><p class="eyebrow">' + esc(opts.eyebrow || '') + '</p><h1>' + esc(opts.title) + '</h1>' +
      (opts.desc ? '<p class="page-desc">' + esc(opts.desc) + '</p>' : '') + '</div>' +
      (opts.action || '') + '</header>';
  }

  /* ------------------------------------------------------------------ *
   * 空状态：欢迎页
   * ------------------------------------------------------------------ */
  function renderWelcome() {
    const user = currentAuthUser();
    const hello = user && user.name ? user.name + '，你好' : '你好，新朋友';
    return '<section class="welcome-page">' +
      '<div class="welcome-copy"><p class="welcome-eyebrow">' + icon('heart') + ' ' + esc(hello) + '</p>' +
      '<h1>从今天起，<br>好好照顾你的小兔。</h1>' +
      '<p class="welcome-lead">记体重、排三餐、收藏每个可爱瞬间。</p>' +
      '<div class="welcome-actions"><button type="button" class="btn btn-primary btn-lg" data-action="add-rabbit">' + icon('plus') + '创建第一只兔兔档案</button>' +
      '<button type="button" class="btn btn-ghost btn-lg" data-action="load-demo">先看看示例</button></div>' +
      '<ul class="welcome-points"><li>' + icon('shield') + '只保存在本机</li><li>' + icon('heart') + '没有广告</li><li>' + icon('download') + '可随时导出</li></ul>' +
      '</div></section>';
  }

  /* ------------------------------------------------------------------ *
   * 本机账号：登录 / 注册 / 游客 / 账号空间切换
   * ------------------------------------------------------------------ */
  function currentAuthUser() {
    try { return A.currentUser(); } catch (err) { return null; }
  }
  function initialOf(name) {
    const chars = Array.from(String(name || '兔'));
    return esc((chars[0] || '兔').toUpperCase());
  }
  function updateAccountChip() {
    const host = $('#sidebarAccount');
    if (!host) return;
    const user = currentAuthUser();
    const name = user ? user.name : '游客';
    const label = user ? '本机账号' : '游客模式';
    host.innerHTML = '<button type="button" class="account-chip" data-action="open-account" aria-label="账号：' + esc(name) + '，点击管理">' +
      '<span class="account-avatar' + (user ? '' : ' is-guest') + '">' + (user ? initialOf(user.name) : icon('paw')) + '</span>' +
      '<span class="account-copy"><small>' + label + '</small><strong>' + esc(name) + '</strong></span>' + icon('chevronDown') + '</button>';
  }
  function renderAuthScreen() {
    const tab = authDraft.tab === 'register' ? 'register' : 'login';
    const isReg = tab === 'register';
    return '<section class="auth-screen auth-screen-simple" aria-label="苜苜账号">' +
      '<div class="auth-shell">' +
        '<div class="auth-panel">' +
          '<div class="auth-head">' +
            '<span class="auth-head-mark">' + icon('paw') + '</span>' +
            '<div class="auth-head-copy">' +
              '<p class="auth-head-brand">苜苜 · 科学养兔手账</p>' +
              '<h1 class="auth-title">' + (isReg ? '创建本机账号' : '登录你的手账') + '</h1>' +
              '<p class="auth-sub">' + (isReg ? '一个账号，一本专属手账。' : '回来继续记录兔兔的每一天。') + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="auth-tabs" role="tablist" aria-label="登录或注册">' +
            '<button type="button" role="tab" aria-selected="' + (!isReg ? 'true' : 'false') + '" class="auth-tab' + (!isReg ? ' is-active' : '') + '" data-action="auth-tab" data-tab="login">登录</button>' +
            '<button type="button" role="tab" aria-selected="' + (isReg ? 'true' : 'false') + '" class="auth-tab' + (isReg ? ' is-active' : '') + '" data-action="auth-tab" data-tab="register">注册</button>' +
          '</div>' +
          '<form id="authForm" class="auth-form" novalidate autocomplete="on">' +
            '<label class="auth-field"><span>昵称</span><input id="authName" name="username" type="text" maxlength="24" required autocomplete="username" placeholder="例如：小团子" value="' + esc(authDraft.name || '') + '"></label>' +
            '<label class="auth-field"><span>密码</span><input id="authPassword" name="password" type="password" maxlength="72" required autocomplete="' + (isReg ? 'new-password' : 'current-password') + '" placeholder="' + (isReg ? '至少 8 位，含字母和数字' : '输入密码') + '"></label>' +
            (isReg ? '<label class="auth-field"><span>确认密码</span><input name="confirm" type="password" maxlength="72" required autocomplete="new-password" placeholder="再输入一次密码"></label>' : '') +
            '<label class="auth-check"><input type="checkbox" name="remember" checked><span>记住我</span></label>' +
            '<p class="auth-error" id="authError" role="alert">' + esc(authError || '') + '</p>' +
            '<button class="btn btn-primary btn-lg auth-submit" type="submit">' + (isReg ? '创建账号，开始记录' : '登录') + icon('arrowRight') + '</button>' +
          '</form>' +
          '<div class="auth-sep"><span>或</span></div>' +
          '<button type="button" class="btn btn-soft btn-lg auth-guest" data-action="continue-guest">' + icon('paw') + '先以游客身份看看</button>' +
          (guestMode ? '<button type="button" class="auth-back-guest" data-action="resume-guest">返回游客手账</button>' : '') +
          '<p class="auth-note">' + icon('shield') + '账号只保存在这台设备上，用于区分彼此的手账；不会上传服务器。忘记密码无法找回。</p>' +
        '</div>' +
      '</div></section>';
  }
  function showAuth(tab, message) {
    authVisible = true;
    if (tab === 'login' || tab === 'register') authDraft.tab = tab;
    if (typeof message === 'string') authError = message;
    document.body.classList.add('auth-locked');
    const root = $('#authRoot');
    if (root) { root.hidden = false; root.innerHTML = renderAuthScreen(); }
    const modal = $('#modalRoot'); if (modal) modal.innerHTML = '';
    const lightbox = $('#lightboxRoot'); if (lightbox) lightbox.innerHTML = '';
    try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
  }
  function hideAuth() {
    authVisible = false;
    document.body.classList.remove('auth-locked');
    const root = $('#authRoot');
    if (root) { root.hidden = true; root.innerHTML = ''; }
  }
  function enterUser(user, silent) {
    guestMode = false;
    try { sessionStorage.removeItem(GUEST_FLAG); } catch (err) { /* ignore */ }
    hideAuth();
    switchOwnerData(A.ownerKey(user));
    route = parseRoute();
    renderApp();
    updateBellDotOnly();
    checkDueReminders();
    loadMediaFromDb().then(function () { if (route.page === 'album' && state.rabbits.length) renderApp(); });
    if (!silent) toast((state.rabbits.length ? '欢迎回来，' : '你好，') + user.name + '。');
  }
  function enterGuest(silent) {
    guestMode = true;
    try { sessionStorage.setItem(GUEST_FLAG, '1'); } catch (err) { /* ignore */ }
    hideAuth();
    switchOwnerData('guest');
    route = parseRoute();
    renderApp();
    updateBellDotOnly();
    checkDueReminders();
    loadMediaFromDb().then(function () { if (route.page === 'album' && state.rabbits.length) renderApp(); });
    if (!silent) toast('已进入游客手账，数据仍只保存在本机。');
  }
  async function submitAuthForm(form) {
    const tab = authDraft.tab === 'register' ? 'register' : 'login';
    const username = form.elements.username ? form.elements.username.value : '';
    const password = form.elements.password ? form.elements.password.value : '';
    const remember = form.elements.remember ? !!form.elements.remember.checked : true;
    const submit = form.querySelector('[type="submit"]');
    const original = submit ? submit.innerHTML : '';
    authDraft.name = username.trim();
    if (submit) { submit.disabled = true; submit.textContent = tab === 'register' ? '正在创建…' : '正在登录…'; }
    let res;
    try {
      res = tab === 'register'
        ? await A.register({ name: username, password, confirm: form.elements.confirm ? form.elements.confirm.value : '', remember })
        : await A.login({ name: username, password, remember });
    } catch (err) {
      res = { ok: false, error: '操作没有完成，请稍后再试。' };
    }
    if (submit) { submit.disabled = false; submit.innerHTML = original; }
    if (!res || !res.ok) {
      authError = (res && res.error) || '操作没有完成，请再试一次。';
      const el = $('#authError'); if (el) el.textContent = authError;
      const pwd = $('#authPassword'); if (pwd) { try { pwd.focus(); } catch (err) { /* ignore */ } }
      return;
    }
    authError = '';
    enterUser(res.user);
  }
  function openAccountModal() {
    const user = currentAuthUser();
    if (!user) {
      openModal(
        modalHead('', '账号') +
        '<div class="account-hero"><span class="account-big-avatar is-guest">' + icon('paw') + '</span><div><strong>游客模式</strong><small>当前是游客手账</small></div></div>' +
        '<p class="account-note">登录后拥有自己的昵称和独立手账。游客记录会留在本机，退出账号后仍可回来。</p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">先逛逛</button><button type="button" class="btn btn-primary" data-action="go-auth" data-tab="login">' + icon('heart') + '登录 / 注册</button></div>',
        { size: 'modal-sm' }
      );
      return;
    }
    openModal(
      modalHead('', '我的账号') +
      '<div class="account-hero"><span class="account-big-avatar">' + initialOf(user.name) + '</span><div><strong>' + esc(user.name) + '</strong><small>本机账号 · 数据只保存在这台设备</small></div></div>' +
      '<form id="account-name-form" class="account-form" novalidate><label>昵称<input name="nickname" type="text" maxlength="24" value="' + esc(user.name) + '" required></label><button type="submit" class="btn btn-soft btn-sm">保存昵称</button><p class="form-error" role="alert"></p></form>' +
      '<details class="account-details"><summary>修改密码</summary><form id="account-password-form" class="account-form" novalidate>' +
        '<label>当前密码<input name="current" type="password" autocomplete="current-password" maxlength="72" required></label>' +
        '<label>新密码<input name="next" type="password" autocomplete="new-password" maxlength="72" required placeholder="至少 8 位，含字母和数字"></label>' +
        '<label>确认新密码<input name="confirm" type="password" autocomplete="new-password" maxlength="72" required></label>' +
        '<button type="submit" class="btn btn-soft btn-sm">更新密码</button><p class="form-error" role="alert"></p><p class="form-success" role="status"></p>' +
      '</form></details>' +
      '<div class="account-actions"><button type="button" class="btn btn-ghost" data-action="logout">' + icon('logout') + '退出登录</button></div>' +
      '<p class="account-note">账号仅在本机生效，不会同步到其他设备；清理浏览器数据会同时删除账号与手账。忘记密码无法找回。</p>',
      { size: 'modal-md' }
    );
  }
  async function submitAccountNameForm(form) {
    const user = currentAuthUser(); if (!user) return;
    const res = A.renameUser(user.id, form.elements.nickname.value);
    if (!res.ok) { const el = $('.form-error', form); if (el) el.textContent = res.error; return; }
    updateAccountChip();
    if (state.rabbits.length) renderApp(); else updateChromeEmpty();
    openAccountModal();
    toast('昵称已更新。');
  }
  async function submitAccountPasswordForm(form) {
    const user = currentAuthUser(); if (!user) return;
    const res = await A.changePassword({ id: user.id, current: form.elements.current.value, next: form.elements.next.value, confirm: form.elements.confirm.value });
    const err = $('.form-error', form), ok = $('.form-success', form);
    if (!res.ok) { if (err) err.textContent = res.error; if (ok) ok.textContent = ''; return; }
    if (err) err.textContent = ''; if (ok) ok.textContent = '密码已更新。';
    form.elements.current.value = ''; form.elements.next.value = ''; form.elements.confirm.value = '';
    toast('密码已更新。');
  }

  /* ------------------------------------------------------------------ *
   * 页面：今日照护
   * ------------------------------------------------------------------ */
  function checkinProgressFor(rabbit, today) {
    let done = 0;
    D.checklistItems.forEach(it => { if (L.isChecked(state, rabbit.id, today, it.id)) done++; });
    return { done, total: D.checklistItems.length, pct: Math.round(done / D.checklistItems.length * 100) };
  }
  function getCoachCheck(rabbitId, date) {
    let found = null;
    (state.dailyChecks || []).forEach(c => { if (c && c.rabbitId === rabbitId && c.date === date) found = c; });
    return found;
  }
  function coachPlanForCheck(check, rabbit) {
    if (!check) return null;
    if (check.plan && Array.isArray(check.plan.items) && check.plan.items.length) return check.plan;
    if (check.answers) return C.buildNextDayPlan(state, rabbit, check.date, check.answers);
    return null;
  }
  function resetCoachDraft(rabbit, date, editing) {
    const check = getCoachCheck(rabbit.id, date);
    coachDate = date;
    coachDraftKey = rabbit.id + '|' + date;
    coachDraft = check && check.answers ? Object.assign({}, check.answers) : {};
    coachDraftNote = check ? String(check.note || '') : '';
    coachEditing = typeof editing === 'boolean' ? editing : !check;
  }
  function coachEntryHTML(rabbit, today) {
    const check = getCoachCheck(rabbit.id, today);
    const plan = check ? coachPlanForCheck(check, rabbit) : null;
    if (plan) {
      const meta = C.TONE_META[plan.tone] || C.TONE_META.good;
      return '<section class="card coach-entry tone-' + esc(plan.tone || 'good') + ' is-done">' +
        '<span class="coach-entry-mark">' + icon(meta.icon) + '</span>' +
        '<div class="coach-entry-copy"><p class="eyebrow">TODAY\'S CHECK-IN · 明日照护已生成</p>' +
          '<h2>明天这样照顾 ' + esc(rabbit.name) + '</h2><p>' + esc(plan.headline) + '。</p></div>' +
        '<div class="coach-entry-foot"><span class="pill pill-cream">' + icon('sparkle') + esc(plan.toneLabel || meta.label) + '</span>' +
          '<a class="btn btn-ghost btn-sm" href="#/coach">查看明日建议 ' + icon('arrowRight') + '</a></div></section>';
    }
    const tomorrow = L.addDaysISO(today, 1);
    const sw = C.activeSwitch(state, rabbit.id, today);
    return '<section class="card coach-entry is-pending">' +
      '<span class="coach-entry-mark">' + icon('clipboard') + '</span>' +
      '<div class="coach-entry-copy"><p class="eyebrow">DAILY CHECK-IN · 约 1 分钟</p>' +
        '<h2>今天怎么样？</h2><p>' + (sw ? '换粮第 ' + C.switchProgress(sw, today).day + ' 天 · ' : '') + '记录状态，生成明日建议。</p></div>' +
      '<div class="coach-entry-foot"><a class="btn btn-primary btn-sm" href="#/coach">' + icon('clipboard') + '开始今日问卷</a></div></section>';
  }
  function tempText(n) {
    const x = Number(n);
    if (!isFinite(x)) return '—';
    return Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1);
  }
  function climateCardHTML(today) {
    const logs = Array.isArray(state.climateLogs) ? state.climateLogs : [];
    const rec = T.logForDate(logs, today);
    const earlier = T.recentLogs(logs, today, 7).filter(r => r.date !== today).slice(-5);
    const history = earlier.length
      ? '<div class="climate-history" aria-label="近 7 天温度"><span>近况</span>' + earlier.map(r => '<span class="climate-pill" title="' + esc(r.date) + '">' + Number(r.date.slice(5, 7)) + '/' + Number(r.date.slice(8, 10)) + ' · ' + tempText(r.tempC) + '°</span>').join('') + '</div>'
      : '';
    if (!rec) {
      return '<section class="climate-card climate-empty" aria-label="今日温度">' +
        '<div class="climate-row">' +
          '<span class="climate-icon" aria-hidden="true">' + icon('thermometer') + '</span>' +
          '<div class="climate-copy"><h2>今天多少度？</h2><p>记录室温，获取今天的照护建议。</p></div>' +
          '<div class="climate-tools"><button type="button" class="btn btn-primary btn-sm" data-action="open-climate">' + icon('plus') + '记录温度</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="auto-climate">' + icon('location') + '当地天气</button></div>' +
        '</div>' + history + '</section>';
    }
    const a = T.analyzeTemperature(rec.tempC, rec.humidity);
    const isWeather = rec.source === 'weather';
    const meta = [isWeather ? '当地天气' : '今日室温'];
    if (rec.humidity != null) meta.push('湿度 ' + rec.humidity + '%');
    if (isWeather && rec.tMin != null && rec.tMax != null) meta.push('最低 ' + tempText(rec.tMin) + '° / 最高 ' + tempText(rec.tMax) + '°');
    return '<section class="climate-card tone-' + a.tone + '" aria-label="今日温度">' +
      '<div class="climate-row">' +
        '<span class="climate-icon" aria-hidden="true">' + icon(a.icon) + '</span>' +
        '<div class="climate-reading"><strong class="climate-temp">' + tempText(rec.tempC) + '<small>°C</small></strong><span class="climate-badge">' + esc(a.label) + '</span></div>' +
        '<div class="climate-copy"><h2>' + esc(a.title) + '</h2><p>' + esc(a.tip) + '</p>' +
          (a.humidityNote ? '<p class="climate-note">' + icon('info') + esc(a.humidityNote) + '</p>' : '') + '</div>' +
        '<div class="climate-tools"><button type="button" class="climate-edit" data-action="open-climate" aria-label="更新今日温度">' + icon('edit') + '<span>更新</span></button></div>' +
      '</div>' +
      '<div class="climate-foot"><span class="climate-meta">' + esc(meta.join(' · ')) + '</span>' +
        (isWeather ? '<span class="climate-hint">室外数据，以兔兔活动区域为准。</span>' : '') + history + '</div>' +
      '</section>';
  }

  function renderToday(rabbit, today) {
    const hour = new Date().getHours();
    const wa = L.weightAnalysis(state.weights, rabbit, today);
    const guide = L.feedingGuide(rabbit, wa.hasData ? wa.latest.weightKg : null, today);
    const stage = wa.stage;
    const progress = checkinProgressFor(rabbit, today);
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    const todays = L.remindersToday(state, rabbit.id, today);
    const upcoming = todays.filter(r => L.minutesOf(r.time) > nowMin);
    const next = upcoming[0] || null;
    const tip = L.dailyTip(D.tips, today);
    const c = 2 * Math.PI * 26;
    const dash = c * progress.pct / 100;
    const arrival = C.arrivalMilestone(rabbit, today);
    const nextIn = next ? L.minutesOf(next.time) - nowMin : 0;
    let heroPeekState;
    if (progress.done === progress.total) {
      heroPeekState = '<strong>全部完成啦</strong><p>今天也很棒。</p>';
    } else if (next) {
      const wait = nextIn < 60 ? '还有 ' + nextIn + ' 分钟' : '还有 ' + Math.floor(nextIn / 60) + ' 小时 ' + (nextIn % 60) + ' 分钟';
      heroPeekState = '<strong>' + esc(next.title) + '</strong><p><b>' + esc(next.time) + '</b><span class="hero-peek-wait"> · ' + wait + '</span></p>';
    } else if (todays.length) {
      heroPeekState = '<strong>提醒时间过了</strong><p>想起来就补上吧。</p>';
    } else {
      heroPeekState = '<strong>还没设喂养提醒</strong><p>先完成今日清单吧。</p>';
    }
    const heroPeek = '<aside class="hero-peek" aria-label="今日照护速览">' +
      '<span class="hero-peek-art" aria-hidden="true"></span>' +
      '<div class="hero-peek-top"><span class="hero-peek-icon" aria-hidden="true">' + icon('heart') + '</span><span>今日照护</span></div>' +
      '<div class="hero-peek-main">' +
        '<div class="hero-peek-ring" role="img" aria-label="今日清单完成 ' + progress.done + ' / ' + progress.total + ' 项">' +
          '<svg viewBox="0 0 64 64" aria-hidden="true"><circle class="hero-peek-track" cx="32" cy="32" r="26"/><circle class="hero-peek-fill" cx="32" cy="32" r="26" stroke-dasharray="' + dash.toFixed(1) + ' ' + c.toFixed(1) + '"/></svg>' +
          '<span><strong>' + progress.done + '</strong><i>/' + progress.total + '</i></span>' +
        '</div>' +
        '<div class="hero-peek-info"><small>' + (progress.done !== progress.total && next ? '下一件' : '今日进度') + '</small>' + heroPeekState + '</div>' +
      '</div>' +
    '</aside>';

    let checklist = D.checklistItems.map(item => {
      const on = L.isChecked(state, rabbit.id, today, item.id);
      return '<button type="button" class="check-row' + (on ? ' is-done' : '') + '" data-action="checkin-toggle" data-item-id="' + item.id + '" aria-pressed="' + on + '">' +
        '<span class="check-emoji" aria-hidden="true">' + item.icon + '</span><span class="check-label">' + esc(item.label) + '</span>' +
        '<span class="check-box">' + icon('check') + '</span></button>';
    }).join('');

    const ratioHTML = guide.ratio
      ? '<div class="ratio-bar" role="img" aria-label="每日饮食比例：牧草 80%，蔬菜 15%，兔粮 5%">' +
        guide.ratio.map(r => '<span style="width:' + r.pct + '%;background:' + r.color + '" title="' + esc(r.name + ' ' + r.pct + '%') + '"></span>').join('') + '</div>' +
        '<div class="ratio-legend">' + guide.ratio.map(r => '<span><i style="background:' + r.color + '"></i>' + esc(r.name) + ' <b>' + r.pct + '%</b></span>').join('') + '</div>'
      : '<div class="young-ratio">' + icon('leaf') + '<span><strong>幼兔期</strong>以牧草和幼兔粮为主，比例请遵医嘱。</span></div>';

    let reminderBox;
    if (!todays.length) {
      reminderBox = '<div class="reminder-mini-empty"><span class="empty-round">' + icon('clock') + '</span><div><strong>今天还没有喂养提醒</strong><p>设个添草或换水提醒吧。</p></div></div>';
    } else if (next) {
      const diff = L.minutesOf(next.time) - nowMin;
      reminderBox = '<div class="next-reminder"><span class="next-time">' + esc(next.time) + '</span><div><strong>' + esc(next.title) + '</strong><p>' + (diff < 60 ? '还有 ' + diff + ' 分钟' : '还有 ' + Math.floor(diff / 60) + ' 小时 ' + (diff % 60) + ' 分钟') + ' · ' + esc(L.REPEAT_LABELS[next.repeat] || '每天') + '</p></div></div>';
    } else {
      reminderBox = '<div class="next-reminder"><span class="next-time done">' + icon('check') + '</span><div><strong>今天的提醒时间都过了</strong><p>没打卡的照护，现在补上也来得及。</p></div></div>';
    }

    let weightMini;
    if (!wa.hasData) {
      weightMini = '<div class="weight-empty-mini">' + icon('weight') + '<p>还没有体重记录</p><button type="button" class="btn btn-primary btn-sm" data-action="add-weight">' + icon('plus') + '记录第一次体重</button></div>';
    } else {
      const st = wa.prev ? STATUS_META[wa.status] : null;
      weightMini = '<div class="weight-mini-top"><div><span class="mini-label">最新体重</span><div class="weight-big">' + kgText(wa.latest.weightKg) + '<small>kg</small></div></div>' +
        (st ? '<span class="status-badge tone-' + st.tone + '">' + icon(st.icon) + st.label + '</span>' : '<span class="status-badge tone-neutral">' + icon('sparkle') + '基线已建立</span>') + '</div>' +
        '<div class="spark-wrap">' + sparklineSVG(wa.records.slice(-10)) + '</div>' +
        '<div class="weight-mini-bottom"><span>' + (wa.prev ? '较 ' + cnDate(wa.prev.date) + ' ' + signedKg(wa.changeKg) : '共 ' + wa.records.length + ' 次记录') + '</span><a href="#/weight" class="text-link">查看趋势 ' + icon('arrowRight') + '</a></div>';
    }

    const quickLinks = '<div class="quick-grid">' +
      '<button type="button" class="quick-btn" data-action="add-weight"><span class="quick-ico hay">' + icon('weight') + '</span><span><strong>记体重</strong><small>每周一次刚刚好</small></span></button>' +
      '<button type="button" class="quick-btn" data-action="add-photo"><span class="quick-ico clay">' + icon('camera') + '</span><span><strong>存照片</strong><small>收藏今天的可爱</small></span></button>' +
      '<button type="button" class="quick-btn" data-action="add-reminder"><span class="quick-ico sky">' + icon('bell') + '</span><span><strong>设提醒</strong><small>喂草换水不忘记</small></span></button>' +
      '<a class="quick-btn" href="#/health"><span class="quick-ico sage">' + icon('health') + '</span><span><strong>查症状</strong><small>先判断要不要就医</small></span></a>' +
      '</div>';

    return '<div class="page page-today">' +
      '<section class="hero">' +
        '<div class="hero-copy"><p class="eyebrow">' + cnDate(today) + ' · ' + L.weekdayShort(today) + ' · ' + esc(greetWord(hour)) + '</p>' +
        '<h1>今天也好好照顾<br><em>' + esc(rabbit.name) + '</em> 呀。</h1>' +
        '<p class="hero-lead">' + esc(stage.summary) + '</p>' +
        '<div class="hero-chips"><span class="pill pill-cream">' + stage.emoji + ' ' + esc(stage.label) + ' · ' + esc(L.ageText(L.ageMonths(rabbit.birthday, today))) + '</span><span class="pill pill-outline">' + icon('heart') + (arrival ? esc(arrival.label) : '今天也在一起') + '</span></div></div>' +
        heroPeek +
      '</section>' +

      coachEntryHTML(rabbit, today) +
      climateCardHTML(today) +
      '<div class="today-layout">' +
        '<div class="today-col-main">' +
          '<section class="card checklist-card">' +
            '<div class="card-head"><div><p class="eyebrow">DAILY RITUALS</p><h2>今日照护清单</h2></div>' +
              '<div class="progress-ring" role="img" aria-label="今日清单完成 ' + progress.done + ' / ' + progress.total + ' 项">' +
              '<svg viewBox="0 0 64 64"><circle class="ring-bg" cx="32" cy="32" r="26"/><circle class="ring-fill" cx="32" cy="32" r="26" stroke-dasharray="' + dash.toFixed(1) + ' ' + c.toFixed(1) + '"/></svg>' +
              '<span><strong>' + progress.done + '</strong>/' + progress.total + '</span></div></div>' +
            '<div class="check-list">' + checklist + '</div>' +
            '<div class="check-foot">' + (progress.done === progress.total ? icon('sparkle') + '<span>全部完成，今天很棒！</span>' : '<span>点一下打卡。</span>') + '</div>' +
          '</section>' +

          '<section class="card daily-menu-card">' +
            '<div class="card-head"><div><p class="eyebrow">TODAY\'S MENU</p><h2>' + esc(rabbit.name) + ' 今天吃什么</h2></div><a class="text-link" href="#/feeding">完整方案 ' + icon('arrowRight') + '</a></div>' +
            ratioHTML +
            '<div class="menu-grid">' +
              '<div class="menu-item"><span class="menu-ico"><span>' + icon('wheat') + '</span></span><div><small>牧草</small><strong>无限量供应</strong><p>吃完再添。</p></div></div>' +
              '<div class="menu-item"><span class="menu-ico clay"><span>' + icon('bowl') + '</span></span><div><small>兔粮</small><strong>' + esc(guide.pellets) + '</strong><p>' + (wa.hasData ? '按 ' + kgText(wa.latest.weightKg) + ' kg 估算' : '记录体重后估算') + '</p></div></div>' +
              '<div class="menu-item"><span class="menu-ico sky"><span>' + icon('droplet') + '</span></span><div><small>饮水</small><strong>全天不限量</strong><p>每天换水、刷碗。</p></div></div>' +
              '<div class="menu-item"><span class="menu-ico green"><span>' + icon('leaf') + '</span></span><div><small>蔬菜</small><strong>' + esc(guide.greens) + '</strong><p>洗净沥干再喂。</p></div></div>' +
            '</div>' +
          '</section>' +
        '</div>' +

        '<aside class="today-col-side">' +
          '<section class="card weight-mini-card"><div class="card-head"><div><p class="eyebrow">WEIGHT</p><h2>体重小记</h2></div><button type="button" class="icon-btn soft" data-action="add-weight" aria-label="记录体重">' + icon('plus') + '</button></div>' + weightMini + '</section>' +
          '<section class="card next-card"><div class="card-head"><div><p class="eyebrow">UP NEXT</p><h2>接下来的照护</h2></div><a class="text-link" href="#/reminders">全部 ' + icon('arrowRight') + '</a></div>' + reminderBox +
            (upcoming.length > 1 ? '<div class="upcoming-dots">' + upcoming.slice(1, 4).map(r => '<span class="pill pill-cream">' + icon('clock') + ' ' + esc(r.time) + ' ' + esc(r.title) + '</span>').join('') + '</div>' : '') + '</section>' +
          '<section class="card tip-card"><div class="tip-top"><span class="tip-mark">' + icon('sparkle') + '</span><span class="eyebrow">TODAY\'S LITTLE TIP</span></div><h2>' + esc(tip.title) + '</h2><p>' + esc(tip.text) + '</p></section>' +
          '<section class="card quick-card"><div class="card-head"><div><p class="eyebrow">QUICK NOTE</p><h2>随手记一笔</h2></div></div>' + quickLinks + '</section>' +
        '</aside>' +
      '</div>' +
    '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 页面：体重手账
   * ------------------------------------------------------------------ */
  function statusBadgeFor(analysis) {
    if (!analysis.hasData) return '<span class="status-badge tone-neutral">' + icon('weight') + '暂无记录</span>';
    if (!analysis.prev) return '<span class="status-badge tone-neutral">' + icon('sparkle') + '基线已建立</span>';
    const st = STATUS_META[analysis.status] || STATUS_META.steady;
    return '<span class="status-badge tone-' + st.tone + '">' + icon(st.icon) + st.label + '</span>';
  }
  function renderWeight(rabbit, today) {
    const wa = L.weightAnalysis(state.weights, rabbit, today);
    const stage = wa.stage;
    const age = L.ageMonths(rabbit.birthday, today);
    const arrivalForProfile = C.arrivalMilestone(rabbit, today);
    const head = pageHead({
      eyebrow: 'WEIGHT JOURNAL', title: '体重手账',
      desc: '记录每次称重，看看 ' + rabbit.name + ' 的变化趋势。',
      action: '<button type="button" class="btn btn-primary" data-action="add-weight">' + icon('plus') + '记录体重</button>'
    });

    let insightTone = wa.hasData ? wa.insight.tone : 'neutral';
    const insightIcon = insightTone === 'warn' ? 'alert' : insightTone === 'good' ? 'sparkle' : 'info';

    if (!wa.hasData) {
      return '<div class="page page-weight">' + head +
        '<div class="card empty-state"><span class="empty-art">' + icon('weight') + '</span><h2>从第一次称重开始</h2>' +
        '<p>先记下 ' + esc(rabbit.name) + ' 今天的体重吧。</p>' +
        '<button type="button" class="btn btn-primary" data-action="add-weight">' + icon('plus') + '记录第一次体重</button>' +
        '<p class="empty-hint">抱着兔兔称，再减去自己的体重也可以。</p></div>' +
        '<div class="weight-guide-row"><div class="card mini-guide"><span>' + icon('calendar') + '</span><h3>固定节奏</h3><p>每周同一天、同一时间称一次。</p></div>' +
        '<div class="card mini-guide"><span>' + icon('weight') + '</span><h3>同一台秤</h3><p>单位换算 1 kg = 1000 g；记录到小数点后两位即可。</p></div>' +
        '<div class="card mini-guide"><span>' + icon('heart') + '</span><h3>看趋势</h3><p>单次波动别慌，连续下降才要警惕。</p></div></div></div>';
    }

    const recs = wa.records;
    const avg = recs.reduce((s, r) => s + Number(r.weightKg), 0) / recs.length;
    const sortedDesc = recs.slice().reverse();
    const rows = sortedDesc.map((r, idx) => {
      const chronoIdx = recs.findIndex(x => x.id === r.id);
      const prevRec = chronoIdx > 0 ? recs[chronoIdx - 1] : null;
      let delta = '—';
      if (prevRec) {
        const d = Math.round((Number(r.weightKg) - Number(prevRec.weightKg)) * 1000);
        delta = d === 0 ? '± 0 g' : (d > 0 ? '+' : '') + d + ' g';
      }
      const diffClass = prevRec && Number(r.weightKg) < Number(prevRec.weightKg) ? 'delta-down' : (prevRec && Number(r.weightKg) > Number(prevRec.weightKg) ? 'delta-up' : '');
      const isLatest = idx === 0;
      return '<div class="record-row' + (isLatest ? ' is-latest' : '') + '">' +
        '<div class="record-date"><span class="record-dot"></span><div><strong>' + cnDate(r.date) + '</strong><small>' + L.weekdayShort(r.date) + (isLatest ? ' · 最新' : '') + '</small></div></div>' +
        '<div class="record-kg"><strong>' + kgText(r.weightKg) + '</strong><small>kg</small></div>' +
        '<div class="record-delta ' + diffClass + '">' + delta + '<small>较上次</small></div>' +
        '<div class="record-note">' + (r.note ? esc(r.note) : '<span class="muted">—</span>') + '</div>' +
        '<div class="record-actions"><button type="button" class="icon-btn soft" data-action="edit-weight" data-id="' + esc(r.id) + '" aria-label="编辑 ' + cnDate(r.date) + ' 的体重记录">' + icon('edit') + '</button>' +
        '<button type="button" class="icon-btn soft danger-hover" data-action="delete-weight" data-id="' + esc(r.id) + '" aria-label="删除 ' + cnDate(r.date) + ' 的体重记录">' + icon('trash') + '</button></div></div>';
    }).join('');

    const metrics = '<div class="metric-strip">' +
      '<div class="metric"><small>当前体重</small><strong>' + kgText(wa.latest.weightKg) + '<span>kg</span></strong><em>' + statusBadgeFor(wa) + '</em></div>' +
      '<div class="metric"><small>较 ' + (wa.prev ? cnDate(wa.prev.date) + '（' + wa.spanDays + ' 天前）' : '基线') + '</small><strong>' + (wa.prev ? signedKg(wa.changeKg) : '—') + '</strong><em>' + (wa.prev ? signedPct(wa.changePct) + ' · 间隔 ' + wa.spanDays + ' 天' : '需至少 2 次记录') + '</em></div>' +
      '<div class="metric"><small>记录跨度</small><strong>' + recs.length + '<span>次记录</span></strong><em>' + cnDate(recs[0].date) + ' — ' + cnDate(wa.latest.date) + ' · 均值 ' + kgText(avg) + ' kg</em></div>' +
      '</div>';

    return '<div class="page page-weight">' + head + metrics +
      '<div class="weight-layout">' +
        '<div class="weight-main-col">' +
          '<section class="card chart-card">' +
            '<div class="card-head"><div><p class="eyebrow">TREND</p><h2>体重变化曲线</h2></div><span class="pill pill-outline">' + icon('weight') + '单位 kg · 共 ' + recs.length + ' 次</span></div>' +
            weightChartSVG(recs) +
            '<div class="chart-foot">' + icon('info') + '<span>对比 ' + (wa.prev ? cnDate(wa.prev.date) : '之前的记录') + '。持续下降或增长要留意。</span></div>' +
          '</section>' +
          '<section class="insight-card tone-' + insightTone + '">' +
            '<div class="insight-icon">' + icon(insightIcon) + '</div><div><span class="eyebrow">A LITTLE INSIGHT</span><h2>' + esc(wa.insight.title) + '</h2><p>' + esc(wa.insight.text) + '</p>' +
            '<div class="insight-links"><button type="button" class="text-link" data-action="add-weight">' + icon('plus') + '再记一次</button><a class="text-link" href="#/feeding">调整喂养 ' + icon('arrowRight') + '</a><a class="text-link" href="#/health">体重下降原因 ' + icon('arrowRight') + '</a></div></div>' +
          '</section>' +
          '<section class="card records-card"><div class="card-head"><div><p class="eyebrow">HISTORY</p><h2>称重记录</h2></div><span class="muted-text">共 ' + recs.length + ' 条</span></div>' +
            '<div class="record-list">' + rows + '</div></section>' +
        '</div>' +
        '<aside class="weight-side-col">' +
          '<section class="card profile-mini-card"><div class="profile-mini-top"><img src="' + rabbitImage(rabbit) + '" alt=""><div><span class="eyebrow">MY LITTLE ONE</span><h2>' + esc(rabbit.name) + '</h2><p>' + esc(rabbit.breed) + '</p></div></div>' +
            '<dl class="profile-facts"><div><dt>年龄</dt><dd>' + esc(L.ageText(age)) + '</dd></div>' + (arrivalForProfile ? '<div><dt>相伴天数</dt><dd>' + esc(arrivalForProfile.label) + '</dd></div>' : '') + '<div><dt>成长阶段</dt><dd>' + esc(stage.label) + '</dd></div><div><dt>阶段参考</dt><dd>' + esc(stage.range) + '</dd></div><div><dt>绝育情况</dt><dd>' + (rabbit.neutered ? '已绝育' : '未绝育') + '</dd></div></dl>' +
            '<button type="button" class="btn btn-ghost btn-sm btn-block" data-action="edit-rabbit">' + icon('edit') + '编辑档案</button></section>' +
          '<section class="card tip-card sage"><div class="tip-top"><span class="tip-mark">' + icon('book') + '</span><span class="eyebrow">HOW TO WEIGH</span></div><h2>称重小技巧</h2><p class="weigh-tip-line">固定时间、同一台秤，抱着称再减自重。幼兔每周一次，成兔每 2–4 周一次。</p></section>' +
          '<section class="card note-card"><span class="note-mark">' + icon('info') + '</span><div><h3>什么时候问医生？</h3><p>成兔短期掉重超 2%，或幼兔连续 2–3 周不长，咨询医生。</p><button type="button" class="text-link" data-action="go-health">去健康观察室 ' + icon('arrowRight') + '</button></div></section>' +
        '</aside>' +
      '</div>' +
    '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 页面：每日喂养
   * ------------------------------------------------------------------ */
  function togetherPanelHTML(rabbit, today) {
    const arrival = C.arrivalMilestone(rabbit, today);
    if (!arrival) {
      return '<section class="together-card is-empty">' +
        '<span class="together-mark">' + icon('heart') + '</span>' +
        '<div class="together-copy"><p class="eyebrow">OUR DAYS TOGETHER</p><h2>填好到家日，记住相伴的每一天</h2>' +
          '<p>到家当天算第 1 天。</p></div>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="edit-rabbit">' + icon('calendar') + '填写到家日</button></section>';
    }
    let phaseText = '每一天都值得记下。';
    if (arrival.phase === 'first') phaseText = '刚到家：安静适应，备好草、水和躲藏处。';
    else if (arrival.phase === 'settling') phaseText = '还在适应：先不换粮，也别急着加新食。';
    return '<section class="together-card">' +
      '<span class="together-mark">' + icon('heart') + '</span>' +
      '<div class="together-copy"><p class="eyebrow">OUR DAYS TOGETHER · 自 ' + esc(L.monthDay(arrival.arrivalDate)) + ' 起</p>' +
        '<h2>今天是我们和 ' + esc(rabbit.name) + ' 相伴的第 <em>' + arrival.days + '</em> 天</h2><p>' + esc(phaseText) + '</p></div>' +
      '<button type="button" class="text-link together-edit" data-action="edit-rabbit">' + icon('edit') + '核对到家日</button></section>';
  }
  function switchCardHTML(rabbit, today) {
    const activeRec = C.activeSwitch(state, rabbit.id, today);
    const all = (state.foodSwitches || []).filter(s => s && s.rabbitId === rabbit.id);
    const archived = all.filter(s => !activeRec || s.id !== activeRec.id).sort((a, b) => String(b.startDate).localeCompare(String(a.startDate))).slice(0, 3);
    let history = '';
    if (archived.length) {
      history = '<div class="switch-history"><span class="switch-history-label">换粮记录</span><ul>' + archived.map(s => {
        const endDate = s.endedAt ? s.endedAt : L.addDaysISO(s.startDate, C.scheduleForDays(s.days).length - 1);
        const stateLabel = s.endedAt ? '已结束' : (C.switchProgress(s, today) && C.switchProgress(s, today).rawDay > C.scheduleForDays(s.days).length ? '已完成' : '已归档');
        return '<li><span class="switch-history-dot">' + icon('swap') + '</span><span><strong>' + esc(s.oldName || '旧兔粮') + ' → ' + esc(s.newName || '新兔粮') + '</strong><small>' + esc(stateLabel) + ' · ' + esc(cnDate(s.startDate)) + ' — ' + esc(cnDate(endDate)) + '</small></span></li>';
      }).join('') + '</ul></div>';
    }
    if (!activeRec) {
      const preview = C.SWITCH_DAYS.map(d => {
        const l = C.SWITCH_LABELS[d];
        return '<span class="switch-plan-pill"><strong>' + esc(l.name) + '</strong><small>' + d + ' 天</small></span>';
      }).join('');
      return '<section class="card switch-card is-idle" id="switchCard"><div class="card-head"><div><p class="eyebrow">SLOW SWITCH</p><h2>换粮模式</h2></div><span class="step-badge">7 / 10 / 14 天</span></div>' +
        '<p class="head-sub">按天替换，问卷按耐受情况调整。</p>' +
        '<div class="switch-plan-pills">' + preview + '</div>' +
        '<div class="switch-idle-cta"><button type="button" class="btn btn-primary" data-action="new-switch">' + icon('swap') + '开启换粮模式</button><span>' + icon('shield') + '不适就退一档；严重时就医</span></div>' +
        history + '</section>';
    }
    const sw = C.switchProgress(activeRec, today);
    if (!sw) return '';
    const days = sw.schedule.map((pct, i) => {
      const d = i + 1;
      const cls = d < sw.day ? ' is-done' : d === sw.day ? ' is-today' : '';
      return '<li class="switch-day' + cls + '" title="第 ' + d + ' 天：新粮 ' + pct + '%，旧粮 ' + (100 - pct) + '%"><span>第 ' + d + ' 天</span><b>' + pct + '%</b></li>';
    }).join('');
    let nextLine = '';
    if (sw.completed) nextLine = '已全量换新粮，再观察 2–3 天。';
    else if (sw.nextPct === sw.pctNew) nextLine = '明天不变：新粮 ' + sw.nextPct + '%，旧粮 ' + (100 - sw.nextPct) + '%。';
    else nextLine = '耐受良好，明天：新粮 ' + sw.nextPct + '%，旧粮 ' + (100 - sw.nextPct) + '%。';
    const label = (C.SWITCH_LABELS[activeRec.days] && C.SWITCH_LABELS[activeRec.days].name) || (activeRec.days + ' 天计划');
    return '<section class="card switch-card is-active" id="switchCard"><div class="card-head"><div><p class="eyebrow">SWITCH MODE · ' + esc(label) + '</p><h2>换粮进行中</h2></div><span class="step-badge">第 ' + sw.day + ' / ' + sw.total + ' 天</span></div>' +
      '<p class="head-sub">新旧粮混匀，分早晚两次喂；草水照常。</p>' +
      '<div class="switch-progress-block"><div class="switch-progress-top"><strong>' + esc(activeRec.newName || '新粮') + ' <small>新粮</small></strong><b>' + sw.pctNew + '%</b></div>' +
        '<div class="switch-ratio-bar" role="img" aria-label="今天新粮 ' + sw.pctNew + '%，旧粮 ' + sw.pctOld + '%"><span class="is-new" style="width:' + sw.pctNew + '%"></span><span class="is-old" style="width:' + sw.pctOld + '%"></span></div>' +
        '<div class="switch-ratio-legend"><span><i class="is-new"></i>新粮 <b>' + sw.pctNew + '%</b></span><span><i class="is-old"></i>旧粮 <b>' + sw.pctOld + '%</b> · ' + esc(activeRec.oldName || '旧兔粮') + '</span></div></div>' +
      '<div class="switch-next-note"><span class="switch-next-ico">' + icon(sw.completed ? 'sparkle' : 'arrowRight') + '</span><p>' + esc(nextLine) + '</p></div>' +
      '<ol class="switch-days" aria-label="换粮日程，第 ' + sw.day + ' 天">' + days + '</ol>' +
      (sw.day === 1 ? '<p class="switch-day-one-hint">' + icon('info') + '便便变软就退一档，或咨询医生。</p>' : '') +
      '<div class="switch-actions"><button type="button" class="btn btn-ghost btn-sm" data-action="edit-switch" data-id="' + esc(activeRec.id) + '">' + icon('edit') + '调整计划</button>' +
        '<button type="button" class="btn btn-ghost btn-sm switch-end-btn" data-action="end-switch" data-id="' + esc(activeRec.id) + '">' + icon('check') + '结束换粮</button></div>' +
      history + '</section>';
  }
  function renderFeeding(rabbit, today) {
    const wa = L.weightAnalysis(state.weights, rabbit, today);
    const guide = L.feedingGuide(rabbit, wa.hasData ? wa.latest.weightKg : null, today);
    const young = guide.young;
    const head = pageHead({
      eyebrow: 'FEEDING PLAN', title: '每日喂养方案',
      desc: '按 ' + rabbit.name + ' 的年龄和体重估算，按体况微调。',
      action: '<button type="button" class="btn btn-ghost" data-action="add-weight">' + icon('weight') + (wa.hasData ? '更新体重' : '先记录体重') + '</button>'
    });

    const ratio = guide.ratio
      ? '<div class="feeding-ratio-card"><div class="ratio-copy"><p class="eyebrow">DAILY RATIO</p><h3>一日饮食的黄金比例</h3><p>牧草为主，蔬菜和兔粮作配角。</p></div>' +
        '<div class="ratio-visual"><div class="ratio-bar big" role="img" aria-label="牧草 80%，蔬菜 15%，兔粮 5%">' +
        guide.ratio.map(r => '<span style="width:' + r.pct + '%;background:' + r.color + '"><b>' + r.pct + '%</b></span>').join('') + '</div>' +
        '<div class="ratio-legend big">' + guide.ratio.map(r => '<span><i style="background:' + r.color + '"></i>' + esc(r.name) + ' <b>' + r.pct + '%</b></span>').join('') + '</div></div></div>'
      : '<div class="feeding-ratio-card is-young"><div class="ratio-copy"><p class="eyebrow">GROWING STAGE</p><h3>' + esc(guide.stage.label) + '的饮食重点</h3><p>' + esc(guide.stage.summary) + '</p></div>' + '<div class="young-ratio">' + icon('leaf') + '<span>选<strong>幼兔配方</strong>，按包装或医生建议分次喂，同时提供提摩西草。</span></div></div>';

    const planCards = [
      { tone: 'hay', icon: 'wheat', tag: young ? '主食 · 无限量' : '主食 · 约 80%', title: '牧草', amount: guide.hay, note: guide.hayNote },
      { tone: 'clay', icon: 'bowl', tag: young ? '按建议量分次' : '配角 · 不超过 5%', title: '兔粮', amount: guide.pellets, note: guide.pelletNote },
      { tone: 'green', icon: 'leaf', tag: young ? '谨慎引入' : '配角 · 约 15%', title: '蔬菜', amount: guide.greens, note: guide.greensNote },
      { tone: 'sky', icon: 'droplet', tag: '饮水 · 全天', title: '清水', amount: guide.water, note: guide.waterNote }
    ];
    const planHTML = planCards.map(c =>
      '<article class="card plan-card tone-' + c.tone + '"><div class="plan-top"><span class="plan-ico">' + icon(c.icon) + '</span><span class="pill pill-outline">' + esc(c.tag) + '</span></div>' +
      '<h3>' + esc(c.title) + '</h3><strong class="plan-amount">' + esc(c.amount) + '</strong><p>' + esc(c.note) + '</p></article>'
    ).join('');

    const snacks = D.snacks.map(s => {
      const avoid = s.status === 'avoid';
      return '<details class="snack-item ' + (avoid ? 'is-avoid' : 'is-limited') + '"><summary><span class="snack-emoji">' + s.icon + '</span>' +
        '<span class="snack-name"><strong>' + esc(s.name) + '</strong><small>' + esc(s.amount) + '</small></span>' +
        '<span class="snack-status">' + (avoid ? '不喂' : '少量') + '</span>' + icon('chevronDown', 'snack-caret') + '</summary><p>' + esc(s.why) + '</p></details>';
    }).join('');

    return '<div class="page page-feeding">' + head +
      (wa.hasData
        ? '<div class="plan-basis"><span class="basis-avatar"><img src="' + rabbitImage(rabbit) + '" alt=""></span><span>按 <strong>' + esc(rabbit.name) + '</strong> · ' + esc(guide.stage.label) + ' · <strong>' + kgText(wa.latest.weightKg) + ' kg</strong> 估算</span><button type="button" class="text-link" data-action="edit-rabbit">核对档案 ' + icon('arrowRight') + '</button></div>'
        : '<div class="plan-basis is-warning">' + icon('info') + '<span>先记录体重，再估算兔粮和蔬菜份量。</span><button type="button" class="btn btn-primary btn-sm" data-action="add-weight">' + icon('plus') + '记录体重</button></div>') +
      togetherPanelHTML(rabbit, today) +
      ratio +
      '<div class="plan-grid">' + planHTML + '</div>' +
      '<section class="card snacks-card"><div class="card-head"><div><p class="eyebrow">SNACK GUIDE</p><h2>零食红绿灯</h2></div>' +
        '<div class="snack-legend"><span><i class="dot-limited"></i>偶尔少量</span><span><i class="dot-avoid"></i>不建议喂</span></div></div>' +
        '<div class="snack-list">' + snacks + '</div>' +
        '<p class="card-footnote">' + icon('info') + '<span>新食物先少量试，观察 24–48 小时。' + (young ? '幼兔不建议给零食。' : '零食不超过每日 5%。') + '</span></p></section>' +
      '<div class="feeding-extra-grid">' +
        switchCardHTML(rabbit, today) +
        '<section class="card feeding-notes-card"><div class="card-head"><div><p class="eyebrow">GOOD TO KNOW</p><h2>喂养要点</h2></div></div>' +
          '<ul class="friendly-list">' +
            '<li><span class="list-ico">' + icon('wheat') + '</span><div><strong>草架常备</strong><p>24 小时无限量，受潮发霉就扔掉。</p></div></li>' +
            '<li><span class="list-ico">' + icon('clock') + '</span><div><strong>兔粮定时定量</strong><p>早晚两次；贪粮少吃草，就先减兔粮。</p></div></li>' +
            '<li><span class="list-ico">' + icon('alert') + '</span><div><strong>突然不吃草要警惕</strong><p>超 12 小时不吃不喝或便便骤减，立即就医。</p></div></li>' +
          '</ul>' +
          '<div class="source-note"><strong>饮食参考</strong><p>' + esc(guide.source) + '</p></div></section>' +
      '</div>' +
    '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 页面：每日问卷（回答 → 次日建议）
   * ------------------------------------------------------------------ */
  function renderCoach(rabbit, today) {
    if (!coachDate || coachDraftKey !== rabbit.id + '|' + coachDate || coachDate > today) resetCoachDraft(rabbit, today);
    let check = getCoachCheck(rabbit.id, coachDate);
    let plan = check ? coachPlanForCheck(check, rabbit) : null;
    if (check && !plan) check = null;
    const qData = C.buildDailyQuestionnaire(state, rabbit, coachDate);
    const qs = qData.questions;
    const sw = qData.switch;
    const arrival = qData.arrival;
    const isToday = coachDate === today;
    const yesterday = L.addDaysISO(coachDate, -1);
    const tomorrow = L.addDaysISO(coachDate, 1);
    const nextLabel = cnDate(tomorrow);
    const stage = L.rabbitStage(rabbit, coachDate);
    const wa = L.weightAnalysis(state.weights, rabbit, coachDate);
    const editing = !check || coachEditing;

    const head = pageHead({
      eyebrow: 'DAILY CHECK-IN', title: '每日照护问卷',
      desc: '一分钟记下 ' + rabbit.name + ' 的草、粮、便便和精神，生成明日建议。'
    });

    const dateBar = '<section class="coach-datebar" aria-label="选择问卷日期">' +
      '<button type="button" class="icon-btn soft coach-date-arrow" data-action="coach-date" data-date="' + yesterday + '" aria-label="前一天">' + icon('chevronLeft') + '</button>' +
      '<div class="coach-date-center"><span class="coach-date-weekday">' + esc(L.weekdayShort(coachDate)) + '</span><strong>' + esc(cnDate(coachDate)) + '</strong><small>' + (isToday ? '今天 · 回答后生成明日建议' : '历史记录 · 可补记当天的观察') + '</small></div>' +
      '<button type="button" class="icon-btn soft coach-date-arrow" data-action="coach-date" data-date="' + tomorrow + '" aria-label="后一天"' + (isToday ? ' disabled' : '') + '>' + icon('chevronRight') + '</button>' +
      (isToday ? '' : '<button type="button" class="btn btn-soft btn-sm coach-today-btn" data-action="coach-today">' + icon('calendar') + '回到今天</button>') +
      '</section>';

    const context = '<div class="coach-context">' +
      (arrival ? '<span class="pill pill-cream">' + icon('heart') + esc(arrival.label) + '</span>' : '<button type="button" class="pill pill-outline coach-context-link" data-action="edit-rabbit">' + icon('home') + '填写到家日</button>') +
      (sw ? '<span class="pill pill-soft">' + icon('swap') + '换粮第 ' + sw.day + ' / ' + sw.total + ' 天 · 新粮 ' + sw.pctNew + '%</span>' : '') +
      (check ? '<span class="pill pill-good">' + icon('check') + '已填写</span>' : '<span class="pill pill-outline">' + icon('clock') + '未填写</span>') +
      '</div>';

    const allChecks = (state.dailyChecks || []).filter(c => c && c.rabbitId === rabbit.id).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const historyItems = allChecks.length
      ? allChecks.map(c => {
          const p = coachPlanForCheck(c, rabbit);
          if (!p) return '';
          const meta = C.TONE_META[p.tone] || C.TONE_META.good;
          return '<button type="button" class="coach-history-item tone-' + esc(p.tone || 'good') + (c.date === coachDate ? ' is-active' : '') + '" data-action="coach-date" data-date="' + esc(c.date) + '">' +
            '<span class="coach-history-ico">' + icon(meta.icon) + '</span><span class="coach-history-copy"><strong>' + esc(cnDate(c.date)) + '</strong><small>' + esc(p.headline) + '</small></span>' + icon('chevronRight') + '</button>';
        }).join('')
      : '<p class="coach-history-empty">' + icon('clipboard') + '<span>还没有记录。</span></p>';

    const side = '<aside class="coach-side">' +
      '<section class="card coach-rabbit-card"><div class="coach-rabbit-top"><span class="coach-rabbit-avatar"><img src="' + rabbitImage(rabbit) + '" alt=""></span><div><p class="eyebrow">TODAY\'S LITTLE ONE</p><h2>' + esc(rabbit.name) + '</h2><span>' + esc(rabbit.breed) + ' · ' + esc(L.ageText(L.ageMonths(rabbit.birthday, coachDate))) + '</span></div></div>' +
        '<dl class="coach-facts"><div><dt>成长阶段</dt><dd>' + esc(stage.label) + '</dd></div><div><dt>到家相伴</dt><dd>' + (arrival ? esc(arrival.label) : '未填写') + '</dd></div><div><dt>换粮进度</dt><dd>' + (sw ? '第 ' + sw.day + ' 天 · 新粮 ' + sw.pctNew + '%' : '暂无') + '</dd></div><div><dt>最新体重</dt><dd>' + (wa.hasData ? kgText(wa.latest.weightKg) + ' kg' : '暂无记录') + '</dd></div></dl>' +
        '<button type="button" class="btn btn-ghost btn-sm coach-profile-btn" data-action="edit-rabbit">' + icon('edit') + '编辑档案</button></section>' +
      '<section class="card coach-history-card"><div class="card-head"><div><p class="eyebrow">CARE TRAIL</p><h2>问卷小记</h2></div><span class="count-badge">' + allChecks.length + '</span></div>' +
        (historyItems ? '<div class="coach-history-list">' + historyItems + '</div>' : '') +
        (historyItems === '' ? '<p class="coach-history-empty">' + icon('clipboard') + '<span>还没有记录。</span></p>' : '') + '</section>' +
      '<section class="tip-card coach-tip-card"><span class="tip-mark">' + icon('lightbulb') + '</span><div><h3>建议怎么来的？</h3><p>综合今日回答、年龄、体重、到家天数和换粮进度。仅供照护参考，有急症请立即就医。</p></div></section>' +
      '</aside>';

    let main = '';
    if (editing) {
      const answered = qs.filter(q => q.options.some(o => o.value === coachDraft[q.id])).length;
      const pct = Math.round(answered / Math.max(1, qs.length) * 100);
      const questionsHTML = qs.map((q, idx) => {
        const options = q.options.map(op => {
          const on = coachDraft[q.id] === op.value;
          return '<button type="button" class="coach-option' + (on ? ' is-selected' : '') + (op.emergency ? ' is-emergency' : '') + '" data-action="coach-answer" data-question-id="' + esc(q.id) + '" data-value="' + esc(op.value) + '" role="radio" aria-checked="' + on + '">' +
            '<span class="coach-radio">' + icon('check') + '</span><span class="coach-option-body"><strong>' + esc(op.label) + '</strong>' + (op.hint ? '<small>' + esc(op.hint) + '</small>' : '') + '</span>' +
            (op.emergency ? '<span class="coach-emergency-tag">' + icon('alert') + '急症信号</span>' : '') + '</button>';
        }).join('');
        return '<fieldset class="coach-question" data-question-id="' + esc(q.id) + '">' +
          '<legend><span class="coach-q-number">' + String(idx + 1).padStart(2, '0') + '</span><span class="coach-q-icon">' + icon(q.icon) + '</span><span class="coach-q-copy"><strong>' + esc(q.title) + '</strong><small>' + esc(q.hint || '') + '</small></span></legend>' +
          '<div class="coach-options" role="radiogroup" aria-label="' + esc(q.title) + '">' + options + '</div></fieldset>';
      }).join('');
      main = '<div class="coach-main">' +
        (check ? '<div class="coach-editing-note">' + icon('edit') + '<span>正在修改 ' + esc(cnDate(coachDate)) + ' 的回答。</span></div>' : '') +
        '<section class="card coach-form-card"><div class="coach-form-head"><div><p class="eyebrow">' + (isToday ? 'TODAY\'S CHECK-IN' : 'DAILY MEMORY') + '</p><h2>' + (check ? '修改 ' + esc(cnDate(coachDate)) + ' 的回答' : isToday ? '今天感觉怎么样？' : '补记 ' + esc(cnDate(coachDate)) + ' 的观察') + '</h2><p>' + (isToday ? '按真实情况选。' : '按记得的情况补记。') + '</p></div>' +
          '<div class="coach-progress" aria-live="polite"><div class="coach-progress-top"><span>问卷进度</span><strong id="coachProgressText">已答 ' + answered + ' / ' + qs.length + '</strong></div><div class="coach-progress-track"><i id="coachProgressBar" style="width:' + pct + '%"></i></div></div></div>' +
          '<form id="coach-form" data-date="' + coachDate + '" novalidate>' + questionsHTML +
            '<div class="coach-note-field"><label for="coachNote"><span>补充记录</span><small>选填 · 280 字内</small></label><textarea id="coachNote" name="coachNote" rows="3" maxlength="280" placeholder="例如：今天换了新草。">' + esc(coachDraftNote) + '</textarea></div>' +
            '<div id="coachEmergencyNotice" class="coach-emergency-notice"' + (qs.some(q => { const op = q.options.find(o => o.value === coachDraft[q.id]); return op && op.emergency; }) ? '' : ' hidden') + '>' + icon('alert') + '<div><strong>出现急症信号，请立即就医</strong><p>联系最近的异宠医院并尽快出发。不要在家等待、强行喂食或自行喂药。</p></div></div>' +
            '<p id="coachIncompleteHint" class="coach-incomplete-hint"' + (answered === qs.length ? ' hidden' : '') + '>' + icon('info') + '<span>全部选完才能生成建议。</span></p>' +
            '<div class="coach-form-actions">' + (check ? '<button type="button" class="btn btn-ghost" data-action="cancel-coach-edit">取消修改</button>' : '') +
              '<button type="submit" id="coachSaveBtn" class="btn btn-primary"' + (answered === qs.length ? '' : ' disabled') + '>' + icon('sparkle') + '<span>' + (check ? '保存修改' : '生成' + (isToday ? '明日' : '次日') + '建议') + '</span></button></div>' +
            '<p class="coach-form-footnote">' + icon('shield') + '<span>回答仅保存在本机浏览器。</span></p>' +
          '</form></section></div>';
    } else {
      const meta = C.TONE_META[plan.tone] || C.TONE_META.good;
      const items = (plan.items || []).map((it, idx) => '<article class="coach-plan-item tone-' + esc(it.tone || 'info') + (plan.urgent && idx === 0 ? ' is-primary' : '') + '">' +
        '<div class="coach-plan-top"><span class="coach-plan-kicker">' + esc(it.kicker || '') + '</span><span class="coach-plan-ico">' + icon(it.icon || 'sparkle') + '</span></div>' +
        '<h3>' + esc(it.title) + '</h3><p>' + esc(it.text) + '</p></article>').join('');
      const flags = plan.flags || [];
      const answersHTML = flags.length
        ? flags.map(f => '<li class="coach-answer-item' + (f.emergency ? ' is-emergency' : '') + '"><span class="coach-answer-topic">' + esc(f.topic || '') + '</span><div><strong>' + esc(f.label || '') + '</strong>' + (f.emergency ? '<small>' + icon('alert') + '急症信号</small>' : '') + '</div></li>').join('')
        : '<li class="coach-answer-empty">这次没有记录到特别的情况。</li>';
      main = '<div class="coach-main">' +
        '<section class="coach-result-hero tone-' + esc(plan.tone) + '">' +
          '<div class="coach-hero-top"><span class="coach-tone-badge">' + icon(meta.icon) + esc(plan.toneLabel || meta.label) + '</span><span class="pill pill-cream">' + icon('calendar') + esc(nextLabel) + ' 照护</span></div>' +
          '<p class="eyebrow">NEXT-DAY CARE PLAN · 为 ' + esc(nextLabel) + ' 准备</p><h2>' + esc(plan.headline) + '</h2><p class="coach-result-summary">' + esc(plan.summary) + '</p>' +
          '<div class="coach-result-meta"><span>' + icon('clipboard') + '基于 ' + esc(cnDate(check.date)) + ' 的 ' + plan.answerCount + ' 项回答</span><span>' + icon('shield') + esc(plan.badge || meta.badge) + '</span></div>' +
        '</section>' +
        (plan.urgent ? '<div class="coach-urgent-callout">' + icon('alert') + '<div><strong>有急症信号，请立即就医。</strong><p>联系最近的异宠医院并尽快出发，不要在家等待。</p><a class="text-link" href="#/health">急症自查 ' + icon('arrowRight') + '</a></div></div>' : '') +
        '<div class="coach-plan-heading"><div><p class="eyebrow">TOMORROW\'S LITTLE PLAN</p><h2>' + esc(rabbit.name) + ' 的 ' + (plan.forDate ? esc(cnDate(plan.forDate)) : esc(nextLabel)) + '照护建议</h2></div><span class="pill pill-outline">' + icon('lightbulb') + '根据今天的回答调整</span></div>' +
        '<div class="coach-plan-grid">' + items + '</div>' +
        '<p class="coach-plan-disclaimer">' + icon('info') + '<span>仅供照护参考，不能替代兽医诊断。</span></p>' +
        '<section class="card coach-answer-card"><div class="card-head"><div><p class="eyebrow">YOUR ANSWERS</p><h2>' + esc(cnDate(check.date)) + '的回答记录</h2></div><span class="pill pill-soft">' + plan.answerCount + ' 项回答</span></div>' +
          '<ul class="coach-answer-list">' + answersHTML + '</ul>' +
          (check.note ? '<div class="coach-note"><span>补充记录</span><p>' + esc(check.note) + '</p></div>' : '') +
        '</section>' +
        '<div class="coach-result-actions">' +
          (isToday ? '<button type="button" class="btn btn-ghost" data-action="edit-coach">' + icon('edit') + '修改今日回答</button>' : '<button type="button" class="btn btn-primary" data-action="coach-today">' + icon('clipboard') + '填写今天的问卷</button>') +
          '<a class="btn btn-ghost" href="#/feeding">' + icon('feeding') + '查看每日喂养</a>' +
        '</div></div>';
    }

    return '<div class="page page-coach">' + head + dateBar + context + '<div class="coach-layout">' + main + side + '</div></div>';
  }
  function syncCoachFormUI() {
    const form = $('#coach-form');
    if (!form) return;
    const rabbit = getActive();
    if (!rabbit) return;
    const qData = C.buildDailyQuestionnaire(state, rabbit, form.dataset.date || coachDate);
    const qs = qData.questions;
    const answered = qs.filter(q => q.options.some(o => o.value === coachDraft[q.id])).length;
    const complete = C.isCompleteAnswers(qs, coachDraft);
    const text = $('#coachProgressText');
    if (text) text.textContent = '已答 ' + answered + ' / ' + qs.length;
    const bar = $('#coachProgressBar');
    if (bar) bar.style.width = Math.round(answered / Math.max(1, qs.length) * 100) + '%';
    const btn = $('#coachSaveBtn');
    if (btn) btn.disabled = !complete;
    const hint = $('#coachIncompleteHint');
    if (hint) hint.hidden = complete;
    const notice = $('#coachEmergencyNotice');
    if (notice) {
      let emergency = false;
      qs.forEach(q => { const op = q.options.find(o => o.value === coachDraft[q.id]); if (op && op.emergency) emergency = true; });
      notice.hidden = !emergency;
    }
  }
  function selectCoachOption(questionId, value) {
    const rabbit = getActive();
    if (!rabbit) return;
    const qData = C.buildDailyQuestionnaire(state, rabbit, coachDate);
    const q = qData.questions.find(item => item.id === questionId);
    if (!q || !q.options.some(o => o.value === value)) return;
    coachDraft[questionId] = value;
    $$('.coach-option').forEach(btn => {
      if (btn.dataset.questionId !== questionId) return;
      const on = btn.dataset.value === value;
      btn.classList.toggle('is-selected', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    syncCoachFormUI();
  }
  function goCoachDate(date) {
    const rabbit = getActive();
    const today = L.todayISO();
    if (!rabbit || !L.isValidISO(date) || date > today) return;
    resetCoachDraft(rabbit, date);
    renderApp();
    try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
  }
  function submitCoachForm(form) {
    const rabbit = getActive();
    if (!rabbit) return;
    const date = form.dataset.date || coachDate;
    const qData = C.buildDailyQuestionnaire(state, rabbit, date);
    if (!C.isCompleteAnswers(qData.questions, coachDraft)) { syncCoachFormUI(); return; }
    const note = String(coachDraftNote || '').trim().slice(0, 280);
    const plan = C.buildNextDayPlan(state, rabbit, date, coachDraft);
    const now = new Date().toISOString();
    state.dailyChecks = Array.isArray(state.dailyChecks) ? state.dailyChecks : [];
    const existing = getCoachCheck(rabbit.id, date);
    if (existing) {
      existing.answers = Object.assign({}, coachDraft);
      existing.note = note;
      existing.plan = plan;
      existing.updatedAt = now;
    } else {
      state.dailyChecks.push({ id: L.uid('check'), rabbitId: rabbit.id, date: date, answers: Object.assign({}, coachDraft), note: note, createdAt: now, updatedAt: now, plan: plan });
    }
    saveState();
    coachEditing = false;
    coachDraftKey = rabbit.id + '|' + date;
    renderApp();
    try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
    toast(plan.urgent ? '回答已保存。请优先联系异宠医生，不要在家等待。' : cnDate(plan.forDate) + ' 的照护建议已生成。');
  }

  /* ------------------------------------------------------------------ *
   * 页面：兔粮成分
   * ------------------------------------------------------------------ */
  function targetText(target) { return target === 'young' ? '幼兔配方' : '成兔配方'; }
  function metricValue(value) { return value == null || !isFinite(Number(value)) ? '—' : Number(value) + '%'; }
  function foodVerdict(a) {
    if (a.grade === 'A') return '草基高纤，可优先选。';
    if (a.grade === 'B') return '整体合适，可按年龄和体况选。';
    if (a.grade === 'C') return '有扣分项，不建议长期当主食。';
    return '评分偏低，建议换成草基粮。';
  }
  function portionResultHTML(foodId, weightRaw) {
    const food = state.foods.find(f => f.id === foodId);
    if (!food) return '<div class="portion-empty">' + icon('bowl') + '<p>还没有可用的兔粮，先添加一款吧。</p></div>';
    const kg = Number(weightRaw);
    if (!weightRaw || !isFinite(kg) || kg <= 0) return '<div class="portion-empty">' + icon('weight') + '<p>输入体重，查看每日兔粮参考量。</p></div>';
    const rabbit = getActive();
    if (!rabbit) return '';
    const today = L.todayISO();
    const analysis = L.analyzeFood(food);
    const guide = L.feedingGuide(rabbit, kg, today);
    let note = '';
    if (guide.young && food.target !== 'young') note = '幼兔期建议选幼兔配方。';
    else if (!guide.young && food.target === 'young') note = '幼兔配方蛋白偏高，成兔建议换草基粮。';
    else if (analysis.grade === 'C' || analysis.grade === 'D') note = foodVerdict(analysis);
    else if (!guide.hasWeight) note = '输入有效体重后估算。';
    else if (analysis.grade === 'A' && guide.young) note = '幼兔按包装或医生建议分次喂。';
    else note = '按体重估算，结合体况微调。';
    return '<div class="portion-top"><div class="portion-grade grade-' + analysis.grade + '"><strong>' + analysis.grade + '</strong><small>' + analysis.score + ' 分</small></div>' +
      '<div><span class="mini-label">成分分析 · ' + esc(targetText(food.target)) + '</span><h3>' + esc(food.name) + '</h3><p>' + esc(analysis.gradeLabel) + '</p></div></div>' +
      '<div class="portion-daily"><span class="portion-daily-ico">' + icon('bowl') + '</span><div><small>' + esc(rabbit.name) + ' 的每日兔粮参考（' + kgText(kg) + ' kg）</small><strong>' + esc(guide.pellets) + '</strong></div></div>' +
      '<p class="portion-note">' + esc(note) + '</p>' +
      '<button type="button" class="text-link" data-action="view-food" data-id="' + esc(food.id) + '">查看完整分析 ' + icon('arrowRight') + '</button>';
  }
  function renderFood(rabbit, today) {
    const wa = L.weightAnalysis(state.weights, rabbit, today);
    const gradeKeys = ['A', 'B', 'C', 'D'];
    const all = state.foods.map((food, idx) => ({ food, analysis: L.analyzeFood(food), idx }));
    const counts = { all: all.length }; gradeKeys.forEach(g => { counts[g] = all.filter(x => x.analysis.grade === g).length; });
    const filtered = all.filter(x => foodFilter === 'all' || x.analysis.grade === foodFilter)
      .sort((a, b) => gradeKeys.indexOf(a.analysis.grade) - gradeKeys.indexOf(b.analysis.grade) || a.idx - b.idx);
    const defaultWeight = wa.hasData ? kgText(wa.latest.weightKg) : '';
    const selectedFood = (state.foods.find(f => f.id === calcSelectedFood) ? calcSelectedFood : null) || (state.foods[0] && state.foods[0].id) || '';
    const head = pageHead({
      eyebrow: 'FOOD LABEL LAB', title: '兔粮成分分析',
      desc: '看懂配料表，为 ' + rabbit.name + ' 选一款合适的草基粮。',
      action: '<button type="button" class="btn btn-primary" data-action="add-food">' + icon('plus') + '添加一款兔粮</button>'
    });
    const filterBtns = '<button type="button" class="chip ' + (foodFilter === 'all' ? 'is-active' : '') + '" data-action="food-filter" data-filter="all">全部 <span>' + counts.all + '</span></button>' +
      gradeKeys.map(g => '<button type="button" class="chip ' + (foodFilter === g ? 'is-active' : '') + '" data-action="food-filter" data-filter="' + g + '"><b class="grade-dot grade-' + g + '">' + g + '</b>' + esc(L.FOOD_GRADES[g].label.split(' · ')[0]) + ' <span>' + counts[g] + '</span></button>').join('');

    let cards;
    if (!all.length) {
      cards = '<div class="card empty-state food-empty"><span class="empty-art">' + icon('food') + '</span><h2>还没有兔粮档案</h2><p>添加正在喂的兔粮，按包装填写成分，就能查看分析。</p><button type="button" class="btn btn-primary" data-action="add-food">' + icon('plus') + '添加第一款兔粮</button></div>';
    } else if (!filtered.length) {
      cards = '<div class="card empty-state food-empty"><span class="empty-art">' + icon('sparkle') + '</span><h2>这个等级下还没有兔粮</h2><p>切回「全部」看看，或添加一款新兔粮。</p><button type="button" class="btn btn-ghost" data-action="food-filter" data-filter="all">查看全部兔粮</button></div>';
    } else {
      cards = '<div class="food-grid">' + filtered.map(x => {
        const f = x.food, a = x.analysis;
        const metrics = [
          ['粗纤维', f.fiber], ['粗蛋白', f.protein], ['粗脂肪', f.fat], ['钙', f.calcium]
        ].map(m => '<div><small>' + m[0] + '</small><strong>' + metricValue(m[1]) + '</strong></div>').join('');
        return '<article class="card food-card grade-' + a.grade + '">' +
          '<div class="food-card-top"><span class="food-target">' + esc(targetText(f.target)) + '</span><span class="grade-pill grade-' + a.grade + '"><b>' + a.grade + '</b>' + esc(a.gradeLabel) + '</span></div>' +
          '<div class="food-title-row"><div><h3>' + esc(f.name) + '</h3><p class="food-brand">' + esc(f.brand || '未填写品牌') + '</p></div>' +
          '<div class="food-score grade-' + a.grade + '"><strong>' + a.score + '</strong><small>/100</small></div></div>' +
          '<div class="food-first"><small>第一配料</small><strong>' + esc(a.firstIngredient || '未填写配料') + '</strong></div>' +
          '<div class="food-metrics">' + metrics + '</div>' +
          '<p class="food-verdict">' + esc(foodVerdict(a)) + '</p>' +
          '<div class="food-actions"><button type="button" class="btn btn-soft btn-sm" data-action="view-food" data-id="' + esc(f.id) + '">' + icon('book') + '查看完整分析</button>' +
          '<span class="grow"></span><button type="button" class="icon-btn soft" data-action="edit-food" data-id="' + esc(f.id) + '" aria-label="编辑 ' + esc(f.name) + '">' + icon('edit') + '</button>' +
          '<button type="button" class="icon-btn soft danger-hover" data-action="delete-food" data-id="' + esc(f.id) + '" aria-label="删除 ' + esc(f.name) + '">' + icon('trash') + '</button></div></article>';
      }).join('') + '</div>';
    }

    return '<div class="page page-food">' + head +
      '<div class="food-intro-strip"><span class="intro-mark">' + icon('sparkle') + '</span><p>首位配料选牧草，粗纤维越高越好。</p></div>' +
      '<section class="card calc-card"><div class="calc-copy"><p class="eyebrow">PORTION CALCULATOR</p><h2>' + esc(rabbit.name) + '每天吃多少？</h2>' +
        '<p class="head-sub">选兔粮，填体重。</p>' +
        '<div class="calc-fields"><label class="field"><span>选择兔粮</span><select id="calcFood">' +
          (state.foods.length ? state.foods.map(f => '<option value="' + esc(f.id) + '"' + (f.id === selectedFood ? ' selected' : '') + '>' + esc(f.name) + ' · ' + esc(targetText(f.target)) + '</option>').join('') : '<option value="">还没有兔粮</option>') +
        '</select></label><label class="field"><span>兔兔当前体重（kg）</span><div class="input-with-unit"><input id="calcWeight" type="number" inputmode="decimal" min="0.2" max="15" step="0.01" value="' + esc(defaultWeight) + '" placeholder="例如 1.85"><em>kg</em></div></label></div>' +
        '<p class="calc-hint">' + icon('info') + (wa.hasData ? '已填入 ' + cnDate(wa.latest.date) + ' 的体重，可修改。' : '暂无体重，请手动输入。') + '</p></div>' +
        '<div class="calc-result" id="portionResult" aria-live="polite">' + portionResultHTML(selectedFood, defaultWeight) + '</div></section>' +
      '<div class="criteria-row"><span>' + icon('shield') + '5 项参考</span><span>粗纤维</span><span>粗蛋白</span><span>粗脂肪</span><span>钙</span><span>配料与添加物</span><em>仅供选购参考</em></div>' +
      '<section class="food-list-section"><div class="list-head"><div><p class="eyebrow">MY FOOD CABINET</p><h2>我的兔粮柜 <span class="count-badge">' + all.length + '</span></h2></div><div class="chip-row food-filters">' + filterBtns + '</div></div>' + cards + '</section>' +
    '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 页面：健康观察室
   * ------------------------------------------------------------------ */
  function urgencyClass(d) {
    if (String(d.urgency).indexOf('危急') !== -1) return 'critical';
    if (String(d.urgency).indexOf('高') !== -1) return 'urgent';
    return 'watch';
  }
  function triageResultHTML() {
    const total = triageSelected.size;
    if (!total) {
      return '<div class="triage-empty"><span class="triage-illustration">' + icon('health') + '</span><h3>选表现，看紧急程度</h3><p>勾选左侧症状。</p>' +
        '<div class="triage-rules"><span class="rule-dot danger"></span>急症 → 立即就医<span class="rule-dot warn"></span>尽快排查 → 今天联系医生<span class="rule-dot calm"></span>可留意 → 加重再就医</div></div>';
    }
    const res = L.triage(Array.from(triageSelected), D.symptoms, D.diseases, D.urgencyMeta);
    if (!res.level) return '';
    const meta = res.meta;
    const toneIcon = meta.tone === 'danger' ? 'alert' : meta.tone === 'warn' ? 'clock' : 'shield';
    const picked = res.picked.map(s => '<span class="pill pill-outline">' + esc(s.label) + '</span>').join('');
    const matches = res.matches.map(m => '<a class="match-row" href="#/health/' + esc(m.disease.id) + '"><span class="match-ico">' + m.disease.icon + '</span><span class="match-copy"><strong>' + esc(m.disease.name) + '</strong><small>符合 ' + m.count + ' 项：' + esc(m.labels.join('、')) + '</small></span>' + icon('chevronRight') + '</a>').join('');
    return '<div class="triage-result tone-' + meta.tone + '">' +
      '<div class="triage-verdict"><span class="verdict-ico">' + icon(toneIcon) + '</span><div><p class="eyebrow">' + esc(meta.short) + '</p><h3>' + esc(meta.label) + '</h3></div></div>' +
      '<p class="triage-text">' + esc(meta.text) + '</p>' +
      '<div class="picked-group"><small>你勾选了 ' + total + ' 项</small><div class="picked-pills">' + picked + '</div></div>' +
      (matches ? '<div class="match-group"><small>可能相关 · 仅供就医沟通</small>' + matches + '</div>' : '') +
      '<div class="triage-actions"><button type="button" class="btn btn-ghost btn-sm" data-action="clear-triage">' + icon('close') + '清除勾选</button><a class="btn btn-soft btn-sm" href="#/reminders">' + icon('clock') + '准备就医清单</a></div>' +
      '<p class="triage-disclaimer">' + icon('info') + '<span>仅供参考，不能确诊；加重请及时就医。</span></p></div>';
  }
  function updateTriageUI() {
    const box = $('#triageResult');
    if (box) box.innerHTML = triageResultHTML();
    const count = $('#triageCount');
    if (count) { count.textContent = triageSelected.size ? '已选 ' + triageSelected.size + ' 项' : ''; }
  }
  function filterHealthSearch(query) {
    const q = String(query || '').trim().toLowerCase();
    let diseaseShown = 0;
    $$('.symptom-check').forEach(el => {
      const show = !q || String(el.dataset.search || '').includes(q);
      el.hidden = !show;
    });
    $$('.symptom-group').forEach(group => {
      const any = $$('.symptom-check', group).some(el => !el.hidden);
      group.hidden = !any;
    });
    $$('.disease-card').forEach(el => {
      const show = !q || String(el.dataset.search || '').includes(q);
      el.hidden = !show; if (show) diseaseShown++;
    });
    const noResult = $('#diseaseNoResult'); if (noResult) noResult.hidden = diseaseShown !== 0;
    const emptySearch = $('#symptomNoResult'); if (emptySearch) emptySearch.hidden = $$('.symptom-group').some(g => !g.hidden);
  }
  function renderHealth(rabbit, today) {
    const head = pageHead({
      eyebrow: 'HEALTH OBSERVATORY', title: '健康观察室',
      desc: '常见症状自查、疾病参考和就医提示。',
      action: '<a class="btn btn-ghost" href="#/weight">' + icon('weight') + '看看体重趋势</a>'
    });
    const groups = [];
    const map = {};
    D.symptoms.forEach(s => {
      if (!map[s.group]) { map[s.group] = { name: s.group, items: [] }; groups.push(map[s.group]); }
      map[s.group].items.push(s);
    });
    const symptomHTML = groups.map(g =>
      '<section class="symptom-group"><h3>' + esc(g.name) + ' <span>' + g.items.length + '</span></h3><div class="symptom-list">' +
      g.items.map(s => '<label class="symptom-check" data-search="' + esc((s.label + ' ' + s.desc + ' ' + s.group).toLowerCase()) + '"><input type="checkbox" data-symptom="' + esc(s.id) + '"' + (triageSelected.has(s.id) ? ' checked' : '') + '>' +
        '<span class="check-box">' + icon('check') + '</span><span class="symptom-text"><strong>' + esc(s.label) + '</strong><small>' + esc(s.desc) + '</small></span></label>').join('') +
      '</div></section>').join('');
    const cards = D.diseases.map(d => {
      const cls = urgencyClass(d);
      const search = [d.name, d.en, d.category, d.summary, d.urgency].concat(d.signs || []).join(' ').toLowerCase();
      return '<a class="card disease-card" href="#/health/' + esc(d.id) + '" data-search="' + esc(search) + '">' +
        '<div class="disease-top"><span class="disease-emoji">' + d.icon + '</span><span class="disease-badge ' + cls + '">' + esc(d.urgency) + '紧急度</span></div>' +
        '<span class="disease-cat">' + esc(d.category) + '</span><h3>' + esc(d.name) + '</h3>' +
        '<span class="disease-more">查看详情 ' + icon('arrowRight') + '</span></a>';
    }).join('');
    return '<div class="page page-health">' + head +
      '<div class="health-alert-strip"><span class="alert-emoji">' + icon('alert') + '</span><div><strong>出现这些，别在家等：</strong>超过 12 小时不吃不喝或无便、腹胀、呼吸困难、突然歪头或抽搐、流血或剧痛，请立即就医。</div></div>' +
      '<section class="card triage-card"><div class="card-head triage-head"><div><p class="eyebrow">SYMPTOM CHECK</p><h2>' + esc(rabbit.name) + ' 现在怎么样？</h2><p class="head-sub">如实勾选，可多选。</p></div>' +
        '<div class="health-search"><span>' + icon('health') + '</span><input id="symptomSearch" type="search" placeholder="搜索症状或疾病，如：便便、歪头" aria-label="搜索症状或疾病" autocomplete="off"><em id="triageCount">' + (triageSelected.size ? '已选 ' + triageSelected.size + ' 项' : '') + '</em></div></div>' +
        '<div class="triage-layout"><div class="symptom-panel"><div class="symptom-groups">' + symptomHTML + '</div><p id="symptomNoResult" class="no-result" hidden>没有匹配的症状，换个词试试。</p></div>' +
          '<aside class="triage-panel" aria-live="polite"><div id="triageResult">' + triageResultHTML() + '</div></aside></div></section>' +
      '<section class="disease-section"><div class="list-head"><div><p class="eyebrow">COMMON CONDITIONS</p><h2>常见疾病图鉴 <span class="count-badge">' + D.diseases.length + '</span></h2></div></div>' +
        '<div class="disease-grid">' + cards + '</div><p id="diseaseNoResult" class="no-result card" hidden>没有匹配的疾病，换个词试试。</p></section>' +
    '</div>';
  }
  function renderHealthDetail(id) {
    const d = D.diseases.find(x => x.id === id);
    if (!d) {
      return '<div class="page page-health-detail"><a class="back-link" href="#/health">' + icon('chevronLeft') + '返回健康观察室</a><div class="card empty-state"><span class="empty-art">' + icon('health') + '</span><h2>没有找到这个疾病条目</h2><p>它可能已被移除，或链接有误。</p><a class="btn btn-primary" href="#/health">回到健康观察室</a></div></div>';
    }
    const cls = urgencyClass(d);
    const related = (d.related || []).map(rid => D.diseases.find(x => x.id === rid)).filter(Boolean);
    const urgentSigns = D.symptoms.filter(s => s.severity === 'emergency' && (s.diseases || []).includes(d.id));
    const list = (arr, ordered) => '<' + (ordered ? 'ol' : 'ul') + ' class="detail-list' + (ordered ? ' numbered' : '') + '">' + (arr || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</' + (ordered ? 'ol' : 'ul') + '>';
    const banner = cls === 'critical'
      ? '<div class="critical-banner">' + icon('alert') + '<div><strong>需要争分夺秒，立即就医</strong><p>马上联系最近的异宠医院并出发。路上注意保温，不要强行喂食、灌水或用药。</p></div></div>'
      : (cls === 'urgent' ? '<div class="urgent-banner">' + icon('clock') + '<div><strong>建议今天让异宠医生评估</strong><p>若同时不吃不喝、无便、精神沉郁或疼痛，请按急症处理。</p></div></div>' : '');
    return '<div class="page page-health-detail"><a class="back-link" href="#/health">' + icon('chevronLeft') + '返回健康观察室</a>' +
      '<header class="disease-hero tone-' + cls + '"><div class="disease-hero-emoji">' + d.icon + '</div><div class="disease-hero-copy"><div class="hero-tags"><span class="pill pill-cream">' + esc(d.category) + '</span><span class="disease-badge ' + cls + '">紧急程度 · ' + esc(d.urgency) + '</span></div>' +
        '<h1>' + esc(d.name) + '</h1><p class="disease-hero-en">' + esc(d.en) + '</p><p class="disease-hero-sum">' + esc(d.summary) + '</p></div></header>' + banner +
      '<div class="detail-layout"><div class="detail-main">' +
        '<section class="card detail-card"><h2><span class="section-mark">' + icon('alert') + '</span>典型信号</h2>' + list(d.signs, false) + '</section>' +
        '<section class="card detail-card"><h2><span class="section-mark">' + icon('info') + '</span>常见原因</h2>' + list(d.causes, false) + '</section>' +
        '<section class="card detail-card home-card"><h2><span class="section-mark">' + icon('heart') + '</span>可以做的家庭照护</h2>' + list(d.home, true) + '</section>' +
        '<section class="card detail-card never-card"><h2><span class="section-mark">' + icon('close') + '</span>千万不要这样做</h2>' + list(d.never, false) + '</section>' +
      '</div><aside class="detail-side">' +
        (urgentSigns.length ? '<section class="card urgent-signs-card"><h2>' + icon('phone') + '出现这些，立即就医</h2><ul>' + urgentSigns.map(s => '<li><strong>' + esc(s.label) + '</strong><small>' + esc(s.desc) + '</small></li>').join('') + '</ul></section>' : '') +
        '<section class="card detail-card"><h2><span class="section-mark">' + icon('shield') + '</span>如何预防</h2>' + list(d.prevention, false) + '</section>' +
        (related.length ? '<section class="card related-card"><h2>可能相关</h2><div class="related-list">' + related.map(r => '<a href="#/health/' + esc(r.id) + '"><span>' + r.icon + '</span><div><strong>' + esc(r.name) + '</strong><small>' + esc(r.category) + '</small></div>' + icon('chevronRight') + '</a>').join('') + '</div></section>' : '') +
        '<section class="card vet-card"><span class="vet-mark">' + icon('phone') + '</span><h2>就诊前准备好这些</h2><ul><li>症状开始的时间与变化</li><li>近期进食、饮水、排便记录</li><li>体重曲线</li><li>兔粮、牧草和药物清单</li></ul><a class="text-link" href="#/reminders">用提醒记下照护时间 ' + icon('arrowRight') + '</a></section>' +
      '</aside></div>' +
    '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 页面：成长相册
   * ------------------------------------------------------------------ */
  function albumAllFor(rabbit) { return state.album.filter(p => p.rabbitId === rabbit.id); }
  function albumVisibleFor(rabbit) {
    return albumAllFor(rabbit).filter(p => albumFilter === '全部' || (p.tags || []).includes(albumFilter))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }
  function photoCardHTML(p, timeline) {
    const rabbit = state.rabbits.find(r => r.id === p.rabbitId) || getActive();
    const tags = (p.tags || []).filter(Boolean);
    const ribbonTag = tags[0] || '日常';
    return '<article class="photo-card' + (timeline ? ' is-timeline' : '') + '">' +
      '<button type="button" class="photo-frame" data-action="view-photo" data-id="' + esc(p.id) + '" aria-label="查看照片：' + esc(p.title || '兔兔成长记录') + '">' +
        '<img class="photo-img" src="' + esc(photoSrc(p)) + '" alt="' + esc(p.title || '兔兔成长照片') + '" loading="lazy" draggable="false">' +
        (ribbonTag && !timeline ? '<span class="photo-ribbon">' + esc(ribbonTag) + '</span>' : '') +
        '<span class="photo-zoom">' + icon('camera') + ' 查看大图</span></button>' +
      '<div class="photo-body"><div class="photo-meta"><time>' + cnDate(p.date) + ' · ' + L.weekdayShort(p.date) + '</time><span class="photo-by"><img src="' + rabbitImage(rabbit) + '" alt="">' + esc(rabbit.name) + '</span></div>' +
        '<h3>' + esc(p.title || '没有标题的小日常') + '</h3><p class="photo-text">' + esc(p.text || '') + '</p>' +
        '<div class="photo-foot"><div class="tag-row">' + tags.map(t => '<span class="tag-pill">#' + esc(t) + '</span>').join('') + '</div>' +
          '<div class="photo-actions"><button type="button" class="icon-btn soft" data-action="edit-photo" data-id="' + esc(p.id) + '" aria-label="编辑这条成长记录">' + icon('edit') + '</button><button type="button" class="icon-btn soft danger-hover" data-action="delete-photo" data-id="' + esc(p.id) + '" aria-label="删除这条成长记录">' + icon('trash') + '</button></div></div>' +
      '</div></article>';
  }
  function renderAlbum(rabbit, today) {
    const all = albumAllFor(rabbit);
    const visible = albumVisibleFor(rabbit);
    const head = pageHead({
      eyebrow: 'GROWING-UP ALBUM', title: '成长相册',
      desc: '收藏 ' + rabbit.name + ' 的每个可爱瞬间。',
      action: '<button type="button" class="btn btn-primary" data-action="add-photo">' + icon('camera') + '上传成长记录</button>'
    });
    const cover = all.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 3);
    const banner = '<section class="album-banner"><div class="album-banner-copy"><p class="eyebrow">LITTLE MOMENTS, BIG LOVE</p><h2>每一张，都是被爱的证据。</h2><p>已收藏 <strong>' + all.length + '</strong> 个瞬间，只存本机。</p></div>' +
      '<div class="album-polaroids" aria-hidden="true">' + (cover.length ? cover.map((p, i) => '<span class="polaroid p' + i + '"><img src="' + esc(photoSrc(p)) + '" alt=""></span>').join('') : '<span class="polaroid p0 empty-polaroid">' + icon('camera') + '</span><span class="polaroid p1 empty-polaroid">' + icon('heart') + '</span><span class="polaroid p2 empty-polaroid">' + icon('sparkle') + '</span>') + '</div></section>';

    if (!all.length) {
      return '<div class="page page-album">' + head + banner +
        '<div class="card empty-state album-empty"><span class="empty-art">' + icon('album') + '</span><h2>从第一张照片开始</h2><p>上传 ' + esc(rabbit.name) + ' 的照片，写下当时的故事。</p>' +
        '<button type="button" class="btn btn-primary" data-action="add-photo">' + icon('camera') + '上传第一张照片</button><p class="empty-hint">支持 JPG / PNG / WebP / GIF，仅保存在本机。</p></div></div>';
    }

    const tags = ['全部'].concat(PHOTO_TAGS.slice());
    const toolbar = '<div class="album-toolbar"><div class="chip-row album-filters">' +
      tags.map(t => '<button type="button" class="chip ' + (albumFilter === t ? 'is-active' : '') + '" data-action="album-filter" data-tag="' + esc(t) + '">' + esc(t) + '</button>').join('') +
      '</div><div class="view-toggle" role="group" aria-label="相册显示方式"><button type="button" class="' + (albumView === 'grid' ? 'is-active' : '') + '" data-action="set-album-view" data-view="grid" aria-pressed="' + (albumView === 'grid') + '">' + icon('album') + '相册</button><button type="button" class="' + (albumView === 'timeline' ? 'is-active' : '') + '" data-action="set-album-view" data-view="timeline" aria-pressed="' + (albumView === 'timeline') + '">' + icon('clock') + '时间轴</button></div></div>';

    let content;
    if (!visible.length) {
      content = '<div class="card empty-state album-empty small"><span class="empty-art">' + icon('album') + '</span><h2>「' + esc(albumFilter) + '」下还没有照片</h2><p>换个标签，或收录今天的故事。</p><button type="button" class="btn btn-ghost" data-action="album-filter" data-tag="全部">查看全部照片</button></div>';
    } else if (albumView === 'timeline') {
      content = '<div class="album-timeline">' + visible.map(p => {
        const d = L.fromISO(p.date);
        return '<div class="timeline-item"><div class="timeline-date"><strong>' + d.getFullYear() + '</strong><span>' + cnDate(p.date) + '</span><small>' + L.weekdayShort(p.date) + '</small></div><span class="timeline-dot"></span>' + photoCardHTML(p, true) + '</div>';
      }).join('') + '</div>';
    } else {
      content = '<div class="photo-grid">' + visible.map(p => photoCardHTML(p, false)).join('') + '</div>';
    }
    return '<div class="page page-album">' + head + banner + toolbar + content + '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 页面：喂草提醒
   * ------------------------------------------------------------------ */
  function notificationPermission() {
    if (!('Notification' in window)) return 'unsupported';
    try { return Notification.permission; } catch (err) { return 'unsupported'; }
  }
  function renderReminders(rabbit, today) {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const all = L.sortReminders(state.reminders.filter(r => r.rabbitId === rabbit.id));
    const next = L.nextReminder(state.reminders, now, rabbit.id);
    const perm = notificationPermission();
    const muted = state.settings.notifications === false;
    const head = pageHead({
      eyebrow: 'FEEDING REMINDERS', title: '喂草提醒',
      desc: '按时添草、换水、喂粮，照顾更从容。',
      action: '<button type="button" class="btn btn-primary" data-action="add-reminder">' + icon('plus') + '添加提醒</button>'
    });
    const nextCopy = next
      ? '<div class="next-main"><span class="next-caption">下一次提醒 · ' + (next.isTomorrow ? '明天' : '今天') + '</span><strong>' + esc(next.reminder.time) + '</strong><h2>' + esc(next.reminder.title) + '</h2><p>' + esc(rabbit.name) + ' · ' + (next.inMinutes < 60 ? '还有 ' + next.inMinutes + ' 分钟' : '还有 ' + Math.floor(next.inMinutes / 60) + ' 小时 ' + (next.inMinutes % 60) + ' 分钟') + '</p></div>'
      : '<div class="next-main"><span class="next-caption">下一次提醒</span><strong class="no-next">暂无</strong><h2>还没有启用的提醒</h2><p>添加一条，按时照顾它。</p></div>';
    let notifyBox;
    if (muted) {
      notifyBox = '<div class="notify-box"><span class="notify-ico is-off">' + icon('bell') + '</span><div><strong>提醒已暂停</strong><p>可在设置里重新开启。</p></div><button type="button" class="btn btn-ghost btn-sm" data-action="open-settings">' + icon('settings') + '去设置</button></div>';
    } else if (perm === 'granted') {
      notifyBox = '<div class="notify-box"><span class="notify-ico is-on">' + icon('shield') + '</span><div><strong>浏览器通知已开启</strong><p>页面打开时会弹出提醒。</p></div><button type="button" class="btn btn-ghost btn-sm" data-action="test-notification">' + icon('bell') + '测试提醒</button></div>';
    } else if (perm === 'default') {
      notifyBox = '<div class="notify-box"><span class="notify-ico">' + icon('bell') + '</span><div><strong>开启浏览器通知</strong><p>到点弹出系统提醒。</p></div><button type="button" class="btn btn-soft btn-sm" data-action="request-notifications">' + icon('bell') + '开启通知</button></div>';
    } else if (perm === 'denied') {
      notifyBox = '<div class="notify-box"><span class="notify-ico is-off">' + icon('info') + '</span><div><strong>通知已被拒绝</strong><p>可在站点设置中重新允许。</p></div></div>';
    } else {
      notifyBox = '<div class="notify-box"><span class="notify-ico is-off">' + icon('info') + '</span><div><strong>暂不支持系统通知</strong><p>仍会在页面内提醒。</p></div></div>';
    }
    const suggest = [
      { time: '07:30', title: '早晨添草', type: 'hay' }, { time: '09:00', title: '清洗水碗换新水', type: 'water' },
      { time: '18:30', title: '傍晚补草', type: 'hay' }, { time: '20:00', title: '晚餐兔粮', type: 'pellet' }
    ];
    const suggestions = '<div class="reminder-suggest"><span>快速添加：</span>' + suggest.map(s => '<button type="button" class="suggest-chip" data-action="quick-reminder" data-time="' + s.time + '" data-title="' + s.title + '" data-type="' + s.type + '">' + icon('plus') + esc(s.time) + ' ' + esc(s.title) + '</button>').join('') + '</div>';
    const typeMap = { hay: { icon: 'wheat', label: '添草' }, pellet: { icon: 'bowl', label: '兔粮' }, water: { icon: 'droplet', label: '换水' } };
    let listHTML;
    if (!all.length) {
      listHTML = '<div class="reminder-empty"><span class="empty-round">' + icon('bell') + '</span><h3>还没有提醒</h3><p>选一个常用时间，或自己添加。</p><button type="button" class="btn btn-primary btn-sm" data-action="add-reminder">' + icon('plus') + '添加第一条提醒</button>' + suggestions + '</div>';
    } else {
      listHTML = '<div class="reminder-list">' + all.map(r => {
        const tp = typeMap[r.type] || typeMap.hay;
        const onDay = L.isReminderOnDay(r, today);
        const done = L.isReminderDone(state, r.id, today);
        const dueNow = onDay && !done && L.minutesOf(r.time) <= nowMin;
        let status = '';
        if (onDay && done) status = '<span class="rem-status is-done">' + icon('check') + '今日已完成</span>';
        else if (dueNow) status = '<button type="button" class="mini-complete" data-action="reminder-done" data-id="' + esc(r.id) + '">' + icon('check') + '标记今天已完成</button>';
        else if (onDay) status = '<span class="rem-status">今天 ' + esc(r.time) + ' 提醒</span>';
        else if (!r.enabled) status = '<span class="rem-status is-muted">已暂停</span>';
        return '<div class="reminder-row' + (r.enabled ? '' : ' is-disabled') + '"><div class="reminder-time">' + esc(r.time) + '</div>' +
          '<span class="reminder-type ' + (typeMap[r.type] ? r.type : 'hay') + '">' + icon(tp.icon) + '</span>' +
          '<div class="reminder-info"><div class="reminder-title-line"><h3>' + esc(r.title) + '</h3><span class="rem-type-label">' + tp.label + '</span></div><p>' + esc(L.REPEAT_LABELS[r.repeat] || '每天') + (r.note ? ' · ' + esc(r.note) : '') + '</p>' + status + '</div>' +
          '<div class="reminder-controls"><label class="switch" title="' + (r.enabled ? '暂停此提醒' : '启用此提醒') + '"><input type="checkbox" data-rem-toggle data-id="' + esc(r.id) + '"' + (r.enabled ? ' checked' : '') + ' aria-label="' + esc((r.enabled ? '暂停' : '启用') + r.title) + '"><span></span></label>' +
          '<button type="button" class="icon-btn soft" data-action="edit-reminder" data-id="' + esc(r.id) + '" aria-label="编辑提醒：' + esc(r.title) + '">' + icon('edit') + '</button>' +
          '<button type="button" class="icon-btn soft danger-hover" data-action="delete-reminder" data-id="' + esc(r.id) + '" aria-label="删除提醒：' + esc(r.title) + '">' + icon('trash') + '</button></div></div>';
      }).join('') + '</div>' + suggestions;
    }
    return '<div class="page page-reminders">' + head +
      '<section class="reminder-banner"><div class="next-card-inner">' + nextCopy + '</div>' + notifyBox + '</section>' +
      '<div class="reminder-layout"><section class="card reminder-main"><div class="card-head"><div><p class="eyebrow">SCHEDULE</p><h2>每日照护节奏 <span class="count-badge">' + all.length + '</span></h2></div><button type="button" class="btn btn-soft btn-sm" data-action="add-reminder">' + icon('plus') + '添加提醒</button></div>' + listHTML + '</section>' +
        '<aside class="reminder-side"><section class="card tip-card sage"><div class="tip-top"><span class="tip-mark">' + icon('lightbulb') + '</span><span class="eyebrow">HOW IT WORKS</span></div><h2>提醒怎么用？</h2><p class="reminder-howto">页面打开时到点提醒，关闭后不会响铃。<br>每条提醒只属于当前兔兔。</p></section>' +
          '<section class="card hydration-card"><span class="hydration-mark">' + icon('droplet') + '</span><h3>添草时顺便看一眼</h3><p>草够吗？水新鲜吗？便便正常吗？</p><a href="#/health" class="text-link">有异常？去健康室 ' + icon('arrowRight') + '</a></section></aside></div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 弹窗表单：体重 / 兔兔档案 / 兔粮 / 照片 / 提醒 / 设置 / 欢迎
   * ------------------------------------------------------------------ */
  function openWeightForm(id) {
    const rabbit = getActive();
    if (!rabbit) { toast('先创建一只兔兔的档案吧。'); return; }
    const rec = id ? state.weights.find(w => w.id === id && w.rabbitId === rabbit.id) : null;
    if (id && !rec) { toast('这条体重记录已经不存在了。'); return; }
    const today = L.todayISO();
    const stage = L.rabbitStage(rabbit, today);
    openModal(
      modalHead('WEIGHT JOURNAL', rec ? '编辑体重记录' : '记录体重') +
      '<form id="weight-form" data-id="' + esc(rec ? rec.id : '') + '" novalidate>' +
        '<div class="form-context"><span class="form-avatar"><img src="' + rabbitImage(rabbit) + '" alt=""></span><div><strong>' + esc(rabbit.name) + '</strong><small>' + esc(rabbit.breed) + ' · ' + esc(stage.label) + '</small></div></div>' +
        '<div class="field-row"><label class="field"><span>称重日期</span><input type="date" name="date" required max="' + today + '" value="' + esc(rec ? rec.date : today) + '"></label>' +
        '<label class="field"><span>体重</span><div class="input-with-unit"><input type="number" name="weightKg" inputmode="decimal" step="0.01" min="0.1" max="15" required placeholder="例如 1.85" value="' + (rec ? kgText(rec.weightKg) : '') + '" autofocus><em>kg</em></div></label></div>' +
        '<label class="field"><span>备注 <small>选填</small></span><textarea name="note" rows="2" maxlength="100" placeholder="例如：饭前称重，今天吃草很积极">' + esc(rec ? rec.note || '' : '') + '</textarea></label>' +
        '<p class="helper">' + icon('info') + '<span>建议固定在每周同一天、同一时间称重。' + (stage.id === 'young' ? '幼兔正在长身体，体重应稳步上升，建议每周称一次。' : '成兔体重通常应保持平稳，短期轻微波动先别紧张。') + '</span></p>' +
        '<p class="form-error" role="alert"></p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">' + icon('check') + (rec ? '保存修改' : '保存记录') + '</button></div>' +
      '</form>',
      { size: 'modal-md' }
    );
  }
  function submitWeightForm(form) {
    const rabbit = getActive();
    if (!rabbit) return;
    const errorEl = $('.form-error', form);
    const fd = new FormData(form);
    const id = form.dataset.id || '';
    const date = String(fd.get('date') || '');
    const kg = Number(fd.get('weightKg'));
    const note = String(fd.get('note') || '').trim();
    const today = L.todayISO();
    if (!L.isValidISO(date) || date > today) { errorEl.textContent = '请选择一个不晚于今天的日期。'; return; }
    if (!isFinite(kg) || kg < 0.1 || kg > 15) { errorEl.textContent = '请输入 0.1–15 kg 之间的体重，最多保留两位小数。'; return; }
    if (note.length > 100) { errorEl.textContent = '备注请控制在 100 个字以内。'; return; }
    const duplicate = state.weights.find(w => w.rabbitId === rabbit.id && w.date === date && w.id !== id);
    if (duplicate) { errorEl.textContent = '这一天已经有一条体重记录了，可以在下方列表里编辑它。'; return; }
    if (id) {
      const rec = state.weights.find(w => w.id === id && w.rabbitId === rabbit.id);
      if (!rec) { errorEl.textContent = '这条记录不存在，可能已被删除。'; return; }
      rec.date = date; rec.weightKg = L.round(kg, 2); rec.note = note;
      closeModal(); saveState(); renderApp(); toast('体重记录已更新。');
    } else {
      state.weights.push({ id: L.uid('w'), rabbitId: rabbit.id, date, weightKg: L.round(kg, 2), note, createdAt: new Date().toISOString() });
      closeModal(); saveState(); renderApp(); toast('已为 ' + rabbit.name + ' 记下体重。');
    }
  }

  function openRabbitSwitcher() {
    const today = L.todayISO();
    if (!state.rabbits.length) { openRabbitForm(); return; }
    const list = state.rabbits.map(r => {
      const on = r.id === state.activeRabbitId;
      const stage = L.rabbitStage(r, today);
      return '<button type="button" class="rabbit-option' + (on ? ' is-active' : '') + '" data-action="switch-rabbit" data-id="' + esc(r.id) + '">' +
        '<span class="rabbit-option-avatar"><img src="' + rabbitImage(r) + '" alt=""></span><span class="rabbit-option-copy"><strong>' + esc(r.name) + '</strong><small>' + esc(r.breed) + ' · ' + esc(stage.label) + ' · ' + esc(L.ageText(L.ageMonths(r.birthday, today))) + '</small></span>' +
        (on ? '<span class="current-tag">' + icon('check') + '当前</span>' : icon('chevronRight')) + '</button>';
    }).join('');
    openModal(
      modalHead('RABBIT PROFILES', '切换照护档案') +
      '<div class="rabbit-options">' + list + '</div>' +
      '<div class="modal-actions split"><button type="button" class="btn btn-soft" data-action="add-rabbit">' + icon('plus') + '新建兔兔档案</button>' +
      '<button type="button" class="btn btn-ghost" data-action="edit-rabbit">' + icon('edit') + '编辑当前档案</button></div>' +
      '<p class="modal-note">每一只兔兔都有独立的体重、喂养提醒和成长相册。</p>',
      { size: 'modal-sm' }
    );
  }
  function openRabbitForm(id) {
    const today = L.todayISO();
    let rec = null;
    if (id) {
      rec = state.rabbits.find(r => r.id === id) || null;
      if (!rec) { toast('没有找到这只兔兔的档案。'); return; }
    }
    const currentTheme = rec ? (RABBIT_THEMES[rec.theme] ? rec.theme : 'apricot') : 'apricot';
    const breedNames = D.breeds.map(b => b.name);
    if (rec && !breedNames.includes(rec.breed)) breedNames.push(rec.breed);
    const birthday = rec ? rec.birthday : L.birthdayFromAge(12, today);
    const themeRadios = Object.keys(RABBIT_THEMES).map(k =>
      '<label class="theme-choice' + (k === currentTheme ? ' is-checked' : '') + '" style="--swatch:' + RABBIT_THEMES[k].color + '"><input type="radio" name="theme" value="' + k + '"' + (k === currentTheme ? ' checked' : '') + '><span class="theme-dot"></span><span>' + esc(RABBIT_THEMES[k].label) + '</span></label>').join('');
    openModal(
      modalHead(rec ? 'RABBIT PROFILE' : 'NEW FAMILY MEMBER', rec ? '编辑兔兔档案' : '添加兔兔档案') +
      '<form id="rabbit-form" data-id="' + esc(rec ? rec.id : '') + '" novalidate>' +
        '<div class="field-row"><label class="field"><span>名字</span><input type="text" name="name" maxlength="12" required placeholder="例如：糯米" value="' + esc(rec ? rec.name : '') + '" autofocus autocomplete="off"></label>' +
        '<label class="field"><span>品种</span><select name="breed">' + breedNames.map(b => '<option value="' + esc(b) + '"' + (rec && rec.breed === b ? ' selected' : (!rec && b === breedNames[0] ? ' selected' : '')) + '>' + esc(b) + '</option>').join('') + '</select></label></div>' +
        '<div class="field-row"><label class="field"><span>性别</span><select name="sex"><option value="female"' + (rec && rec.sex === 'female' ? ' selected' : '') + '>妹妹</option><option value="male"' + (rec && rec.sex === 'male' ? ' selected' : (!rec ? ' selected' : '')) + '>弟弟</option></select></label>' +
        '<label class="field"><span>生日 <small>不确定可填估计值</small></span><input type="date" name="birthday" max="' + today + '" min="' + L.addDaysISO(today, -365 * 20) + '" required value="' + esc(birthday) + '"></label></div>' +
        '<div class="field-row"><label class="field"><span>到家日 <small>选填 · 到家当天算第 1 天</small></span><input type="date" name="arrivalDate" max="' + today + '" value="' + esc(rec && rec.arrivalDate ? rec.arrivalDate : '') + '"></label>' +
        '<label class="field checkbox-field"><input type="checkbox" name="neutered"' + (rec && rec.neutered ? ' checked' : '') + '><span>已绝育</span></label></div>' +
            '<p class="helper">' + icon('info') + '<span>生日用于判断成长阶段，可填估计值。到家日用于计算相伴天数，前 14 天问卷会多问适应情况。</span></p>' +
        '<div class="field"><span>给档案选一个颜色</span><div class="theme-choices">' + themeRadios + '</div></div>' +
            '<label class="field"><span>想记住的小事 <small>选填</small></span><textarea name="note" rows="2" maxlength="120" placeholder="例如：喜欢把草叼回窝里慢慢吃。">' + esc(rec ? rec.note || '' : '') + '</textarea></label>' +
        '<p class="form-error" role="alert"></p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">' + icon('check') + (rec ? '保存档案' : '创建兔兔档案') + '</button></div>' +
      '</form>',
      { size: 'modal-md' }
    );
  }
  function submitRabbitForm(form) {
    const errorEl = $('.form-error', form);
    const fd = new FormData(form);
    const id = form.dataset.id || '';
    const name = String(fd.get('name') || '').trim();
    const breed = String(fd.get('breed') || '').trim();
    const sex = fd.get('sex') === 'male' ? 'male' : 'female';
    const birthday = String(fd.get('birthday') || '');
    const theme = RABBIT_THEMES[String(fd.get('theme'))] ? String(fd.get('theme')) : 'apricot';
    const neutered = fd.get('neutered') === 'on';
    const note = String(fd.get('note') || '').trim();
    const arrivalDate = String(fd.get('arrivalDate') || '');
    const today = L.todayISO();
    if (!name) { errorEl.textContent = '先给兔兔起个名字吧。'; return; }
    if (name.length > 12) { errorEl.textContent = '名字请控制在 12 个字以内。'; return; }
    if (!L.isValidISO(birthday) || birthday > today) { errorEl.textContent = '请填写一个不晚于今天的生日（可以是估计日期）。'; return; }
    if (note.length > 120) { errorEl.textContent = '备注请控制在 120 个字以内。'; return; }
    if (L.ageMonths(birthday, today) > 240) { errorEl.textContent = '生日看起来太早了，请检查一下年份。'; return; }
    if (arrivalDate && (!L.isValidISO(arrivalDate) || arrivalDate > today)) { errorEl.textContent = '到家日不能晚于今天，也可以留空以后再填。'; return; }
    if (id) {
      const rec = state.rabbits.find(r => r.id === id);
      if (!rec) { errorEl.textContent = '没有找到这份档案，它可能已被删除。'; return; }
      Object.assign(rec, { name, breed, sex, birthday, arrivalDate, theme, neutered, note });
      saveState(); closeModal(); renderApp(); toast('已保存 ' + name + ' 的档案。');
    } else {
      const rec = { id: L.uid('r'), name, breed, sex, birthday, arrivalDate, theme, neutered, note, createdAt: today };
      state.rabbits.push(rec);
      state.activeRabbitId = rec.id;
      delete state.empty;
      saveState(); closeModal(); renderApp(); toast('欢迎 ' + name + ' 来到苜苜手账。');
    }
  }

  function openFoodForm(id) {
    const rec = id ? state.foods.find(f => f.id === id) : null;
    if (id && !rec) { toast('这款兔粮已经不在兔粮柜里了。'); return; }
    const f = rec || { name: '', brand: '', target: 'adult', ingredients: '', fiber: null, protein: null, fat: null, calcium: null };
    openModal(
      modalHead('FOOD LABEL LAB', rec ? '编辑兔粮档案' : '添加一款兔粮') +
      '<form id="food-form" data-id="' + esc(rec ? rec.id : '') + '" novalidate>' +
        '<div class="field-row"><label class="field"><span>兔粮名称</span><input type="text" name="name" maxlength="30" required placeholder="例如：草本提摩西成兔粮" value="' + esc(f.name || '') + '" autofocus autocomplete="off"></label>' +
        '<label class="field"><span>品牌 <small>选填</small></span><input type="text" name="brand" maxlength="24" placeholder="例如：牧场手记" value="' + esc(f.brand || '') + '"></label></div>' +
        '<label class="field"><span>适用阶段</span><select name="target"><option value="adult"' + (f.target !== 'young' ? ' selected' : '') + '>成兔配方（1 岁以上）</option><option value="young"' + (f.target === 'young' ? ' selected' : '') + '>幼兔配方（6 月龄以下）</option></select></label>' +
        '<label class="field"><span>配料表 <small>按包装顺序填写，用顿号或逗号分隔</small></span><textarea name="ingredients" rows="3" required placeholder="例如：提摩西草粉、果园草、燕麦草、大豆皮、维生素矿物质预混料">' + esc(Array.isArray(f.ingredients) ? f.ingredients.join('、') : f.ingredients || '') + '</textarea></label>' +
        '<div class="nutrition-grid">' +
          '<label class="field"><span>粗纤维</span><div class="input-with-unit"><input type="number" name="fiber" step="0.1" min="0" max="60" inputmode="decimal" placeholder="—" value="' + (f.fiber == null ? '' : esc(f.fiber)) + '"><em>%</em></div></label>' +
          '<label class="field"><span>粗蛋白</span><div class="input-with-unit"><input type="number" name="protein" step="0.1" min="0" max="50" inputmode="decimal" placeholder="—" value="' + (f.protein == null ? '' : esc(f.protein)) + '"><em>%</em></div></label>' +
          '<label class="field"><span>粗脂肪</span><div class="input-with-unit"><input type="number" name="fat" step="0.1" min="0" max="30" inputmode="decimal" placeholder="—" value="' + (f.fat == null ? '' : esc(f.fat)) + '"><em>%</em></div></label>' +
          '<label class="field"><span>钙</span><div class="input-with-unit"><input type="number" name="calcium" step="0.01" min="0" max="5" inputmode="decimal" placeholder="—" value="' + (f.calcium == null ? '' : esc(f.calcium)) + '"><em>%</em></div></label>' +
        '</div>' +
          '<p class="helper">' + icon('info') + '<span>请照包装抄写「营养成分保证值」。不知道的可留空，粗纤维缺失会影响分析。</span></p>' +
        '<p class="form-error" role="alert"></p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">' + icon('sparkle') + (rec ? '保存并重新分析' : '保存并分析') + '</button></div>' +
      '</form>',
      { size: 'modal-md' }
    );
  }
  function submitFoodForm(form) {
    const errorEl = $('.form-error', form);
    const fd = new FormData(form);
    const id = form.dataset.id || '';
    const name = String(fd.get('name') || '').trim();
    const brand = String(fd.get('brand') || '').trim();
    const target = fd.get('target') === 'young' ? 'young' : 'adult';
    const ingredients = String(fd.get('ingredients') || '').trim();
    if (!name) { errorEl.textContent = '请填写兔粮名称。'; return; }
    if (name.length > 30) { errorEl.textContent = '兔粮名称请控制在 30 个字以内。'; return; }
    if (brand.length > 24) { errorEl.textContent = '品牌请控制在 24 个字以内。'; return; }
    if (!ingredients || !L.splitIngredients(ingredients).length) { errorEl.textContent = '请按包装顺序填写配料表，这是分析的重要依据。'; return; }
    const readNum = (key, label, min, max) => {
      const raw = String(fd.get(key) || '').trim();
      if (!raw) return null;
      const n = Number(raw);
      if (!isFinite(n) || n < min || n > max) throw new Error(label + '请在 ' + min + '–' + max + '% 之间填写，没有的话就留空。');
      return Math.round(n * 100) / 100;
    };
    let data;
    try {
      data = { fiber: readNum('fiber', '粗纤维', 0, 60), protein: readNum('protein', '粗蛋白', 0, 50), fat: readNum('fat', '粗脂肪', 0, 30), calcium: readNum('calcium', '钙', 0, 5) };
    } catch (err) { errorEl.textContent = err.message; return; }
    if (data.fiber == null && data.protein == null && data.fat == null && data.calcium == null) { errorEl.textContent = '至少填写一项营养数值（最好有粗纤维）。'; return; }
    const rec = id ? state.foods.find(f => f.id === id) : null;
    if (id && !rec) { errorEl.textContent = '这款兔粮不存在，可能已被删除。'; return; }
    const patch = Object.assign({ name, brand, target, ingredients }, data);
    let targetId = id;
    if (rec) { Object.assign(rec, patch); }
    else { targetId = L.uid('food'); state.foods.push(Object.assign({ id: targetId }, patch)); }
    calcSelectedFood = targetId;
    foodFilter = 'all';
    saveState(); closeModal(); renderApp(); toast(rec ? '兔粮档案已更新，分析已刷新。' : '已添加并完成成分分析。');
  }
  function openFoodModal(id) {
    const food = state.foods.find(f => f.id === id);
    if (!food) { toast('没有找到这款兔粮。'); return; }
    const a = L.analyzeFood(food);
    const statusText = { good: '表现不错', ok: '中等水平', warn: '需要留意', unknown: '信息缺失' };
    const metrics = a.metrics.map(m =>
      '<div class="analysis-metric status-' + m.status + '"><div class="am-top"><span>' + esc(m.label) + '</span><strong>' + (m.value == null ? '未填写' : esc(m.value) + '%') + '</strong></div><div class="am-status"><i></i>' + esc(statusText[m.status] || '') + '</div></div>').join('');
    const list = (arr, emptyText) => (arr && arr.length ? '<ul>' + arr.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<p class="muted">' + esc(emptyText) + '</p>');
    const ingredientChips = a.ingredients.map((x, i) => '<span class="ingredient-chip' + (i === 0 ? ' is-first' : '') + '">' + (i === 0 ? '<small>第一位</small>' : '') + esc(x) + '</span>').join('');
    openModal(
      modalHead('FOOD ANALYSIS', '成分分析报告') +
      '<div class="analysis-sheet">' +
        '<div class="analysis-hero grade-' + a.grade + '"><div class="analysis-score"><strong>' + a.score + '</strong><small>/ 100 分</small></div><div class="analysis-hero-copy"><div class="analysis-tags"><span class="food-target">' + esc(targetText(food.target)) + '</span><span class="grade-pill grade-' + a.grade + '"><b>' + a.grade + '</b>' + esc(a.gradeLabel) + '</span></div>' +
          '<h3>' + esc(food.name) + '</h3><p class="food-brand">' + esc(food.brand || '未填写品牌') + '</p><p class="analysis-verdict">' + esc(foodVerdict(a)) + '</p></div></div>' +
        '<section class="analysis-section"><h4>' + icon('shield') + '关键营养指标</h4><div class="analysis-metrics">' + metrics + '</div></section>' +
        '<section class="analysis-section"><h4>' + icon('leaf') + '配料表 <small>按用量从多到少排列</small></h4><div class="ingredient-list">' + ingredientChips + '</div></section>' +
        '<div class="analysis-cols"><section class="analysis-good"><h4>' + icon('check') + '加分项</h4>' + list(a.pros, '暂时没有特别突出的加分项。') + '</section>' +
        '<section class="analysis-warn"><h4>' + icon('alert') + '需要留意</h4>' + list(a.warns, '暂未发现明显的扣分项，但仍要结合兔兔的实际情况。') + '</section></div>' +
        '<section class="analysis-section analysis-advice"><h4>' + icon('heart') + '给饲养者的喂养建议</h4>' + list(a.suggestions.length ? a.suggestions : ['继续以牧草为主，兔粮只是配角；零食不能代替牧草。'], '') + '</section>' +
        '<p class="analysis-disclaim">' + icon('info') + '<span>' + esc(a.disclaimer) + '</span></p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">关闭</button><button type="button" class="btn btn-primary" data-action="edit-food" data-id="' + esc(food.id) + '">' + icon('edit') + '编辑这款兔粮</button></div>' +
      '</div>',
      { size: 'modal-lg' }
    );
  }

  function openReminderForm(id, preset) {
    const rabbit = getActive();
    if (!rabbit) { toast('先创建一只兔兔的档案吧。'); return; }
    const rec = id ? state.reminders.find(r => r.id === id && r.rabbitId === rabbit.id) : null;
    if (id && !rec) { toast('这条提醒已经不存在了。'); return; }
    preset = preset || {};
    const defaultTime = (function () { const d = new Date(Date.now() + 30 * 60000); return L.pad(d.getHours()) + ':' + L.pad(d.getMinutes()); })();
    const r = rec || { title: preset.title || '', type: preset.type || 'hay', time: preset.time || defaultTime, repeat: 'daily', enabled: true, note: '' };
    const typeNames = { hay: '添草 / 补草', pellet: '兔粮', water: '换水 / 洗水碗' };
    openModal(
      modalHead('FEEDING REMINDER', rec ? '编辑提醒' : '添加一条照护提醒') +
      '<form id="reminder-form" data-id="' + esc(rec ? rec.id : '') + '" novalidate>' +
        '<div class="form-context"><span class="form-avatar"><img src="' + rabbitImage(rabbit) + '" alt=""></span><div><strong>' + esc(rabbit.name) + '</strong><small>这条提醒属于 ' + esc(rabbit.name) + '，切换档案后显示对应的安排</small></div></div>' +
        '<div class="field-row"><label class="field"><span>提醒名称</span><input type="text" name="title" maxlength="20" required placeholder="例如：早晨补草" value="' + esc(r.title) + '" autofocus autocomplete="off"></label>' +
        '<label class="field"><span>提醒时间</span><input type="time" name="time" required value="' + esc(r.time) + '"></label></div>' +
        '<div class="field-row"><label class="field"><span>照护类型</span><select name="type">' + Object.keys(typeNames).map(k => '<option value="' + k + '"' + (r.type === k ? ' selected' : '') + '>' + typeNames[k] + '</option>').join('') + '</select></label>' +
        '<label class="field"><span>重复频率</span><select name="repeat">' + Object.keys(L.REPEAT_LABELS).map(k => '<option value="' + k + '"' + (r.repeat === k ? ' selected' : '') + '>' + esc(L.REPEAT_LABELS[k]) + '</option>').join('') + '</select></label></div>' +
        '<label class="field"><span>备注 <small>选填，例如：添草时顺便看看便便</small></span><input type="text" name="note" maxlength="80" placeholder="给未来的自己留句话" value="' + esc(r.note || '') + '"></label>' +
        '<label class="check-inline"><input type="checkbox" name="enabled"' + (r.enabled ? ' checked' : '') + '><span class="check-box">' + icon('check') + '</span><span>保存后立即启用这条提醒</span></label>' +
        '<p class="helper">' + icon('info') + '<span>提醒在页面打开时生效；允许浏览器通知后，到点还会弹出系统提示。</span></p>' +
        '<p class="form-error" role="alert"></p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">' + icon('check') + (rec ? '保存修改' : '添加提醒') + '</button></div>' +
      '</form>',
      { size: 'modal-md' }
    );
  }
  function submitReminderForm(form) {
    const rabbit = getActive();
    if (!rabbit) return;
    const errorEl = $('.form-error', form);
    const fd = new FormData(form);
    const id = form.dataset.id || '';
    const title = String(fd.get('title') || '').trim();
    const time = String(fd.get('time') || '');
    const type = ['hay', 'pellet', 'water'].includes(String(fd.get('type'))) ? String(fd.get('type')) : 'hay';
    const repeat = L.REPEAT_LABELS[String(fd.get('repeat'))] ? String(fd.get('repeat')) : 'daily';
    const note = String(fd.get('note') || '').trim();
    const enabled = fd.get('enabled') === 'on';
    if (!title) { errorEl.textContent = '给这条提醒起个名字吧，例如「早晨添草」。'; return; }
    if (title.length > 20) { errorEl.textContent = '提醒名称请控制在 20 个字以内。'; return; }
    const tm = /^(\d{2}):(\d{2})$/.exec(time);
    if (!tm || Number(tm[1]) > 23 || Number(tm[2]) > 59) { errorEl.textContent = '请选择有效的提醒时间。'; return; }
    if (note.length > 80) { errorEl.textContent = '备注请控制在 80 个字以内。'; return; }
    if (id) {
      const rec = state.reminders.find(r => r.id === id && r.rabbitId === rabbit.id);
      if (!rec) { errorEl.textContent = '这条提醒不存在，可能已被删除。'; return; }
      Object.assign(rec, { title, time, type, repeat, note, enabled });
      closeModal(); saveState(); renderApp(); toast('提醒已更新。');
    } else {
      state.reminders.push({ id: L.uid('rem'), rabbitId: rabbit.id, title, time, type, repeat, note, enabled });
      closeModal(); saveState(); renderApp(); toast('已添加提醒：' + time + ' ' + title);
    }
  }

  let photoProcessing = false;
  function compressImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          URL.revokeObjectURL(url);
          const maxSide = 1400;
          const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h) { reject(new Error('无法读取这张照片的尺寸，请换一张试试。')); return; }
          const scale = Math.min(1, maxSide / Math.max(w, h));
          const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = cw; canvas.height = ch;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FBF7EF'; ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          let quality = 0.84;
          let out = canvas.toDataURL('image/jpeg', quality);
          while (out.length > 1800000 && quality > 0.5) { quality -= 0.1; out = canvas.toDataURL('image/jpeg', quality); }
          if (!/^data:image\/jpeg;base64,/.test(out)) { reject(new Error('照片压缩失败，请换一张照片试试。')); return; }
          resolve(out);
        } catch (err) { reject(new Error('照片处理失败，请换一张 JPG / PNG / WebP 图片试试。')); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('无法读取这张照片，请确认文件是 JPG、PNG、WebP 或 GIF 图片。')); };
      img.src = url;
    });
  }
  function openPhotoForm(id) {
    const rabbit = getActive();
    if (!rabbit) { toast('先创建一只兔兔的档案吧。'); return; }
    const rec = id ? state.album.find(p => p.id === id && p.rabbitId === rabbit.id) : null;
    if (id && !rec) { toast('这条成长记录已经不存在了。'); return; }
    photoDraft = null; photoProcessing = false;
    const tags = rec ? (rec.tags || []) : ['日常'];
    const today = L.todayISO();
    openModal(
      modalHead('MEMORY KEEPER', rec ? '编辑成长记录' : '收藏一个成长瞬间') +
      '<form id="photo-form" data-id="' + esc(rec ? rec.id : '') + '" class="photo-form" novalidate>' +
        '<input type="file" id="photoFile" class="visually-hidden" accept="image/png,image/jpeg,image/webp,image/gif" tabindex="-1">' +
        '<div class="photo-form-grid"><div class="photo-upload-col">' +
          '<label class="upload-zone" for="photoFile"><div id="photoPreview" class="photo-preview">' + (rec ? '<img class="photo-img" src="' + esc(photoSrc(rec)) + '" alt="当前照片">' : '<span class="upload-placeholder">' + icon('camera') + '<strong>点击选择一张照片</strong><small>JPG / PNG / WebP / GIF · 不超过 25MB</small></span>') + '</div>' +
          '<span class="upload-hint">' + icon('upload') + (rec ? '点击可更换照片；不选则保留原图' : '点击上传照片，自动压缩后只保存在本机') + '</span></label>' +
          '<p class="upload-privacy">' + icon('shield') + '照片不会上传到任何服务器</p>' +
        '</div><div class="photo-fields">' +
          '<label class="field"><span>照片标题</span><input type="text" name="title" maxlength="32" required placeholder="给这个瞬间起个名字" value="' + esc(rec ? rec.title || '' : '') + '" autofocus autocomplete="off"></label>' +
          '<label class="field"><span>拍摄 / 记录日期</span><input type="date" name="date" max="' + today + '" required value="' + esc(rec ? rec.date : today) + '"></label>' +
          '<label class="field"><span>想说的话</span><textarea name="text" rows="5" maxlength="500" required placeholder="当时发生了什么？它是什么样子？你是什么心情？">' + esc(rec ? rec.text || '' : '') + '</textarea></label>' +
        '</div></div>' +
        '<div class="field"><span>贴上标签 <small>可多选</small></span><div class="tag-check-grid">' + PHOTO_TAGS.map(t => '<label class="tag-check"><input type="checkbox" name="tags" value="' + esc(t) + '"' + (tags.includes(t) ? ' checked' : '') + '><span>#' + esc(t) + '</span></label>').join('') + '</div></div>' +
        '<p class="form-error" role="alert"></p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">' + icon('heart') + (rec ? '保存修改' : '收藏到成长相册') + '</button></div>' +
      '</form>',
      { size: 'modal-lg' }
    );
  }
  async function handlePhotoSelection(file) {
    if (!file) return;
    const preview = $('#photoPreview');
    const form = $('#photo-form');
    const errorEl = form ? $('.form-error', form) : null;
    photoProcessing = true; photoDraft = null;
    if (preview) preview.classList.add('is-loading');
    if (errorEl) errorEl.textContent = '';
    try {
      if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) throw new Error('请选择 JPG、PNG、WebP 或 GIF 格式的照片。');
      if (file.size > 25 * 1024 * 1024) throw new Error('这张照片超过 25MB，请先压缩或换一张较小的照片。');
      const dataUrl = await compressImage(file);
      photoDraft = { dataUrl, name: file.name };
      if (preview) preview.innerHTML = '<img src="' + dataUrl + '" alt="照片预览">';
    } catch (err) {
      photoDraft = null;
      if (errorEl) errorEl.textContent = err.message || '照片处理失败，请换一张试试。';
    } finally {
      photoProcessing = false;
      if (preview) preview.classList.remove('is-loading');
    }
  }
  async function submitPhotoForm(form) {
    const rabbit = getActive();
    if (!rabbit) return;
    const errorEl = $('.form-error', form);
    const fd = new FormData(form);
    const id = form.dataset.id || '';
    const rec = id ? state.album.find(p => p.id === id && p.rabbitId === rabbit.id) : null;
    if (id && !rec) { errorEl.textContent = '这条成长记录不存在，可能已被删除。'; return; }
    const title = String(fd.get('title') || '').trim();
    const text = String(fd.get('text') || '').trim();
    const date = String(fd.get('date') || '');
    const tags = fd.getAll('tags').map(String).filter(t => PHOTO_TAGS.includes(t));
    if (photoProcessing) { errorEl.textContent = '照片正在压缩，请稍等一两秒再保存。'; return; }
    if (!title) { errorEl.textContent = '给这个瞬间起个标题吧。'; return; }
    if (title.length > 32) { errorEl.textContent = '标题请控制在 32 个字以内。'; return; }
    if (!text) { errorEl.textContent = '写几句话记录当时的故事或心情吧。'; return; }
    if (text.length > 500) { errorEl.textContent = '文字请控制在 500 个字以内。'; return; }
    if (!L.isValidISO(date) || date > L.todayISO()) { errorEl.textContent = '请选择一个不晚于今天的日期。'; return; }
    if (!rec && !photoDraft) { errorEl.textContent = '请先选择一张照片，再收藏这个瞬间。'; return; }
    let newImg = rec ? rec.img : '';
    const oldImg = rec ? rec.img : '';
    if (photoDraft) {
      const key = newId('ph');
      await dbPutMedia(key, photoDraft.dataUrl);
      newImg = 'idb:' + key;
    }
    if (rec) {
      Object.assign(rec, { date, title, text, tags, img: newImg });
      saveState();
      if (photoDraft && oldImg !== newImg && String(oldImg).startsWith('idb:')) await dbDeleteMedia(oldImg.slice(4));
      closeModal(); renderApp(); toast('成长记录已更新。');
    } else {
      state.album.push({ id: L.uid('album'), rabbitId: rabbit.id, date, title, text, tags, img: newImg, createdAt: new Date().toISOString() });
      albumFilter = '全部';
      saveState(); closeModal(); renderApp(); toast('照片已收藏到 ' + rabbit.name + ' 的成长相册。');
    }
  }

  function openOnboarding() {
    if (state.rabbits.length === 0) return;
    openModal(
      '<div class="onboarding">' +
        '<div class="onboarding-art"><span class="onboarding-circle"></span><img src="assets/img/rabbit-apricot.svg" alt="一只可爱的杏色垂耳兔插画"><span class="onboarding-note">' + icon('heart') + ' 慢慢来，就很好</span></div>' +
        '<div class="onboarding-copy"><p class="modal-eyebrow">HELLO, 很高兴认识你</p><h2 id="modalTitle">养兔这件事，<br>可以温柔又有章法。</h2>' +
          '<p class="onboarding-lead">我是苜苜，帮你把兔兔的日常照顾得明明白白。没有广告，只有你和你的兔兔。</p>' +
          '<ul class="onboarding-features"><li><span>' + icon('weight') + '</span><div><strong>记录体重</strong><small>自动总结趋势，温柔提醒</small></div></li>' +
          '<li><span>' + icon('wheat') + '</span><div><strong>科学喂养</strong><small>每日草、粮、菜、水方案与成分分析</small></div></li>' +
          '<li><span>' + icon('health') + '</span><div><strong>健康观察</strong><small>24 个症状自查、14 种常见疾病</small></div></li>' +
          '<li><span>' + icon('camera') + '</span><div><strong>成长相册</strong><small>上传照片和文字，收藏每个瞬间</small></div></li></ul>' +
          '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="dismiss-onboarding">先逛逛示例</button><button type="button" class="btn btn-primary" data-action="onboarding-add">' + icon('plus') + '创建我的兔兔档案</button></div>' +
          '<p class="onboarding-foot">' + icon('shield') + '<span>糯米和芝麻是示例档案。数据只保存在本机，可随时导出或清空。</span></p>' +
        '</div></div>',
      { size: 'modal-xl onboarding-panel' }
    );
  }
  function dismissOnboarding(andAdd) {
    try { localStorage.setItem(WELCOME_KEY, '1'); } catch (err) { /* ignore */ }
    closeModal();
    if (andAdd) openRabbitForm();
  }
  function openSettingsModal() {
    const today = L.todayISO();
    const user = currentAuthUser();
    const uploads = state.album.filter(p => String(p.img || '').startsWith('idb:')).length;
    const rabbitRows = state.rabbits.length
      ? state.rabbits.map(r => {
        const on = r.id === state.activeRabbitId;
        return '<div class="manage-rabbit"><span class="manage-avatar"><img src="' + rabbitImage(r) + '" alt=""></span><div class="manage-copy"><strong>' + esc(r.name) + (on ? ' <span class="active-tag">当前照护</span>' : '') + '</strong><small>' + esc(r.breed) + ' · ' + esc(L.rabbitStage(r, today).label) + ' · ' + esc(L.ageText(L.ageMonths(r.birthday, today))) + '</small></div>' +
          (!on ? '<button type="button" class="btn btn-soft btn-xs" data-action="switch-rabbit" data-id="' + esc(r.id) + '">切换</button>' : '') +
          '<button type="button" class="icon-btn soft" data-action="edit-rabbit" data-id="' + esc(r.id) + '" aria-label="编辑 ' + esc(r.name) + ' 的档案">' + icon('edit') + '</button>' +
          '<button type="button" class="icon-btn soft danger-hover" data-action="delete-rabbit" data-id="' + esc(r.id) + '" aria-label="删除 ' + esc(r.name) + ' 的档案">' + icon('trash') + '</button></div>';
      }).join('')
      : '<p class="muted">还没有兔兔档案，点击下方按钮创建第一只。</p>';
    openModal(
      modalHead('YOUR DATA, YOURS', '数据与设置') +
      '<div class="settings-content">' +
        '<div class="settings-stats"><div><strong>' + state.rabbits.length + '</strong><small>兔兔档案</small></div><div><strong>' + state.weights.length + '</strong><small>体重记录</small></div><div><strong>' + state.foods.length + '</strong><small>兔粮档案</small></div><div><strong>' + state.album.length + '</strong><small>相册记录</small></div><div><strong>' + uploads + '</strong><small>本地上传照片</small></div></div>' +
        '<section class="settings-section"><div class="settings-head"><h3>我的兔兔</h3><button type="button" class="btn btn-soft btn-xs" data-action="add-rabbit">' + icon('plus') + '新建档案</button></div><div class="manage-rabbits">' + rabbitRows + '</div></section>' +
        '<section class="settings-section"><h3>我的账号</h3><div class="settings-account-row"><span class="account-avatar' + (user ? '' : ' is-guest') + '">' + (user ? initialOf(user.name) : icon('paw')) + '</span><div><strong>' + esc(user ? user.name : '游客模式') + '</strong><small>' + (user ? '本机账号' : '登录后可拥有自己的手账空间') + '</small></div><button type="button" class="btn btn-soft btn-xs" data-action="open-account">' + (user ? '管理账号' : '登录 / 注册') + '</button></div></section>' +
        '<section class="settings-section"><h3>提醒偏好</h3><div class="switch-row"><div><strong>开启到点提醒</strong><p>页面打开时提醒；允许通知后也会弹出系统通知。</p></div><label class="switch"><input type="checkbox" data-setting-notify' + (state.settings.notifications !== false ? ' checked' : '') + ' aria-label="开启到点提醒"><span></span></label></div></section>' +
        '<section class="settings-section"><div class="settings-head"><h3>备份与迁移</h3><span class="local-badge">' + icon('shield') + '只保存在本机</span></div>' +
          '<p class="settings-note">档案、记录与照片只保存在当前浏览器。换设备前请先导出备份；导入会覆盖当前账号的手账（不含密码）。</p>' +
          '<div class="data-actions"><button type="button" class="btn btn-soft" data-action="export-data">' + icon('download') + '导出备份（JSON）</button><button type="button" class="btn btn-soft" data-action="import-data">' + icon('upload') + '导入备份</button><button type="button" class="btn btn-ghost" data-action="reset-demo">' + icon('sparkle') + '恢复示例数据</button><button type="button" class="btn btn-ghost danger-text" data-action="clear-all">' + icon('trash') + '清空全部数据</button></div>' +
          '<p class="settings-note small">导出备份包含照片，文件可能较大。恢复示例和清空无法撤销。</p></section>' +
    '<section class="settings-section about-section"><h3>关于苜苜</h3><p class="settings-note">苜苜 v1.2 · 科学养兔手账。内容仅供科普，不能替代医生诊断；如有急症，请立即就医。</p></section>' +
      '</div>',
      { size: 'modal-lg' }
    );
  }

  function usedMediaMap() {
    const out = {};
    state.album.forEach(p => { const img = String(p.img || ''); if (img.startsWith('idb:')) { const k = img.slice(4); if (media[k]) out[k] = media[k]; } });
    return out;
  }
  function exportData() {
    try {
      const payload = Object.assign({ app: 'mumu-rabbit-care', exportedAt: new Date().toISOString(), media: usedMediaMap() }, state);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'mumu-backup-' + L.todayISO() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('备份已导出，请妥善保存这个 JSON 文件。');
    } catch (err) { console.warn('导出失败', err); toast('导出失败，请检查浏览器是否允许下载文件。'); }
  }
  async function handleImportFile(file) {
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); }
    catch (err) { toast('读取失败：这个文件不是有效的 JSON 备份。'); return; }
    const res = L.validateBackup(data);
    if (!res.ok) { toast('无法导入：' + res.error); return; }
    const s = res.summary;
    openConfirm({
      title: '导入并覆盖当前数据？', tone: 'warn', confirmLabel: '导入并覆盖',
      text: '备份含 ' + s.rabbits + ' 只兔兔、' + s.weights + ' 条体重、' + s.foods + ' 款兔粮、' + s.reminders + ' 条提醒和 ' + s.album + ' 条相册（' + s.photos + ' 张上传照片）。导入会替换当前账号的全部数据，无法撤销。',
      onConfirm: async () => {
        state = res.state;
        delete state.empty;
        await dbReplaceMedia(res.media || {});
        saveState();
        healthCategory = '全部'; foodFilter = 'all'; albumFilter = '全部'; calcSelectedFood = null; triageSelected = new Set();
        closeModal(); go('today'); renderApp();
        toast('备份已导入，欢迎回来。');
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 小部件：铃铛、配比试算、相册大图
   * ------------------------------------------------------------------ */
  function updateBellDotOnly() {
    const dot = $('#bellDot'); if (!dot) return;
    const rabbit = getActive(); let pending = 0;
    if (rabbit && state.settings.notifications !== false) {
      const today = L.todayISO();
      const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
      pending = L.remindersToday(state, rabbit.id, today).filter(r => !L.isReminderDone(state, r.id, today) && L.minutesOf(r.time) <= nowMin).length;
    }
    dot.hidden = pending === 0;
  }
  function updatePortionPreview() {
    const box = $('#portionResult'); const sel = $('#calcFood');
    if (!box || !sel) return;
    calcSelectedFood = sel.value || null;
    const input = $('#calcWeight');
    box.innerHTML = portionResultHTML(sel.value, input ? input.value.trim() : '');
  }
  function renderLightbox() {
    const root = $('#lightboxRoot'); if (!root) return;
    const rabbit = getActive();
    if (!currentLightboxId || !rabbit) { if (root.innerHTML) root.innerHTML = ''; currentLightboxId = null; syncBodyLock(); return; }
    const list = albumVisibleFor(rabbit);
    const idx = list.findIndex(p => p.id === currentLightboxId);
    if (idx < 0) { root.innerHTML = ''; currentLightboxId = null; syncBodyLock(); return; }
    const p = list[idx]; const tags = (p.tags || []).filter(Boolean);
    root.innerHTML = '<div class="lightbox" role="dialog" aria-modal="true" aria-label="成长照片大图">' +
      '<button type="button" class="lightbox-close" data-action="close-lightbox" aria-label="关闭大图">' + icon('close') + '</button>' +
      '<button type="button" class="lightbox-nav prev" data-action="lightbox-step" data-step="-1" aria-label="上一张"' + (list.length < 2 ? ' disabled' : '') + '>' + icon('chevronLeft') + '</button>' +
      '<figure class="lightbox-figure"><div class="lightbox-image"><img class="photo-img" src="' + esc(photoSrc(p)) + '" alt="' + esc(p.title || '成长照片') + '"></div>' +
      '<figcaption><div class="lightbox-meta"><span>' + cnDate(p.date) + ' · ' + L.weekdayShort(p.date) + '</span><span class="lightbox-count">' + (idx + 1) + ' / ' + list.length + '</span></div>' +
      '<h2>' + esc(p.title || '没有标题的小日常') + '</h2><p>' + esc(p.text || '') + '</p>' +
      '<div class="lightbox-tags">' + tags.map(t => '<span class="tag-pill">#' + esc(t) + '</span>').join('') + '</div>' +
      '<div class="lightbox-actions"><button type="button" class="btn btn-light btn-sm" data-action="edit-photo" data-id="' + esc(p.id) + '">' + icon('edit') + '编辑记录</button><button type="button" class="btn btn-light btn-sm" data-action="close-lightbox">关闭</button></div>' +
      '</figcaption></figure>' +
      '<button type="button" class="lightbox-nav next" data-action="lightbox-step" data-step="1" aria-label="下一张"' + (list.length < 2 ? ' disabled' : '') + '>' + icon('chevronRight') + '</button></div>';
    syncBodyLock();
    const closeBtn = $('.lightbox-close', root);
    if (closeBtn) setTimeout(function () { try { closeBtn.focus({ preventScroll: true }); } catch (err) { /* ignore */ } }, 30);
  }
  function openLightbox(id) {
    if (!state.album.some(p => p.id === id)) return;
    currentLightboxId = id; renderLightbox();
  }
  function closeLightbox() {
    const root = $('#lightboxRoot'); if (root) root.innerHTML = '';
    currentLightboxId = null; syncBodyLock();
  }
  function stepLightbox(step) {
    const rabbit = getActive(); if (!rabbit || !currentLightboxId) return;
    const list = albumVisibleFor(rabbit); if (list.length < 2) return;
    const idx = list.findIndex(p => p.id === currentLightboxId); if (idx < 0) return;
    currentLightboxId = list[(idx + step + list.length) % list.length].id;
    renderLightbox();
  }
  function trapModalFocus(e) {
    const panel = $('#modalRoot .modal-panel'); if (!panel) return;
    const items = $$('button:not([disabled]), a[href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', panel)
      .filter(el => el.getClientRects().length > 0);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || !panel.contains(active)) { last.focus(); e.preventDefault(); }
    } else if (active === last) { first.focus(); e.preventDefault(); }
  }

  /* ------------------------------------------------------------------ *
   * 删除确认
   * ------------------------------------------------------------------ */
  function confirmDeleteWeight(id) {
    const rabbit = getActive(); if (!rabbit) return;
    const rec = state.weights.find(w => w.id === id && w.rabbitId === rabbit.id); if (!rec) return;
    openConfirm({
      title: '删除这条体重记录？', tone: 'danger', confirmLabel: '删除记录',
      text: cnDate(rec.date) + ' · ' + kgText(rec.weightKg) + ' kg' + (rec.note ? ' · ' + rec.note : '') + '。删除后趋势和分析会随之更新，且无法撤销。',
      onConfirm: function () {
        state.weights = state.weights.filter(w => w.id !== id);
        saveState(); closeModal(); renderApp(); toast('体重记录已删除。');
      }
    });
  }
  function confirmDeleteFood(id) {
    const food = state.foods.find(f => f.id === id); if (!food) return;
    openConfirm({
      title: '删除「' + food.name + '」？', tone: 'danger', confirmLabel: '删除兔粮档案',
      text: '它的成分分析、与它相关的配比试算会一起从兔粮柜移除。当前每日喂养方案不受影响，删除后无法撤销。',
      onConfirm: function () {
        state.foods = state.foods.filter(f => f.id !== id);
        if (calcSelectedFood === id) calcSelectedFood = null;
        saveState(); closeModal(); renderApp(); toast('已从兔粮柜移除。');
      }
    });
  }
  function confirmDeletePhoto(id) {
    const rec = state.album.find(p => p.id === id); if (!rec) return;
    openConfirm({
      title: '删除这条成长记录？', tone: 'danger', confirmLabel: '删除照片和文字',
      text: '「' + (rec.title || '没有标题的小日常') + '」' + cnDate(rec.date) + '。照片和文字都会被移除，且无法恢复。',
      onConfirm: async function () {
        state.album = state.album.filter(p => p.id !== id);
        const img = String(rec.img || '');
        if (img.startsWith('idb:')) await dbDeleteMedia(img.slice(4));
        saveState();
        if (currentLightboxId === id) closeLightbox();
        closeModal(); renderApp(); toast('这条成长记录已删除。');
      }
    });
  }
  function confirmDeleteReminder(id) {
    const rabbit = getActive(); if (!rabbit) return;
    const rec = state.reminders.find(r => r.id === id && r.rabbitId === rabbit.id); if (!rec) return;
    openConfirm({
      title: '删除这条提醒？', tone: 'danger', confirmLabel: '删除提醒',
      text: '「' + rec.time + ' · ' + rec.title + '」。删除后不会再收到这条照护提醒，已完成的打卡记录不受影响。',
      onConfirm: function () {
        state.reminders = state.reminders.filter(r => r.id !== id);
        saveState(); closeModal(); renderApp(); toast('提醒已删除。');
      }
    });
  }
  function confirmDeleteRabbit(id) {
    const rabbit = state.rabbits.find(r => r.id === id); if (!rabbit) return;
    const isLast = state.rabbits.length === 1;
    const wc = state.weights.filter(w => w.rabbitId === id).length;
    const rc = state.reminders.filter(r => r.rabbitId === id).length;
    const pc = state.album.filter(p => p.rabbitId === id).length;
    openConfirm({
      title: '删除「' + rabbit.name + '」的档案？', tone: 'danger', confirmLabel: '删除档案和全部记录',
      text: isLast
        ? '这是最后一只兔兔。删除会清空全部档案、记录、相册和兔粮柜，无法撤销，建议先备份。'
        : '将同时删除「' + rabbit.name + '」的 ' + wc + ' 条体重、' + rc + ' 条提醒和 ' + pc + ' 条相册记录（含照片）。此操作无法撤销。',
      onConfirm: async function () {
        const keys = state.album.filter(p => p.rabbitId === id).map(p => String(p.img || '')).filter(x => x.startsWith('idb:')).map(x => x.slice(4));
        for (let i = 0; i < keys.length; i++) await dbDeleteMedia(keys[i]);
        if (isLast) {
          state = blankState();
          healthCategory = '全部'; foodFilter = 'all'; albumFilter = '全部'; albumView = 'grid'; calcSelectedFood = null;
          triageSelected = new Set(); currentLightboxId = null;
          saveState(); closeModal(); go('today'); renderApp();
          toast('已删除「' + rabbit.name + '」的档案，所有数据已清空。');
          return;
        }
        state.rabbits = state.rabbits.filter(r => r.id !== id);
        state.weights = state.weights.filter(w => w.rabbitId !== id);
        state.reminders = state.reminders.filter(r => r.rabbitId !== id);
        state.album = state.album.filter(p => p.rabbitId !== id);
        Object.keys(state.checkins || {}).forEach(k => { if (k.indexOf(id + '|') === 0) delete state.checkins[k]; });
        if (state.activeRabbitId === id) state.activeRabbitId = state.rabbits[0].id;
        saveState(); closeModal(); renderApp(); toast('已删除「' + rabbit.name + '」的档案。');
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 到点提醒
   * ------------------------------------------------------------------ */
  const notifiedKeys = new Set();
  function fireReminderNotification(rem, rabbit) {
    const fallback = rem.type === 'pellet' ? '兔粮时间到，按今天的定量喂给 ' + rabbit.name + ' 吧。' : (rem.type === 'water' ? '该给 ' + rabbit.name + ' 换水、洗水碗了。' : '给 ' + rabbit.name + ' 添一把新鲜牧草吧。');
    const message = rem.note || fallback;
    toast('到点啦 · ' + rem.title + '：' + message);
    if (notificationPermission() === 'granted') {
      try {
        const n = new Notification('苜苜提醒 · ' + rem.title, { body: rabbit.name + '：' + message, tag: 'mumu-rem-' + rem.id + '-' + L.todayISO(), icon: 'assets/img/favicon.svg' });
        n.onclick = function () { try { window.focus(); } catch (err) { /* ignore */ } location.hash = '#/reminders'; try { n.close(); } catch (err) { /* ignore */ } };
      } catch (err) { console.warn('系统通知发送失败', err); }
    }
  }
  function checkDueReminders() {
    updateBellDotOnly();
    if (state.settings.notifications === false) return;
    const rabbit = getActive(); if (!rabbit) return;
    const now = new Date(); const iso = L.todayISO(now); const hhmm = L.nowHHMM(now);
    L.remindersToday(state, rabbit.id, iso).forEach(function (r) {
      if (r.time !== hhmm || L.isReminderDone(state, r.id, iso)) return;
      const key = 'mumu-notified-' + iso + '-' + r.id + '-' + r.time;
      if (notifiedKeys.has(key)) return;
      try {
        if (sessionStorage.getItem(key)) { notifiedKeys.add(key); return; }
        sessionStorage.setItem(key, '1');
      } catch (err) { /* 无痕模式等场景下退化为内存去重 */ }
      notifiedKeys.add(key);
      fireReminderNotification(r, rabbit);
    });
  }
  function markReminderDone(id) {
    const rabbit = getActive(); if (!rabbit) return;
    const rec = state.reminders.find(r => r.id === id && r.rabbitId === rabbit.id); if (!rec) return;
    const iso = L.todayISO();
    state.reminderLogs = state.reminderLogs || {}; state.reminderLogs[iso] = state.reminderLogs[iso] || {};
    state.reminderLogs[iso][id] = true;
    saveState(); renderApp(); toast('太棒了，今天的「' + rec.title + '」已完成。');
  }
  function requestNotifications() {
    if (!('Notification' in window)) { toast('当前浏览器不支持系统通知，页面内提醒仍会正常显示。'); return; }
    if (Notification.permission === 'granted') { toast('浏览器通知已经开启。'); return; }
    if (Notification.permission === 'denied') { toast('浏览器已拒绝通知，可在地址栏的站点设置里重新允许。'); return; }
    function afterPermission(result) { renderApp(); if (result === 'granted') toast('浏览器通知已开启。'); else if (result === 'denied') toast('没有获得通知权限，页面内提醒仍会正常显示。'); }
    try {
      const result = Notification.requestPermission(afterPermission);
      if (result && typeof result.then === 'function') result.then(afterPermission).catch(function () { /* 用户关闭弹窗 */ });
    } catch (err) { toast('无法请求通知权限，页面内提醒仍可用。'); }
  }
  function testNotification() {
    if (notificationPermission() !== 'granted') { toast('请先开启浏览器通知，苜苜才能发送测试提醒。'); return; }
    const rabbit = getActive();
    try {
      new Notification('苜苜 · 测试提醒', { body: (rabbit ? rabbit.name + '：' : '') + '通知工作正常。到点时，苜苜会这样提醒你添草、换水或喂粮。', tag: 'mumu-test-' + Date.now(), icon: 'assets/img/favicon.svg' });
      toast('测试通知已发送。如果没有弹出，请检查系统通知设置。');
    } catch (err) { toast('测试通知发送失败，请检查浏览器的通知权限。'); }
  }

  /* ------------------------------------------------------------------ *
   * 事件委托
   * ------------------------------------------------------------------ */
  function openSwitchForm(id) {
    const rabbit = getActive();
    if (!rabbit) return;
    const today = L.todayISO();
    let rec = null;
    if (id) {
      rec = (state.foodSwitches || []).find(s => s && s.id === id && s.rabbitId === rabbit.id) || null;
      if (!rec) { toast('没有找到这个换粮计划。'); return; }
    } else {
      const current = C.activeSwitch(state, rabbit.id, today);
      if (current) { rec = current; }
    }
    const days = rec && C.SWITCH_DAYS.includes(Number(rec.days)) ? Number(rec.days) : 10;
    const draft = rec || { oldName: '', newName: '', startDate: today, days: days, note: '' };
    const foodNames = Array.from(new Set((state.foods || []).map(f => f && f.name).filter(Boolean)));
    const dataList = '<datalist id="switchFoodOptions">' + foodNames.map(n => '<option value="' + esc(n) + '"></option>').join('') + '</datalist>';
    const cycle = C.SWITCH_DAYS.map(d => {
      const label = C.SWITCH_LABELS[d] || { name: d + ' 天', desc: '' };
      return '<label class="switch-cycle-option' + (d === days ? ' is-checked' : '') + '"><input type="radio" name="days" value="' + d + '"' + (d === days ? ' checked' : '') + '>' +
        '<span class="switch-cycle-check">' + icon('check') + '</span><span><strong>' + esc(label.name) + '</strong><small>' + esc(label.desc || (d + ' 天逐步换粮')) + '</small></span></label>';
    }).join('');
    openModal(
      modalHead('SWITCH MODE', rec ? '调整换粮计划' : '开启换粮模式') +
      '<form id="switch-form" data-id="' + esc(rec ? rec.id : '') + '" novalidate>' +
        '<div class="switch-rabbit-strip"><span class="switch-rabbit-avatar"><img src="' + rabbitImage(rabbit) + '" alt=""></span><div><strong>给 ' + esc(rabbit.name) + ' 的换粮计划</strong><small>计划只属于当前档案，换粮期间每日问卷会追问新粮接受情况。</small></div><span class="pill pill-cream">' + icon('swap') + '慢慢替换</span></div>' +
        dataList +
        '<div class="field-row"><label class="field"><span>旧兔粮 <small>现在正在吃的</small></span><input type="text" name="oldName" maxlength="30" list="switchFoodOptions" autocomplete="off" placeholder="例如：旧款成兔粮" value="' + esc(draft.oldName || '') + '" autofocus></label>' +
          '<label class="field"><span>新兔粮 <small>准备换成的</small></span><input type="text" name="newName" maxlength="30" list="switchFoodOptions" autocomplete="off" placeholder="例如：草本提摩西成兔粮" value="' + esc(draft.newName || '') + '"></label></div>' +
        '<div class="field-row"><label class="field"><span>开始日期 <small>从这天开始算第 1 天</small></span><input type="date" name="startDate" max="' + today + '" value="' + esc(draft.startDate || today) + '"></label>' +
          '<label class="field"><span>备注 <small>选填 · 最多 120 字</small></span><input type="text" name="note" maxlength="120" autocomplete="off" placeholder="例如：旧款缺货，换成草基高纤粮" value="' + esc(draft.note || '') + '"></label></div>' +
        '<div class="switch-cycle-field"><span class="switch-field-label">换粮周期 <small>周期越慢，肠道适应的时间越充裕</small></span><div class="switch-cycle-options">' + cycle + '</div></div>' +
        '<div class="switch-preview" id="switchPreview" aria-live="polite"></div>' +
        '<p class="helper">' + icon('info') + '<span>换粮期间牧草、清水无限量照常供应，兔粮按当天的比例分早晚两次给；不要因为新粮吃得少就额外加餐。</span></p>' +
        '<p class="form-error" role="alert"></p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>' +
          '<button type="submit" class="btn btn-primary">' + icon(rec ? 'check' : 'swap') + (rec ? '保存换粮计划' : '开始换粮') + '</button></div>' +
      '</form>',
      { size: 'modal-md' }
    );
    updateSwitchPreview();
  }
  function updateSwitchPreview() {
    const form = $('#switch-form');
    const box = $('#switchPreview');
    if (!form || !box) return;
    const today = L.todayISO();
    const checked = form.querySelector('input[name="days"]:checked');
    const days = Number(checked && checked.value) || 10;
    const startInput = form.querySelector('[name="startDate"]');
    const startDate = String(startInput && startInput.value || '');
    const label = C.SWITCH_LABELS[days] || { name: days + ' 天' };
    if (!L.isValidISO(startDate) || startDate > today) {
      box.innerHTML = '<div class="switch-preview-warn">' + icon('alert') + '<span>请把开始日期选为今天或不晚于今天的日子，才能计算今天该换到哪一档。</span></div>';
      return;
    }
    const sw = C.switchProgress({ id: 'preview', startDate: startDate, days: days }, today);
    if (sw.rawDay < 1) {
      box.innerHTML = '<div class="switch-preview-warn">' + icon('clock') + '<span>这个计划会在 ' + esc(cnDate(startDate)) + ' 开始，请选择今天或更早的日期。</span></div>';
      return;
    }
    if (sw.rawDay > sw.total) {
      box.innerHTML = '<div class="switch-preview-warn">' + icon('alert') + '<span>按这个开始日期和周期，到今天就超过整段换粮日程了。请把开始日改近一些，或从今天重新开启新的计划。</span></div>';
      return;
    }
    const nextText = sw.completed ? '今天已是全量新粮日；之后继续全量喂新粮并再观察 2–3 天。' : (sw.nextPct === sw.pctNew ? '明天维持这一档：新粮 ' + sw.nextPct + '%、旧粮 ' + (100 - sw.nextPct) + '%。' : '如果今天适应顺利，明天升到新粮 ' + sw.nextPct + '%、旧粮 ' + (100 - sw.nextPct) + '%。');
    box.innerHTML = '<div class="switch-preview-head"><span class="switch-preview-label">' + icon('calendar') + esc(label.name) + ' · 今天进度</span><strong>第 ' + sw.day + ' / ' + sw.total + ' 天</strong></div>' +
      '<div class="switch-preview-ratio"><div class="switch-preview-pcts"><span><i class="is-new"></i>新粮 <b>' + sw.pctNew + '%</b></span><span><i class="is-old"></i>旧粮 <b>' + sw.pctOld + '%</b></span></div>' +
      '<div class="switch-ratio-bar" role="img" aria-label="今天新粮 ' + sw.pctNew + '%，旧粮 ' + sw.pctOld + '%"><span class="is-new" style="width:' + sw.pctNew + '%"></span><span class="is-old" style="width:' + sw.pctOld + '%"></span></div></div>' +
      '<p class="switch-preview-next">' + icon(sw.completed ? 'sparkle' : 'arrowRight') + '<span>' + esc(nextText) + '</span></p>';
  }
  function submitSwitchForm(form) {
    const rabbit = getActive();
    if (!rabbit) return;
    const errorEl = $('.form-error', form);
    const fd = new FormData(form);
    const id = form.dataset.id || '';
    const oldName = String(fd.get('oldName') || '').trim();
    const newName = String(fd.get('newName') || '').trim();
    const startDate = String(fd.get('startDate') || '');
    const days = Number(fd.get('days'));
    const note = String(fd.get('note') || '').trim();
    const today = L.todayISO();
    if (oldName.length > 30 || newName.length > 30) { errorEl.textContent = '旧粮和新粮的名称请各控制在 30 个字以内。'; return; }
    if (note.length > 120) { errorEl.textContent = '备注请控制在 120 个字以内。'; return; }
    const valid = C.validateSwitchInput({ oldName: oldName, newName: newName, startDate: startDate, days: days }, state, rabbit.id, today, id || undefined);
    if (!valid.ok) { errorEl.textContent = valid.error; return; }
    const preview = C.switchProgress({ id: 'preview', startDate: startDate, days: days }, today);
    if (preview.rawDay < 1 || preview.rawDay > preview.total) {
      errorEl.textContent = preview.rawDay < 1 ? '开始日期不能晚于今天。' : '按这个开始日期和周期，到今天就超过整段换粮日程了。请把开始日改近一些，或从今天开启新的计划。';
      return;
    }
    state.foodSwitches = Array.isArray(state.foodSwitches) ? state.foodSwitches : [];
    if (id) {
      const rec = state.foodSwitches.find(s => s.id === id && s.rabbitId === rabbit.id);
      if (!rec) { errorEl.textContent = '没有找到这个换粮计划，它可能已经结束了。'; return; }
      Object.assign(rec, { oldName: oldName, newName: newName, startDate: startDate, days: days, note: note });
      saveState(); closeModal(); renderApp();
      toast('换粮计划已更新：今天新粮 ' + preview.pctNew + '%、旧粮 ' + preview.pctOld + '%。');
    } else {
      state.foodSwitches.push({ id: L.uid('sw'), rabbitId: rabbit.id, oldFoodId: '', newFoodId: '', oldName: oldName, newName: newName, startDate: startDate, days: days, note: note, createdAt: new Date().toISOString(), endedAt: '' });
      saveState(); closeModal(); renderApp();
      toast('换粮模式已开启：今天新粮 ' + preview.pctNew + '%、旧粮 ' + preview.pctOld + '%。');
    }
  }
  function confirmEndSwitch(id) {
    const rabbit = getActive();
    if (!rabbit) return;
    const rec = (state.foodSwitches || []).find(s => s.id === id && s.rabbitId === rabbit.id);
    if (!rec) { toast('没有找到这个换粮计划。'); return; }
    openConfirm({
      title: '结束这次换粮计划？', tone: 'warn', confirmLabel: '结束换粮计划',
      text: '结束后，每日喂养不再显示这次换粮的每日比例，每日问卷也不再追问换粮进度；这条计划会保留在换粮记录里。如果还在过渡期，请先确认兔兔已能稳定吃全量新粮。',
      onConfirm: function () {
        rec.endedAt = L.todayISO();
        saveState(); closeModal(); renderApp();
        toast('这次换粮计划已结束，记录已保留。');
      }
    });
  }

  /* ---------- 今日温度 ---------- */
  let weatherBusy = false;
  function openClimateModal() {
    const today = L.todayISO();
    const rec = T.logForDate(state.climateLogs || [], today);
    const fromWeather = rec && rec.source === 'weather';
    openModal(
      modalHead('DAILY TEMPERATURE', rec ? '更新今日温度' : '记录今日温度') +
      '<form id="climate-form" novalidate>' +
        '<div class="climate-form-tip">' + icon('thermometer') + '<span>兔兔舒适的室温是 <strong>15–22°C</strong>，以它活动区域的温度为准。</span></div>' +
        '<div class="field-row">' +
          '<label class="field"><span>室温</span><div class="input-with-unit"><input type="number" name="tempC" inputmode="decimal" step="0.1" min="-20" max="50" required placeholder="例如 22" value="' + (rec ? esc(String(rec.tempC)) : '') + '" autofocus><em>°C</em></div></label>' +
          '<label class="field"><span>湿度 <small>选填</small></span><div class="input-with-unit"><input type="number" name="humidity" inputmode="numeric" step="1" min="0" max="100" placeholder="例如 55" value="' + (rec && rec.humidity != null ? esc(String(rec.humidity)) : '') + '"><em>%</em></div></label>' +
        '</div>' +
        (fromWeather ? '<p class="climate-modal-note">' + icon('info') + '<span>当前显示的是当地天气；保存后改为手动室温记录。</span></p>' : '') +
        '<p class="form-error" role="alert"></p>' +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">' + icon('check') + '保存并看建议</button></div>' +
        '<div class="climate-auto"><span>或</span><button type="button" class="btn btn-soft btn-block" data-action="auto-weather">' + icon('location') + '用定位获取当地天气</button><p>只获取天气，不上传手账；结果仅供参考。</p></div>' +
      '</form>',
      { size: 'modal-md' }
    );
  }
  function submitClimateForm(form) {
    const errorEl = $('.form-error', form);
    const fd = new FormData(form);
    const valid = T.validateReading(fd.get('tempC'), fd.get('humidity'));
    if (!valid.ok) {
      if (errorEl) errorEl.textContent = valid.error;
      const input = form.elements ? form.elements.tempC : null;
      if (input) input.focus();
      return;
    }
    const today = L.todayISO();
    state.climateLogs = T.upsertLog(state.climateLogs || [], {
      date: today, tempC: valid.tempC, humidity: valid.humidity, source: 'manual', place: '室内',
      tMin: null, tMax: null, apparentC: null, updatedAt: new Date().toISOString()
    });
    saveState(); closeModal(); renderApp();
    const advice = T.analyzeTemperature(valid.tempC, valid.humidity);
    toast('已记录 ' + tempText(valid.tempC) + '°C：' + advice.title + '。');
  }
  function autoWeatherForToday(triggerEl) {
    if (weatherBusy) { toast('正在获取天气，请稍候。'); return; }
    if (!navigator.geolocation) { toast('当前浏览器无法定位，请手动记录室温。'); openClimateModal(); return; }
    weatherBusy = true;
    const btn = triggerEl || null;
    const oldHtml = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.classList.add('is-busy'); btn.textContent = '正在定位…'; }
    const restore = function () {
      weatherBusy = false;
      if (btn && document.body.contains(btn)) { btn.disabled = false; btn.classList.remove('is-busy'); btn.innerHTML = oldHtml; }
    };
    navigator.geolocation.getCurrentPosition(async function (pos) {
      try {
        const w = await T.fetchWeather(pos.coords.latitude, pos.coords.longitude);
        const today = L.todayISO();
        state.climateLogs = T.upsertLog(state.climateLogs || [], {
          date: today, tempC: w.tempC, humidity: w.humidity, source: 'weather', place: '当地天气',
          tMin: w.tMin, tMax: w.tMax, apparentC: w.apparentC, updatedAt: new Date().toISOString()
        });
        weatherBusy = false;
        saveState(); closeModal(); renderApp();
        toast('已记录当地天气 ' + tempText(w.tempC) + '°C：' + T.analyzeTemperature(w.tempC, w.humidity).title + '。');
      } catch (err) {
        console.warn('获取天气失败', err);
        restore();
        toast('天气获取失败，请手动记录室温。');
        openClimateModal();
      }
    }, function (err) {
      console.warn('获取定位失败', err && err.code);
      restore();
      toast('定位未授权或不可用，请手动记录室温。');
      openClimateModal();
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
  }

  /* ------------------------------------------------------------------ *
   * 事件委托
   * ------------------------------------------------------------------ */
  function handleClick(e) {
    const actionEl = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!actionEl) {
      if (e.target.classList && e.target.classList.contains('modal-backdrop')) closeModal();
      else if (e.target.classList && e.target.classList.contains('lightbox')) closeLightbox();
      return;
    }
    const action = actionEl.dataset.action, id = actionEl.dataset.id || '';
    const rabbit = getActive();
    switch (action) {
      case 'close-modal': closeModal(); break;
      case 'cancel-confirm': closeModal(); break;
      case 'confirm-modal': {
        const cb = confirmCallback; confirmCallback = null;
        if (cb) {
          try {
            const result = cb();
            if (result && typeof result.catch === 'function') result.catch(function (err) { console.error('确认操作失败', err); toast('操作没有完成，请再试一次。'); });
          } catch (err) { console.error('确认操作失败', err); toast('操作没有完成，请再试一次。'); }
        }
        break;
      }
      case 'open-settings': openSettingsModal(); break;
      case 'open-account': openAccountModal(); break;
      case 'auth-tab': {
        const input = $('#authName'); if (input) authDraft.name = input.value;
        authDraft.tab = actionEl.dataset.tab === 'register' ? 'register' : 'login';
        authError = '';
        const root = $('#authRoot'); if (root) root.innerHTML = renderAuthScreen();
        break;
      }
      case 'continue-guest': enterGuest(false); break;
      case 'resume-guest': enterGuest(true); break;
      case 'go-auth': closeModal(); showAuth(actionEl.dataset.tab === 'register' ? 'register' : 'login', ''); break;
      case 'logout': {
        A.logout(); guestMode = false;
        try { sessionStorage.removeItem(GUEST_FLAG); } catch (err) { /* ignore */ }
        closeModal(); showAuth('login', ''); toast('已退出登录。');
        break;
      }
      case 'open-rabbit-switcher': openRabbitSwitcher(); break;
      case 'switch-rabbit': {
        const rec = state.rabbits.find(r => r.id === id); if (!rec) break;
        state.activeRabbitId = rec.id; albumFilter = '全部'; currentLightboxId = null;
        coachDraftKey = ''; coachDate = ''; coachEditing = false; coachDraft = {}; coachDraftNote = '';
        saveState(); closeModal(); renderApp(); toast('已切换到 ' + rec.name + ' 的照护档案。');
        break;
      }
      case 'add-rabbit': openRabbitForm(); break;
      case 'edit-rabbit': openRabbitForm(id || (rabbit ? rabbit.id : '')); break;
      case 'delete-rabbit': confirmDeleteRabbit(id); break;
      case 'coach-date': goCoachDate(actionEl.dataset.date || ''); break;
      case 'coach-today': goCoachDate(L.todayISO()); break;
      case 'coach-answer': selectCoachOption(actionEl.dataset.questionId || '', actionEl.dataset.value || ''); break;
      case 'edit-coach': {
        if (!rabbit) break;
        const check = getCoachCheck(rabbit.id, coachDate);
        if (!check) break;
        resetCoachDraft(rabbit, coachDate, true);
        renderApp();
        try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
        break;
      }
      case 'cancel-coach-edit': {
        if (!rabbit) break;
        resetCoachDraft(rabbit, coachDate, false);
        renderApp();
        try { window.scrollTo(0, 0); } catch (err) { /* ignore */ }
        break;
      }
      case 'new-switch': openSwitchForm(); break;
      case 'edit-switch': openSwitchForm(id); break;
      case 'end-switch': confirmEndSwitch(id); break;
      case 'open-climate': openClimateModal(); break;
      case 'auto-climate': autoWeatherForToday(actionEl); break;
      case 'auto-weather': autoWeatherForToday(actionEl); break;
      case 'add-weight': openWeightForm(); break;
      case 'edit-weight': openWeightForm(id); break;
      case 'delete-weight': confirmDeleteWeight(id); break;
      case 'checkin-toggle': {
        if (!rabbit) break;
        const itemId = actionEl.dataset.itemId;
        const item = D.checklistItems.find(it => it.id === itemId); if (!item) break;
        const key = rabbit.id + '|' + L.todayISO();
        state.checkins = state.checkins || {}; state.checkins[key] = state.checkins[key] || {};
        if (state.checkins[key][itemId]) delete state.checkins[key][itemId]; else state.checkins[key][itemId] = true;
        if (!Object.keys(state.checkins[key]).length) delete state.checkins[key];
        saveState(); renderApp();
        if (actionEl.getAttribute('aria-pressed') !== 'true') toast('已完成：' + item.label);
        break;
      }
      case 'add-food': openFoodForm(); break;
      case 'edit-food': openFoodForm(id); break;
      case 'view-food': openFoodModal(id); break;
      case 'delete-food': confirmDeleteFood(id); break;
      case 'food-filter': {
        const f = actionEl.dataset.filter || 'all';
        if (['all', 'A', 'B', 'C', 'D'].includes(f)) { foodFilter = f; renderApp(); }
        break;
      }
      case 'clear-triage': triageSelected.clear(); $$('[data-symptom]').forEach(cb => { cb.checked = false; }); updateTriageUI(); break;
      case 'go-health': location.hash = '#/health'; break;
      case 'add-photo': openPhotoForm(); break;
      case 'edit-photo': closeLightbox(); openPhotoForm(id); break;
      case 'delete-photo': confirmDeletePhoto(id); break;
      case 'view-photo': openLightbox(id); break;
      case 'close-lightbox': closeLightbox(); break;
      case 'lightbox-step': stepLightbox(Number(actionEl.dataset.step) || 0); break;
      case 'album-filter': albumFilter = actionEl.dataset.tag || '全部'; renderApp(); break;
      case 'set-album-view': albumView = actionEl.dataset.view === 'timeline' ? 'timeline' : 'grid'; renderApp(); break;
      case 'quick-reminder': openReminderForm(null, { title: actionEl.dataset.title || '', type: actionEl.dataset.type || 'hay', time: actionEl.dataset.time || '' }); break;
      case 'add-reminder': openReminderForm(); break;
      case 'edit-reminder': openReminderForm(id); break;
      case 'delete-reminder': confirmDeleteReminder(id); break;
      case 'reminder-done': markReminderDone(id); break;
      case 'request-notifications': requestNotifications(); break;
      case 'test-notification': testNotification(); break;
      case 'export-data': exportData(); break;
      case 'import-data': { const inp = $('#importInput'); if (inp) { inp.value = ''; inp.click(); } break; }
      case 'reset-demo': {
        openConfirm({
          title: '恢复为示例数据？', tone: 'warn', confirmLabel: '恢复示例数据',
      text: '当前账号的全部档案、记录、相册、兔粮柜、问卷和换粮计划都会被示例数据替换，无法撤销。建议先导出备份。',
          onConfirm: async function () {
            await dbReplaceMedia({});
            state = L.seedState();
            healthCategory = '全部'; foodFilter = 'all'; albumFilter = '全部'; albumView = 'grid'; calcSelectedFood = null; triageSelected = new Set(); currentLightboxId = null;
            coachDraftKey = ''; coachDate = ''; coachEditing = false; coachDraft = {}; coachDraftNote = '';
            try { localStorage.setItem(WELCOME_KEY, '1'); } catch (err) { /* ignore */ }
            saveState(); closeModal(); go('today'); renderApp(); toast('已恢复为示例数据：糯米和芝麻回来啦。');
          }
        });
        break;
      }
      case 'clear-all': {
        openConfirm({
          title: '清空全部数据？', tone: 'danger', confirmLabel: '彻底清空，开始空白手账',
      text: '当前账号的全部档案、记录、上传照片、兔粮柜、问卷和换粮计划都会被删除，无法恢复。',
          onConfirm: async function () {
            await dbReplaceMedia({});
            state = blankState();
            healthCategory = '全部'; foodFilter = 'all'; albumFilter = '全部'; albumView = 'grid'; calcSelectedFood = null; triageSelected = new Set(); currentLightboxId = null; photoDraft = null;
            coachDraftKey = ''; coachDate = ''; coachEditing = false; coachDraft = {}; coachDraftNote = '';
            try { localStorage.setItem(WELCOME_KEY, '1'); } catch (err) { /* ignore */ }
            saveState(); closeModal(); go('today'); renderApp(); toast('全部数据已清空，现在是一本空白手账。');
          }
        });
        break;
      }
      case 'load-demo': {
        state = L.seedState(); delete state.empty;
        coachDraftKey = ''; coachDate = ''; coachEditing = false; coachDraft = {}; coachDraftNote = '';
        saveState(); go('today'); renderApp(); toast('已载入示例档案「糯米」和「芝麻」。');
        break;
      }
      case 'dismiss-onboarding': dismissOnboarding(false); break;
      case 'onboarding-add': dismissOnboarding(true); break;
      default: break;
    }
  }

  function handleSubmit(e) {
    const form = e.target;
    if (!form || form.tagName !== 'FORM' || !form.id) return;
    if (form.id === 'authForm') { e.preventDefault(); submitAuthForm(form); return; }
    const map = { 'weight-form': submitWeightForm, 'rabbit-form': submitRabbitForm, 'food-form': submitFoodForm, 'reminder-form': submitReminderForm, 'photo-form': submitPhotoForm, 'coach-form': submitCoachForm, 'switch-form': submitSwitchForm, 'climate-form': submitClimateForm, 'account-name-form': submitAccountNameForm, 'account-password-form': submitAccountPasswordForm };
    const fn = map[form.id]; if (!fn) return;
    e.preventDefault();
    const showError = function (err) {
      console.error('表单保存失败', err);
      const el = $('.form-error', form);
      if (el) el.textContent = '保存时遇到了一点问题，请再试一次。';
    };
    try {
      const result = fn(form);
      if (result && typeof result.catch === 'function') result.catch(showError);
    } catch (err) { showError(err); }
  }
  function handleChange(e) {
    const t = e.target; if (!t || !t.matches) return;
    if (t.id === 'coachNote') { coachDraftNote = t.value; return; }
    if (t.closest && t.closest('#switch-form')) {
      if (t.name === 'days') $$('.switch-cycle-option').forEach(label => { const input = label.querySelector('input'); label.classList.toggle('is-checked', !!(input && input.checked)); });
      updateSwitchPreview(); return;
    }
    if (t.id === 'calcFood') { calcSelectedFood = t.value || null; updatePortionPreview(); return; }
    if (t.matches('[data-rem-toggle]')) {
      const rem = state.reminders.find(r => r.id === t.dataset.id);
      if (rem) { rem.enabled = t.checked; saveState(); renderApp(); toast(t.checked ? '已启用「' + rem.title + '」。' : '已暂停「' + rem.title + '」，设置仍然保留。'); }
      return;
    }
    if (t.matches('[data-setting-notify]')) {
      state.settings = state.settings || {}; state.settings.notifications = t.checked;
      saveState(); renderApp(); toast(t.checked ? '到点提醒已开启。' : '到点提醒已暂停，原有提醒设置已保留。');
      return;
    }
    if (t.id === 'photoFile') { if (t.files && t.files[0]) handlePhotoSelection(t.files[0]); return; }
    if (t.id === 'importInput') { const f = t.files && t.files[0]; t.value = ''; if (f) handleImportFile(f); return; }
    if (t.matches('[data-symptom]')) {
      const sid = t.dataset.symptom;
      if (t.checked) triageSelected.add(sid); else triageSelected.delete(sid);
      updateTriageUI(); return;
    }
    if (t.name === 'theme') {
      const scope = t.form || document;
      $$('.theme-choice', scope).forEach(l => { const input = l.querySelector('input'); l.classList.toggle('is-checked', !!(input && input.checked)); });
      return;
    }
  }
  function handleInput(e) {
    const t = e.target; if (!t || !t.matches) return;
    if (t.id === 'coachNote') { coachDraftNote = t.value; return; }
    if (t.closest && t.closest('#switch-form')) { updateSwitchPreview(); return; }
    if (t.id === 'calcWeight') updatePortionPreview();
    else if (t.id === 'symptomSearch') filterHealthSearch(t.value);
  }
  function handleKeydown(e) {
    const modalOpen = !!($('#modalRoot') && $('#modalRoot').innerHTML);
    const lbOpen = !!($('#lightboxRoot') && $('#lightboxRoot').innerHTML);
    if (e.key === 'Escape') {
      if (lbOpen) { closeLightbox(); e.preventDefault(); }
      else if (modalOpen) { closeModal(); e.preventDefault(); }
      return;
    }
    if (lbOpen && !modalOpen) {
      if (e.key === 'ArrowRight') { stepLightbox(1); e.preventDefault(); return; }
      if (e.key === 'ArrowLeft') { stepLightbox(-1); e.preventDefault(); return; }
    }
    if (modalOpen && e.key === 'Tab') trapModalFocus(e);
  }
  function handleImageError(e) {
    const t = e.target;
    if (t && t.classList && t.classList.contains('photo-img') && !t.dataset.failed && t.tagName === 'IMG') {
      t.dataset.failed = '1'; t.src = 'assets/img/photo-missing.svg';
    }
  }
  function initApp() {
    document.addEventListener('click', handleClick);
    document.addEventListener('change', handleChange);
    document.addEventListener('input', handleInput);
    document.addEventListener('submit', handleSubmit);
    document.addEventListener('keydown', handleKeydown);
    document.addEventListener('error', handleImageError, true);
    window.addEventListener('hashchange', function () { closeLightbox(); if (authVisible) return; renderApp(); try { window.scrollTo(0, 0); } catch (err) { /* ignore */ } });
    const user = currentAuthUser();
    let resumeGuest = false;
    try { resumeGuest = sessionStorage.getItem(GUEST_FLAG) === '1'; } catch (err) { /* ignore */ }
    if (user) enterUser(user, true);
    else if (resumeGuest) enterGuest(true);
    else showAuth('login', '');
    setInterval(checkDueReminders, 12000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initApp);
  else initApp();

  // PWA：支持安装到桌面/主屏幕，并在断网时继续打开上次加载的手账。
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(function () { /* 不支持或权限受限时静默回退为普通网页 */ });
    });
  }

})();
