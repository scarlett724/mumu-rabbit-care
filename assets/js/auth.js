/* 苜苜 · 本机账号（纯本地，不上传服务器）
 * 账号与加盐密码摘要存于 localStorage，登录会话存于 localStorage / sessionStorage。
 * 用于区分同一台设备上不同家人的手账数据，不等同于云端账号。
 */
(function (root) {
  'use strict';

  const ACCOUNTS_KEY = 'mumu-auth-accounts-v1';
  const SESSION_KEY = 'mumu-auth-session-v1';
  const DEFAULT_ITER = 180000;
  const SESSION_DAYS = 30;
  let config = { local: null, session: null, crypto: null, iterations: DEFAULT_ITER };
  const memoryLocal = makeMemoryStore();
  const memorySession = makeMemoryStore();

  function makeMemoryStore() {
    const data = {};
    return {
      getItem: k => Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null,
      setItem: (k, v) => { data[k] = String(v); },
      removeItem: k => { delete data[k]; }
    };
  }
  function localStore() {
    if (config.local) return config.local;
    try { if (typeof localStorage !== 'undefined') return localStorage; } catch (err) { /* ignore */ }
    return memoryLocal;
  }
  function sessionStore() {
    if (config.session) return config.session;
    try { if (typeof sessionStorage !== 'undefined') return sessionStorage; } catch (err) { /* ignore */ }
    return memorySession;
  }
  function cryptoApi() {
    if (config.crypto) return config.crypto;
    if (root.crypto && root.crypto.subtle) return root.crypto;
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) return globalThis.crypto;
    return null;
  }
  function configure(opts) {
    opts = opts || {};
    config = {
      local: opts.local || null,
      session: opts.session || null,
      crypto: opts.crypto || null,
      iterations: Number.isFinite(opts.iterations) && opts.iterations >= 1 ? Math.floor(opts.iterations) : DEFAULT_ITER
    };
  }
  function resetForTests() {
    configure();
    memoryLocal.removeItem(ACCOUNTS_KEY);
    memoryLocal.removeItem(SESSION_KEY);
    memorySession.removeItem(SESSION_KEY);
  }

  function toHex(bytes) {
    return Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  function fromHex(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  function randomHex(byteLength) {
    const c = cryptoApi();
    if (!c || !c.getRandomValues) throw new Error('当前浏览器不支持安全随机数');
    const bytes = new Uint8Array(byteLength);
    c.getRandomValues(bytes);
    return toHex(bytes);
  }
  function randomId() {
    return 'u' + randomHex(4);
  }
  function encode(text) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text);
    const out = [];
    for (let i = 0; i < text.length; i++) out.push(text.charCodeAt(i) & 255);
    return new Uint8Array(out);
  }
  async function derive(password, saltHex, iterations) {
    const c = cryptoApi();
    if (!c || !c.subtle) throw new Error('当前浏览器不支持密码加密');
    const key = await c.subtle.importKey('raw', encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await c.subtle.deriveBits({ name: 'PBKDF2', salt: fromHex(saltHex), iterations, hash: 'SHA-256' }, key, 256);
    return toHex(bits);
  }
  function safeEqual(a, b) {
    const x = String(a || ''), y = String(b || '');
    let diff = x.length ^ y.length;
    const n = Math.max(x.length, y.length);
    for (let i = 0; i < n; i++) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
    return diff === 0;
  }

  const NAME_RE = /^[\u3400-\u9fffA-Za-z0-9_\-·. ]{1,24}$/;
  function normalizeName(name) {
    return String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
  }
  function nameKey(name) { return normalizeName(name).toLowerCase(); }
  function validateName(name) {
    const n = normalizeName(name);
    if (!n) return { ok: false, error: '请输入昵称。' };
    if (!NAME_RE.test(n)) return { ok: false, error: '昵称需为 1–24 个字符，只能包含中文、字母、数字、空格或 _ - · .' };
    return { ok: true, name: n };
  }
  function validatePassword(password) {
    const p = String(password == null ? '' : password);
    if (p.length < 8) return { ok: false, error: '密码至少 8 位。' };
    if (p.length > 72) return { ok: false, error: '密码最多 72 位。' };
    if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return { ok: false, error: '密码需同时包含字母和数字。' };
    return { ok: true, password: p };
  }
  function publicUser(u) { return u ? { id: u.id, name: u.name, createdAt: u.createdAt } : null; }

  function readAccounts() {
    try {
      const raw = localStore().getItem(ACCOUNTS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) { return []; }
  }
  function writeAccounts(accounts) {
    localStore().setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  }
  function findByName(accounts, name) {
    const k = nameKey(name);
    return accounts.find(u => nameKey(u.name) === k) || null;
  }
  function readRawSession() {
    const stores = [localStore(), sessionStore()];
    for (let i = 0; i < stores.length; i++) {
      try {
        const raw = stores[i].getItem(SESSION_KEY);
        if (!raw) continue;
        const obj = JSON.parse(raw);
        if (obj && obj.userId) return { obj, store: stores[i] };
      } catch (err) { /* ignore corrupt session */ }
    }
    return null;
  }
  function clearSessions() {
    try { localStore().removeItem(SESSION_KEY); } catch (err) { /* ignore */ }
    try { sessionStore().removeItem(SESSION_KEY); } catch (err) { /* ignore */ }
  }
  function writeSession(user, remember) {
    clearSessions();
    const payload = JSON.stringify({ userId: user.id, expiresAt: Date.now() + SESSION_DAYS * 86400000 });
    (remember === false ? sessionStore() : localStore()).setItem(SESSION_KEY, payload);
    // 同一浏览器若两种存储都存在，以本次选择为准
    if (remember !== false) { try { sessionStore().removeItem(SESSION_KEY); } catch (err) { /* ignore */ } }
  }
  function findSession() {
    const found = readRawSession();
    if (!found) return null;
    if (!found.obj.expiresAt || found.obj.expiresAt < Date.now()) {
      try { found.store.removeItem(SESSION_KEY); } catch (err) { /* ignore */ }
      return null;
    }
    return found.obj;
  }
  function currentUser() {
    const s = findSession();
    if (!s) return null;
    const u = readAccounts().find(x => x.id === s.userId);
    if (!u) { clearSessions(); return null; }
    return publicUser(u);
  }
  function ownerKey(user) {
    const u = user === undefined ? currentUser() : user;
    return u && u.id ? 'user:' + u.id : 'guest';
  }
  function isGuest() { return !currentUser(); }

  async function register(input) {
    input = input || {};
    const nameCheck = validateName(input.name);
    if (!nameCheck.ok) return nameCheck;
    const pwCheck = validatePassword(input.password);
    if (!pwCheck.ok) return pwCheck;
    if (input.password !== input.confirm) return { ok: false, error: '两次输入的密码不一致。' };
    const accounts = readAccounts();
    if (findByName(accounts, nameCheck.name)) return { ok: false, error: '这个昵称已经注册过了，换一个或直接登录吧。' };
    let salt, hash;
    try {
      salt = randomHex(16);
      hash = await derive(pwCheck.password, salt, config.iterations);
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : '注册失败，请稍后再试。' };
    }
    const user = { id: randomId(), name: nameCheck.name, salt, hash, iterations: config.iterations, createdAt: new Date().toISOString() };
    accounts.push(user);
    writeAccounts(accounts);
    writeSession(user, input.remember !== false);
    return { ok: true, user: publicUser(user) };
  }
  async function verify(user, password) {
    if (!user || !user.salt || !user.hash) return false;
    try {
      const hash = await derive(String(password == null ? '' : password), user.salt, Number(user.iterations) || DEFAULT_ITER);
      return safeEqual(hash, user.hash);
    } catch (err) { return false; }
  }
  async function login(input) {
    input = input || {};
    const name = normalizeName(input.name);
    if (!name) return { ok: false, error: '请输入昵称。' };
    if (!input.password) return { ok: false, error: '请输入密码。' };
    const user = findByName(readAccounts(), name);
    if (!user || !(await verify(user, input.password))) return { ok: false, error: '昵称或密码不正确。' };
    writeSession(user, input.remember !== false);
    return { ok: true, user: publicUser(user) };
  }
  function logout() { clearSessions(); }
  function listUsers() { return readAccounts().map(publicUser); }

  function renameUser(id, newName) {
    const check = validateName(newName);
    if (!check.ok) return check;
    const accounts = readAccounts();
    const user = accounts.find(u => u.id === id);
    if (!user) return { ok: false, error: '没有找到这个账号。' };
    const duplicate = findByName(accounts, check.name);
    if (duplicate && duplicate.id !== id) return { ok: false, error: '这个昵称已经有人用了。' };
    user.name = check.name;
    writeAccounts(accounts);
    return { ok: true, user: publicUser(user) };
  }
  async function changePassword(input) {
    input = input || {};
    const accounts = readAccounts();
    const user = accounts.find(u => u.id === input.id);
    if (!user) return { ok: false, error: '没有找到这个账号。' };
    if (!(await verify(user, input.current))) return { ok: false, error: '当前密码不正确。' };
    const check = validatePassword(input.next);
    if (!check.ok) return check;
    if (input.next !== input.confirm) return { ok: false, error: '两次输入的新密码不一致。' };
    try {
      user.salt = randomHex(16);
      user.iterations = config.iterations;
      user.hash = await derive(check.password, user.salt, user.iterations);
    } catch (err) { return { ok: false, error: err && err.message ? err.message : '修改失败，请稍后再试。' }; }
    writeAccounts(accounts);
    return { ok: true };
  }
  async function deleteUser(id, password) {
    const accounts = readAccounts();
    const user = accounts.find(u => u.id === id);
    if (!user) return { ok: false, error: '没有找到这个账号。' };
    if (!(await verify(user, password))) return { ok: false, error: '密码不正确。' };
    writeAccounts(accounts.filter(u => u.id !== id));
    const active = currentUser();
    if (active && active.id === id) clearSessions();
    return { ok: true };
  }

  root.BunnyAuth = {
    ACCOUNTS_KEY, SESSION_KEY, DEFAULT_ITER,
    configure, resetForTests, normalizeName, validateName, validatePassword,
    register, login, verify, logout, currentUser, ownerKey, isGuest, listUsers,
    renameUser, changePassword, deleteUser
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BunnyAuth;
})(typeof window !== 'undefined' ? window : globalThis);
