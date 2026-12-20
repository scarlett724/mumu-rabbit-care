/* 苜苜 · 科学养兔手账 —— 每日温度（纯逻辑 + 可选联网天气）
 * 温度建议面向家兔的室内生活环境，不替代异宠医生面诊。
 * 天气数据由用户主动触发后从 Open-Meteo 获取；只保存当天温度摘要，不上传手账数据。
 */
(function (root, factory) {
  const L = root.BunnyLogic || (typeof require === 'function' ? require('./logic.js') : null);
  const api = factory(L);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.BunnyClimate = api;
})(typeof window !== 'undefined' ? window : globalThis, function (L) {
  'use strict';
  if (!L) throw new Error('BunnyClimate 需要先加载 logic.js');

  const COMFORT = { min: 15, max: 22 };

  function round1(n) { return Math.round(Number(n) * 10) / 10; }
  function finite(n) { return n !== null && n !== undefined && n !== '' && isFinite(Number(n)); }

  function weatherInfo(code) {
    const c = Number(code);
    if (!isFinite(c)) return { icon: 'cloudSun', label: '多云' };
    if (c === 0) return { icon: 'sun', label: '晴朗' };
    if (c <= 2) return { icon: 'cloudSun', label: '多云' };
    if (c === 3) return { icon: 'cloudSun', label: '阴天' };
    if (c === 45 || c === 48) return { icon: 'cloudSun', label: '有雾' };
    if (c >= 51 && c <= 57) return { icon: 'cloudSun', label: '毛毛雨' };
    if (c >= 61 && c <= 67) return { icon: 'cloudSun', label: '雨' };
    if (c >= 71 && c <= 77) return { icon: 'cloudSun', label: '雪' };
    if (c >= 80 && c <= 82) return { icon: 'cloudSun', label: '阵雨' };
    if (c >= 85 && c <= 86) return { icon: 'cloudSun', label: '阵雪' };
    if (c >= 95 && c <= 99) return { icon: 'alert', label: '雷雨' };
    return { icon: 'cloudSun', label: '多云' };
  }

  function validateReading(tempInput, humidityInput) {
    const raw = tempInput === null || tempInput === undefined ? '' : String(tempInput).trim();
    if (raw === '') return { ok: false, error: '请输入室温。' };
    const t = Number(raw);
    if (!isFinite(t) || t < -20 || t > 50) return { ok: false, error: '请输入 -20～50°C 之间的温度。' };
    let humidity = null;
    const hraw = humidityInput === null || humidityInput === undefined ? '' : String(humidityInput).trim();
    if (hraw !== '') {
      const h = Number(hraw);
      if (!isFinite(h) || h < 0 || h > 100) return { ok: false, error: '湿度请填 0～100 之间的数字。' };
      humidity = Math.round(h);
    }
    return { ok: true, tempC: round1(t), humidity: humidity };
  }

  // 阈值参考家兔适宜环境：15–22°C 舒适；28°C 起有热应激风险，30°C 起属于紧急情况。
  function analyzeTemperature(tempC, humidity) {
    if (!finite(tempC) || !isFinite(Number(tempC))) {
      return { level: 'unknown', tone: 'neutral', label: '未记录', icon: 'thermometer', title: '今天几度？', tip: '记录室温，获取今天的照护建议。', humidityNote: '' };
    }
    const t = Number(tempC);
    let out;
    if (t >= 30) out = { level: 'danger', tone: 'danger', label: '高温危险', icon: 'alert', title: '太热了，立即降温', tip: '马上移到阴凉通风处并联系异宠医生；不要用冰水浸泡。' };
    else if (t >= 28) out = { level: 'hot', tone: 'warn', label: '注意防暑', icon: 'alert', title: '需要降温了', tip: '通风或开空调降温（风扇别直吹），给足凉水；喘气、瘫软立即就医。' };
    else if (t >= 23) out = { level: 'warm', tone: 'watch', label: '偏暖', icon: 'sun', title: '稍微有点热', tip: '移到阴凉处，给足凉水。' };
    else if (t >= COMFORT.min) out = { level: 'comfortable', tone: 'good', label: '舒适', icon: 'sun', title: '温度刚刚好', tip: '保持通风，草和水照常。' };
    else if (t >= 10) out = { level: 'cool', tone: 'watch', label: '偏凉', icon: 'thermometer', title: '稍微有点凉', tip: '加个草垫或躲藏屋，避开风口。' };
    else out = { level: 'cold', tone: 'warn', label: '注意保暖', icon: 'thermometer', title: '太冷了', tip: '移到温暖室内，铺干草，给躲藏处。' };

    let humidityNote = '';
    if (finite(humidity)) {
      const h = Number(humidity);
      if (h >= 80 && t >= 20) humidityNote = '湿度偏高，注意通风除湿。';
      else if (h <= 25 && t >= 24) humidityNote = '空气偏干，保证充足饮水。';
    }
    return Object.assign(out, { humidityNote: humidityNote });
  }

  function normalizeLog(raw) {
    if (!raw || typeof raw !== 'object' || !L.isValidISO(raw.date) || !finite(raw.tempC)) return null;
    const t = Number(raw.tempC);
    if (t < -20 || t > 50) return null;
    let humidity = null;
    if (finite(raw.humidity)) {
      const h = Number(raw.humidity);
      if (h >= 0 && h <= 100) humidity = Math.round(h);
    }
    const optNum = function (v) { if (!finite(v)) return null; const n = Number(v); return n >= -40 && n <= 60 ? round1(n) : null; };
    return {
      date: raw.date,
      tempC: round1(t),
      humidity: humidity,
      source: raw.source === 'weather' ? 'weather' : 'manual',
      place: typeof raw.place === 'string' ? raw.place.trim().slice(0, 40) : '',
      tMin: optNum(raw.tMin),
      tMax: optNum(raw.tMax),
      apparentC: optNum(raw.apparentC),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : ''
    };
  }

  function upsertLog(logs, entry) {
    const arr = Array.isArray(logs) ? logs.filter(x => x && typeof x === 'object' && L.isValidISO(x.date)) : [];
    const clean = normalizeLog(entry);
    if (!clean) return arr.slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
    const out = arr.filter(x => x.date !== clean.date);
    out.push(clean);
    return out.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  }

  function logForDate(logs, iso) {
    if (!Array.isArray(logs)) return null;
    const rec = logs.find(x => x && x.date === iso);
    return rec ? normalizeLog(rec) : null;
  }

  function recentLogs(logs, todayISO, days) {
    const span = Math.max(1, Math.min(30, Number(days) || 7));
    if (!Array.isArray(logs) || !L.isValidISO(todayISO)) return [];
    const from = L.addDaysISO(todayISO, -(span - 1));
    return logs.map(normalizeLog).filter(x => x && x.date >= from && x.date <= todayISO).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  }

  function buildWeatherURL(lat, lon) {
    const la = Number(lat), lo = Number(lon);
    if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) throw new Error('位置坐标无效。');
    const params = [
      'latitude=' + encodeURIComponent(round4(la)),
      'longitude=' + encodeURIComponent(round4(lo)),
      'current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code',
      'daily=temperature_2m_max,temperature_2m_min',
      'timezone=auto',
      'forecast_days=1',
      'temperature_unit=celsius'
    ];
    return 'https://api.open-meteo.com/v1/forecast?' + params.join('&');
  }
  function round4(n) { return Math.round(n * 10000) / 10000; }

  function parseWeather(data) {
    const cur = data && data.current;
    if (!cur || typeof cur !== 'object' || !finite(cur.temperature_2m)) throw new Error('天气数据格式不正确。');
    const t = Number(cur.temperature_2m);
    if (t < -60 || t > 60) throw new Error('天气数据超出合理范围。');
    const daily = data.daily || {};
    const pick = function (arr) { return Array.isArray(arr) && finite(arr[0]) ? round1(arr[0]) : null; };
    const code = finite(cur.weather_code) ? Number(cur.weather_code) : null;
    const info = weatherInfo(code);
    return {
      tempC: round1(t),
      humidity: finite(cur.relative_humidity_2m) ? Math.max(0, Math.min(100, Math.round(Number(cur.relative_humidity_2m)))) : null,
      apparentC: finite(cur.apparent_temperature) ? round1(Number(cur.apparent_temperature)) : null,
      code: code,
      weatherIcon: info.icon,
      weatherLabel: info.label,
      tMax: pick(daily.temperature_2m_max),
      tMin: pick(daily.temperature_2m_min)
    };
  }

  async function fetchWeather(lat, lon, fetchImpl) {
    const f = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!f) throw new Error('当前环境无法联网获取天气。');
    const res = await f(buildWeatherURL(lat, lon), { headers: { Accept: 'application/json' } });
    if (!res || !res.ok) throw new Error('天气服务暂时不可用。');
    return parseWeather(await res.json());
  }

  return {
    COMFORT, weatherInfo, validateReading, analyzeTemperature,
    normalizeLog, upsertLog, logForDate, recentLogs,
    buildWeatherURL, parseWeather, fetchWeather
  };
});
