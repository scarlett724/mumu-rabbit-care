/* 苜苜 · 科学养兔手账 —— 纯逻辑层（不依赖 DOM，可在 Node 中测试） */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.BunnyLogic = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // 3：新增每日温度记录（仍向后兼容 v1/v2 备份导入）。
  const APP_VERSION = 3;
  const DAY_MS = 86400000;

  /* ---------- 日期工具（全部基于本地日历日，避免时区偏移） ---------- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fromISO(iso) {
    const p = String(iso || '').split('-').map(Number);
    if (p.length !== 3 || p.some(isNaN)) return new Date(NaN);
    return new Date(p[0], p[1] - 1, p[2], 12, 0, 0);
  }
  function isValidISO(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return false;
    const d = fromISO(iso);
    return !isNaN(d.getTime()) && d.getFullYear() === Number(m[1]) && d.getMonth() + 1 === Number(m[2]) && d.getDate() === Number(m[3]);
  }
  function todayISO(base) {
    const n = base ? new Date(base) : new Date();
    return n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-' + pad(n.getDate());
  }
  function addDaysISO(iso, offset) {
    const d = fromISO(iso);
    d.setDate(d.getDate() + Number(offset || 0));
    return toISO(d);
  }
  function daysBetween(a, b) { return Math.round((fromISO(b).getTime() - fromISO(a).getTime()) / DAY_MS); }
  function monthDay(iso) { const d = fromISO(iso); return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日'; }
  function weekdayShort(iso) { return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][fromISO(iso).getDay()] || ''; }
  function relativeDay(iso, today) {
    const diff = daysBetween(iso, today);
    if (diff === 0) return '今天';
    if (diff === 1) return '昨天';
    if (diff === 2) return '前天';
    if (diff === -1) return '明天';
    if (diff > 2 && diff < 7) return diff + ' 天前';
    return monthDay(iso);
  }
  function nowHHMM(base) {
    const n = base ? new Date(base) : new Date();
    return pad(n.getHours()) + ':' + pad(n.getMinutes());
  }
  function daysToBirthday(rabbit, today) {
    const b = fromISO(rabbit.birthday), t = fromISO(today);
    if (isNaN(b.getTime())) return null;
    let next = new Date(t.getFullYear(), b.getMonth(), b.getDate(), 12);
    if (next < t) next = new Date(t.getFullYear() + 1, b.getMonth(), b.getDate(), 12);
    return Math.round((next - t) / DAY_MS);
  }

  function uid(prefix) {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    let id = '';
    if (c && typeof c.randomUUID === 'function') id = c.randomUUID().slice(0, 8);
    else id = Math.random().toString(36).slice(2, 10);
    return (prefix || 'id') + '-' + id;
  }
  function round(n, digits) { const f = Math.pow(10, digits == null ? 2 : digits); return Math.round(n * f) / f; }
  function numOrNull(v) {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    return isFinite(n) ? n : null;
  }

  /* ---------- 示例数据（日期随今天动态生成，保证仪表盘永远“新鲜”） ---------- */
  function birthdayFromAge(months, today) {
    const d = fromISO(today);
    d.setDate(1);
    d.setMonth(d.getMonth() - months);
    return toISO(d);
  }

  function seedState(today) {
    today = today || todayISO();
    const nuomi = {
      id: 'nuomi', name: '糯米', breed: '荷兰垂耳兔', sex: 'female', neutered: true,
      birthday: birthdayFromAge(28, today), coat: '奶油栗色', favor: '苹果枝',
      arrivalDate: addDaysISO(today, -730),
      note: '喜欢把草叼到窝里慢慢吃，早上最爱在窗边晒太阳。', theme: 'apricot', createdAt: today
    };
    const zhima = {
      id: 'zhima', name: '芝麻', breed: '侏儒兔', sex: 'male', neutered: true,
      birthday: birthdayFromAge(14, today), coat: '浅棕色', favor: '提摩西草饼',
      arrivalDate: addDaysISO(today, -420),
      note: '好奇心旺盛的小探险家，听到零食袋的声音就会跑过来。', theme: 'sage', createdAt: today
    };
    const nums = [1.73, 1.73, 1.72, 1.72, 1.73, 1.74, 1.73, 1.72, 1.73, 1.74, 1.73, 1.73, 1.72];
    const offs = [-30, -27, -24, -21, -18, -15, -12, -9, -6, -4, -2, -1, 0];
    const weights = nums.map((w, i) => ({
      id: 'seed-w-n-' + i, rabbitId: 'nuomi', date: addDaysISO(today, offs[i]), weightKg: w,
      note: i === 4 ? '换毛期，胃口不错' : i === 10 ? '饭后两小时称的' : '', createdAt: addDaysISO(today, offs[i]) + 'T08:30:00'
    }));
    [1.39, 1.40, 1.41, 1.42].forEach((w, i) => {
      const off = [-24, -16, -7, 0][i], d = addDaysISO(today, off);
      weights.push({ id: 'seed-w-z-' + i, rabbitId: 'zhima', date: d, weightKg: w, note: i === 3 ? '最近吃草很积极' : '', createdAt: d + 'T08:40:00' });
    });

    const mkRem = (rabbitId, i, time, title, type, note) => ({ id: 'seed-r-' + rabbitId + '-' + i, rabbitId, time, title, type, repeat: 'daily', enabled: true, note: note || '' });
    const reminders = [
      mkRem('nuomi', 0, '07:30', '早晨补草', 'hay', '添满提摩西草，闻一闻有没有受潮'),
      mkRem('nuomi', 1, '08:00', '早餐兔粮', 'pellet', '按今天推荐量称取'),
      mkRem('nuomi', 2, '09:00', '清洗水碗换新水', 'water', '刷一刷碗底'),
      mkRem('nuomi', 3, '18:30', '傍晚补草', 'hay', '下班回家先给兔兔添草'),
      mkRem('nuomi', 4, '20:00', '晚餐兔粮', 'pellet', '饭后记得陪它活动一会儿'),
      mkRem('zhima', 0, '07:40', '早晨补草', 'hay', ''),
      mkRem('zhima', 1, '08:10', '早餐兔粮', 'pellet', ''),
      mkRem('zhima', 2, '09:00', '清洗水碗换新水', 'water', ''),
      mkRem('zhima', 3, '18:40', '傍晚补草', 'hay', ''),
      mkRem('zhima', 4, '20:10', '晚餐兔粮', 'pellet', '')
    ];

    const mkFood = (id, name, brand, target, ingredients, fiber, protein, fat, calcium, note, dayOff) => ({
      id, name, brand, target, ingredients, fiber, protein, fat, calcium, note, createdAt: addDaysISO(today, dayOff || 0)
    });
    const foods = [
      mkFood('seed-food-a', '草本提摩西成兔粮', '牧场手记', 'adult', '提摩西草粉、果园草、燕麦草、大豆皮、亚麻籽、维生素矿物质预混料', 24, 14, 2.5, 0.6, '小颗粒，草香明显。', -20),
      mkFood('seed-food-b', '缤纷谷物兔粮', '甜心兔', 'adult', '玉米、小麦、苜蓿草粉、燕麦、葵花籽、水果干、糖蜜', 12, 16, 5, 1.0, '五颜六色的膨化颗粒、谷物圈和果干——兔兔很爱，但成分并不合适。', -18),
      mkFood('seed-food-c', '幼兔苜蓿营养粮', '牧场手记', 'young', '苜蓿草粉、提摩西草粉、大豆皮、燕麦、维生素矿物质预混料', 18, 16, 3, 0.9, '给 6 月龄以下的幼兔，按包装建议分次喂。', -12)
    ];

    const album = [
      { id: 'seed-a-sun', rabbitId: 'nuomi', date: addDaysISO(today, -2), title: '窗边晒太阳', text: '午后阳光刚好，糯米眯着眼睛睡着了。小耳朵摊在地毯上，像一块烤得刚好的小面包。', tags: ['日常'], img: 'assets/img/album-sun.svg', createdAt: addDaysISO(today, -2) + 'T14:20:00' },
      { id: 'seed-a-apple', rabbitId: 'nuomi', date: addDaysISO(today, -9), title: '体检顺利，奖励一片苹果', text: '今天去做了年度体检，医生说牙齿和体重都保持得不错！回家的奖励是两薄片苹果，吃得可认真了。', tags: ['里程碑', '健康'], img: 'assets/img/album-apple.svg', createdAt: addDaysISO(today, -9) + 'T11:05:00' },
      { id: 'seed-a-haycake', rabbitId: 'nuomi', date: addDaysISO(today, -21), title: '干草蛋糕，大成功', text: '用提摩西草饼和一小朵蒲公英叶给它做了个“生日蛋糕”。它先绕着转了三圈，然后很给面子地啃了一口。', tags: ['第一次', '日常'], img: 'assets/img/album-haycake.svg', createdAt: addDaysISO(today, -21) + 'T19:30:00' },
      { id: 'seed-a-rain', rabbitId: 'nuomi', date: addDaysISO(today, -38), title: '雨天的窗台小憩', text: '下雨不能出门，就趴在窗台听雨。玻璃上的水珠一滴一滴滑下去，它的小鼻子也跟着动了动。', tags: ['日常'], img: 'assets/img/album-rain.svg', createdAt: addDaysISO(today, -38) + 'T16:10:00' },
      { id: 'seed-a-dandelion', rabbitId: 'zhima', date: addDaysISO(today, -5), title: '第一次去草地野餐', text: '芝麻第一次踩到软软的草地，小心地闻了蒲公英，然后开心地跳了个小兔子舞。全程牵好安全绳、没有乱吃路边的草。', tags: ['第一次', '里程碑'], img: 'assets/img/album-dandelion.svg', createdAt: addDaysISO(today, -5) + 'T15:40:00' },
      { id: 'seed-a-bowl', rabbitId: 'zhima', date: addDaysISO(today, -14), title: '新草到货，先闻一闻', text: '新到的提摩西草一打开就有一股清香。芝麻把整个脑袋都快埋进草堆里了，挑了半天才心满意足地叼出一根。', tags: ['日常'], img: 'assets/img/album-bowl.svg', createdAt: addDaysISO(today, -14) + 'T10:25:00' }
    ];

    return {
      version: APP_VERSION,
      activeRabbitId: 'nuomi',
      rabbits: [nuomi, zhima],
      weights, reminders, reminderLogs: {}, checkins: {},
      foods, album, foodSwitches: [], dailyChecks: [], climateLogs: [], settings: { notifications: true }
    };
  }

  /* ---------- 兔兔阶段 ---------- */
  function ageMonths(birthday, today) {
    const b = fromISO(birthday), t = fromISO(today);
    if (isNaN(b.getTime()) || isNaN(t.getTime())) return 0;
    let m = (t.getFullYear() - b.getFullYear()) * 12 + (t.getMonth() - b.getMonth());
    if (t.getDate() < b.getDate()) m--;
    return Math.max(0, m);
  }
  function ageText(months) {
    if (months < 1) return '未满月';
    if (months < 12) return months + ' 个月';
    const y = Math.floor(months / 12), r = months % 12;
    return y + ' 岁' + (r ? ' ' + r + ' 个月' : '');
  }
  function rabbitStage(rabbit, today) {
    today = today || todayISO();
    // 生日缺失或无效时不能把兔兔当成幼兔来配餐，保守地按成兔原则展示。
    if (!rabbit || !isValidISO(rabbit.birthday)) {
      return { id: 'adult', label: '成年期', range: '1–5 岁', emoji: '🌼', summary: '牧草 80% + 蔬菜约 15% + 兔粮不超过 5%。', months: null };
    }
    const m = ageMonths(rabbit.birthday, today);
    if (m < 6) return { id: 'young', label: '幼兔期', range: '0–6 月龄', emoji: '🌱', summary: '长身体的关键期，吃得对、长得稳最重要。', months: m };
    if (m < 12) return { id: 'junior', label: '青年期', range: '6–12 月龄', emoji: '🌿', summary: '逐步换成成兔食谱，关注绝育与体重稳定。', months: m };
    if (m < 60) return { id: 'adult', label: '成年期', range: '1–5 岁', emoji: '🌼', summary: '牧草 80% + 蔬菜约 15% + 兔粮不超过 5%。', months: m };
    return { id: 'senior', label: '老年期', range: '5 岁以上', emoji: '🍂', summary: '更频繁地称重和体检，留意牙齿、关节与眼睛。', months: m };
  }

  /* ---------- 体重分析 ---------- */
  function sortedWeights(records, rabbitId) {
    return (records || []).filter(r => !rabbitId || r.rabbitId === rabbitId)
      .filter(r => isValidISO(r.date) && isFinite(Number(r.weightKg)) && Number(r.weightKg) > 0)
      .slice().sort((a, b) => a.date === b.date ? String(a.createdAt || '').localeCompare(String(b.createdAt || '')) : a.date.localeCompare(b.date));
  }
  function latestWeight(records, rabbitId) {
    const list = sortedWeights(records, rabbitId);
    return list.length ? list[list.length - 1] : null;
  }

  function weightAnalysis(records, rabbit, today) {
    today = today || todayISO();
    const all = sortedWeights(records, rabbit.id);
    const latest = all[all.length - 1] || null;
    const stage = rabbitStage(rabbit, today);
    if (!latest) {
      return { hasData: false, latest: null, prev: null, changeKg: null, changePct: null, spanDays: null, records: [], stage,
        insight: { tone: 'neutral', title: '还没有体重记录', text: '先称一次体重，建立属于「' + rabbit.name + '」的健康基线吧。建议固定在每周同一天、同一时间称重。' } };
    }
    if (all.length === 1) {
      return { hasData: true, latest, prev: null, changeKg: null, changePct: null, spanDays: null, records: all, stage,
        insight: { tone: 'neutral', title: '第一条记录已保存', text: '已经为「' + rabbit.name + '」建立了基线。建议每周固定一天称重，坚持 2–3 周再看趋势；单次数字不用过度紧张。' } };
    }
    const prevPool = all.slice(0, -1);
    const targetDate = addDaysISO(latest.date, -14);
    let prev = null;
    for (let i = prevPool.length - 1; i >= 0; i--) {
      if (prevPool[i].date <= targetDate) { prev = prevPool[i]; break; }
    }
    if (!prev) prev = prevPool[0];
    const changeKg = round(latest.weightKg - prev.weightKg, 3);
    const changePct = round((changeKg / prev.weightKg) * 100, 1);
    const spanDays = daysBetween(prev.date, latest.date);
    const spanTxt = spanDays + ' 天';
    const changeTxt = (changeKg >= 0 ? '+' : '') + Math.round(changeKg * 1000) + ' g（' + (changePct >= 0 ? '+' : '') + changePct.toFixed(1) + '%）';
    let insight, status;

    if (stage.id === 'young') {
      if (changePct <= -2) {
        status = 'loss';
        insight = { tone: 'warn', title: '幼兔体重下降，建议尽快排查', text: '和 ' + spanTxt + '前相比，' + rabbit.name + ' 的体重变化了 ' + changeTxt + '。幼兔处在长身体阶段，正常应当稳步增长或持平；持续下降可能与进食不足、牙齿或消化问题有关，建议今天内联系异宠医生。' };
      } else if (changeKg > 0) {
        status = 'growing';
        insight = { tone: 'good', title: '正在认真长身体', text: '和 ' + spanTxt + '前相比增加了 ' + changeTxt + '。幼兔体重稳步上升是好事，继续以牧草为主、按年龄喂食，并定期记录曲线。' };
      } else {
        status = 'steady';
        insight = { tone: 'neutral', title: '体重暂时持平，继续观察', text: '和 ' + spanTxt + '前相比变化了 ' + changeTxt + '。单次持平不必紧张，先确认采食、便便和精神正常；如果连续 2–3 周不增长，建议咨询医生。' };
      }
    } else if (changePct <= -2) {
      status = 'loss';
      insight = { tone: 'warn', title: '体重有明显下降，建议留意', text: '和 ' + spanTxt + '前相比，' + rabbit.name + ' ' + (stage.id === 'senior' ? '（已进入老年期）' : '') + ' 的体重变化了 ' + changeTxt + '，已经超过 2% 的关注线。持续或突然下降可能与牙齿、胃肠、疼痛或进食减少有关，建议今天内联系异宠医生，并带上这段体重曲线。' };
    } else if (changePct >= 3) {
      status = 'gain';
      insight = { tone: 'warn', title: '体重增长较快，建议复盘喂养', text: '和 ' + spanTxt + '前相比增加了 ' + changeTxt + '，达到了 3% 的关注线。先检查兔粮、零食是否称量准确，以及是否有更多高糖食物；若饮食没变、或腹部胀大，建议咨询异宠医生。' };
    } else {
      status = 'steady';
      insight = { tone: 'good', title: '体重趋势平稳', text: '和 ' + spanTxt + '前相比变化了 ' + changeTxt + '，在正常波动范围内。成兔的体重通常应保持稳定；继续同一时间称重，关注长期曲线就好。' };
    }
    if (spanDays < 7) insight.text += '（两次记录间隔较短，结果仅供短期参考。）';
    return { hasData: true, latest, prev, changeKg, changePct, spanDays, status, records: all, stage, insight };
  }

  /* ---------- 每日喂养方案 ---------- */
  const PELLET_TABLE = [
    { maxKg: 1, cups: '1/8', grams: 15 },
    { maxKg: 2, cups: '1/8', grams: 15 },
    { maxKg: 3, cups: '1/4', grams: 30 },
    { maxKg: 4, cups: '1/2', grams: 60 },
    { maxKg: 5, cups: '1/2', grams: 60 },
    { maxKg: 6, cups: '3/4', grams: 90 },
    { maxKg: 7, cups: '3/4', grams: 90 }
  ];
  function pelletReference(weightKg) {
    const kg = Number(weightKg);
    if (!isFinite(kg) || kg <= 0) return null;
    const row = PELLET_TABLE.find(r => kg <= r.maxKg);
    if (!row) return { cups: null, grams: null, label: '请咨询异宠医生', rowKg: null };
    const rowKg = PELLET_TABLE.find(r => r.maxKg === row.maxKg).maxKg;
    return { cups: row.cups, grams: row.grams, label: row.cups + ' 杯（约 ' + row.grams + ' g）', rowKg };
  }

  function feedingGuide(rabbit, weightKg, today) {
    today = today || todayISO();
    const stage = rabbitStage(rabbit, today);
    const kg = Number(weightKg);
    const hasWeight = isFinite(kg) && kg > 0;
    const young = stage.id === 'young';
    let pellets, pelletCups = null, grams = null, pelletNote;
    if (young) {
      pelletCups = null; grams = null;
      pellets = '按包装建议，分 3–4 次 / 天';
      pelletNote = '幼兔需要更多营养，请用幼兔配方并遵医嘱。';
    } else if (!hasWeight) {
      pellets = '先称一次体重，再计算参考量'; pelletNote = '兔粮量需结合体重估算。';
    } else {
      const ref = pelletReference(kg);
      pelletCups = ref.cups; grams = ref.grams;
      pellets = ref.cups ? '每天约 ' + ref.cups + ' 杯（约 ' + ref.grams + ' g），分早晚两次' : '超过参考表范围，请咨询异宠医生';
      pelletNote = '参考 RSPCA 喂量表，1 杯 ≈ 120 g，可按体况微调。';
    }
    let greens, greensNote;
    if (young) {
      greens = '满 12 周后可试极少量绿叶菜，一次一种';
      greensNote = '3 月龄以下不建议喂鲜菜，引入后观察便便。';
    } else if (!hasWeight) {
      greens = '先记录体重，再估算份量'; greensNote = '成兔约 1 杯叶菜 / kg / 天。';
    } else {
      const n = Math.max(1, Math.round(kg));
      greens = '每天约 ' + n + ' 杯洗净沥干的绿叶菜 + ' + n + ' 汤匙其他蔬菜';
      greensNote = '按 RSPCA 参考量估算，新蔬菜慢慢引入。';
    }
    const guide = {
      stage, hasWeight, weightKg: hasWeight ? kg : null, young,
      hay: young ? '无限量 · 苜蓿草 + 提摩西草' : '无限量 · 提摩西、果园草或燕麦草',
      greens, pellets, water: '全天不限量 · 每天换水、刷碗',
      snacks: young ? '不建议给零食，尤其含糖或谷物的' : '极少量奖励，每周最多 2–3 次',
      hayNote: young ? '苜蓿适合幼兔、孕兔和哺乳兔；成兔只宜少量。' : '草架常备，挑掉受潮发霉的草；吃草或便便减少要检查。',
      greensNote, pelletNote, pelletCups, grams,
      waterNote: '优先用宽口浅碗；饮水量突然明显变化要多留意。',
      ratio: young ? null : [
        { name: '牧草', pct: 80, color: '#D9859E' },
        { name: '蔬菜', pct: 15, color: '#E8BC68' },
        { name: '兔粮', pct: 5, color: '#E5A184' }
      ],
      snackRatio: young ? null : '零食不计入 5% 兔粮配额。',
      source: '参考 RSPCA 与 HRS 饮食资料，仅作科普。'
    };
    return guide;
  }

  /* ---------- 兔粮成分评分（规则透明，仅供选购参考，不是实验室检测） ---------- */
  const FOOD_GRADES = {
    A: { label: '推荐 · 草基高纤', tone: 'good' },
    B: { label: '较合适 · 留意细节', tone: 'good' },
    C: { label: '需谨慎 · 建议调整', tone: 'warn' },
    D: { label: '不建议 · 建议换粮', tone: 'bad' }
  };

  function splitIngredients(text) {
    return String(text || '').split(/[、,，;；\n\r]+/).map(s => s.trim()).filter(Boolean);
  }
  const HAY_RE = /(提摩西|梯牧草|timothy|苜蓿|牧草|干草|草粉|燕麦草|果园草|果树草|黑麦草|hay|grass)/i;
  const GRAIN_RE = /(玉米|小麦(?!草)|大米|糙米|小米|燕麦(?!草)|大麦(?!草)|高粱|面粉|碎米|谷物)/;
  const SUGAR_RE = /(糖蜜|蔗糖|白砂糖|砂糖|糖浆|蜂蜜|蜂蜜粉|果干|葡萄干|蔓越莓干|苹果干|香蕉干|芒果干|菠萝干|水果干|果脯|葡萄糖|麦芽糊精)/;
  const NUT_RE = /(坚果|花生|核桃|杏仁|腰果|葵花籽|瓜子|亚麻籽|芝麻|奇亚籽)/;
  const ANIMAL_RE = /(鸡肉|猪肉|牛肉|鸭肉|羊肉|鱼肉|鱼粉|肉粉|动物蛋白|乳清粉|奶粉|全脂奶粉|猪油|牛油|蛋粉)/;
  const PROBIOTIC_RE = /(益生菌|枯草芽孢杆菌|乳酸菌|酵母菌|益生元|低聚果糖)/;

  function analyzeFood(food) {
    food = food || {};
    const isYoung = food.target === 'young';
    let score = 60, pros = [], warns = [], suggestions = [], metrics = [];
    const fiber = numOrNull(food.fiber), protein = numOrNull(food.protein), fat = numOrNull(food.fat), calcium = numOrNull(food.calcium);

    // 粗纤维（最重要）
    if (fiber === null) { warns.push('没有填写粗纤维。它是判断兔粮好坏最关键的一项，建议补充后再分析。'); metrics.push({ key: 'fiber', label: '粗纤维', value: null, status: 'unknown' }); }
    else if (fiber >= 22) { score += 18; pros.push('粗纤维 ' + fiber + '%，达到 22% 以上，有助于肠道蠕动和磨牙。'); metrics.push({ key: 'fiber', label: '粗纤维', value: fiber, status: 'good' }); }
    else if (fiber >= 18) { score += 12; pros.push('粗纤维 ' + fiber + '%，含量不错，属于草基兔粮的合理范围。'); metrics.push({ key: 'fiber', label: '粗纤维', value: fiber, status: 'good' }); }
    else if (fiber >= 15) { score += 4; warns.push('粗纤维 ' + fiber + '% 偏中等，建议优先选择 18% 以上、草粉排第一位的兔粮。'); metrics.push({ key: 'fiber', label: '粗纤维', value: fiber, status: 'ok' }); }
    else if (fiber >= 12) { score -= 8; warns.push('粗纤维只有 ' + fiber + '%，低于 15%，长期不利肠道蠕动和磨牙。'); metrics.push({ key: 'fiber', label: '粗纤维', value: fiber, status: 'warn' }); }
    else { score -= 16; warns.push('粗纤维仅 ' + fiber + '%，明显偏低，不适合作为兔子日常主食。'); metrics.push({ key: 'fiber', label: '粗纤维', value: fiber, status: 'warn' }); }

    // 粗蛋白
    if (protein === null) { metrics.push({ key: 'protein', label: '粗蛋白', value: null, status: 'unknown' }); }
    else if (isYoung) {
      if (protein >= 15 && protein <= 18) { score += 7; pros.push('粗蛋白 ' + protein + '%，处于幼兔配方的常见范围。'); metrics.push({ key: 'protein', label: '粗蛋白', value: protein, status: 'good' }); }
      else if (protein >= 12 && protein < 15) { score += 2; metrics.push({ key: 'protein', label: '粗蛋白', value: protein, status: 'ok' }); }
      else if (protein > 19) { score -= 4; warns.push('粗蛋白 ' + protein + '%，对幼兔偏高，可能增加肾脏负担。'); metrics.push({ key: 'protein', label: '粗蛋白', value: protein, status: 'warn' }); }
      else if (protein < 12) { score -= 6; warns.push('粗蛋白 ' + protein + '%，低于幼兔常见需要，可能影响成长。'); metrics.push({ key: 'protein', label: '粗蛋白', value: protein, status: 'warn' }); }
      else { metrics.push({ key: 'protein', label: '粗蛋白', value: protein, status: 'ok' }); }
    } else {
      if (protein >= 12 && protein <= 16) { score += 6; pros.push('粗蛋白 ' + protein + '%，符合成兔常见范围（12–16%）。'); metrics.push({ key: 'protein', label: '粗蛋白', value: protein, status: 'good' }); }
      else if (protein > 18) { score -= 6; warns.push('粗蛋白 ' + protein + '%，对健康成兔偏高，可能增加肾脏负担。'); metrics.push({ key: 'protein', label: '粗蛋白', value: protein, status: 'warn' }); }
      else if (protein < 10) { score -= 4; warns.push('粗蛋白 ' + protein + '%，偏低，可能不足以保证日常营养。'); metrics.push({ key: 'protein', label: '粗蛋白', value: protein, status: 'warn' }); }
      else { metrics.push({ key: 'protein', label: '粗蛋白', value: protein, status: 'ok' }); if (protein > 16) warns.push('粗蛋白 ' + protein + '%，略高于成兔常见范围 12–16%，建议留意喂量。'); }
    }

    // 粗脂肪
    if (fat === null) { metrics.push({ key: 'fat', label: '粗脂肪', value: null, status: 'unknown' }); }
    else if (fat <= 3.5) { score += 6; pros.push('粗脂肪 ' + fat + '%，较低，配方清爽。'); metrics.push({ key: 'fat', label: '粗脂肪', value: fat, status: 'good' }); }
    else if (fat > 8) { score -= 12; warns.push('粗脂肪 ' + fat + '%，明显偏高，容易引起肥胖和消化问题。'); metrics.push({ key: 'fat', label: '粗脂肪', value: fat, status: 'warn' }); }
    else if (fat > 5) { score -= 6; warns.push('粗脂肪 ' + fat + '%，偏高，建议选择 3% 左右的配方。'); metrics.push({ key: 'fat', label: '粗脂肪', value: fat, status: 'warn' }); }
    else { metrics.push({ key: 'fat', label: '粗脂肪', value: fat, status: 'ok' }); }

    // 钙
    if (calcium === null) { metrics.push({ key: 'calcium', label: '钙', value: null, status: 'unknown' }); }
    else if (isYoung) {
      if (calcium >= 0.6 && calcium <= 1.0) { score += 4; pros.push('钙 ' + calcium + '%，在幼兔配方的常见范围内。'); metrics.push({ key: 'calcium', label: '钙', value: calcium, status: 'good' }); }
      else if (calcium > 1.2) { score -= 4; warns.push('钙 ' + calcium + '%，对幼兔也偏高。'); metrics.push({ key: 'calcium', label: '钙', value: calcium, status: 'warn' }); }
      else if (calcium < 0.6) { score -= 3; warns.push('钙 ' + calcium + '%，低于幼兔配方的常见范围。'); metrics.push({ key: 'calcium', label: '钙', value: calcium, status: 'warn' }); }
      else { metrics.push({ key: 'calcium', label: '钙', value: calcium, status: 'ok' }); }
    } else {
      if (calcium >= 0.4 && calcium <= 0.8) { score += 4; pros.push('钙 ' + calcium + '%，在健康成兔的参考范围内。'); metrics.push({ key: 'calcium', label: '钙', value: calcium, status: 'good' }); }
      else if (calcium > 1.1) { score -= 8; warns.push('钙 ' + calcium + '%，明显偏高；健康成兔长期高钙饮食可能增加尿路问题风险。'); metrics.push({ key: 'calcium', label: '钙', value: calcium, status: 'warn' }); }
      else if (calcium > 0.8) { score -= 2; warns.push('钙 ' + calcium + '%，略高于健康成兔参考范围 0.4–0.8%。'); metrics.push({ key: 'calcium', label: '钙', value: calcium, status: 'warn' }); }
      else if (calcium < 0.4) { score -= 3; warns.push('钙 ' + calcium + '%，低于常见范围，请核对标签。'); metrics.push({ key: 'calcium', label: '钙', value: calcium, status: 'warn' }); }
      else { metrics.push({ key: 'calcium', label: '钙', value: calcium, status: 'ok' }); }
    }

    // 缺失的指标不扣分，但必须让主人知道这次判断少了哪些信息。
    const missingLabels = [];
    if (fiber === null) missingLabels.push('粗纤维');
    if (protein === null) missingLabels.push('粗蛋白');
    if (fat === null) missingLabels.push('粗脂肪');
    if (calcium === null) missingLabels.push('钙');
    if (missingLabels.length) {
      warns.push('标签还有未填写的指标：' + missingLabels.join('、') + '。未填项不计分，结果可能不够全面，建议核对包装后补充。');
      suggestions.push('补充' + missingLabels.join('、') + '后再分析一次，结果会更贴近这款兔粮的实际情况。');
    }

    // 配料表
    const list = splitIngredients(food.ingredients);
    const first = list[0] || '';
    let firstKind = list.length ? 'other' : 'none';
    if (!list.length) {
      warns.push('没有填写配料表，无法判断是否以牧草为基础。'); suggestions.push('把包装上的配料表按顺序抄进来，第一位配料尤其重要。');
    } else if (HAY_RE.test(first)) {
      firstKind = 'hay';
      score += 10; pros.push('配料表第一位是「' + first + '」，属于草基配方，更贴近兔子的天然饮食。');
    } else if (GRAIN_RE.test(first)) {
      firstKind = 'grain';
      score -= 12; warns.push('第一位配料是「' + first + '」——谷物，而不是牧草。这样的兔粮不建议作为日常主食。');
      suggestions.push('换一款第一位是提摩西草粉或苜蓿草粉的兔粮；换粮请用 7–14 天逐步过渡。');
    } else if (ANIMAL_RE.test(first)) {
      firstKind = 'animal';
      // 动物性成分会在下面单独重扣
    } else {
      score -= 4; warns.push('第一位配料「' + first + '」不像牧草，请核对包装；好的兔粮通常以提摩西或苜蓿草粉开头。');
    }
    const otherGrains = list.filter((x, i) => !(i === 0 && GRAIN_RE.test(first)) && GRAIN_RE.test(x));
    if (otherGrains.length && !GRAIN_RE.test(first)) {
      score -= 3; warns.push('配料中还有谷物类成分（' + otherGrains.join('、') + '），含量应尽量少。');
    }
    const sugarHit = list.filter(x => SUGAR_RE.test(x));
    if (sugarHit.length) {
      score -= 8; warns.push('含糖或果干类配料（' + sugarHit.join('、') + '），会提高适口性但增加糖分摄入，不建议日常喂。');
      suggestions.push('避开含糖蜜、水果干、谷物圈的“零食型兔粮”；苹果、胡萝卜等只做偶尔的奖励。');
    }
    const nutHit = list.filter(x => NUT_RE.test(x));
    if (nutHit.length) { score -= 4; warns.push('含籽实/坚果类配料（' + nutHit.join('、') + '），脂肪可能偏高，健康成兔只宜极少量。'); }
    if (ANIMAL_RE.test(list.join('、'))) { score -= 15; warns.push('配料中含动物性成分，兔子是草食动物，不应喂食。'); }
    if (PROBIOTIC_RE.test(list.join('、'))) { score += 2; pros.push('含益生菌或益生元类成分；活菌效果受菌株、数量和储存条件影响，不能代替牧草和医疗。'); }
    if (/苜蓿/.test(list.join('、')) && !isYoung) {
      pros.push('配方含苜蓿草粉：营养丰富，但钙和蛋白相对较高，健康成兔适合作为少量搭配而非大量主食。');
    }
    if (fiber !== null && fiber < 15) suggestions.push('粗纤维低于 15% 的兔粮不适合做日常主食，优先换成粗纤维 ≥ 18%（理想 22% 以上）的草基粮。');
    if (protein !== null && !isYoung && protein > 18) suggestions.push('成兔选粗蛋白约 12–16% 的配方，避免额外补充蛋白。');
    if (calcium !== null && !isYoung && calcium > 0.8) suggestions.push('成兔尽量选钙 0.4–0.8% 的兔粮，并以提摩西草为主食，不要额外补钙。');
    if (fat !== null && fat > 5) suggestions.push('粗脂肪高于 5% 的配方容易让兔兔摄入过多热量，优先换成脂肪约 2–3% 的兔粮。');

    score = Math.max(20, Math.min(98, Math.round(score)));
    let grade = 'D';
    if (score >= 85) grade = 'A'; else if (score >= 70) grade = 'B'; else if (score >= 55) grade = 'C';
    if (!suggestions.length) {
      if (warns.length) suggestions.push('总体仍需留意以上提醒；喂食时按体重控制兔粮份量，并观察便便与体重变化。');
      else suggestions.push('从标签数据看，这款配方比较均衡。仍然要按体重控制份量：成兔兔粮不超过日粮约 5%，牧草充足才是关键。');
    }
    suggestions = suggestions.slice(0, 3);
    return {
      score, grade, gradeLabel: FOOD_GRADES[grade].label, tone: FOOD_GRADES[grade].tone,
      pros, warns, suggestions, metrics,
      ingredients: list, firstIngredient: first, firstKind,
      missing: [fiber === null ? '粗纤维' : null, protein === null ? '粗蛋白' : null, fat === null ? '粗脂肪' : null, calcium === null ? '钙' : null].filter(Boolean),
      disclaimer: '评分依据你填写的标签数值与配料顺序，按公开科普原则估算，不是实验室检测或医疗建议。'
    };
  }

  /* ---------- 症状自查 ---------- */
  const SEVERITY_ORDER = { watch: 1, sameDay: 2, emergency: 3 };
  function triage(selectedIds, symptoms, diseases, urgencyMeta) {
    const picked = (symptoms || []).filter(s => (selectedIds || []).includes(s.id));
    if (!picked.length) return { level: null, meta: null, matches: [], picked: [] };
    let level = 'watch';
    picked.forEach(s => { if (SEVERITY_ORDER[s.severity] > SEVERITY_ORDER[level]) level = s.severity; });
    const counts = {};
    picked.forEach(s => (s.diseases || []).forEach(id => {
      if (!counts[id]) counts[id] = { count: 0, labels: [] };
      counts[id].count++;
      counts[id].labels.push(s.label);
    }));
    const byId = {}; (diseases || []).forEach(d => { byId[d.id] = d; });
    const matches = Object.keys(counts).filter(id => byId[id]).map(id => ({ disease: byId[id], count: counts[id].count, labels: counts[id].labels }))
      .sort((a, b) => b.count - a.count || (diseases.indexOf(a.disease) - diseases.indexOf(b.disease)))
      .slice(0, 4);
    return { level, meta: urgencyMeta ? urgencyMeta[level] : null, matches, picked };
  }

  /* ---------- 提醒 ---------- */
  const REPEAT_DAYS = { daily: [0, 1, 2, 3, 4, 5, 6], weekdays: [1, 2, 3, 4, 5], weekend: [0, 6] };
  const REPEAT_LABELS = { daily: '每天', weekdays: '工作日（周一至周五）', weekend: '周末（周六、周日）' };
  function isReminderOnDay(rem, iso) {
    if (!rem || !rem.enabled) return false;
    const days = REPEAT_DAYS[rem.repeat] || REPEAT_DAYS.daily;
    return days.includes(fromISO(iso).getDay());
  }
  function sortReminders(list) { return (list || []).slice().sort((a, b) => String(a.time).localeCompare(String(b.time))); }
  function reminderDue(rem, now) { const n = now ? new Date(now) : new Date(); return isReminderOnDay(rem, todayISO(n)) && rem.time === nowHHMM(n); }
  function isReminderDone(state, reminderId, iso) { return !!(state.reminderLogs && state.reminderLogs[iso] && state.reminderLogs[iso][reminderId]); }
  function minutesOf(time) { const p = String(time || '00:00').split(':').map(Number); return p[0] * 60 + p[1]; }
  function nextReminder(reminders, now, rabbitId) {
    const n = now ? new Date(now) : new Date();
    const nowMin = n.getHours() * 60 + n.getMinutes();
    let best = null;
    for (let d = 0; d < 8; d++) {
      const iso = addDaysISO(todayISO(n), d);
      sortReminders((reminders || []).filter(r => r.enabled && (!rabbitId || r.rabbitId === rabbitId))).forEach(r => {
        if (!isReminderOnDay(r, iso)) return;
        const m = minutesOf(r.time) + d * 1440;
        if (m <= nowMin) return; // 已经过去的今天不再提示
        if (!best || m < best.minutes) best = { reminder: r, iso, minutes: m, inMinutes: m - nowMin, isTomorrow: d > 0 };
      });
      if (best) break; // 找到最近一天即可
    }
    return best;
  }
  function remindersToday(state, rabbitId, iso) {
    return sortReminders((state.reminders || []).filter(r => r.rabbitId === rabbitId && isReminderOnDay(r, iso)));
  }

  /* ---------- 每日打卡 ---------- */
  function checkinKey(rabbitId, iso) { return rabbitId + '|' + iso; }
  function isChecked(state, rabbitId, iso, itemId) {
    const k = checkinKey(rabbitId, iso);
    return !!(state.checkins && state.checkins[k] && state.checkins[k][itemId]);
  }
  function checkinProgress(state, rabbitId, iso, total) {
    const k = checkinKey(rabbitId, iso), obj = (state.checkins && state.checkins[k]) || {};
    const n = Object.keys(obj).filter(x => obj[x]).length;
    return { done: Math.min(n, total), total, pct: total ? Math.round(Math.min(n, total) / total * 100) : 0 };
  }

  function dailyTip(tips, iso) {
    if (!tips || !tips.length) return null;
    const d = fromISO(iso || todayISO());
    const idx = Math.abs(Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS)) % tips.length;
    return tips[idx];
  }

  /* ---------- 导入备份校验 ---------- */
  function validateBackup(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: '这不是有效的备份文件（需要 JSON 对象）。' };
    if (!Array.isArray(data.rabbits) || !data.rabbits.length) return { ok: false, error: '备份里没有兔子档案，无法导入。' };
    if (!data.rabbits.every(r => r && typeof r.id === 'string' && r.id && typeof r.name === 'string' && r.name.trim())) return { ok: false, error: '兔子档案缺少必要的 id 或名字。' };
    if (data.version && Number(data.version) > APP_VERSION) return { ok: false, error: '这份备份来自更新版本的应用，当前版本无法导入。' };
    const arr = k => Array.isArray(data[k]) ? data[k] : [];
    const today = todayISO();
    const rabbitIds = {};
    data.rabbits.forEach(r => { rabbitIds[r.id] = true; });
    const hasRabbit = id => rabbitIds[id] === true;
    const text = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
    const state = {
      version: APP_VERSION,
      activeRabbitId: data.rabbits.some(r => r.id === data.activeRabbitId) ? data.activeRabbitId : data.rabbits[0].id,
      rabbits: data.rabbits.map(r => Object.assign({}, r, {
        theme: r.theme || 'apricot',
        arrivalDate: isValidISO(r.arrivalDate) && r.arrivalDate <= today ? r.arrivalDate : ''
      })),
      weights: arr('weights').filter(w => w && typeof w.rabbitId === 'string' && isValidISO(w.date) && isFinite(Number(w.weightKg)) && Number(w.weightKg) > 0),
      reminders: arr('reminders').filter(r => r && typeof r.id === 'string' && /^\d{2}:\d{2}$/.test(String(r.time))).map(r => Object.assign({ enabled: true, repeat: 'daily', title: '喂养提醒', type: 'hay' }, r)),
      reminderLogs: data.reminderLogs && typeof data.reminderLogs === 'object' && !Array.isArray(data.reminderLogs) ? data.reminderLogs : {},
      checkins: data.checkins && typeof data.checkins === 'object' && !Array.isArray(data.checkins) ? data.checkins : {},
      foods: arr('foods').filter(f => f && typeof f.id === 'string'),
      album: arr('album').filter(a => a && typeof a.id === 'string' && typeof a.img === 'string').map(a => Object.assign({ tags: [], title: '', text: '' }, a)),
      foodSwitches: arr('foodSwitches').filter(s => s && typeof s.id === 'string' && hasRabbit(s.rabbitId) && isValidISO(s.startDate) && [7, 10, 14].includes(Number(s.days))).map(s => ({
        id: s.id, rabbitId: s.rabbitId,
        oldFoodId: text(s.oldFoodId, 60), newFoodId: text(s.newFoodId, 60),
        oldName: text(s.oldName, 40) || '旧兔粮', newName: text(s.newName, 40) || '新兔粮',
        startDate: s.startDate, days: Number(s.days), note: text(s.note, 120),
        createdAt: text(s.createdAt, 40), endedAt: isValidISO(s.endedAt) ? s.endedAt : ''
      })),
      dailyChecks: arr('dailyChecks').filter(c => c && typeof c.id === 'string' && hasRabbit(c.rabbitId) && isValidISO(c.date) && c.answers && typeof c.answers === 'object' && !Array.isArray(c.answers)).map(c => {
        const answers = {};
        Object.keys(c.answers).slice(0, 24).forEach(k => {
          if (/^[a-z][a-z0-9_]{0,23}$/.test(k) && typeof c.answers[k] === 'string') answers[k] = c.answers[k].slice(0, 32);
        });
        return Object.assign({}, c, { answers, note: text(c.note, 300) });
      }),
      climateLogs: (function () {
        const seen = {};
        return arr('climateLogs').map(c => {
          if (!c || typeof c !== 'object' || !isValidISO(c.date) || c.tempC === '' || c.tempC == null || !isFinite(Number(c.tempC))) return null;
          const t = Number(c.tempC);
          if (t < -20 || t > 50 || seen[c.date]) return null;
          seen[c.date] = true;
          let humidity = null;
          if (c.humidity !== null && c.humidity !== undefined && c.humidity !== '' && isFinite(Number(c.humidity))) {
            const h = Number(c.humidity);
            if (h >= 0 && h <= 100) humidity = Math.round(h);
          }
          const optNum = v => {
            if (v === null || v === undefined || v === '' || !isFinite(Number(v))) return null;
            const x = Number(v);
            return x >= -40 && x <= 60 ? Math.round(x * 10) / 10 : null;
          };
          return {
            date: c.date, tempC: Math.round(t * 10) / 10, humidity, source: c.source === 'weather' ? 'weather' : 'manual',
            place: text(c.place, 40), tMin: optNum(c.tMin), tMax: optNum(c.tMax), apparentC: optNum(c.apparentC), updatedAt: text(c.updatedAt, 40)
          };
        }).filter(Boolean).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
      })(),
      settings: Object.assign({ notifications: true }, data.settings && typeof data.settings === 'object' ? data.settings : {})
    };
    const media = {};
    if (data.media && typeof data.media === 'object' && !Array.isArray(data.media)) {
      Object.keys(data.media).forEach(k => {
        if (/^[A-Za-z0-9-]+$/.test(k) && typeof data.media[k] === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(data.media[k])) media[k] = data.media[k];
      });
    }
    return { ok: true, state, media, summary: { rabbits: state.rabbits.length, weights: state.weights.length, album: state.album.length, foods: state.foods.length, reminders: state.reminders.length, foodSwitches: state.foodSwitches.length, dailyChecks: state.dailyChecks.length, climateDays: state.climateLogs.length, photos: Object.keys(media).length } };
  }

  return {
    APP_VERSION, pad, toISO, fromISO, isValidISO, todayISO, addDaysISO, daysBetween, monthDay, weekdayShort, relativeDay, nowHHMM, daysToBirthday,
    uid, round, numOrNull, birthdayFromAge, seedState,
    ageMonths, ageText, rabbitStage,
    sortedWeights, latestWeight, weightAnalysis,
    PELLET_TABLE, pelletReference, feedingGuide,
    FOOD_GRADES, splitIngredients, analyzeFood,
    SEVERITY_ORDER, triage,
    REPEAT_DAYS, REPEAT_LABELS, isReminderOnDay, sortReminders, reminderDue, isReminderDone, minutesOf, nextReminder, remindersToday,
    checkinKey, isChecked, checkinProgress, dailyTip, validateBackup
  };
});
