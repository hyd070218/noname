# 定制层：十周年体验增强

本 fork（hyd070218/decadeUI）在原作者仓库 zziyoo/decadeUI 之上加了一层「十周年体验增强」。这一层的目标是让动画更顺、界面和流程尽量还原《三国杀十周年》（主大厅、局内 HUD、龙纹选将、打击特效、结算大屏），同时保证以后从原作者拉取更新时几乎不会冲突。

## 一、改了什么

| 位置 | 类型 | 作用 |
| --- | --- | --- |
| `extension.js` | 改动 1 行 | 末尾 import 之后加了 `import "./src/plus/index.js";`，这是唯一的挂载点 |
| `src/plus/index.js` | 新增 | 入口：加载样式、注册大厅启动页、把配置项追加进菜单；推入 `lib.arenaReady`，牌桌建好后启动各模块 |
| `src/plus/keys.js`、`config.js`、`toggles.js`、`presets.js` | 新增 | 配置键（统一 `extension_十周年UI_plus*` 前缀）、菜单分组、功能开关、一次性官方预设 |
| `src/plus/lobby/*` | 新增 | 十周年主大厅：`host.js`（启动页/浮层/模式跳转）、`lobby.js`、`particles.js`（Canvas 微粒）、`codex.js`（武将图鉴）、`records.js`（战绩与战功）、`settings.js`、`panel.js`、`inGameSettings.js` |
| `src/plus/store.js` | 新增 | 本地档案：官阶、欢乐豆、救济、欢乐成双段位星级、战功徽章、最近 30 场记录（存一个配置键 `extension_十周年UI_plusProfile`） |
| `src/plus/roster.js` | 新增 | 图鉴名单：系列分组、稀有度、武将信息；可由其它扩展登记（见第四节） |
| `src/plus/hud.js` | 新增 | 局内 HUD：原版顶栏收进右上角折叠菜单、记牌器/托管浮标、返回大厅、座次装饰 |
| `src/plus/choose.js` | 新增 | 龙纹选将弹窗 + 右侧技能卷轴；斗地主叫分牌匾 |
| `src/plus/results.js` | 新增 | 结算大屏：战印、全场数据与 MVP、欢乐豆/星级变化、再来一局/返回大厅 |
| `src/plus/fx/*` | 新增 | 打击特效：`stage.js`（唯一一块 Canvas 舞台）、`effects.js`（刀光/火焰/闪电/八卦/锁链/符文环…）、`hooks.js`（挂到受伤、阵亡、技能、出牌事件上） |
| `src/plus/audio.js` | 新增 | WebAudio 合成音效（战鼓、金戈、雷鸣…），不带任何音频文件 |
| `src/plus/skilltext.js`、`scroll.js` | 新增 | 技能卷轴：锁定技/限定技/转换技/使命技/领域等关键词彩色高亮，台词试听 |
| `src/plus/dom.js`、`fpsMeter.js` | 新增 | 小工具（建节点、提示条、确认框、装饰用随机数）与帧率显示 |
| `src/styles/plus.css`、`plus-lobby.css`、`plus-game.css`、`plus-fx.css` | 新增 | 全部样式 |
| `docs/plus-customization.md` | 新增 | 本文档 |

上游的其它文件一个字都没动。接入方式只有三类：往上游的 `config` 对象里追加菜单项、往 `lib.onloadSplashes` / `lib.arenaReady` / `lib.onover` 里推函数、对 `lib.element.Player.prototype` 的几个动画方法做“先调原方法、再追加效果”的包装（`$damage`、`$damagepop`、`$die`、`addLink`、`logSkill`、`useCard`）。

没有复制任何官方素材：立绘、势力徽章、背景、龙纹都来自本体和十周年UI 自带的图片，其余全部是 CSS 与 Canvas 自绘，音效是代码实时合成的。

## 二、功能

所有功能都在扩展菜单「十周年体验增强」分组里有独立开关，菜单里还有「打击特效强度」（关闭/简约/标准/华丽）和「返回十周年大厅」。

### 1. 十周年主大厅（开关「十周年主大厅」）

- 启动后先显示“宫门开启中……”的过场，进入上次玩的模式，然后在牌桌上方盖一层大厅。点模式卡会直接收起大厅（同一模式）或刷新进入新模式。局内右上角「返回大厅」回到这里。
- 宫殿月夜背景 + Canvas 微粒（星火、花瓣），设备像素比封顶 1.5，大厅关闭或页面隐藏时停帧。
- 顶栏：头像框、官阶印章（大将军起步）、欢乐豆（初始 50,000，低于 1,000 每日可领一次 5,000 救济）、欢乐成双段位与星级、音效开关、设置。
- 左侧看板将：默认冥赵云（没有就武诸葛亮），呼吸动画、势力光晕、竖排烫金称号印章；点击立绘随机播放一句台词并弹出水墨气泡。
- 右侧三张模式卡：斗地主（新手/精英/大师三档底分 + 休闲/欢乐/智斗三种玩法）、欢乐成双（2V2，段位星级）、经典身份（八人/五人军争）。
- 底部：武将图鉴（全部/武庙/冥/谋/威/乐/神将 + 中文搜索、大立绘、技能卷轴、台词试听、单将开关、设为看板将）、战绩与战功（胜率、MVP、连杀、12 枚战功徽章）、体验设置、原版设置。

### 2. 局内 HUD（开关「局内十周年 HUD」）

- 原版顶栏按钮全部收进右上角暗金「菜单」折叠面板，牌桌顶部只留记牌器、托管两个浮标和「返回大厅」。
- 座次：六大势力（魏蓝、蜀红、吴绿、群灰、神金、冥紫）金属边框，立绘对准面部，稀有度斜扫流光，当前行动角色鎏金火焰框 + 底部燃烧计时条。
- 手牌悬停带阻尼弹起，可选牌鎏金发光、不可选牌压暗。

### 3. 龙纹选将与结算（开关「龙纹选将弹窗」「战绩结算大屏」）

- 选将框换成大竖卡（候选多时自动缩小，保证一屏放下）、稀有度光带、龙纹标题，确定按钮改为「确定出战」；右侧技能卷轴随悬停/点选切换。
- 斗地主叫分按钮换成牌匾样式并配战鼓声（“欢乐”“智斗”玩法有叫分）。
- 结算大屏：红金「大获全胜」/暗银「败走麦城」战印、全场数据与 MVP、斗地主欢乐豆按“底分 × 叫分 × 地主翻倍”滚动结算、欢乐成双升降星、新解锁战功；「再来一局」「返回大厅」，也能打开原版战报。

### 4. 打击特效（「打击特效强度」）

- 普通杀猩红刀光、火杀烈焰、雷杀紫电、冰杀碎晶；酒杀或 2 点以上伤害 120ms 震屏；护甲碎裂。
- 掉血红字、回血绿字（十周年UI 已有骨骼数字的情况只补空缺，不重复）。
- 无懈可击金色八卦，铁索连环锁链，出牌带一段抛物线落桌。
- 核心技能侧边水墨横幅：半身像、金字技能名、台词弹幕（和实际播放的语音对上）；冥赵云【惩魄】幽冥符文光环。
- 连杀：一破·卧龙出山 … 七连·横扫千军，水墨大字 + 金龙。

性能约束（硬性）：不用 `filter: blur`，不逐帧读布局。所有粒子、刀光都画在**同一块** Canvas 上，只在有特效时跑 `requestAnimationFrame`，播完立即停；位置只在特效生成那一刻读一次。其余动画以 `transform` / `translate` / `opacity` 为主（悬停高光等少量 `box-shadow` 过渡只触发重绘，不触发布局）。特效用的随机数和本体的 `Math.random` 分开，开关特效不会改变牌局走向。

实测（8 人身份局、AI 托管、固定随机种子、无 GPU 的 Chromium、正常速度、采样 30 秒）：特效关闭 58.2 帧、标准 58.4 帧，99 分位帧时间都是 33ms，布局次数 963 对 978，差别在误差范围内。

### 5. 第二期就有的内容

- **默认关闭「幻影出牌」拖尾**（它每帧调用 `getBoundingClientRect` 并生成模糊残影，是最大的卡顿来源；关闭后布局计算次数 −64%，超过 33ms 的卡顿帧 −39%）。
- 十周年官方体验预设（首次启用自动应用一次，之后以玩家设置为准）：幻影出牌关、暗金对话框、菜单美化、`xinsha_bg` 背景；第三期起预设版本为 2，会额外打开上面的大厅/HUD/选将/结算/音效开关，特效强度为「标准」。
- 界面润色（开关「十周年界面润色」）与新手向导按钮丢失的修复（本体用 `#arena.only_dialog > div:not(.dialog):not(#control)` 隐藏牌桌，十周年UI 把控制栏 id 改成了 `dui-controls`）。
- 帧率显示（默认关）。

## 三、从原作者拉取更新

第一次设置（只做一次）：

```bash
git remote add upstream https://github.com/zziyoo/decadeUI.git
git config rerere.enabled true   # 记住冲突的解决方式，下次同样的冲突自动解决
```

以后每次更新：

```bash
git checkout main
git fetch upstream
git merge upstream/main          # 用 merge，不要 rebase：main 已经推送过，rebase 会改写历史
git push origin main
```

也可以直接在 GitHub 网页上点 fork 页面的「Sync fork → Update branch」，没有冲突时效果相同。

**万一冲突**：唯一可能冲突的是 `extension.js` 顶部那几行 import。保留上游的全部改动，再确认最后一个 import 之后仍有这一行即可：

```js
import "./src/plus/index.js"; // 定制层「十周年体验增强」唯一挂载点，见 docs/plus-customization.md
```

**更新后自检**：

1. 打开游戏，先出现十周年主大厅；扩展菜单最下面能看到「十周年体验增强」分组。
2. 首次启动的新手向导能看到「跳过向导 / 继续」按钮（上游如果自己修了，`plus.css` 里那条规则也不会冲突，可以留着）。
3. 如果上游新增了同名配置项，`src/plus/keys.js` 里的 `plus` 前缀可以避免撞名。

## 四、给 noname 整合包同步

hyd070218/noname 里的 `apps/core/extension/十周年UI/` 是本仓库的副本。在 noname 仓库根目录执行：

```bash
node scripts/custom/sync-decadeui.mjs ../decadeUI
```

脚本会镜像同步（跳过 package.json、vite.config.ts、.github 等独立打包文件，保留玩家放入的露头、立绘、动皮素材），详见 noname 仓库的 `CLAUDE.md`。

## 五、给其它扩展的接口

定制层在 `window.decadePlus` 上暴露了几个函数（`version`、`registerRoster`、`getRoster`、`getProfile`、`playSound`、`backToLobby`）。其它扩展想把自己的武将放进图鉴分组，不需要关心加载顺序：

```js
const entry = { series: { 冥: ["ming_zhaoyun"], 十周年谋: ["dc_sb_luxun"] }, options: { source: "我的扩展" } };
if (window.decadePlus?.registerRoster) window.decadePlus.registerRoster(entry.series, entry.options);
else (window.decadePlusQueue ??= []).push(entry); // 定制层加载时会把队列里的登记取走
```

系列名可以用图鉴标签（武庙/冥/谋/威/乐/神将），也可以用别名「十周年谋」「标杆神将」。没有任何扩展登记时，图鉴按武将 ID 前缀自动归类（`wu_`、`ming_`、`dc_sb_`、`v_`、`yue_`、`shen_`）。

