'use strict';

// 纯逻辑回归测试：不需要浏览器或任何第三方依赖。
// 运行：node --test tests/logic.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');

global.window = {};
require('../assets/js/data.js');
const D = global.window.BunnyData;
const L = require('../assets/js/logic.js');

const TODAY = '2026-12-20';
const local = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min, 0);

test('日期工具：校验、加减、跨月跨年与间隔', () => {
  assert.equal(L.isValidISO('2026-12-20'), true);
  assert.equal(L.isValidISO('2024-02-29'), true);
  assert.equal(L.isValidISO('2026-02-30'), false);
  assert.equal(L.isValidISO('2026-13-01'), false);
  assert.equal(L.isValidISO('2026-1-1'), false);
  assert.equal(L.isValidISO(''), false);
  assert.equal(L.toISO(local(2026, 1, 5)), '2026-01-05');
  assert.equal(L.addDaysISO('2026-12-31', 1), '2027-01-01');
  assert.equal(L.addDaysISO('2024-03-01', -1), '2024-02-29');
  assert.equal(L.daysBetween('2026-12-05', '2026-12-20'), 15);
  assert.equal(L.daysBetween('2026-12-20', '2026-12-05'), -15);
  assert.equal(L.weekdayShort('2026-12-20'), '周日');
  assert.equal(L.relativeDay('2026-12-20', TODAY), '今天');
  assert.equal(L.relativeDay('2026-12-19', TODAY), '昨天');
  assert.equal(L.relativeDay('2026-12-18', TODAY), '前天');
  assert.equal(L.relativeDay('2026-12-21', TODAY), '明天');
  assert.equal(L.relativeDay('2026-12-16', TODAY), '4 天前');
  assert.equal(L.monthDay('2026-12-05'), '12 月 5 日');
  assert.equal(L.todayISO(local(2026, 12, 20, 0, 5)), '2026-12-20');
  assert.equal(L.nowHHMM(local(2026, 12, 20, 7, 5)), '07:05');
});

test('示例数据：结构完整，两只兔子和 17 条体重', () => {
  const s = L.seedState(TODAY);
  assert.equal(s.version, L.APP_VERSION);
  assert.equal(s.activeRabbitId, 'nuomi');
  assert.deepEqual(s.rabbits.map(r => r.name), ['糯米', '芝麻']);
  assert.equal(s.weights.length, 17);
  assert.equal(s.foods.length, 3);
  assert.equal(s.album.length, 6);
  assert.ok(s.reminders.length >= 5);
  // 每条体重都属于示例兔子，数值合理
  for (const w of s.weights) {
    assert.ok(s.rabbits.some(r => r.id === w.rabbitId));
    assert.ok(w.weightKg >= 1 && w.weightKg <= 2.1);
    assert.ok(L.isValidISO(w.date));
  }
  // 每日打卡进度从 0 开始
  assert.equal(L.checkinProgress(s, 'nuomi', TODAY, D.checklistItems.length).done, 0);
});

test('月龄与成长阶段：幼兔、成兔、老年兔边界', () => {
  const young = { birthday: '2026-08-20' };
  const adult = { birthday: '2024-08-01' };
  const senior = { birthday: '2019-01-01' };
  assert.equal(L.ageMonths(young.birthday, TODAY), 4);
  assert.equal(L.ageMonths(adult.birthday, TODAY), 28);
  assert.equal(L.rabbitStage(young, TODAY).id, 'young');
  assert.equal(L.rabbitStage(adult, TODAY).id, 'adult');
  assert.equal(L.rabbitStage(senior, TODAY).id, 'senior');
  // 年龄缺失或异常时退回保守的成兔阶段，而不是崩溃
  assert.equal(L.rabbitStage({ birthday: '' }, TODAY).id, 'adult');
  assert.equal(L.ageText(4), '4 个月');
  assert.equal(L.ageText(28), '2 岁 4 个月');
});

test('体重分析：无记录 / 单条 / 稳定 / 成兔持续下降 / 快速增长', () => {
  const rabbit = { id: 'r', birthday: '2024-01-01', name: '团子' };
  const empty = L.weightAnalysis([], rabbit, TODAY);
  assert.equal(empty.hasData, false);
  assert.equal(empty.latest, null);
  assert.equal(empty.insight.title, '还没有体重记录');

  const single = L.weightAnalysis([{ rabbitId: 'r', date: '2026-12-20', weightKg: 1.8 }], rabbit, TODAY);
  assert.equal(single.hasData, true);
  assert.equal(single.changeKg, null);
  assert.equal(single.records.length, 1);

  const rows = [
    { rabbitId: 'r', date: '2026-12-05', weightKg: 2.0 },
    { rabbitId: 'r', date: '2026-12-20', weightKg: 1.94 },
    { rabbitId: 'other', date: '2026-12-20', weightKg: 0.5 } // 别的兔子不参与分析
  ];
  const loss = L.weightAnalysis(rows, rabbit, TODAY);
  assert.equal(loss.status, 'loss');
  assert.equal(loss.latest.weightKg, 1.94);
  assert.equal(loss.prev.date, '2026-12-05');
  assert.equal(loss.changeKg, -0.06);
  assert.equal(loss.changePct, -3);
  assert.equal(loss.spanDays, 15);
  assert.equal(loss.insight.tone, 'warn');
  assert.match(loss.insight.text, /2%/);

  const steady = L.weightAnalysis([
    { rabbitId: 'r', date: '2026-12-05', weightKg: 1.74 },
    { rabbitId: 'r', date: '2026-12-20', weightKg: 1.72 }
  ], rabbit, TODAY);
  assert.equal(steady.status, 'steady');
  assert.equal(steady.changePct, -1.1);

  const gain = L.weightAnalysis([
    { rabbitId: 'r', date: '2026-12-01', weightKg: 2.0 },
    { rabbitId: 'r', date: '2026-12-20', weightKg: 2.1 }
  ], rabbit, TODAY);
  assert.equal(gain.status, 'gain');
  assert.ok(gain.changePct >= 3);
});

test('体重分析：优先对比最近 14 天之前的一条，不足时用最早一条', () => {
  const rabbit = { id: 'r', birthday: '2024-01-01', name: '团子' };
  const rows = [
    { rabbitId: 'r', date: '2026-12-01', weightKg: 1.70 },
    { rabbitId: 'r', date: '2026-12-10', weightKg: 1.72 },
    { rabbitId: 'r', date: '2026-12-18', weightKg: 1.75 },
    { rabbitId: 'r', date: '2026-12-20', weightKg: 1.73 }
  ];
  const r = L.weightAnalysis(rows, rabbit, TODAY);
  assert.equal(r.prev.date, '2026-12-01');
  assert.equal(r.spanDays, 19);

  const short = L.weightAnalysis([
    { rabbitId: 'r', date: '2026-12-18', weightKg: 1.75 },
    { rabbitId: 'r', date: '2026-12-20', weightKg: 1.73 }
  ], rabbit, TODAY);
  assert.equal(short.prev.date, '2026-12-18');
  assert.match(short.insight.text, /间隔较短/);
});

test('体重分析：幼兔增重属于生长，不必按成兔的 +3% 警戒', () => {
  const kit = { id: 'k', birthday: '2026-09-01', name: '小芽' };
  const rows = [
    { rabbitId: 'k', date: '2026-12-05', weightKg: 1.00 },
    { rabbitId: 'k', date: '2026-12-20', weightKg: 1.10 }
  ];
  const r = L.weightAnalysis(rows, kit, TODAY);
  assert.equal(r.stage.id, 'young');
  assert.equal(r.status, 'growing');
  assert.equal(r.insight.tone, 'good');

  const losing = L.weightAnalysis([
    { rabbitId: 'k', date: '2026-12-05', weightKg: 1.00 },
    { rabbitId: 'k', date: '2026-12-20', weightKg: 0.97 }
  ], kit, TODAY);
  assert.equal(losing.status, 'loss');
  assert.equal(losing.insight.tone, 'warn');
});

test('兔粮份量查表与边界', () => {
  assert.equal(L.pelletReference(0.5).grams, 15);
  assert.equal(L.pelletReference(1).cups, '1/8');
  assert.equal(L.pelletReference(1.72).grams, 15);
  assert.equal(L.pelletReference(2).grams, 15);
  assert.equal(L.pelletReference(2.01).grams, 30);
  assert.equal(L.pelletReference(2.5).cups, '1/4');
  assert.equal(L.pelletReference(4.2).grams, 60);
  assert.equal(L.pelletReference(6).grams, 90);
  assert.equal(L.pelletReference(6.5).grams, 90);
  assert.equal(L.pelletReference(7).grams, 90);
  assert.equal(L.pelletReference(7.01).grams, null);
  assert.match(L.pelletReference(7.01).label, /咨询/);
  assert.equal(L.pelletReference(null), null);
  assert.equal(L.pelletReference(0), null);
  assert.equal(L.pelletReference(-1), null);
});

test('每日喂养方案：成兔 80/15/5、按体重给兔粮、幼兔不直接套成兔比例', () => {
  const adult = { id: 'a', name: '糯米', birthday: '2024-08-01' };
  const g = L.feedingGuide(adult, 1.72, TODAY);
  assert.equal(g.stage.id, 'adult');
  assert.deepEqual(g.ratio.map(r => r.pct), [80, 15, 5]);
  assert.equal(g.grams, 15);
  assert.equal(g.pelletCups, '1/8');
  assert.match(g.hay, /无限量/);
  assert.match(g.pellets, /15 g/);
  assert.match(g.water, /不限量/);
  assert.match(g.snacks, /少量/);
  // 没填体重不套用克数，只提示先称重；比例仍是成兔原则
  const noWeight = L.feedingGuide(adult, null, TODAY);
  assert.equal(noWeight.hasWeight, false);
  assert.match(noWeight.pellets, /先称一次体重/);
  assert.deepEqual(noWeight.ratio.map(r => r.pct), [80, 15, 5]);
  // 超出参考表范围走“请咨询医生”
  const big = L.feedingGuide(adult, 7.5, TODAY);
  assert.match(big.pellets, /咨询/);

  const kit = { id: 'k', name: '小芽', birthday: '2026-09-01' };
  const kg = L.feedingGuide(kit, 1.1, TODAY);
  assert.equal(kg.stage.id, 'young');
  assert.equal(kg.ratio, null);
  assert.ok(kg.pelletNote && kg.pelletNote.length > 10);
});

test('兔粮成分：草基高纤得 A，低纤谷物粮得低分并提示风险', () => {
  const s = L.seedState(TODAY);
  const [good, bad] = s.foods;
  const a = L.analyzeFood(good);
  const d = L.analyzeFood(bad);
  assert.equal(a.grade, 'A');
  assert.ok(a.score >= 85);
  assert.equal(a.tone, 'good');
  assert.equal(a.firstKind, 'hay');
  assert.ok(d.score < a.score - 30);
  assert.equal(d.tone, 'bad');
  assert.equal(d.grade, 'D');
  assert.ok(d.warns.length >= 2);
  assert.ok(d.suggestions.length >= 1);
  assert.ok(d.warns.some(w => /脂肪|谷物|糖|纤维/.test(w)));
  // 指标顺序固定，供界面展示
  assert.deepEqual(a.metrics.map(m => m.key), ['fiber', 'protein', 'fat', 'calcium']);
  assert.equal(a.metrics[0].value, 24);
  assert.match(a.disclaimer, /不是实验室检测/);
});

test('兔粮成分：缺失项不硬扣分，但明确列出未填', () => {
  const food = { name: '测试粮', fiber: 22, protein: 14, fat: null, calcium: 0.6, ingredients: '提摩西草' };
  const r = L.analyzeFood(food);
  assert.ok(r.missing.includes('粗脂肪'));
  assert.ok(!r.missing.includes('粗纤维'));
  assert.ok(r.score <= 98 && r.score >= 20);
  assert.ok(r.suggestions.some(s => /脂肪/.test(s)));
  assert.ok(r.metrics.some(m => m.key === 'fat' && m.value === null));
});

test('兔粮成分：配料拆分、第一配料识别与异常输入', () => {
  assert.deepEqual(L.splitIngredients('提摩西草粉、燕麦、 大豆皮; 亚麻籽\n苜蓿草'), ['提摩西草粉', '燕麦', '大豆皮', '亚麻籽', '苜蓿草']);
  assert.deepEqual(L.splitIngredients(''), []);
  const grains = L.analyzeFood({ fiber: 13, protein: 16, fat: 4, calcium: 1.0, ingredients: '玉米、小麦、豆粕、糖蜜' });
  assert.equal(grains.firstKind, 'grain');
  assert.ok(grains.score < 60);
  const empty = L.analyzeFood({});
  assert.ok(empty.score >= 20 && empty.score <= 98);
  assert.ok(empty.missing.length >= 4);
  assert.ok(empty.grade);
});

test('症状分诊：无选择、单项观察、同天就医、多项升级为急症', () => {
  const run = ids => L.triage(ids, D.symptoms, D.diseases, D.urgencyMeta);
  const none = run([]);
  assert.equal(none.level, null);
  assert.equal(none.matches.length, 0);

  const emergency = run(['anorexia12']);
  assert.equal(emergency.level, 'emergency');
  assert.ok(emergency.matches.some(m => m.disease.id === 'stasis'));
  assert.match(emergency.meta.label, /立即就医/);

  const both = run(['anorexia12', 'noPoop']);
  assert.equal(both.level, 'emergency');
  assert.ok(both.picked.length === 2);

  // 所有单项都应返回稳定的等级，且不会抛出异常
  for (const s of D.symptoms) {
    const t = run([s.id]);
    assert.ok(t.level === null || Object.prototype.hasOwnProperty.call(D.urgencyMeta, t.level), s.id);
    assert.ok(Array.isArray(t.matches), s.id);
  }
});

test('提醒：只在启用、当天重复规则且时间不早于现在时提示', () => {
  const reminders = [
    { id: 'a', rabbitId: 'r', time: '07:30', enabled: true, repeat: 'daily', title: '早草' },
    { id: 'b', rabbitId: 'r', time: '08:00', enabled: false, repeat: 'daily', title: '关掉的' },
    { id: 'c', rabbitId: 'r', time: '00:10', enabled: true, repeat: 'daily', title: '已过去' },
    { id: 'd', rabbitId: 'other', time: '06:00', enabled: true, repeat: 'daily', title: '别的兔' }
  ];
  const now = local(2026, 12, 20, 1, 0);
  const next = L.nextReminder(reminders, now, 'r');
  assert.equal(next.reminder.id, 'a');
  assert.equal(next.iso, '2026-12-20');
  assert.equal(next.isTomorrow, false);
  assert.equal(next.inMinutes, 390);

  const later = local(2026, 12, 20, 7, 30);
  assert.equal(L.nextReminder(reminders, later, 'r').iso, '2026-12-21');
  assert.equal(L.nextReminder(reminders, later, 'r').isTomorrow, true);
  assert.equal(L.reminderDue(reminders[0], later), true);
  assert.equal(L.reminderDue(reminders[0], local(2026, 12, 20, 7, 31)), false);
  assert.equal(L.reminderDue(reminders[1], local(2026, 12, 20, 8, 0)), false);
  assert.equal(L.nextReminder([], now, 'r'), null);

  // 工作日规则：2026-12-19 是周六，跳到周一
  const weekday = [{ id: 'w', rabbitId: 'r', time: '09:00', enabled: true, repeat: 'weekdays' }];
  assert.equal(L.isReminderOnDay(weekday[0], '2026-12-19'), false);
  assert.equal(L.isReminderOnDay(weekday[0], '2026-12-21'), true);
  assert.equal(L.nextReminder(weekday, local(2026, 12, 19, 8, 0), 'r').iso, '2026-12-21');
});

test('每日打卡与提醒完成状态互不干扰', () => {
  const s = { reminderLogs: {}, checkins: {} };
  assert.equal(L.checkinProgress(s, 'r', TODAY, 5).done, 0);
  assert.equal(L.isChecked(s, 'r', TODAY, 'water'), false);
  assert.equal(L.isReminderDone(s, 'rem-1', TODAY), false);
  s.checkins[L.checkinKey('r', TODAY)] = { water: true };
  assert.equal(L.isChecked(s, 'r', TODAY, 'water'), true);
  assert.equal(L.checkinProgress(s, 'r', TODAY, 5).done, 1);
  assert.equal(L.isChecked(s, 'r', '2026-12-19', 'water'), false);
  s.reminderLogs[TODAY] = { 'rem-1': true };
  assert.equal(L.isReminderDone(s, 'rem-1', TODAY), true);
  assert.equal(L.isReminderDone(s, 'rem-2', TODAY), false);
});

test('备份校验：合法导入、剔除坏条目、未来版本与空档案拒绝', () => {
  const seed = L.seedState(TODAY);
  const ok = L.validateBackup(seed);
  assert.equal(ok.ok, true);
  assert.equal(ok.state.rabbits.length, 2);
  assert.equal(ok.state.weights.length, 17);
  assert.equal(ok.summary.photos, 0);

  const forged = JSON.parse(JSON.stringify(seed));
  forged.weights.push({ rabbitId: 'nuomi', date: '2026-02-30', weightKg: 1.8 });
  forged.weights.push({ rabbitId: 'nuomi', date: '2026-12-21', weightKg: -1 });
  forged.weights.push(null);
  forged.album.push({ id: 'x', img: 'not-an-image' });
  forged.media = { 'photo-1': 'data:image/png;base64,AAAA', bad: 'javascript:alert(1)' };
  const cleaned = L.validateBackup(forged);
  assert.equal(cleaned.ok, true);
  assert.equal(cleaned.state.weights.length, 17);
  assert.equal(cleaned.state.album.length, 7); // 相对资源路径照片仍保留，无效 src 由前端回退
  assert.deepEqual(Object.keys(cleaned.media), ['photo-1']);

  assert.equal(L.validateBackup(null).ok, false);
  assert.equal(L.validateBackup([]).ok, false);
  assert.equal(L.validateBackup({ rabbits: [] }).ok, false);
  assert.equal(L.validateBackup({ rabbits: [{ id: '', name: 'x' }] }).ok, false);
  assert.equal(L.validateBackup({ version: L.APP_VERSION + 1, rabbits: [{ id: 'r', name: 'x' }] }).ok, false);
  // activeRabbitId 无效时回退到第一只
  const fallback = L.validateBackup({ rabbits: [{ id: 'r', name: 'x' }], activeRabbitId: 'missing' });
  assert.equal(fallback.ok, true);
  assert.equal(fallback.state.activeRabbitId, 'r');
});
