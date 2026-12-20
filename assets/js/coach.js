/* 苜苜 · 科学养兔手账 —— 每日照护教练（纯逻辑，不依赖 DOM）
 * 负责：相伴天数、换粮进度、每日问卷、根据回答 + 体重数据生成次日照护建议。
 * 文案用于日常科普与就医沟通，不替代异宠医生的面诊、检查与治疗。
 */
(function (root, factory) {
  const L = root.BunnyLogic || (typeof require === 'function' ? require('./logic.js') : null);
  const api = factory(L);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.BunnyCoach = api;
})(typeof window !== 'undefined' ? window : globalThis, function (L) {
  'use strict';
  if (!L) throw new Error('BunnyCoach 需要先加载 logic.js');

  /* ---------- 换粮方案（7 天经典 / 10 天渐进 / 14 天慢换） ---------- */
  const SWITCH_DAYS = [7, 10, 14];
  const SWITCH_SCHEDULES = {
    7: [25, 25, 50, 50, 75, 75, 100],
    10: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
    14: [10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100]
  };
  const SWITCH_LABELS = {
    7: { name: '经典 7 天', desc: '25% 起步，每 2 天进一档，最后一天全换新粮。' },
    10: { name: '渐进 10 天', desc: '每天约提高 10%，更平缓，适合第一次换粮。' },
    14: { name: '慢换 14 天', desc: '从 10% 慢慢起步，适合肠胃敏感或很挑新粮的兔兔。' }
  };
  function scheduleForDays(days) {
    return (SWITCH_SCHEDULES[Number(days)] || SWITCH_SCHEDULES[10]).slice();
  }

  /* ---------- 相伴天数：到家当天就算第 1 天 ---------- */
  function arrivalMilestone(rabbit, onDate) {
    if (!rabbit || !L.isValidISO(rabbit.arrivalDate) || !L.isValidISO(onDate)) return null;
    const diff = L.daysBetween(rabbit.arrivalDate, onDate);
    if (diff < 0) return null;
    const days = diff + 1;
    let phase = 'together';
    if (days === 1) phase = 'first';
    else if (days <= 14) phase = 'settling';
    return {
      arrivalDate: rabbit.arrivalDate, days, phase,
      label: days === 1 ? '到家的第 1 天' : '相伴的第 ' + days + ' 天',
      short: '相伴第 ' + days + ' 天',
      since: '自 ' + L.monthDay(rabbit.arrivalDate) + ' 起'
    };
  }

  /* ---------- 换粮进度 ---------- */
  function switchProgress(record, onDate) {
    if (!record || !L.isValidISO(record.startDate) || !L.isValidISO(onDate)) return null;
    const schedule = scheduleForDays(record.days);
    const rawDay = L.daysBetween(record.startDate, onDate) + 1;
    if (rawDay < 1) return null;
    const day = Math.min(rawDay, schedule.length);
    const pctNew = schedule[day - 1];
    let previousPct = 0;
    for (let i = day - 2; i >= 0; i--) { if (schedule[i] < pctNew) { previousPct = schedule[i]; break; } }
    const nextPct = rawDay < schedule.length ? schedule[rawDay] : null;
    return {
      record, schedule, rawDay, day, total: schedule.length, completed: rawDay >= schedule.length,
      pctNew, pctOld: 100 - pctNew, previousPct, nextPct
    };
  }
  // 返回 onDate 当天正在执行的换粮计划（未结束且在计划天数内）。
  function activeSwitch(state, rabbitId, onDate) {
    const list = (state && Array.isArray(state.foodSwitches)) ? state.foodSwitches : [];
    let found = null;
    list.forEach(s => {
      if (!s || s.rabbitId !== rabbitId || !L.isValidISO(s.startDate)) return;
      if (s.endedAt && s.endedAt <= onDate) return;
      const total = scheduleForDays(s.days).length;
      const rawDay = L.daysBetween(s.startDate, onDate) + 1;
      if (rawDay >= 1 && rawDay <= total) found = s;
    });
    return found;
  }
  // 建立换粮计划前的校验；通过返回 { ok:true }，否则返回 { ok:false, error }。
  function validateSwitchInput(input, state, rabbitId, today, ignoreId) {
    const oldName = String(input && input.oldName || '').trim();
    const newName = String(input && input.newName || '').trim();
    const startDate = String(input && input.startDate || '');
    const days = Number(input && input.days);
    if (!oldName || !newName) return { ok: false, error: '请填写旧兔粮和新兔粮的名称。' };
    if (oldName === newName) return { ok: false, error: '旧粮和新粮名称相同，请用不同的名称区分它们。' };
    if (!L.isValidISO(startDate) || startDate > today) return { ok: false, error: '请选择一个不晚于今天的开始日期。' };
    if (!SWITCH_DAYS.includes(days)) return { ok: false, error: '请选择 7 天、10 天或 14 天的换粮周期。' };
    if (state && activeSwitch(state, rabbitId, today) && activeSwitch(state, rabbitId, today).id !== ignoreId) return { ok: false, error: '当前已有一份进行中的换粮计划。请先结束它，或等计划完成后再开始新的换粮。' };
    return { ok: true };
  }

  /* ---------- 每日问卷 ---------- */
  function buildDailyQuestionnaire(state, rabbit, date) {
    date = date || L.todayISO();
    const name = rabbit && rabbit.name ? rabbit.name : '兔兔';
    const arrival = arrivalMilestone(rabbit, date);
    const record = activeSwitch(state, rabbit && rabbit.id, date);
    const sw = record ? switchProgress(record, date) : null;
    const questions = [
      {
        id: 'hay', topic: '牧草', icon: 'wheat',
        title: '今天 ' + name + ' 的牧草吃得怎么样？',
        hint: '看草架里剩了多少。',
        options: [
          { value: 'all', label: '基本吃光，添草很积极', hint: '草架大部分时间都有草' },
          { value: 'some', label: '吃了大约一半，剩了一些', hint: '或比平时略少' },
          { value: 'little', label: '只吃了几口，剩了大半', hint: '明显比平时少' },
          { value: 'none', label: '几乎没吃草', hint: '超过 12 小时几乎不进食', emergency: true }
        ]
      },
      {
        id: 'pellets', topic: '兔粮', icon: 'bowl',
        title: '今天的兔粮吃完了吗？',
        hint: '按平时的建议量回忆。',
        options: [
          { value: 'normal', label: '按建议量吃完，刚刚好' },
          { value: 'extra', label: '吃完了还想要，或额外加了餐' },
          { value: 'left', label: '剩了一些没吃完' },
          { value: 'refuse', label: '几乎不吃兔粮（平常爱吃）', hint: '或吃得很慢、叼起又掉' }
        ]
      },
      {
        id: 'pickiness', topic: '挑食', icon: 'sparkle',
        title: '今天有挑食的小表现吗？',
        hint: '选最明显的一项。',
        options: [
          { value: 'none', label: '没有，给什么吃什么' },
          { value: 'hay_fussy', label: '挑牧草：只挑叶子或穗，剩很多茎' },
          { value: 'waiting_pellet', label: '草吃得少，留着肚子等兔粮' },
          { value: 'treat_beg', label: '零食要不停，看到袋子就激动' },
          { value: 'new_food_refuse', label: '对新食物戒备，把新粮挑出来' }
        ]
      }
    ];
    if (sw) {
      questions.push({
        id: 'switch', topic: '换粮', icon: 'swap',
        title: '换粮第 ' + sw.day + ' 天，新粮接受得怎么样？',
        hint: '今天计划：新粮 ' + sw.pctNew + '% + 旧粮 ' + sw.pctOld + '%。按实际吃的情况选。',
        options: [
          { value: 'smooth', label: '都吃完了，便便也正常' },
          { value: 'picky', label: '把新粮挑出来，或吃得很慢' },
          { value: 'soft', label: '便便比平时软，但还不是水样' },
          { value: 'refuse_new', label: '新粮几乎没动，旧粮还吃' },
          { value: 'not_fed', label: '今天漏喂了，或没按这个比例吃' }
        ]
      });
    }
    questions.push(
      {
        id: 'poop', topic: '便便', icon: 'health',
        title: '今天的便便是什么样子？',
        hint: '偶尔一两颗葡萄便正常；持续增多要留意。',
        options: [
          { value: 'normal', label: '圆润、大小较均匀，数量正常' },
          { value: 'small_dry', label: '又小又干又少，比平时硬' },
          { value: 'soft', label: '偏软、不成形，或葡萄便比平时多' },
          { value: 'diarrhea', label: '水样腹泻，或肛门周围沾满稀便', emergency: true },
          { value: 'gas', label: '肚子胀、弓着背、磨牙或蹲着不动', hint: '可能是腹痛，不要在家等', emergency: true }
        ]
      },
      {
        id: 'water', topic: '饮水', icon: 'droplet',
        title: '今天的饮水量和平时比呢？',
        hint: '和往常比个大概就行。',
        options: [
          { value: 'normal', label: '差不多，和平常一样' },
          { value: 'less', label: '比平时喝得少' },
          { value: 'more', label: '比平时喝得多' },
          { value: 'not_sure', label: '没太留意' }
        ]
      },
      {
        id: 'energy', topic: '精神', icon: 'heart',
        title: '今天 ' + name + ' 的精神怎么样？',
        hint: '今天有没有主动讨食或活动？',
        options: [
          { value: 'active', label: '精神好，会主动来讨食或活动' },
          { value: 'quiet', label: '比平时安静，有点犯困、不太动' },
          { value: 'lethargic', label: '精神很差，叫它也没什么反应', hint: '或蜷缩不动、呼吸异常', emergency: true }
        ]
      }
    );
    if (arrival && arrival.days <= 14) {
      questions.push({
        id: 'home', topic: '到家', icon: 'home',
        title: '到家第 ' + arrival.days + ' 天，适应得怎么样？',
        hint: '刚到新家先观察，不用急着抱它或带它出来玩。',
        options: [
          { value: 'settled', label: '愿意吃草，便便也正常' },
          { value: 'shy', label: '还有点紧张，吃得少但会吃' },
          { value: 'eating_less', label: '几乎不怎么吃，超过 12 小时很少进食' }
        ]
      });
    }
    return { date, rabbitId: rabbit && rabbit.id, questions, switch: sw, arrival };
  }
  function isCompleteAnswers(questions, answers) {
    if (!answers || typeof answers !== 'object') return false;
    return (questions || []).every(q => q.options.some(o => o.value === answers[q.id]));
  }
  function describeAnswers(questions, answers) {
    const out = [];
    (questions || []).forEach(q => {
      const val = answers && answers[q.id];
      const op = q.options.find(o => o.value === val);
      if (op) out.push({ questionId: q.id, topic: q.topic, title: q.title, value: op.value, label: op.label });
    });
    return out;
  }

  /* ---------- 次日照护建议引擎 ---------- */
  const TONE_META = {
    urgent: { label: '优先就医', badge: '立即处理', icon: 'alert' },
    watch: { label: '明天重点观察', badge: '先稳住', icon: 'clock' },
    good: { label: '按计划继续', badge: '状态不错', icon: 'sparkle' }
  };
  const EMERGENCY = {
    hay: ['none'], poop: ['diarrhea', 'gas'], energy: ['lethargic']
  };
  const WATCH = {
    hay: ['some', 'little'], pellets: ['extra', 'left', 'refuse'],
    pickiness: ['hay_fussy', 'waiting_pellet', 'treat_beg', 'new_food_refuse'],
    poop: ['small_dry', 'soft'], water: ['less', 'more'], energy: ['quiet'],
    switch: ['picky', 'soft', 'refuse_new', 'not_fed'], home: ['shy', 'eating_less']
  };
  const TONE_ORDER = { danger: 0, warn: 1, info: 2, good: 3 };

  function buildNextDayPlan(state, rabbit, date, answers) {
    date = date || L.todayISO();
    answers = answers || {};
    const qData = buildDailyQuestionnaire(state, rabbit, date);
    const questionMap = {};
    qData.questions.forEach(q => { questionMap[q.id] = q; });
    const flagList = [];
    qData.questions.forEach(q => {
      const val = answers[q.id];
      const op = q.options.find(o => o.value === val);
      if (op) flagList.push({ questionId: q.id, topic: q.topic, value: val, label: op.label, emergency: !!op.emergency });
    });
    const emergencyFlags = flagList.filter(f => f.emergency);
    const urgent = emergencyFlags.length > 0;
    const isWatch = f => !f.emergency && (WATCH[f.questionId] || []).includes(f.value);
    let hasWatch = flagList.some(isWatch);
    const triggerText = flags => flags.map(f => f.topic + '：' + f.label).join('；');
    const items = [];
    const add = (id, kicker, tone, icon, title, text, extra) => { items.push(Object.assign({ id, kicker, tone, icon, title, text }, extra || {})); };

    const stage = L.rabbitStage(rabbit, date);
    const young = stage.id === 'young';
    const wa = L.weightAnalysis(state.weights || [], rabbit, date);

    if (urgent) {
      add('vet', '优先处理', 'danger', 'alert', '先联系异宠医生，不要等到明天',
        '出现急症信号：' + triggerText(emergencyFlags) + '。请不要等到明天，立刻联系异宠医院并尽快出发。不要强行灌食或灌水，也不要自行喂药；带上体重曲线和便便照片。',
        { triggers: emergencyFlags });
      add('vet-next', '等医生评估后', 'warn', 'shield', '先不要自行调整食谱',
        '等医生评估后再决定明天怎么吃，以医嘱为准。不要用兔粮、零食或水果哄它吃；记录进食、饮水、便便和精神，就诊时带上近两周体重曲线。',
        { triggers: emergencyFlags });
    } else {
      /* 1. 牧草 */
      const hay = answers.hay;
      if (hay === 'all') {
        add('hay', '牧草', 'good', 'wheat', '明天牧草照旧无限量',
          '继续保持全天有草，挑掉踩湿、枯黄的草。不用因为今天吃得好就额外加兔粮或零食。');
      } else if (hay === 'some') {
        hasWatch = true;
        add('hay', '牧草', 'warn', 'wheat', '明天先把草补足，再谈其他',
          '把剩草换成新鲜干草，草架添满；先不添零食、不加兔粮。连续两天只吃一半，或便便变小、精神变差，请联系异宠医生。');
      } else if (hay === 'little') {
        hasWatch = true;
        add('hay', '牧草', 'warn', 'wheat', '明天先查草、收回配角，不靠零食哄吃',
          (young ? '幼兔正在长身体，不要自行减少兔粮；先暂停所有零食，提供充足牧草和清水。' : '先暂停所有零食；成兔且体重没有下降时，可把兔粮在建议量基础上先减约 1/4，分早晚少量给。') +
          '检查草是否受潮、有异味或粉尘，留意流涎或咀嚼变慢；若 12 小时内几乎不吃不喝或无便，请立即就医。');
      }

      /* 2. 兔粮 */
      const pellets = answers.pellets;
      if (pellets === 'normal') {
        add('pellets', '兔粮', 'good', 'bowl', '明天兔粮按量，不再加餐',
          '按 ' + (young ? '包装或医生建议的幼兔量分次给' : '今天建议的每日总量分早晚两次给') + '，吃完不补。先放牧草，再给兔粮，不用零食占配额。');
      } else if (pellets === 'extra') {
        hasWatch = true;
        add('pellets', '兔粮', 'warn', 'bowl', '明天把兔粮和零食收回正轨',
          '称好每日建议量，分早晚给，吃完不补；至少停 3 天所有零食（幼兔不喂零食）。讨食时用草或陪伴转移注意力。');
      } else if (pellets === 'left') {
        hasWatch = true;
        add('pellets', '兔粮', 'warn', 'bowl', '明天兔粮先别加量，先找剩粮的原因',
          (young ? '幼兔别自行减粮，先确认颗粒新鲜，留意吃草变慢或精神变差；建议咨询医生。' : '先暂停零食；成兔体重没降时，可把兔粮减约 1/4 观察一天。') +
          '检查颗粒是否受潮变质，留意流涎、进食变慢或只挑小颗粒等牙齿不适信号。');
      } else if (pellets === 'refuse') {
        hasWatch = true;
        add('pellets', '兔粮', 'warn', 'bowl', '明天不靠零食哄吃，先排查是否不舒服',
          '如果只是不爱兔粮，但吃草、精神和便便正常：先暂停零食，换新鲜干燥的颗粒并检查是否变质。若连平常爱吃的也拒绝，或伴软便、腹痛，超过 12–24 小时明显少吃，请尽快联系异宠医生。');
      }

      /* 3. 挑食与行为 */
      const picky = answers.pickiness;
      if (picky === 'hay_fussy') {
        hasWatch = true;
        add('picky', '挑食应对', 'warn', 'leaf', '挑叶不吃茎：明天少量多次补新草',
          '把枯黄、踩湿的草挑掉，少量多次添新鲜提摩西草。可混一点不同批次或剪短长茎，不用兔粮、零食或水果拌草。长期只挑叶、剩大量草茎并掉重，请查牙齿。');
      } else if (picky === 'waiting_pellet') {
        hasWatch = true;
        add('picky', '挑食应对', 'warn', 'clock', '先吃草，再等兔粮：明天别提前开饭',
          '早晚先添草，等它开始吃草后再按量给兔粮。不要因为它等粮就提前加餐，也别把兔粮撒在草上；两餐之间草架保持有草，暂停零食。');
      } else if (picky === 'treat_beg') {
        hasWatch = true;
        add('picky', '挑食应对', 'warn', 'heart', '零食暂停，不奖励讨要行为',
          '从明天起至少 3 天不喂任何零食（幼兔不喂）。家人统一口径不偷喂；讨食时用抚摸、草玩具或安全放风转移注意力。');
      } else if (picky === 'new_food_refuse') {
        hasWatch = true;
        add('picky', '挑食应对', 'warn', 'swap', '对新食物戒备：明天退一步，不强迫',
          '如果正在换粮，明天维持今天这一档或退回上一档 2–3 天，不要提高新粮比例。确认新粮干燥、没变质，别用零食或额外旧粮补偿。拒绝所有食物请按急症处理。');
      }

      /* 4. 换粮阶段 */
      const sw = qData.switch;
      const swAnswer = answers.switch;
      if (sw && swAnswer) {
        const rec = sw.record;
        const nextP = switchProgress(rec, L.addDaysISO(date, 1));
        if (swAnswer === 'smooth') {
          if (sw.completed || !nextP) {
            add('switch', '换粮', 'good', 'swap', '换粮计划已完成，明天起稳住全量新粮',
              '明天起全部用新粮，定时定量、不额外加餐。接下来 2–3 天继续看便便、食欲和饮水，稳定一周后再考虑新食物。');
          } else if (nextP.pctNew === sw.pctNew) {
            add('switch', '换粮', 'info', 'swap', '明天保持 ' + sw.pctNew + '% 新粮，不急着加比例',
              '按计划明天仍是新粮 ' + sw.pctNew + '% + 旧粮 ' + sw.pctOld + '%，每日总量按比例分早晚拌匀。便便和食欲稳定就继续；软便、剩粮或挑新粮，就停在当前比例观察。');
          } else {
            add('switch', '换粮', 'info', 'swap', '明天按计划把新粮提到 ' + nextP.pctNew + '%',
              '明天用新粮 ' + nextP.pctNew + '% + 旧粮 ' + nextP.pctOld + '%，按每日总量换算后分早晚拌匀。不要额外加餐；若软便、剩粮或挑新粮，退回今天的 ' + sw.pctNew + '% 观察 1–2 天。');
          }
        } else if (swAnswer === 'picky') {
          hasWatch = true;
          add('switch', '换粮', 'warn', 'swap', '换粮挑新粮：明天先不提比例',
            '明天维持今天的 ' + sw.pctNew + '% 新粮，或退回上一档 ' + sw.previousPct + '%，连喂 2–3 天；新旧颗粒混匀，别用零食或额外旧粮补偿。吃草和便便正常，就多给它一点时间。');
        } else if (swAnswer === 'soft') {
          hasWatch = true;
          add('switch', '换粮', 'warn', 'swap', '换粮后便便变软：明天退回上一档',
            '先暂停加量，退回上一档约 ' + sw.previousPct + '% 新粮（第一天可先全部回到旧粮 1–2 天），暂停零食和新蔬菜，草和水不限量。软便超过 24 小时、变成水样或伴不吃、腹胀，请尽快就医。');
        } else if (swAnswer === 'refuse_new') {
          hasWatch = true;
          add('switch', '换粮', 'warn', 'swap', '新粮几乎没动：明天先退回去，不强迫',
            '明天退回上一档或先用旧粮，不强迫吃新粮；确认新粮干燥无霉味，并与旧粮充分混匀。若连旧粮和草都不吃，或超过 12 小时无便、精神差，请立即就医，别用零食哄。');
        } else if (swAnswer === 'not_fed') {
          hasWatch = true;
          add('switch', '换粮', 'warn', 'swap', '今天漏了一餐：明天接着原档喂，不要跳级',
            '明天按今天原定的 ' + sw.pctNew + '% 新粮比例继续，不要因为漏了一天就直接加量；便便和食欲稳定 1–2 天后再按计划往上走。');
        }
      }

      /* 5. 便便 */
      const poop = answers.poop;
      if (poop === 'small_dry') {
        hasWatch = true;
        add('poop', '便便', 'warn', 'health', '便便偏小偏干：明天先把草和水补上',
          '暂停所有零食，成兔兔粮不要增加，可先减约 1/4（幼兔、掉重或病兔先问医生）；换新鲜饮水，草架添满，鼓励活动。便便持续变小变少，或不吃、腹痛、磨牙，立即就医。');
      } else if (poop === 'soft') {
        hasWatch = true;
        add('poop', '便便', 'warn', 'health', '便便偏软：明天减负，不加新食物',
          '暂停所有零食、水果和新蔬菜。成兔体重稳定时，兔粮可减约 1/4（幼兔、掉重或病兔先问医生），草和水不限量。若在换粮，退回上一档；软便超过 24 小时或伴随不吃、腹胀，及时就医。');
      }

      /* 6. 饮水 */
      const water = answers.water;
      if (water === 'less') {
        hasWatch = true;
        add('water', '饮水', 'warn', 'droplet', '喝得少了：明天先检查水碗和水嘴',
          '一早换上新鲜饮水，刷洗水碗；检查水瓶滚珠是否卡住，可多放一处水碗。平时吃菜的，可给少量洗净沥干的习惯绿叶菜，不加果汁、糖或零食。若同时吃草少、尿少或精神差，请联系医生。');
      } else if (water === 'more') {
        hasWatch = true;
        add('water', '饮水', 'info', 'droplet', '喝得多了：明天继续记录尿量和体重',
          '清水不限量，记录大约喝了多少、尿团是否变大变多。天热或吃干草多时偶尔增加可先观察；若连续几天多饮多尿、体重下降，或尿色、气味异常，请预约异宠医生。');
      } else if (water === 'not_sure') {
        add('water', '饮水', 'info', 'droplet', '明天顺手看一眼水碗',
          '不用强迫喝水，每天换新水、刷水碗，顺手留意水位和尿团大小。连续几天喝得很少或尿量明显变化，再咨询医生。');
      } else if (water === 'normal') {
        add('water', '饮水', 'good', 'droplet', '明天清水照常不限量',
          '每天换新鲜饮水并刷水碗。不用加果汁、牛奶或甜味饮品；继续留意水位和尿团大小。');
      }

      /* 7. 精神 */
      const energy = answers.energy;
      if (energy === 'active') {
        add('energy', '精神', 'good', 'heart', '精神不错，明天保持作息和陪伴',
          '保持安静、温度适宜，给它一点活动时间。主动讨食时用牧草或抚摸回应，不用零食奖励。');
      } else if (energy === 'quiet') {
        hasWatch = true;
        add('energy', '精神', 'warn', 'heart', '比平时安静：明天多观察，但不强行打扰',
          '保持环境安静、温度适宜，不要强行抱或逗。明早看它是否主动吃草、便便是否正常；若 12 小时内没恢复，或吃喝减少、便便变小、腹部不适、呼吸异常，请尽快联系异宠医生。');
      }

      /* 8. 到家适应 */
      const home = answers.home;
      const homeAllowed = qData.questions.some(q => q.id === 'home');
      if (homeAllowed && home === 'settled') {
        add('home', '到家适应', 'good', 'home', '到家第 ' + qData.arrival.days + ' 天：先稳住环境，不急着换新',
          '这一周先保持现在的食谱、环境和作息：不换粮、不试新蔬果，也别频繁抱或邀请很多朋友。每天看吃草、便便和精神，等它放松后再慢慢增加互动。');
      } else if (homeAllowed && home === 'shy') {
        hasWatch = true;
        add('home', '到家适应', 'warn', 'home', '还有点紧张：明天给它一个能躲的地方',
          '刚到新家躲起来、吃得少很常见。放在安静、温度适宜处，给足牧草和躲藏处，不要强行抱或追着喂。超过 12 小时几乎不吃不喝或无便，或有软便、腹胀，请尽快联系异宠医生。');
      } else if (homeAllowed && home === 'eating_less') {
        hasWatch = true;
        add('home', '到家适应', 'warn', 'home', '到家后吃得很少：明天先减少打扰，并设好就医警戒线',
          '明天保持安静，把熟悉的旧粮和充足牧草放在它容易找到的地方，不要强行抱或灌食。如果已经超过 12 小时几乎不吃、没有便便，或精神沉郁、腹部不适，请尽快联系异宠医生。');
      }
    }

    /* 9. 体重数据：无论是否急症，都让趋势成为次日照护的一部分。 */
    if (!urgent && !wa.hasData) {
      add('weight', '体重数据', 'info', 'weight', '先为明天建立一条体重基线',
        '还没有体重记录，先无法结合趋势。明天固定时间称一次并记下（如早晨进食前），之后每周同一时间复称。');
    } else if (!urgent && !wa.prev) {
      add('weight', '体重数据', 'info', 'weight', '第一条基线已记下，明天还不用下结论',
        '只有一条记录不能说明趋势。继续每周或每两周同一时间称重，等有 2–3 次记录后再看方向；明天按日常节奏喂即可。');
    } else if (!urgent && wa.prev && wa.status === 'loss') {
      hasWatch = true;
      add('weight', '体重数据', 'warn', 'trendDown', '最近体重在下降：明天别自行减粮，先预约评估',
        '最近一次 ' + L.monthDay(wa.latest.date) + ' 的体重比 ' + L.monthDay(wa.prev.date) + ' 下降了约 ' + Math.abs(wa.changePct).toFixed(1) + '%。明天保证草和水，记录吃草、便便和精神；不要用零食补热量，也不要自行加兔粮。持续或明显掉重请尽快预约异宠医生。');
    } else if (!urgent && wa.prev && (wa.status === 'gain' || wa.status === 'growing')) {
      if (young) {
        add('weight', '体重数据', 'good', 'trendUp', '正在长身体：体重稳步上升是好信号',
          '最近一次 ' + L.monthDay(wa.latest.date) + ' 较 ' + L.monthDay(wa.prev.date) + ' 增加约 ' + Math.abs(wa.changePct).toFixed(1) + '%。继续每周同一时间称重，看曲线是否平稳向上；若突然掉重或连续几周不增长，再咨询医生。');
      } else {
        hasWatch = true;
        add('weight', '体重数据', 'warn', 'trendUp', '最近体重上升较快：明天先收紧零食和兔粮',
          '最近一次 ' + L.monthDay(wa.latest.date) + ' 较 ' + L.monthDay(wa.prev.date) + ' 增加约 ' + Math.abs(wa.changePct).toFixed(1) + '%。明天暂停零食，兔粮不加量，草和水不限量，多活动。持续上升或不确定体况，请咨询异宠医生。');
      }
    } else if (!urgent && wa.status === 'steady' && wa.latest) {
      add('weight', '体重数据', 'good', 'weight', '体重趋势平稳，明天按当前节奏就好',
        '最近一次记录是 ' + L.monthDay(wa.latest.date) + ' 的 ' + Number(wa.latest.weightKg).toFixed(2) + ' kg，趋势平稳。继续每 1–2 周同一时间复称，不用为单次小波动加餐。');
    }

    if (!urgent && !items.length) {
      add('baseline', '明天', 'good', 'sparkle', '按今天的节奏继续', '保持牧草不限量、清水每日更换，兔粮定时定量，继续记录便便和体重。');
    }
    items.sort((a, b) => (TONE_ORDER[a.tone] - TONE_ORDER[b.tone]));

    let tone = 'good';
    if (urgent) tone = 'urgent';
    else if (hasWatch || items.some(it => it.tone === 'warn')) tone = 'watch';
    const headline = tone === 'urgent' ? '先别调整食谱，尽快联系异宠医生'
      : tone === 'watch' ? '明天先稳住，不急着加量或换新'
        : '今天的节奏不错，明天按计划稳稳继续';
    const summary = tone === 'urgent' ? '先处理需要立刻就医的信号；下面的建议不替代面诊、检查和治疗。'
      : tone === 'watch' ? '苜苜按今天的回答和体重，整理出明天先做什么。'
        : '今天的回答和体重都不错，明天照常照顾就好。';
    const meta = TONE_META[tone];
    return {
      fromDate: date, forDate: L.addDaysISO(date, 1), tone, toneLabel: meta.label, badge: meta.badge,
      urgent, headline, summary, items, flags: flagList,
      answerCount: flagList.length,
      disclaimer: '建议根据今天的回答、体重记录与科普喂养原则生成，不能诊断疾病，也不能替代异宠医生的面诊。症状加重或拿不准，请及时就医。'
    };
  }

  return {
    SWITCH_DAYS, SWITCH_SCHEDULES, SWITCH_LABELS, TONE_META,
    scheduleForDays, arrivalMilestone, switchProgress, activeSwitch, validateSwitchInput,
    buildDailyQuestionnaire, isCompleteAnswers, describeAnswers,
    buildNextDayPlan
  };
});
