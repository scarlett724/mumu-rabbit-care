/* 每日温度模块回归测试（纯 Node，无第三方依赖） */
const assert = require('node:assert/strict');
const path = require('node:path');
const T = require(path.join(__dirname, '..', 'assets', 'js', 'climate.js'));
const L = require(path.join(__dirname, '..', 'assets', 'js', 'logic.js'));

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
const TODAY = '2026-12-20';
const day = n => L.addDaysISO(TODAY, n);

test('温度分档与照护建议', () => {
  assert.equal(T.analyzeTemperature(15).level, 'comfortable');
  assert.equal(T.analyzeTemperature(22).level, 'comfortable');
  assert.match(T.analyzeTemperature(16).tip, /通风/);
  assert.equal(T.analyzeTemperature(23).level, 'warm');
  assert.equal(T.analyzeTemperature(27.9).level, 'warm');
  assert.equal(T.analyzeTemperature(28).level, 'hot');
  assert.equal(T.analyzeTemperature(29.9).level, 'hot');
  assert.equal(T.analyzeTemperature(30).level, 'danger');
  assert.match(T.analyzeTemperature(31).tip, /医生/);
  assert.equal(T.analyzeTemperature(14.9).level, 'cool');
  assert.equal(T.analyzeTemperature(10).level, 'cool');
  assert.equal(T.analyzeTemperature(9.9).level, 'cold');
  assert.equal(T.analyzeTemperature(0).level, 'cold');
  assert.equal(T.analyzeTemperature('').level, 'unknown');
  assert.equal(T.analyzeTemperature(NaN).level, 'unknown');
});

test('湿度提示只在相关区间出现', () => {
  assert.equal(T.analyzeTemperature(22, 50).humidityNote, '');
  assert.match(T.analyzeTemperature(24, 85).humidityNote, /通风除湿/);
  assert.equal(T.analyzeTemperature(15, 90).humidityNote, '');
  assert.match(T.analyzeTemperature(26, 20).humidityNote, /充足饮水/);
  assert.equal(T.analyzeTemperature(22, 20).humidityNote, '');
});

test('手动温度与湿度输入校验', () => {
  assert.deepEqual(T.validateReading('22.34', '55'), { ok: true, tempC: 22.3, humidity: 55 });
  assert.deepEqual(T.validateReading('22', ''), { ok: true, tempC: 22, humidity: null });
  assert.equal(T.validateReading('', '').ok, false);
  assert.equal(T.validateReading('abc', '').ok, false);
  assert.equal(T.validateReading('-20.1', '').ok, false);
  assert.equal(T.validateReading('50.1', '').ok, false);
  assert.equal(T.validateReading('-20', '0').ok, true);
  assert.equal(T.validateReading('50', '100').ok, true);
  assert.equal(T.validateReading('22', '-1').ok, false);
  assert.equal(T.validateReading('22', '101').ok, false);
  assert.equal(T.validateReading('22', 'abc').ok, false);
});

test('每日记录规范化与去重更新', () => {
  const bad = T.normalizeLog({ date: '2026-02-31', tempC: 22 });
  assert.equal(bad, null);
  assert.equal(T.normalizeLog({ date: TODAY, tempC: 'hot' }), null);
  assert.equal(T.normalizeLog({ date: TODAY, tempC: 60 }), null);
  const rec = T.normalizeLog({ date: TODAY, tempC: '22.36', humidity: '55.6', source: 'weird', place: '  客厅  ', tMax: 27.84, tMin: '15.14', apparentC: 'x', updatedAt: 123 });
  assert.equal(rec.tempC, 22.4);
  assert.equal(rec.humidity, 56);
  assert.equal(rec.source, 'manual');
  assert.equal(rec.place, '客厅');
  assert.equal(rec.tMax, 27.8);
  assert.equal(rec.tMin, 15.1);
  assert.equal(rec.apparentC, null);
  assert.equal(rec.updatedAt, '');
  let logs = T.upsertLog([], { date: day(-1), tempC: 21, source: 'manual' });
  logs = T.upsertLog(logs, { date: TODAY, tempC: 22.5, source: 'weather', tMin: 16, tMax: 26 });
  logs = T.upsertLog(logs, { date: TODAY, tempC: 23.4, humidity: 50, source: 'manual' });
  assert.equal(logs.length, 2);
  assert.equal(logs[0].date, TODAY);
  assert.equal(logs[0].tempC, 23.4);
  assert.equal(logs[0].source, 'manual');
  assert.equal(logs[1].tempC, 21);
  assert.equal(T.logForDate(logs, TODAY).tempC, 23.4);
  assert.equal(T.logForDate(logs, '2026-12-19').tempC, 21);
  assert.equal(T.logForDate(logs, '2020-01-01'), null);
  assert.equal(T.upsertLog(logs, { date: 'bad', tempC: 22 }).length, 2);
});

test('近 7 天窗口与排序', () => {
  const logs = [day(-8), day(-7), day(-3), day(-1), day(0), day(1)].map((date, i) => ({ date, tempC: 20 + i }));
  const recent = T.recentLogs(logs, TODAY, 7);
  assert.deepEqual(recent.map(r => r.date), [day(-3), day(-1), day(0)]);
  assert.deepEqual(T.recentLogs(null, TODAY, 7), []);
  assert.deepEqual(T.recentLogs(logs, 'bad', 7), []);
  assert.equal(T.recentLogs(logs, TODAY, 1).length, 1);
});

test('天气代码映射为中文天气', () => {
  assert.deepEqual(T.weatherInfo(0), { icon: 'sun', label: '晴朗' });
  assert.equal(T.weatherInfo(2).label, '多云');
  assert.equal(T.weatherInfo(45).label, '有雾');
  assert.equal(T.weatherInfo(61).label, '雨');
  assert.equal(T.weatherInfo(73).label, '雪');
  assert.equal(T.weatherInfo(95).label, '雷雨');
  assert.equal(T.weatherInfo(999).label, '多云');
});

test('Open-Meteo 请求地址与响应解析', () => {
  const url = T.buildWeatherURL(31.230416, 121.473701);
  assert.match(url, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?/);
  assert.match(url, /latitude=31\.2304/);
  assert.match(url, /longitude=121\.4737/);
  assert.match(url, /current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code/);
  assert.match(url, /daily=temperature_2m_max,temperature_2m_min/);
  assert.match(url, /timezone=auto/);
  assert.throws(() => T.buildWeatherURL(NaN, 0), /位置坐标无效/);
  assert.throws(() => T.buildWeatherURL(91, 0), /位置坐标无效/);
  const parsed = T.parseWeather({
    current: { temperature_2m: 26.44, relative_humidity_2m: 63.4, apparent_temperature: 28.26, weather_code: 2 },
    daily: { temperature_2m_max: [30.26], temperature_2m_min: [21.24] }
  });
  assert.equal(parsed.tempC, 26.4);
  assert.equal(parsed.humidity, 63);
  assert.equal(parsed.apparentC, 28.3);
  assert.equal(parsed.weatherLabel, '多云');
  assert.equal(parsed.tMax, 30.3);
  assert.equal(parsed.tMin, 21.2);
  assert.throws(() => T.parseWeather({}), /天气数据格式不正确/);
  assert.throws(() => T.parseWeather({ current: { temperature_2m: 99 } }), /超出合理范围/);
  const onlyTemp = T.parseWeather({ current: { temperature_2m: 20 } });
  assert.equal(onlyTemp.humidity, null);
  assert.equal(onlyTemp.tMax, null);
});

test('联网获取天气成功与失败分支（模拟 fetch）', async () => {
  let requested = '';
  const fakeOk = async (url) => {
    requested = url;
    return { ok: true, json: async () => ({ current: { temperature_2m: 24.6, relative_humidity_2m: 58, weather_code: 1 }, daily: { temperature_2m_max: [28], temperature_2m_min: [18] } }) };
  };
  const w = await T.fetchWeather(31.2, 121.5, fakeOk);
  assert.equal(w.tempC, 24.6);
  assert.match(requested, /latitude=31\.2/);
  assert.equal(await T.fetchWeather(31.2, 121.5, async () => ({ ok: false })).catch(e => e.message), '天气服务暂时不可用。');
  assert.equal(await T.fetchWeather(31.2, 121.5, async () => { throw new Error('offline'); }).catch(e => e.message), 'offline');
  const oldFetch = globalThis.fetch;
  try {
    delete globalThis.fetch;
    assert.equal(await T.fetchWeather(31.2, 121.5).catch(e => e.message), '当前环境无法联网获取天气。');
  } finally { if (oldFetch !== undefined) globalThis.fetch = oldFetch; }
});

test('备份保留每日温度并校验异常项', () => {
  const base = L.seedState(TODAY);
  assert.deepEqual(base.climateLogs, []);
  const raw = Object.assign({}, base, {
    climateLogs: [
      { date: TODAY, tempC: '22.4', humidity: '55.6', source: 'manual', place: '客厅', updatedAt: 'now' },
      { date: day(-1), tempC: 19, source: 'weather', tMin: 15, tMax: 21, apparentC: 18, weatherLabel: 'x' },
      { date: TODAY, tempC: 40, source: 'manual' },
      { date: 'bad', tempC: 20 },
      { date: day(-2), tempC: 'hot' },
      { date: day(-3), tempC: 60 },
      { date: day(-4), tempC: 18, humidity: '200' }
    ]
  });
  const res = L.validateBackup(raw);
  assert.equal(res.ok, true);
  assert.equal(res.state.climateLogs.length, 3);
  assert.equal(res.summary.climateDays, 3);
  assert.equal(res.state.climateLogs[0].tempC, 22.4);
  assert.equal(res.state.climateLogs[0].humidity, 56);
  assert.equal(res.state.climateLogs[0].place, '客厅');
  assert.equal(res.state.climateLogs[1].source, 'weather');
  assert.equal(res.state.climateLogs[1].tMin, 15);
  assert.equal(res.state.climateLogs[2].humidity, null);
  assert.equal(res.state.version, L.APP_VERSION);
  const old = Object.assign({}, base, { version: 2 });
  delete old.climateLogs;
  const oldRes = L.validateBackup(old);
  assert.equal(oldRes.ok, true);
  assert.deepEqual(oldRes.state.climateLogs, []);
  assert.equal(L.validateBackup(Object.assign({}, base, { version: L.APP_VERSION + 1 })).ok, false);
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
  console.log('\n' + passed + '/' + tests.length + ' 温度测试通过');
})();
