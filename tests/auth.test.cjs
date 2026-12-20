/* 账号模块回归测试（纯 Node，无第三方依赖） */
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const path = require('node:path');
const A = require(path.join(__dirname, '..', 'assets', 'js', 'auth.js'));

function makeStore() {
  const data = {};
  return {
    getItem: k => Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null,
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: k => { delete data[k]; }
  };
}
async function fresh() {
  const local = makeStore(), session = makeStore();
  A.configure({ local, session, crypto: webcrypto, iterations: 1200 });
  A.logout();
  local.removeItem(A.ACCOUNTS_KEY);
  return { local, session };
}
async function reg(name, password, remember) {
  return A.register({ name, password, confirm: password, remember: remember !== false });
}

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('昵称与密码规则校验', () => {
  assert.equal(A.validateName('  小团子  ').name, '小团子');
  assert.equal(A.validateName('').ok, false);
  assert.equal(A.validateName('<script>').ok, false);
  assert.equal(A.validatePassword('short1').ok, false);
  assert.equal(A.validatePassword('onlyletters').ok, false);
  assert.equal(A.validatePassword('12345678').ok, false);
  assert.equal(A.validatePassword('Carrot88').ok, true);
});

test('注册成功：自动登录、加盐摘要、不存明文', async () => {
  const { local } = await fresh();
  const res = await reg('小团子', 'Carrot88');
  assert.equal(res.ok, true);
  assert.equal(res.user.name, '小团子');
  assert.equal(A.currentUser().id, res.user.id);
  assert.equal(A.isGuest(), false);
  assert.equal(A.ownerKey(), 'user:' + res.user.id);
  const stored = JSON.parse(local.getItem(A.ACCOUNTS_KEY));
  assert.equal(stored.length, 1);
  assert.ok(stored[0].salt.length >= 32);
  assert.equal(stored[0].hash.length, 64);
  assert.ok(!JSON.stringify(stored).includes('Carrot88'));
});

test('两次密码不一致和重名（忽略大小写）会被拒绝', async () => {
  await fresh();
  let r = await A.register({ name: 'Bunny', password: 'Carrot88', confirm: 'Carrot99' });
  assert.equal(r.ok, false);
  assert.match(r.error, /不一致/);
  assert.equal(A.currentUser(), null);
  r = await reg('Bunny', 'Carrot88');
  assert.equal(r.ok, true);
  A.logout();
  r = await reg('bunny', 'Carrot99');
  assert.equal(r.ok, false);
  assert.match(r.error, /已经注册/);
});

test('登录、错误密码与退出', async () => {
  await fresh();
  const created = await reg('团子', 'Carrot88');
  A.logout();
  assert.equal(A.currentUser(), null);
  let r = await A.login({ name: '团子', password: 'wrong-pass1' });
  assert.equal(r.ok, false);
  assert.match(r.error, /不正确/);
  r = await A.login({ name: ' 团子 ', password: 'Carrot88' });
  assert.equal(r.ok, true);
  assert.equal(A.currentUser().id, created.user.id);
  A.logout();
  assert.equal(A.currentUser(), null);
});

test('游客与多个账号的数据归属互相独立', async () => {
  await fresh();
  assert.equal(A.ownerKey(), 'guest');
  assert.equal(A.ownerKey(null), 'guest');
  assert.equal(A.ownerKey({ id: 'u1' }), 'user:u1');
  const a = await reg('兔妈', 'Carrot88');
  const b = await reg('兔爸', 'Carrot99');
  assert.notEqual(a.user.id, b.user.id);
  A.logout();
  await A.login({ name: '兔妈', password: 'Carrot88' });
  assert.equal(A.ownerKey(), 'user:' + a.user.id);
  assert.notEqual(A.ownerKey(), 'user:' + b.user.id);
  assert.equal(A.listUsers().length, 2);
  assert.equal(Object.prototype.hasOwnProperty.call(A.listUsers()[0], 'hash'), false);
});

test('记住我：持久会话与仅本次会话', async () => {
  const { local, session } = await fresh();
  await reg('团子', 'Carrot88', true);
  assert.ok(local.getItem(A.SESSION_KEY));
  assert.equal(session.getItem(A.SESSION_KEY), null);
  A.logout();
  await A.login({ name: '团子', password: 'Carrot88', remember: false });
  assert.equal(local.getItem(A.SESSION_KEY), null);
  assert.ok(session.getItem(A.SESSION_KEY));
  A.logout();
  assert.equal(session.getItem(A.SESSION_KEY), null);
});

test('修改昵称与修改密码', async () => {
  await fresh();
  const { user } = await reg('团子', 'Carrot88');
  let r = A.renameUser(user.id, '团子妈妈');
  assert.equal(r.ok, true);
  assert.equal(A.currentUser().name, '团子妈妈');
  r = await A.changePassword({ id: user.id, current: 'wrong123', next: 'Radish99', confirm: 'Radish99' });
  assert.equal(r.ok, false);
  r = await A.changePassword({ id: user.id, current: 'Carrot88', next: 'Radish99', confirm: 'Radish99' });
  assert.equal(r.ok, true);
  A.logout();
  r = await A.login({ name: '团子妈妈', password: 'Carrot88' });
  assert.equal(r.ok, false);
  r = await A.login({ name: '团子妈妈', password: 'Radish99' });
  assert.equal(r.ok, true);
});

test('删除账号需要正确密码，并结束其会话', async () => {
  await fresh();
  const { user } = await reg('团子', 'Carrot88');
  let r = await A.deleteUser(user.id, 'wrong123');
  assert.equal(r.ok, false);
  r = await A.deleteUser(user.id, 'Carrot88');
  assert.equal(r.ok, true);
  assert.equal(A.currentUser(), null);
  assert.equal(A.listUsers().length, 0);
});

(async () => {
  let passed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log('  ✓ ' + t.name);
      passed++;
    } catch (err) {
      console.error('  ✗ ' + t.name + '\n    ' + (err && err.stack || err));
      process.exitCode = 1;
    }
  }
  console.log('\n' + passed + '/' + tests.length + ' 账号测试通过');
})();
