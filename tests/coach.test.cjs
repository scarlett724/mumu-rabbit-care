'use strict';

// 新功能回归：到家日、换粮进度、每日问卷与“回答 + 体重 → 次日建议”。
// 运行：node --test tests/coach.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');

global.window = {};
require('../assets/js/data.js');
const L = require('../assets/js/logic.js');
const C = require('../assets/js/coach.js');

const TODAY = '2026-12-20';
const TOMORROW = L.addDaysISO(TODAY, 1);
const GOOD = { hay: 'all', pellets: 'normal', pickiness: 'none', poop: 'normal', water: 'normal', energy: 'active' };
const pick = (plan, id) => plan.items.find(i => i.id === id);

function withWeights(state, rabbitId, list) {
  state.weights = state.weights.filter(w => w.rabbitId !== rabbitId);
  list.forEach(([date, weightKg], i) => state.weights.push({ id: 'w-' + rabbitId + '-' + i, rabbitId, date, weightKg, note: '' }));
  return state;
}

function switchState(startDate, days, extra) {
  const state = L.seedState(TODAY);
  const record = Object.assign({
    id: 'sw-test', rabbitId: state.activeRabbitId, oldFoodId: 'f2', newFoodId: 'f1',
    oldName: '旧兔粮', newName: '新兔粮', startDate, days, note: '', createdAt: startDate, endedAt: ''
  }, extra || {});
  state.foodSwitches = [record];
  return state;
}

test('换粮周期：三档均逐日递增、第一天不为 100%、最后一天全换', () => {
  assert.deepEqual(C.SWITCH_DAYS, [7, 10, 14]);
  for (const days of C.SWITCH_DAYS) {
    const s = C.scheduleForDays(days);
    assert.equal(s.length, days);
    assert.ok(s[0] > 0 && s[0] < 100);
    assert.equal(s[days - 1], 100);
    for (let i = 1; i < s.length; i++) assert.ok(s[i] >= s[i - 1], '比例不应回退');
    // 相邻两天最多只多 25 个百分点，避免跳档太猛
    for (let i = 1; i < s.length; i++) assert.ok(s[i] - s[i - 1] <= 25);
  }
  assert.deepEqual(C.scheduleForDays('bad'), C.scheduleForDays(10));
});

test('换粮进度：第 1 天、平台期、完成日与跨日推进', () => {
  assert.equal(C.switchProgress(null, TODAY), null);
  assert.equal(C.switchProgress({ startDate: TODAY, days: 7 }, '2026-12-19'), null);
  assert.equal(C.switchProgress({ startDate: 'bad', days: 7 }, TODAY), null);

  const rec = { startDate: TODAY, days: 7 };
  const d1 = C.switchProgress(rec, TODAY);
  assert.equal(d1.day, 1); assert.equal(d1.rawDay, 1); assert.equal(d1.pctNew, 25); assert.equal(d1.pctOld, 75);
  assert.equal(d1.previousPct, 0); assert.equal(d1.nextPct, 25); assert.equal(d1.completed, false);
  assert.equal(d1.total, 7);

  const d2 = C.switchProgress(rec, TOMORROW);
  assert.equal(d2.pctNew, 25); assert.equal(d2.nextPct, 50); assert.equal(d2.previousPct, 0);

  const d3 = C.switchProgress(rec, L.addDaysISO(TODAY, 2));
  assert.equal(d3.pctNew, 50); assert.equal(d3.previousPct, 25); assert.equal(d3.pctOld, 50);

  const d7 = C.switchProgress(rec, L.addDaysISO(TODAY, 6));
  assert.equal(d7.day, 7); assert.equal(d7.rawDay, 7); assert.equal(d7.pctNew, 100); assert.equal(d7.completed, true); assert.equal(d7.nextPct, null);
  const d8 = C.switchProgress(rec, L.addDaysISO(TODAY, 7));
  assert.equal(d8.day, 7); assert.equal(d8.rawDay, 8); assert.equal(d8.completed, true); assert.equal(d8.pctNew, 100);

  const t10 = { startDate: TODAY, days: 10 };
  assert.equal(C.switchProgress(t10, TODAY).pctNew, 10);
  assert.equal(C.switchProgress(t10, TOMORROW).pctNew, 20);
  assert.equal(C.switchProgress(t10, L.addDaysISO(TODAY, 9)).pctNew, 100);
  const t14 = { startDate: TODAY, days: 14 };
  assert.equal(C.switchProgress(t14, TODAY).pctNew, 10);
  assert.equal(C.switchProgress(t14, L.addDaysISO(TODAY, 13)).pctNew, 100);
});

test('进行中的换粮：只对当前兔兔有效，可结束，过期自动失效', () => {
  const state = switchState(TODAY, 10);
  assert.equal(C.activeSwitch(state, state.activeRabbitId, TODAY).id, 'sw-test');
  assert.equal(C.activeSwitch(state, state.activeRabbitId, L.addDaysISO(TODAY, 9)).id, 'sw-test');
  assert.equal(C.activeSwitch(state, state.activeRabbitId, L.addDaysISO(TODAY, 10)), null);
  assert.equal(C.activeSwitch(state, 'someone-else', TODAY), null);
  state.foodSwitches[0].endedAt = TODAY;
  assert.equal(C.activeSwitch(state, state.activeRabbitId, TODAY), null);
  assert.deepEqual(C.activeSwitch({}, state.activeRabbitId, TODAY), null);
  assert.deepEqual(C.activeSwitch({ foodSwitches: 'bad' }, state.activeRabbitId, TODAY), null);
});

test('换粮表单校验：名称、日期、周期与重复计划', () => {
  const state = L.seedState(TODAY);
  const rid = state.activeRabbitId;
  const base = { oldName: '旧粮', newName: '新粮', startDate: TODAY, days: 10 };
  assert.equal(C.validateSwitchInput(base, state, rid, TODAY).ok, true);
  assert.equal(C.validateSwitchInput({ ...base, oldName: ' ' }, state, rid, TODAY).ok, false);
  assert.equal(C.validateSwitchInput({ ...base, newName: '' }, state, rid, TODAY).ok, false);
  assert.equal(C.validateSwitchInput({ ...base, newName: '旧粮' }, state, rid, TODAY).ok, false);
  assert.equal(C.validateSwitchInput({ ...base, startDate: TOMORROW }, state, rid, TODAY).ok, false);
  assert.equal(C.validateSwitchInput({ ...base, startDate: '2026-02-30' }, state, rid, TODAY).ok, false);
  assert.equal(C.validateSwitchInput({ ...base, days: 8 }, state, rid, TODAY).ok, false);
  // 开始于 8 天前、周期 7 天 → 已结束，不算冲突
  assert.equal(C.validateSwitchInput({ ...base, startDate: L.addDaysISO(TODAY, -8) }, state, rid, TODAY).ok, true);
  state.foodSwitches = [{ id: 'sw', rabbitId: rid, startDate: L.addDaysISO(TODAY, -2), days: 10, endedAt: '' }];
  const conflict = C.validateSwitchInput(base, state, rid, TODAY);
  assert.equal(conflict.ok, false); assert.match(conflict.error, /进行中的换粮计划/);
  // 另一只兔子的计划不冲突
  assert.equal(C.validateSwitchInput(base, state, 'zhima', TODAY).ok, true);
});

test('相伴天数：到家当天是第 1 天，之后持续累计', () => {
  const r = { arrivalDate: TODAY };
  const d1 = C.arrivalMilestone(r, TODAY);
  assert.equal(d1.days, 1); assert.equal(d1.phase, 'first'); assert.equal(d1.label, '到家的第 1 天'); assert.equal(d1.short, '相伴第 1 天');
  const d2 = C.arrivalMilestone(r, TOMORROW);
  assert.equal(d2.days, 2); assert.equal(d2.phase, 'settling'); assert.equal(d2.label, '相伴的第 2 天');
  assert.equal(C.arrivalMilestone(r, L.addDaysISO(TODAY, 12)).phase, 'settling'); // 第 14 天
  assert.equal(C.arrivalMilestone(r, L.addDaysISO(TODAY, 13)).days, 14);
  const d15 = C.arrivalMilestone(r, L.addDaysISO(TODAY, 14));
  assert.equal(d15.days, 15); assert.equal(d15.phase, 'together');
  assert.equal(C.arrivalMilestone(r, '2026-12-19'), null);
  assert.equal(C.arrivalMilestone({ arrivalDate: 'bad' }, TODAY), null);
  assert.equal(C.arrivalMilestone({}, TODAY), null);
  assert.equal(C.arrivalMilestone(null, TODAY), null);
  const s = L.seedState(TODAY);
  assert.equal(C.arrivalMilestone(s.rabbits[0], TODAY).days, 731);
  assert.equal(C.arrivalMilestone(s.rabbits[1], TODAY).days, 421);
});

test('每日问卷：随兔兔状态生成；换粮日和到家 14 天内自动追加问题', () => {
  const s = L.seedState(TODAY);
  const r = s.rabbits[0];
  const plain = C.buildDailyQuestionnaire(s, r, TODAY);
  assert.deepEqual(plain.questions.map(q => q.id), ['hay', 'pellets', 'pickiness', 'poop', 'water', 'energy']);
  assert.equal(plain.switch, null);
  assert.equal(C.isCompleteAnswers(plain.questions, GOOD), true);
  assert.equal(C.isCompleteAnswers(plain.questions, { ...GOOD, hay: undefined }), false);
  assert.equal(C.isCompleteAnswers(plain.questions, { ...GOOD, hay: 'invalid' }), false);
  assert.equal(C.isCompleteAnswers(plain.questions, null), false);
  for (const q of plain.questions) {
    assert.ok(q.title && q.hint && q.options.length >= 3);
    for (const op of q.options) assert.ok(op.value && op.label);
  }

  const atHome = { ...r, id: 'newbie', name: '小满', arrivalDate: TODAY, birthday: L.addDaysISO(TODAY, -100) };
  const firstDay = C.buildDailyQuestionnaire(s, atHome, TODAY);
  assert.deepEqual(firstDay.questions.map(q => q.id), ['hay', 'pellets', 'pickiness', 'poop', 'water', 'energy', 'home']);
  const homeQ = firstDay.questions.find(q => q.id === 'home');
  assert.match(homeQ.title, /到家第 1 天/);
  assert.deepEqual(homeQ.options.map(o => o.value), ['settled', 'shy', 'eating_less']);
  assert.equal(firstDay.arrival.phase, 'first');
  // 到家第 15 天起不再追加
  const later = C.buildDailyQuestionnaire(s, { ...atHome, arrivalDate: L.addDaysISO(TODAY, -14) }, TODAY);
  assert.equal(later.questions.some(q => q.id === 'home'), false);
  assert.equal(later.arrival.phase, 'together');

  for (const [days, startOffset, expectedPct, expectedDay] of [[7, 0, 25, 1], [10, -2, 30, 3], [14, -13, 100, 14]]) {
    const st = switchState(L.addDaysISO(TODAY, startOffset), days);
    const qa = C.buildDailyQuestionnaire(st, st.rabbits[0], TODAY);
    assert.deepEqual(qa.questions.map(q => q.id), ['hay', 'pellets', 'pickiness', 'switch', 'poop', 'water', 'energy']);
    const swq = qa.questions.find(q => q.id === 'switch');
    assert.match(swq.title, new RegExp('换粮第 ' + expectedDay + ' 天'));
    assert.match(swq.hint, new RegExp('新粮 ' + expectedPct + '%'));
    assert.equal(qa.switch.pctNew, expectedPct);
    assert.equal(qa.questions.find(q => q.id === 'hay').options.find(o => o.value === 'none').emergency, true);
  }

  const answers = { ...GOOD, switch: 'smooth', home: 'settled' };
  const described = C.describeAnswers(firstDay.questions, answers);
  assert.equal(described.length, 7);
  assert.equal(described.find(d => d.topic === '到家').label, '愿意吃草，便便也正常');
  assert.equal(described.some(d => d.topic === '换粮'), false);
  // 换粮日不答 switch 不算完成
  const st = switchState(TODAY, 10);
  const swQuestions = C.buildDailyQuestionnaire(st, st.rabbits[0], TODAY).questions;
  assert.equal(C.isCompleteAnswers(swQuestions, GOOD), false);
  assert.equal(C.isCompleteAnswers(swQuestions, { ...GOOD, switch: 'smooth' }), true);
});

test('次日照护：状态好的一天给出“按计划继续”，并带上体重数据结论', () => {
  const s = L.seedState(TODAY);
  const r = s.rabbits[0];
  const plan = C.buildNextDayPlan(s, r, TODAY, GOOD);
  assert.equal(plan.urgent, false);
  assert.equal(plan.tone, 'good');
  assert.equal(plan.forDate, TOMORROW);
  assert.match(plan.headline, /按计划/);
  assert.equal(plan.flags.length, 6);
  assert.deepEqual(plan.items.map(i => i.id), ['hay', 'pellets', 'water', 'energy', 'weight']);
  assert.ok(plan.items.every(i => i.tone === 'good' && i.title && i.text));
  assert.match(pick(plan, 'hay').text, /保持全天有草/);
  assert.ok(plan.disclaimer.includes('不能诊断疾病'));
  assert.ok(plan.toneLabel && plan.badge);
  for (const bad of ['vet', 'switch', 'picky', 'home']) assert.equal(pick(plan, bad), undefined);
});

test('次日照护：任一急症信号都优先就医，不输出普通食谱调整', () => {
  const s = L.seedState(TODAY);
  const r = s.rabbits[0];
  const emergencyCases = [
    { ...GOOD, hay: 'none' }, { ...GOOD, poop: 'diarrhea' }, { ...GOOD, poop: 'gas' }, { ...GOOD, energy: 'lethargic' },
    { ...GOOD, hay: 'none', pickiness: 'hay_fussy', pellets: 'extra', poop: 'soft' }
  ];
  for (const answers of emergencyCases) {
    const plan = C.buildNextDayPlan(s, r, TODAY, answers);
    assert.equal(plan.urgent, true);
    assert.equal(plan.tone, 'urgent');
    assert.deepEqual(plan.items.map(i => i.id), ['vet', 'vet-next']);
    assert.equal(plan.items[0].tone, 'danger');
    assert.match(plan.headline, /尽快联系异宠医生/);
    assert.match(plan.items[0].text, /不要等到明天/);
    assert.match(plan.items[0].text, /不要强行灌食或灌水/);
    assert.ok(plan.flags.some(f => f.emergency));
    assert.ok(!plan.items.some(i => i.id === 'switch' || i.id === 'home' || i.id === 'picky'));
  }
  // 即使体重在降，急症时也只聚焦就医，不混入体重调整
  const st = withWeights(L.seedState(TODAY), 'nuomi', [[L.addDaysISO(TODAY, -14), 1.8], [TODAY, 1.6]]);
  const urgent = C.buildNextDayPlan(st, st.rabbits[0], TODAY, { ...GOOD, energy: 'lethargic' });
  assert.deepEqual(urgent.items.map(i => i.id), ['vet', 'vet-next']);
});

test('次日照护：挑食、兔粮和便便的具体回答对应不同的第二天做法', () => {
  const s = L.seedState(TODAY);
  const r = s.rabbits[0];
  const cases = [
    [{ pickiness: 'hay_fussy' }, 'picky', 'warn', /挑叶不吃茎/, /少量多次添新鲜提摩西草/],
    [{ pickiness: 'waiting_pellet' }, 'picky', 'warn', /先吃草，再等兔粮/, /不要.*提前加餐/],
    [{ pickiness: 'treat_beg' }, 'picky', 'warn', /零食暂停/, /至少 3 天不喂任何零食/],
    [{ pickiness: 'new_food_refuse' }, 'picky', 'warn', /对新食物戒备/, /维持今天这一档或退回上一档/],
    [{ pellets: 'extra' }, 'pellets', 'warn', /收回正轨/, /吃完不补/],
    [{ pellets: 'left' }, 'pellets', 'warn', /先别加量/, /减约 1\/4/],
    [{ pellets: 'refuse' }, 'pellets', 'warn', /不靠零食哄吃/, /超过 12–24 小时/],
    [{ hay: 'some' }, 'hay', 'warn', /先把草补足/, /先不添零食/],
    [{ hay: 'little' }, 'hay', 'warn', /不靠零食哄吃/, /暂停所有零食/],
    [{ poop: 'small_dry' }, 'poop', 'warn', /把草和水补上/, /立即就医/],
    [{ poop: 'soft' }, 'poop', 'warn', /减负，不加新食物/, /超过 24 小时/],
    [{ water: 'less' }, 'water', 'warn', /检查水碗和水嘴/, /检查水瓶滚珠/],
    [{ water: 'more' }, 'water', 'info', /继续记录尿量/, /多饮多尿/],
    [{ energy: 'quiet' }, 'energy', 'warn', /多观察/, /不要强行抱或逗/]
  ];
  for (const [patch, id, tone, titleRe, textRe] of cases) {
    const plan = C.buildNextDayPlan(s, r, TODAY, { ...GOOD, ...patch });
    assert.equal(plan.urgent, false, JSON.stringify(patch));
    assert.equal(plan.tone, 'watch', JSON.stringify(patch));
    const item = pick(plan, id);
    assert.ok(item, '缺少条目 ' + id + ' ' + JSON.stringify(patch));
    assert.equal(item.tone, tone, JSON.stringify(patch));
    assert.match(item.title, titleRe, JSON.stringify(patch));
    assert.match(item.text, textRe, JSON.stringify(patch));
    // 其余没有异常信号的回答仍按各自的建议出现
    assert.ok(pick(plan, 'hay') && pick(plan, 'pellets'));
  }
  // “没太留意饮水”不算异常，不应把总体建议升级成观察日
  const unsure = C.buildNextDayPlan(s, r, TODAY, { ...GOOD, water: 'not_sure' });
  assert.equal(unsure.tone, 'good');
  assert.equal(pick(unsure, 'weight').tone, 'good');
  assert.equal(pick(unsure, 'water').tone, 'info');
  assert.match(pick(unsure, 'water').title, /顺手看一眼水碗/);
});

test('次日照护：到家 14 天内的适应情况影响第二天互动与就医警戒', () => {
  const s = L.seedState(TODAY);
  const r = { ...s.rabbits[0], id: 'newbie', name: '小满', arrivalDate: L.addDaysISO(TODAY, -2) };
  const base = { ...GOOD, home: 'settled' };
  const good = C.buildNextDayPlan(s, r, TODAY, base);
  assert.equal(good.tone, 'good');
  assert.match(pick(good, 'home').title, /到家第 3 天/);
  assert.match(pick(good, 'home').text, /不换粮、不试新蔬果/);

  const shy = C.buildNextDayPlan(s, r, TODAY, { ...base, home: 'shy' });
  assert.equal(shy.tone, 'watch');
  assert.match(pick(shy, 'home').text, /不要强行抱或追着喂/);

  const less = C.buildNextDayPlan(s, r, TODAY, { ...base, home: 'eating_less' });
  assert.equal(less.tone, 'watch');
  assert.equal(less.urgent, false);
  assert.match(pick(less, 'home').text, /超过 12 小时几乎不吃/);
  assert.match(pick(less, 'home').text, /尽快联系异宠医生/);

  // 已经到家超过 14 天，home 回答不会再生成到家条目
  const older = { ...r, arrivalDate: L.addDaysISO(TODAY, -20) };
  const oldPlan = C.buildNextDayPlan(s, older, TODAY, base);
  assert.equal(pick(oldPlan, 'home'), undefined);
});

test('换粮期次日建议：耐受良好按计划推进，最后一天提示已完成', () => {
  const full = { ...GOOD, switch: 'smooth' };
  // 10 天方案第 1 天（新粮 10%）→ 次日应提到 20%
  let st = switchState(TODAY, 10);
  let plan = C.buildNextDayPlan(st, st.rabbits[0], TODAY, full);
  let item = pick(plan, 'switch');
  assert.equal(plan.tone, 'info' === plan.tone ? 'info' : 'good');
  assert.ok(item);
  assert.equal(item.tone, 'info');
  assert.match(item.title, /把新粮提到 20%/);
  assert.match(item.text, /新粮 20% \+ 旧粮 80%/);
  assert.match(item.text, /退回今天的 10%/);
  // 7 天方案第 1 天（25%）→ 次日仍是 25%，不应提前加比例
  st = switchState(TODAY, 7);
  plan = C.buildNextDayPlan(st, st.rabbits[0], TODAY, full);
  item = pick(plan, 'switch');
  assert.match(item.title, /保持 25% 新粮/);
  assert.match(item.text, /新粮 25% \+ 旧粮 75%/);
  // 7 天方案第 4 天（50%）→ 次日升到 75%
  st = switchState(L.addDaysISO(TODAY, -3), 7);
  plan = C.buildNextDayPlan(st, st.rabbits[0], TODAY, full);
  item = pick(plan, 'switch');
  assert.match(item.title, /提到 75%/);
  assert.match(item.text, /旧粮 25%/);
  // 第 7 天（100%）→ 次日提示计划已完成并稳住
  st = switchState(L.addDaysISO(TODAY, -6), 7);
  plan = C.buildNextDayPlan(st, st.rabbits[0], TODAY, full);
  assert.equal(plan.tone, 'good');
  item = pick(plan, 'switch');
  assert.equal(item.tone, 'good');
  assert.match(item.title, /计划已完成/);
  assert.match(item.text, /全部用新粮/);
  assert.doesNotMatch(item.title, /保持 100%/);
  // 14 天方案第 4 天（25%）→ 次日 30%
  st = switchState(L.addDaysISO(TODAY, -3), 14);
  plan = C.buildNextDayPlan(st, st.rabbits[0], TODAY, { ...GOOD, switch: 'smooth' });
  assert.match(pick(plan, 'switch').title, /提到 30%/);
});

test('换粮期不耐受：挑新粮/软便/拒食/漏喂分别停档、退档、不强迫', () => {
  const st = switchState(L.addDaysISO(TODAY, -2), 10); // 第 3 天：新粮 30%，上一档 20%
  const r = st.rabbits[0];
  const cases = [
    ['picky', /先不提比例/, /维持今天的 30% 新粮/, /退回上一档 20%/, /别用零食或额外旧粮补偿/],
    ['soft', /退回上一档/, /退回上一档约 20% 新粮/, /先全部回到旧粮/, /超过 24 小时|变成水样/],
    ['refuse_new', /先退回去，不强迫/, /退回上一档或先用旧粮/, /不强迫吃新粮/, /连旧粮和草都不吃/],
    ['not_fed', /不要跳级/, /按今天原定的 30% 新粮比例继续/, /不要因为漏了一天就直接加量/, /稳定 1–2 天/]
  ];
  for (const [value, titleRe, textRe1, textRe2, textRe3] of cases) {
    const plan = C.buildNextDayPlan(st, r, TODAY, { ...GOOD, switch: value });
    assert.equal(plan.tone, 'watch', value);
    assert.equal(plan.urgent, false, value);
    const item = pick(plan, 'switch');
    assert.ok(item, value);
    assert.equal(item.tone, 'warn', value);
    assert.match(item.title, titleRe, value);
    assert.match(item.text, textRe1, value);
    assert.match(item.text, textRe2, value);
    assert.match(item.text, textRe3, value);
  }
});

test('体重趋势进入次日照护：掉重不自行减粮，成兔增重收紧零食，幼兔增重是好事', () => {
  // 成兔 14 天掉重约 11% → 观察日 + 体重提醒
  let st = withWeights(L.seedState(TODAY), 'nuomi', [[L.addDaysISO(TODAY, -14), 1.8], [TODAY, 1.6]]);
  let r = st.rabbits[0];
  assert.equal(L.weightAnalysis(st.weights, r, TODAY).status, 'loss');
  let plan = C.buildNextDayPlan(st, r, TODAY, GOOD);
  assert.equal(plan.tone, 'watch');
  let item = pick(plan, 'weight');
  assert.equal(item.tone, 'warn');
  assert.match(item.title, /在下降/);
  assert.match(item.text, /下降.*11\.1%/);
  assert.match(item.text, /不要用零食补热量，也不要自行加兔粮/);
  assert.match(item.text, /预约异宠医生/);
  // 即使今天其他回答都很好，也不给出“按计划继续”的结论
  assert.notEqual(plan.tone, 'good');

  // 成兔 14 天增重约 5.9% → 提醒收紧零食，而不是继续加餐
  st = withWeights(L.seedState(TODAY), 'nuomi', [[L.addDaysISO(TODAY, -14), 1.7], [TODAY, 1.8]]);
  r = st.rabbits[0];
  assert.equal(L.weightAnalysis(st.weights, r, TODAY).status, 'gain');
  plan = C.buildNextDayPlan(st, r, TODAY, { ...GOOD, pickiness: 'treat_beg' });
  item = pick(plan, 'weight');
  assert.equal(item.tone, 'warn');
  assert.match(item.title, /上升较快/);
  assert.match(item.text, /暂停零食/);
  assert.match(item.text, /增加约 5\.9%/);

  // 幼兔（3 个多月）14 天增重 → 体重结论应是正面的“正在长身体”
  st = L.seedState(TODAY);
  r = { ...st.rabbits[1], id: 'baby', name: '豆豆', birthday: L.addDaysISO(TODAY, -110), arrivalDate: L.addDaysISO(TODAY, -100) };
  st.rabbits.push(r);
  st = withWeights(st, 'baby', [[L.addDaysISO(TODAY, -14), 0.9], [TODAY, 1.0]]);
  assert.equal(L.weightAnalysis(st.weights, r, TODAY).status, 'growing');
  plan = C.buildNextDayPlan(st, r, TODAY, GOOD);
  assert.equal(plan.tone, 'good');
  item = pick(plan, 'weight');
  assert.equal(item.tone, 'good');
  assert.match(item.title, /正在长身体/);
  assert.match(item.text, /增加约 11\.1%/);
  assert.doesNotMatch(item.text, /暂停零食/);

  // 只有一条记录 / 没有记录：先建基线，不硬下结论
  st = withWeights(L.seedState(TODAY), 'nuomi', [[TODAY, 1.72]]);
  plan = C.buildNextDayPlan(st, st.rabbits[0], TODAY, GOOD);
  item = pick(plan, 'weight');
  assert.equal(item.tone, 'info');
  assert.match(item.title, /基线/);
  st = withWeights(L.seedState(TODAY), 'nuomi', []);
  plan = C.buildNextDayPlan(st, st.rabbits[0], TODAY, GOOD);
  assert.equal(plan.tone, 'good');
  assert.equal(pick(plan, 'weight').tone, 'info');
});

test('备份兼容：新集合经导出/导入清洗后保留，v1 旧备份可无痛升级', () => {
  const s = switchState(L.addDaysISO(TODAY, -2), 10, { note: '新旧粮混合，早晚各一次' });
  s.dailyChecks.push({
    id: 'dc-1', rabbitId: s.activeRabbitId, date: TODAY,
    answers: { hay: 'all', pellets: 'extra', switch: 'picky', answer_extra: '保留' },
    note: '今天把新粮挑出来了', foodSnapshot: { oldName: '旧兔粮' }
  });
  s.rabbits[0].arrivalDate = L.addDaysISO(TODAY, -100);
  s.foodSwitches.push({ id: 'bad-switch', rabbitId: 'ghost', startDate: TODAY, days: 10 });
  s.dailyChecks.push({ id: 'bad-check', rabbitId: 'ghost', date: TODAY, answers: { hay: 'all' } });
  const res = L.validateBackup(JSON.parse(JSON.stringify(s)));
  assert.equal(res.ok, true);
  assert.equal(res.state.foodSwitches.length, 1);
  assert.equal(res.state.foodSwitches[0].id, 'sw-test');
  assert.equal(res.state.foodSwitches[0].days, 10);
  assert.equal(res.state.foodSwitches[0].newName, '新兔粮');
  assert.equal(res.summary.foodSwitches, 1);
  assert.equal(res.state.dailyChecks.length, 1);
  assert.equal(res.summary.dailyChecks, 1);
  assert.deepEqual(res.state.dailyChecks[0].answers, { hay: 'all', pellets: 'extra', switch: 'picky', answer_extra: '保留' });
  assert.equal(res.state.dailyChecks[0].note, '今天把新粮挑出来了');
  assert.equal(res.state.rabbits[0].arrivalDate, L.addDaysISO(TODAY, -100));

  // v1 备份没有新字段：应补为空数组，版本升到当前版本
  const old = { version: 1, rabbits: s.rabbits, weights: [], reminders: [], foods: [], album: [], settings: { notifications: true } };
  const upgraded = L.validateBackup(old);
  assert.equal(upgraded.ok, true);
  assert.equal(upgraded.state.version, L.APP_VERSION);
  assert.deepEqual(upgraded.state.foodSwitches, []);
  assert.deepEqual(upgraded.state.dailyChecks, []);
  assert.equal(upgraded.summary.foodSwitches, 0);
  // 非法到家日期（未来/格式错）被清空，而不是阻断导入
  const badArrival = L.validateBackup({ ...old, rabbits: [{ ...s.rabbits[0], arrivalDate: L.addDaysISO(TODAY, 3) }] });
  assert.equal(badArrival.ok, true);
  assert.equal(badArrival.state.rabbits[0].arrivalDate, '');
  const badFormat = L.validateBackup({ ...old, rabbits: [{ ...s.rabbits[0], arrivalDate: '2026/1/1' }] });
  assert.equal(badFormat.state.rabbits[0].arrivalDate, '');
});
