# 架构说明 · 苜苜 v1.5.2

> 目标不是先堆一套重后端，而是把「领域逻辑、内容数据、存储、界面」分开，让当前静态版足够可靠，也让以后接云端、小程序、APP 与多物种时有清楚的落点。

## 1. 设计原则

1. **本地优先（Local-first）**：v1.3 的所有用户数据（包括本机账号、问卷回答、换粮计划与每日温度）只存在浏览器；没有网络也能打开上次缓存的应用并编辑记录，导出备份就是完整迁移手段。唯一的联网动作是用户主动点「当地天气」时向 Open-Meteo 请求当日天气。
2. **领域逻辑与 DOM 分离**：`assets/js/logic.js`、`assets/js/coach.js` 与 `assets/js/climate.js` 都不依赖 DOM，可在 Node 中直接测试；未来小程序/云端同构校验可复用，而不是在页面事件里重写一套公式。`coach.js` 只依赖 `logic.js` 的日期与体重函数；`climate.js` 只做温度分档、输入校验、天气解析与记录整理，是第三层独立纯领域模块。
3. **科普知识与交互分离**：`assets/js/data.js` 是纯数据字典，便于同行审校、版本化管理与后续内容 CMS 迁移。
4. **渐进增强**：没有 JavaScript 以外的框架构建要求；通知权限/Service Worker 不可用时降级为页面内功能，不清空数据。
5. **诚实边界**：界面明确标注科普参考、非诊断、页面提醒非后台推送；不制造「医疗级 AI 诊断」的错觉。

## 2. 运行时分层

```text
┌──────────────────────────────────────────────────────────┐
│ index.html  +  docs/screenshots（仅文档）                  │
│ 语义化壳层、视图容器 #app、弹窗根 #modalRoot/#lightboxRoot  │
└───────────────────────┬──────────────────────────────────┘
                        │
┌───────────────────────▼──────────────────────────────────┐
│ assets/js/app.js（状态 → 纯字符串渲染 → 事件委托）           │
│ 路由 hash、当前兔兔、弹窗/大图、模板、IndexedDB 媒体同步、     │
│ 提醒轮询、JSON 导入导出、通知权限                            │
└───────────────┬──────────────────────┬───────────────────┘
                │ 读取常量/知识库        │ 调用纯函数
┌───────────────▼───────────┐ ┌────────▼─────────────────┐
│ assets/js/data.js         │ │ assets/js/logic.js       │
│ BunnyData（科普内容）       │ │ BunnyLogic（纯 JS 领域层）│
└───────────────────────────┘ └──────────────────────────┘
                │
┌───────────────▼──────────────────────────────────────────┐
│ 浏览器持久化：localStorage（结构数据）+ IndexedDB（媒体）  │
│ 可选 PWA 层：manifest.webmanifest + sw.js（预缓存/离线回退）│
└──────────────────────────────────────────────────────────┘
```

`coach.js` 加载顺序在 `logic.js` 之后、`app.js` 之前，用 `BunnyCoach` 暴露无 DOM 的换粮、问卷与次日照护规则；`climate.js` 紧随其后，用 `BunnyClimate` 提供温度分档、天气解析、记录规范化与可注入 fetch 的 Open-Meteo 请求；`auth.js` 在 `app.js` 之前，用 `BunnyAuth` 提供无 DOM 的本机账号与密码摘要；`icons.js` 只提供内联 SVG path，避免图片图标请求与字体依赖。视觉由 `styles.css`（结构） + `theme-v2.css`（黄粉奶油主题覆盖）组成，两套样式与字体栈均本地化；页面不加载 CDN 或外部字体。

## 3. 数据模型（state version 3）

游客状态的键为 `localStorage["mumu-rabbit-care-v1"]`；登录账号的键为 `localStorage["mumu-rabbit-care-v1:user:<id>"]`。两者保存同一种可 JSON 序列化的状态（v1.3 结构版本升为 3，仅新增按日保存的 `climateLogs`）：

```js
{
  version: 3,
  activeRabbitId: "nuomi",
  rabbits: [{
    id, name, breed, sex, neutered, birthday, arrivalDate /* 选填；不晚于今天，当天算第 1 天 */,
    coat, favor, note, theme, createdAt
  }],
  weights: [{
    id, rabbitId, date /* YYYY-MM-DD */, weightKg, note, createdAt
  }],
  reminders: [{
    id, rabbitId, time /* HH:MM */, title, type, repeat /* daily|weekdays|weekend */,
    enabled, note
  }],
  reminderLogs: { /* 提醒到点已触发去重记录 */ },
  checkins: { /* 按兔兔 + 日期 + 清单项记录今日照护打卡 */ },
  foods: [{
    id, name, brand, target /* adult|young 等 */, ingredients /* 原始配料字符串 */,
    fiber, protein, fat, calcium, note, createdAt
  }],
  album: [{
    id, rabbitId, date, title, text, tags: [], img /* 示例图路径或媒体 key */,
    createdAt, mediaKey? /* 上传照片引用 IndexedDB 的键 */
  }],
  foodSwitches: [{
    id, rabbitId, oldFoodId?, newFoodId?, oldName, newName, startDate, days /* 7|10|14 */,
    note?, createdAt, endedAt? /* 空串=仍进行中 */
  }],
  dailyChecks: [{
    id, rabbitId, date /* YYYY-MM-DD，一只兔每天一条 */, answers /* key -> 选项 key */,
    note?, createdAt, updatedAt
  }],
  climateLogs: [{
    date /* YYYY-MM-DD，按户每天一条；温度是环境数据，不绑定某只兔 */,
    tempC /* -20..50，最多 1 位小数 */, humidity /* 0..100 整数或 null */,
    source /* 'manual' | 'weather' */, place /* ≤40 字，如 室内 / 当地天气 */,
    tMin, tMax, apparentC /* 天气来源的当日最低/最高/体感，可为 null */,
    updatedAt
  }],
  settings: { notifications: true }
}
```

补充约定：

- `localStorage["mumu-welcomed-v1"]` 是 v1.0 欢迎页的旧标记；v1.2 改为登录门（`#authRoot`）与「先以游客身份看看」入口，不再依赖该标记，也无需迁移旧数据。
- 上传照片的 IndexedDB 数据库按归属隔离：游客为 `mumu-rabbit-care`，账号为 `mumu-rabbit-care:user-<id>`；对象仓库均为 `media`，键为 `mediaKey`，值为 `data:image/jpeg;base64,...`。`app.js` 内存对象 `media` 是运行时缓存，进入某个归属空间时由 `loadMediaFromDb()` 载入；`switchOwnerData(owner)` 会清空内存缓存并在安全时机关闭旧数据库连接。
- 上传文件先校验类型/大小，再经 Canvas 压缩：长边最多 1400px、初始 JPEG 质量 0.84、数据 URL 超过约 1.8MB 时逐步降低质量（最低 0.5），尽量减少本地配额压力。
- 示例插画记录直接引用 `assets/img/album-*.svg` 路径，不占 IndexedDB；上传记录使用 `mediaKey`。导出备份会把两类图片都规范成可迁移的数据内嵌。
- 相册的删除同时移除 IndexedDB 中对应媒体；导入备份则先按校验后的数据写入媒体仓库并替换状态。照片读写失败时回退到会话内存并提示用户导出。
- 提醒重复：`daily` 每天、`weekdays` 周一至周五、`weekend` 周六周日。每日打卡以本地日历日区分，避免 UTC 偏移。
- `foodSwitches` 按兔兔隔离；同一只兔兔最多一份活跃计划（`!endedAt` 且 `startDate <= 日期 <= 结束日`）。计划只改变问卷追加题与次日建议，不直接修改每日喂养的基础估算。
- `dailyChecks` 的 `answers` 保存问卷选项 key；题面由 `buildDailyQuestionnaire(state, rabbit, date)` 按当前状态动态生成，因此换粮计划/到家 14 天状态会改变题数（6 + 换粮 1 + 初到家 1）。已保存答案不需要保存整份题面。
- `arrivalDate` 是兔兔进入家庭的日子，不是生日；相伴天数使用本地日历日差 + 1（到家当天=第 1 天）；界面与导入校验都不允许晚于今天。
- `climateLogs` 是**按户共享**的每日环境记录（不属于某只兔）；同一天再次保存会替换旧记录而不是追加。默认是手动室温；使用当地天气时写入 `source:'weather'`，同时保留坐标解析出的最高/最低温、体感与湿度。温度只做日常照护分档，不用于诊断发热；室温以兔兔实际活动区域为准。

### 3.1 备份与校验边界

`BunnyLogic.validateBackup(data)` 是导入入口的守卫，不接受任意结构：

- 必须是对象，`rabbits` 非空，每只兔兔有合法 id/name；备份版本不能高于当前 `APP_VERSION`（当前为 3；未来版本拒绝导入，避免截断新字段）。v1 旧备份可读入并升级到最新结构：`arrivalDate` 默认空，换粮/问卷/温度集合默认空；v2 备份会保留原字段并补 `climateLogs`。
- 按 `rabbitId`/类型清理体重、提醒、兔粮、相册数组；丢弃无法解析的条目，而不是把坏数据直接灌入状态。
- `foodSwitches` 校验合法日期/周期与所属兔兔；`dailyChecks` 校验日期、答案对象与键名。导出包含这两个集合，`summary` 也返回计数。
- `climateLogs` 只保留合法日期、有限数值、-20..50°C 范围与有效湿度；重复日期按最后一项去重并倒序。`summary.climateDays` 会显示记录天数，旧备份缺失该集合时不会报错。
- 图片只接受 `data:image/(png|jpeg|webp|gif);base64,...` 白名单与示例图路径；导入前在 UI 展示摘要并二次确认覆盖。
- 导入导出的测试在 `tests/logic.test.cjs` 中覆盖合法导入、坏条目剔除、未来版本拒绝、空档案拒绝。

**迁移现状**：`APP_VERSION=3`；旧 v1/v2 备份由 `validateBackup` 白名单补齐为当前结构并标记 version 3（不新增单独 migration 文件）。当后续新增云同步、多物种等结构变更时，应建立 `migrations[from→to]` 并在读取与导入时串行执行，禁止直接修改旧状态形状。

### 3.2 v1.2 本机账号与数据隔离

- `BunnyAuth` 是独立、无 DOM、可在 Node 单测的模块。账号集合存 `localStorage["mumu-auth-accounts-v1"]`；每条含 `id`、`name`、随机 16 字节盐 `salt`、PBKDF2-SHA-256 派生的 `hash`（默认 180,000 次迭代，256 bit）与创建时间，不保存明文密码。校验用常量时间比较。
- 会话存 `mumu-auth-session-v1`：勾选「记住我」写 `localStorage`（30 天过期），否则只写 `sessionStorage`。`currentUser()` 会校验会话过期时间与账号是否仍存在。`ownerKey()` 返回 `user:<id>` 或 `guest`，应用据此选择状态键与照片数据库。
- 登录门状态在 `app.js` 内：`showAuth()` 渲染登录/注册/游客入口，`enterUser(user)` / `enterGuest()` 调用 `switchOwnerData(owner)` 后载入该空间；`renderAuthScreen()` 是纯字符串模板，事件仍走全局委托。注册成功默认进入空白账号空间，不复制游客/其他账号数据。
- 安全边界诚实说明：这是同设备多用户隔离，不是服务端鉴权；拥有浏览器调试权限的人可能读取摘要后离线尝试密码。忘记密码无法找回。`deleteUser(id,password)` 只在单测层提供，未暴露界面；它目前只删账号并清会话，不级联删除该账号的 `localStorage` 状态与 IndexedDB 照片——后续做「注销并删除全部数据」时必须补上显式确认、两处清理与备份导出。

### 3.3 v1.3 每日温度与可选天气

- `climate.js` 通过 UMD 暴露 `window.BunnyClimate`，无 DOM 依赖。`validateReading(tempInput, humidityInput)` 校验手填数据（-20..50°C，最多一位小数；湿度 0..100 可选）；`analyzeTemperature(tempC, humidity)` 返回 `level/tone/label/title/tip/humidityNote`：15–22°C 舒适，23–<28°C 偏暖，28–<30°C 注意防暑，≥30°C 高温危险，10–<15°C 偏凉，<10°C 注意保暖。高湿（≥80%）与闷热并存时建议通风除湿；高温干燥时提醒保证饮水。
- `normalizeLog/upsertLog/recentLogs` 负责按日去重、倒序与近 N 天窗口；`weatherInfo(code)` 把 WMO 天气代码映射成中文标签；`buildWeatherURL(lat,lon)` 仅请求当日当前温度、体感、湿度、天气代码及当日最高/最低温（Open-Meteo，`timezone=auto`），`parseWeather` 做容错解析，`fetchWeather(lat,lon,fetchImpl)` 可注入 fetch 做单测。
- `app.js` 在「今日照护」渲染 `#today` 内的温度卡（不是新路由）：无记录时显示「记录温度」与「当地天气」；有记录时显示大号温度、状态、简短建议、湿度/来源与近期温度。`openClimateModal()` 的 `#climate-form` 保存手动温度；定位/联网失败时显示中文提示并保持手动输入可用。「更新今日温度」复用同一模态框。
- `sw.js` 的 `VERSION=v1.5.2`，`CORE_ASSETS` 共 28 项（含 `./assets/js/climate.js` 与 `./assets/img/hero-garden.svg`）；`index.html` 缓存参数为 `?v=1.5.2`。

## 4. 领域函数地图

| 模块 | 关键入口 | 说明 |
| --- | --- | --- |
| 日期工具 | `toISO/fromISO/isValidISO/addDaysISO/daysBetween/...` | 严格日历日校验（含 2 月/闰年）；避免只做 `Date.parse` 导致 `2026-02-30` 被滚到 March |
| 年龄阶段 | `ageMonths`, `rabbitStage` | <6 月幼兔、6–12 月青年、1–5 岁成年、≥5 岁老年；无效生日按成年保守展示并标记 `months:null` |
| 体重 | `sortedWeights`, `latestWeight`, `weightAnalysis` | 有效记录按日期排序；最新与前一条相隔目标≥14天的记录比较；按成长阶段判断「正在长大/平稳/需留意/增长较快」，只有一条记录时只建基线 |
| 喂养 | `pelletReference`, `feedingGuide` | 按体重查表（1kg/2kg→1/8杯15g，3kg→1/4杯30g，4–5kg→1/2杯60g，6–7kg→3/4杯90g；>7kg 提示咨询医生）；与牧草/蔬菜/水/兔粮比例及阶段细节合成方案 |
| 兔粮 | `splitIngredients`, `analyzeFood` | 拆分中英文/顿号/逗号配料；粗纤维等指标按公开兔粮营养参考打分，输出 0–100、等级、优缺点、未知项与建议；不是实验室检测 |
| 健康分诊 | `triage` | 依据选中症状的最高紧急级别汇总：立即就医 / 尽快联系医生 / 居家观察并列出红旗；急救建议优先，不输出确定诊断或药名剂量 |
| 提醒 | `isReminderOnDay`, `sortReminders`, `reminderDue`, `isReminderDone`, `nextReminder`, `remindersToday` | 按兔兔/重复日/启用状态计算到期，下一次提醒含跨日逻辑；`reminderLogs` 做同一时刻去重 |
| 打卡/贴士 | `checkinKey`, `isChecked`, `checkinProgress`, `dailyTip` | 按日期与当前兔兔存储；每日贴士按日稳定轮换 |
| 备份 | `validateBackup` | 结构清理、白名单、摘要计数与错误提示 |
| 换粮/相伴（coach） | `scheduleForDays`, `switchProgress`, `activeSwitch`, `validateSwitchInput`, `arrivalMilestone` | 三档 7/10/14 天日程逐日递增、最后一天 100%；按开始日/结束日计算档位与天数；到家相伴天数含里程碑（第 1、7、14、30、100…天） |
| 每日问卷（coach） | `buildDailyQuestionnaire`, `isCompleteAnswers`, `describeAnswers` | 按兔兔状态动态出题（6 核心 + 换粮/初到家追加）；校验完整作答并把答案 key 映射成可读文本 |
| 次日照护（coach） | `buildNextDayPlan(state, rabbit, date, answers)` | 规则引擎按当天回答优先级生成次日照护卡与总结；急症信号最高优先；综合阶段/体重趋势/到家初期/换粮进度；不诊断、不开药 |
| 每日温度（climate） | `validateReading`, `analyzeTemperature`, `normalizeLog`, `upsertLog`, `recentLogs`, `weatherInfo`, `buildWeatherURL`, `parseWeather`, `fetchWeather` | 手填校验、温湿度分档建议、按日去重与近 7 天整理、WMO 天气映射、Open-Meteo 解析与可注入联网；不输出医疗诊断 |

`logic.js` 同时用 CommonJS（`module.exports`）和浏览器全局 `window.BunnyLogic` 暴露，因此 `node tests/logic.test.cjs` 可直接运行，没有构建或转译。

## 5. 应用层与交互约定

- 单页 hash 路由：`#/today`、`#/coach`、`#/weight`、`#/feeding`、`#/food`、`#/health`、`#/album`、`#/reminders`；切页关闭大图/弹窗并回到顶部。
- 全局事件委托（click/change/input/submit/keydown/error）绑定一次，避免每个视图重复绑定。表单是普通 HTML form + 自定义校验。
- 渲染函数输出可访问性属性（`aria-label`、`aria-current`、`role=dialog`、焦点圈等）；Esc 关弹窗/大图，Tab 在弹窗内循环；大图支持左右方向键切换；有「跳到主要内容」链接。
- 动效偏好：CSS 支持 `prefers-reduced-motion: reduce`；打印样式隐藏交互控件。
- 提醒轮询：每 12 秒检查一次到期项；到点显示页面内提示，若 `Notification.permission === "granted"` 则尝试系统通知；同一会话用 `sessionStorage` 去重。**它不是常驻后台进程**。
- 修改状态的统一路径：事件 → 校验 → 变更 `state` → `saveState()`（localStorage）→ `renderApp()` → `toast()`；涉及媒体时并行写 IndexedDB。
- 问卷与换粮交互：`app.js` 只负责渲染、表单校验与保存（`state.dailyChecks` / `state.foodSwitches`），题面、进度决策、建议文案全部调用 `BunnyCoach`。同一日期再次保存会替换旧 `dailyChecks`（不重复新增）；换粮模式的开始/调整/结束都写同一集合的 `foodSwitches`，保留历史。
- 温度交互：`openClimateModal()` 打开 `#climate-form`，`submitClimateForm()` 校验后写 `state.climateLogs`；`autoWeatherForToday()` 在任何定位或联网失败时 toast 并回到手动输入。渲染与计算逻辑在 `climateCardHTML()` / `BunnyClimate`，不把温度写进兔兔档案。

## 6. PWA 层

- `manifest.webmanifest`：`display: standalone`、粉色主题色 `#D8778C`、暖奶油背景 `#FFF8F1`、中文名称、192/512/maskable 图标与「每日问卷/记体重/喂养方案/成长相册」快捷方式；本地资源全部使用相对路径，便于部署到 GitHub Pages 项目子路径。v1.2 重绘了所有 PWA PNG 图标与 `favicon.svg`，统一为黄粉渐变奶油兔兔。
- `sw.js`：安装时 `cache.addAll(CORE_ASSETS)`（页面、脚本、样式、全部插画与图标），`skipWaiting`；激活时清掉旧 `mumu-precache-*`/`mumu-runtime-*` 缓存并 `clients.claim`。
- Fetch 策略：同源 GET 网络优先；成功响应写入 runtime 缓存，失败回退 runtime → 全局缓存 → 导航回退 `index.html` → 中文离线提示。`docs/` 与 `tests/` 不做拦截。这样在线总是拿到最新脚本，离线仍可用上次缓存。
- 注册条件：仅 `https:` 或 `localhost`/`127.0.0.1`，加载完成后注册 `./sw.js`，失败静默降级。当前 `VERSION = 'v1.5.2'`，预缓存 28 个核心资源，已加入 `assets/css/theme-v2.css`、`assets/js/climate.js`、`assets/js/auth.js`、首页花枝与新图标；后续改版发布时应递增 `VERSION` 以触发清理旧缓存。
- 已知未验证项：尚未做真实手机安装、离线断网切换的 E2E；当前已部署到 HTTPS 的 GitHub Pages，仍需在真机验收。PWA 图标与 manifest 资源已做语法/存在/HTTP 200 检查。

## 7. 无障碍与响应式

- v1.5 起导航始终在左：桌面为 250px 固定侧边栏，≤1080px 为 214px，≤860px 收为 68px（360px 宽为 62px）的图标栏；主内容在剩余宽度内单栏排布，不再出现底部导航。登录页为单卡居中，窄屏首页使用较小标题与纯色轻背景。
- v1.5.1 将首页右侧原先的白色大圆装饰换成 `assets/img/hero-garden.svg` 淡彩花枝；宽度 ≥1121px 时显示并为标题预留右侧空间，≤1120px 自动隐藏，只保留轻渐变背景。
- v1.5.2 将首页右侧改为动态 `.hero-peek` 速览小卡（由 `renderToday` 内联输出，无新数据字段）：显示今日清单完成数/总数、下一件喂养提醒与时间；状态随清单与提醒变化。`assets/img/hero-garden.svg` 改为卡片右上角的小装饰，宽屏（≥1121px）显示，≤1120px 隐藏。
- 已用浏览器自动检查 360×800、390×844、430×800、540×800、768×1024、861×800、900×800、1080×800、1280×800、1440×900 等典型视口的文档宽度、侧栏位置与活动导航，均无页面级横向溢出；体重曲线保留卡片内横向滚动。真实手机安装/触控与软键盘场景仍需在真机验收。
- 交互控件以原生 `<button>/<a>/<input>/<select>` 为基础，有可见焦点与 `aria-label`；图像有中文 alt；颜色不是唯一信息载体（状态有图标+文案）。
- 字体采用系统中文字体栈；v1.2 在 `theme-v2.css` 中为标题设置 `ui-rounded, "SF Pro Rounded", "PingFang SC", "Microsoft YaHei"` 一类圆润系统字体回退，不加载外部网络字体；如未来品牌升级需要字体文件，应自托管并子集化。

## 8. 扩展点与避免的陷阱

| 需求 | 现在可复用的 | 需要新增/改变 |
| --- | --- | --- |
| 云同步与账号 | v1.2 已有本机 `BunnyAuth`（账号、PBKDF2 摘要、会话、`ownerKey` 空间隔离）、`state` 序列化结构、`validateBackup`、纯逻辑函数 | 云端鉴权、数据库与行级权限、令牌刷新、账号找回、冲突合并/版本向量、离线同步队列、对象存储、隐私政策 |
| 微信小程序 | `data.js`、`logic.js`（先包成无 DOM 的 npm 包/CommonJS）、schema 设计 | 原生 WXML/WXSS 或 uni-app/Taro 重写视图层；小程序本地存储配额与 IndexedDB 不等价，需改为 wx storage/云存储；订阅消息需服务端 |
| iOS/Android APP | PWA 作为第一阶段可被 Capacitor 包装，或 RN/Flutter 重写壳层 | 若需真后台推送、健康数据、相机高级功能，需原生插件/服务端；App Store / Google Play 账号、签名、隐私清单、审核周期与费用 |
| 多宠物（猫狗鸟等） | 多档案/按 petId 隔离/相册/提醒/体重曲线框架 | 通用 `Pet` 模型、物种适配器、`species` 字段与迁移、按物种启用不同模块；营养/症状/疾病规则须逐物种由专业人员审校，不能套用兔子的 80% 牧草/15% 蔬菜/5% 兔粮或分诊红旗 |
| 内容 CMS/专家审校 | 数据已与逻辑解耦 | 带审核/版本/发布流程的 CMS，内容条目独立 ID 与修订记录；客户端缓存与内容回滚 |
| AI 配料 OCR / 智能问答 | 兔粮结构化的营养字段与评分 rubric | 图片预处理、OCR/LLM 服务密钥与成本控制、人工确认步骤、提示注入/越权/幻觉防护；诊断仍不得交给模型 |

### 多宠物的数据迁移草案（尚未实现）

1. 从 `version:1` 读入，执行 migration 到 `version:2`：`rabbits` → `pets`，每只增加 `species: "rabbit"`，`activeRabbitId` → `activePetId`；所有 `rabbitId` 外键列迁移为 `petId`（或保留兼容视图）。
2. 引入 `speciesProfiles`：
   - `rabbit`：沿用当前 stage、feedingGuide、weightAnalysis、triage 与内容库；
   - `dog` / `cat` / `bird` / `small-mammal`：各自注册 `lifeStages`、`feedingRules`、`weightInterpretation`、`symptomTriage`、`diseases`、`requiresHayModule` 等。
3. 视图按 `enabledModules` 条件渲染：没有牧草模块的物种不显示「喂草提醒」文案，改为该物种的喂食/换水/清洁提醒类型；全站默认文案从「兔兔」改为物种称谓。
4. 备份升级：`validateBackup` 接受 v2 与可迁移的 v1；导出总是最新版本，并保留迁移日志以便回滚。
5. 专业内容走独立审核与灰度开关；数据迁移与每个物种逻辑各配单测与演练。

## 9. 测试策略

- **单元/领域测试**：使用 `node:test` + `node:assert/strict`，不依赖测试框架包。`tests/logic.test.cjs` 含 15 个测试，覆盖日期、年龄阶段、体重趋势、喂养参考、成分评分、症状分诊、提醒、备份校验；`tests/coach.test.cjs` 含 14 个测试，覆盖换粮三档日程/进度/活跃计划/校验、相伴天数、动态问卷题目、急症优先、挑食/兔粮/便便/饮水/精神等次日建议、初到家适应、换粮耐受与不耐受、体重趋势进入计划、v1 备份升级；`tests/auth.test.cjs` 含 8 个测试，覆盖昵称与密码规则、加盐摘要不存明文、注册重名/确认密码、登录/退出、游客与多账号空间隔离、记住我、改昵称/改密码、凭密码删除账号；`tests/climate.test.cjs` 含 9 个测试，覆盖温度分档、湿度提示、手动输入校验、记录规范化/去重、近 7 天窗口、WMO 映射、请求 URL 与解析、模拟联网成功/失败、备份保留每日温度。合计 46 个。
- **静态检查**：`tests/static-check.cjs` 零依赖检查 manifest 图标与快捷方式、Service Worker 预缓存清单、`index.html` 本地引用与版本参数、全部 JavaScript 语法以及文档截图资产；另有静态服务器 MIME 检查。
- **手工冒烟（本机 Edge，1248×646）**：原有 7 页渲染、增删改核心记录、相册上传/大图/编辑、导入导出/恢复示例；v1.1 追加：完整填答每日问卷→生成次日建议→回到今日照护查看完成态；填写到家日看到相伴天数；开启经典 7 天换粮→问卷自动追加换粮题→修改回答选新粮挑出/吃得很慢→次日建议新增「换粮先不提比例」卡；v1.2 追加：登录页注册、错误密码拒绝、退出重登、双账号独立手账与相册空间、游客入口、刷新保持登录、黄粉主题与精简文案逐页复核；v1.3 追加：手动记录 22°C/55% 显示舒适、更新 31°C/70% 显示高温危险、改回 22°C 后刷新仍保留、定位不可用时提示并回到手动输入；v1.5 追加：新标签直接打开登录页检查单卡布局与无滚动条，390×646 手机视口检查左侧图标栏、标题换行、温度卡与卡片布局，并自动巡检多断点。浏览器中测试时产生的个人/测试数据不写入仓库。
- **后续自动化建议**：Playwright 在 Chromium/WebKit 上跑欢迎页→打卡→体重→相册上传（可用 1×1 PNG）→导出/导入，增加 375px/768px/1440px 视觉快照、离线模拟（`context.setOffline(true)`）、Lighthouse PWA 检查；这些需要引入 devDependencies，当前零依赖版未内置。

## 10. 官方约束与已知限制（请留意）

- 不是医疗器械/兽医诊断工具；未做临床验证、未做药敏/处方建议、未提供在线问诊。健康资料库是通用科普，不是针对某只兔子的个体化医嘱。
- 单机本地存储数据量有限（localStorage 通常约 5–10MB，浏览器配额不同）；照片压缩后写 IndexedDB 能存不少但非无限。大量原图、跨设备需要后端存储。
- 页面通知不保证后台送达；浏览器或系统勿扰/权限设置会影响展示。
- 时区直接使用设备本地日期；跨时区旅行/多设备时区不同可能导致「今天」不同，云同步阶段需要统一约定（建议以用户本地日键 + 时区偏移记录）。
- 每日问卷/次日建议是经单测的确定性科普规则，不采集额外数据、不调用模型；不能覆盖所有共病与个体差异。问卷页与建议卡均保留「不诊断、不替代面诊、急症先就医」声明；上线前仍需异宠兽医逐条审校。
- 还没有浏览器端到端自动化或 CI；每次发布前在本地运行 46 项领域测试与 `tests/static-check.cjs` 静态检查。PWA 安装、离线与真机交互仍需真实设备验收；已有测试与手工验证证据见 README。
- 本机账号不是云端安全方案：可离线尝试猜密码，忘记密码无法找回；清理浏览器数据或换设备会丢失账号与手账。若进入云端阶段，应迁移到服务端鉴权与 HTTPS，不把本地摘要方案直接当作线上登录。
- 示例档案数据按当天动态生成，因此不同日期截图/体验时日期会变化属预期行为。
