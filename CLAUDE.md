# CLAUDE.md —《三国杀十周年定制版》开发约定

> **后续 AI 制作更新必读。** 反重力、Codex 自动读的是 `AGENTS.md`，那里写了最容易漏的几条；完整约定以本文件为准，改了硬规矩要两边一起改。

本仓库是基于无名杀（noname，Vite + TypeScript monorepo）的个人定制版。通用工程规范见 `AGENTS.md`，本文件只记录定制相关的约定。

## 1. 启动与构建（pnpm）

```bash
pnpm install          # 首次安装依赖（Node ^20.19 或 >=22.12，pnpm >= 9）
pnpm dev              # 本地开发：文件服务 :8089 + Vite :8081，自动打开浏览器
pnpm build            # 全量构建，产物在 dist/（含 apps/core/extension 下所有扩展）
pnpm serve            # 用本地文件服务托管 dist/（默认 http://127.0.0.1:8089）
node scripts/custom/web/build.mjs   # 把 dist/ 加工成网页版 dist-web/（见第 7 节）；--no-media 跳过压缩
```

- 安装时若 Electron 二进制下载失败（国内网络或无外网），设置环境变量 `ELECTRON_SKIP_BINARY_DOWNLOAD=1` 后重装即可，浏览器游玩不需要 Electron。
- 格式：`node_modules/.bin/prettier --write <文件>`；Tab 缩进、LF 换行。

## 2. 扩展开发红线

- **严禁修改核心引擎**：`apps/core/noname/`、`apps/core/mode/`、`apps/core/character/`、`apps/core/card/` 一律不动。所有定制功能、新武将、新机制都写在 `apps/core/extension/<扩展名>/` 里。
- 扩展文件夹名必须与 `info.json` 的 `name` 完全一致，否则引擎不导入。
- 扩展只通过公开 API 接入：`game.import`、扩展的 `package.character / package.skill`、`game.addGroup`、包装 `lib.filter.*` 等。
- 唯一允许改动的“配置预设”是 `apps/core/game/config.json`（首启默认值），目前用于：默认启用两个扩展、默认使用新版（nova）布局。玩家本地存档会覆盖这些默认值。
- `apps/core/.gitignore` 默认忽略 `extension/**`，新增要入库的扩展需在其中加两行 `!extension/<名>/` 与 `!extension/<名>/**`。
- 新技能遵守 `AGENTS.md` 的 Async Content 与 Player 事件对象参数规范。

## 3. 已整合的扩展

| 扩展 | 位置 | 说明 |
| --- | --- | --- |
| 十周年UI | `apps/core/extension/十周年UI/` | 来自 hyd070218/decadeUI（v1.5.2）的源码副本，直接以未打包源码运行（只依赖 `noname` 模块，开发态走 Vite 别名、生产态走 importmap）。不含其独立打包用的 package.json / vite.config.ts / .github；`.gitignore` 由本仓库自己维护。**不要在这里直接改**，改 decadeUI 仓库后用同步脚本拉过来（见第 6 节）。其中 `src/plus/`、`src/styles/plus*.css` 与 `src/styles/plus-fonts/` 是我们自己的定制层「十周年体验增强」（主大厅、官方式武将图鉴与势力徽记、全局去掉本体的“新杀”字样、局内 HUD、官方牌桌风格、龙纹选将、打击特效、结算大屏、第五期官方实机质感精修 `plus-refine.css`、第六期实机整改 `plus-tune.css`、第七期涟漪手牌 `hand/`、操作引导 `guide.js`、技能键点选 `skillKeys.js`、快捷键 `shortcuts.js`、牌桌弹窗 `dialogs.js` / `arrange.js` / `infoBar.js` / `bodyMap.js`、帧率护航 `perf.js`、第八期武将浏览器与收藏 `browser.js` / `catalog.js` / `favorites.js` / `picker.js`、装备区 `equips.js`、技能问话 `ask.js`、技能播报 `fx/broadcast.js`、唯一的设置窗口 `lobby/settings.js`、换页过场 `lobby/curtain.js`、连招技剑键 `combo.js`、第九期整屏等比适配 `fit.js`、官方式武将牌 `seat.js` + `plus-seat.css`、抢地主版式 `bidding.js`、其余精修 `plus-polish.css`、武将名竖框的统一排法 `names.js` + `plus-name.css`（字号按竖框大小自动算，不要再按字数写字号）、单挑 `duel.js` + `plus-duel.css`、一打七 `siege.js` + `plus-siege.css`、武将筛选 `filters.js` / `filterPanel.js` / `traits.js` / `heroRoles.js`（将池加新武将时在 `heroRoles.js` 里补一行定位）、第十期自制音效 `audio.js` / `clicks.js` / `press.js` / `sounds/`（mp3 由 `sounds/render.mjs` 合成）、动画 `fx/pulse.js` / `fx/tableSounds.js` / `plus-motion.css`、出牌提示 `hint.js`、倍速 `speed.js`、指定武将开局 `sortie.js`、武将资料卡 `heroCard.js` / `seatHover.js` / `plus-hero.css`、手气卡 `luckyCard.js`、收走原版老入口 `trim.js`、牌局护航 `guard/`（报错不停局、乱点不串味、不抢占、看门狗自动接上；用户再说“卡住了”先看 `localStorage["plus-guard-log"]`）、手牌区各端排布 `deck.js` + `plus-deck.css`（手牌、技能键、「整理」、按钮条的大小位置都在 `deckGeometry()` 里算，不要在别处另写）；字体为 SIL OFL 开源字体子集），说明见该目录 `docs/plus-customization.md`。已在 noname 1.11.7 下实测可用。 |
| 十周年神仙精选 | `apps/core/extension/十周年神仙精选/` | T0 将池开关 + 冥势力 + 冥赵云 + 自创七将（师勖、威司马炎、武朱元璋、武秦始皇、武汉武帝、武李世民、太清道德天尊，代码在 `character/custom/`，明秦汉唐势力 ID 为 `daming` `daqin` `dahan` `datang`，实现约定见扩展内 README）。将池名单在 `main/pool.js`。导入时通过 `window.decadePlus.registerRoster`（或 `window.decadePlusQueue` 队列，不依赖加载顺序）把名单登记给十周年UI 的武将图鉴。 |

## 4. 五大系列武将 ID 清单（来自本仓库 `apps/core/character/` 的翻译表）

**武庙系列**（xianding，sort `sp2_wumiao`）
`wu_zhugeliang` 武诸葛亮、`wu_luxun` 武陆逊、`wu_guanyu` 武关羽、`wu_huangfusong` 武皇甫嵩、`wu_lukang` 武陆抗、`wu_zhangfei` 武张飞

**冥系列**
`ming_zhaoyun` 冥赵云（本体未收录，由「十周年神仙精选」扩展提供）

**十周年谋系列**（`dc_sb_*` 等。本体翻译表给这些武将加了服务器前缀，游戏里由十周年UI 定制层 `src/plus/names.js` 统一去掉，只显示“谋××”。注意：`sb_*` 是手杀谋攻篇、`ol_sb_*` 是 OL 谋，均不收录）
谋定天下：`dc_sb_luxun` `dc_sb_jiangwei` `dc_sb_jiaxu` `dc_sb_lusu` `dc_sb_zhouyu` `dc_sb_simayi` `dc_sb_xunyu` `dc_sb_pangtong` `dc_sb_zhugeliang`
冢虎：`dc_jiangji` `dc_wangling` `dc_simashi` `dc_caoshuang`
子敬：`dc_sb_zhugejin` `dc_sb_guanping` `dc_sb_lvmeng` `dc_sb_guanyu`
毒士：`dc_sb_caoang` `dc_sb_zhangxiu` `dc_sb_dianwei` `dc_sb_hucheer`
周郎：`dc_sb_chengyu` `dc_sb_huanggai` `dc_sb_jianggan` `dc_sb_chengpu`
奇佐：`dc_sb_xuyou` `dc_sb_jushou` `dc_sb_chenlin` `dc_sb_chunyuqiong`
王佐：`dc_sb_liuxie` `dc_sb_dongcheng` `dc_sb_caohong` `dc_sb_yangfeng`
幽林：`dc_sb_hulie` `dc_sb_dengai` `dc_sb_zhonghui` `dc_sb_weiguan`（将池暂不收录，见第 5 节）
伯言：`dc_sb_huangquan` `dc_sb_luotong` `dc_sb_xusheng` `dc_sb_zhuran`
凤雏：`dc_sb_zhangren` `dc_sb_liuzhang` `dc_sb_wuyi` `dc_sb_fazheng`
武侯：`dc_sb_masu` `dc_sb_wangping`
新将包：`yj_sb_guojia` 谋郭嘉

**威系列**
`v_caocao` 威曹操、`v_sunquan` 威孙权、`v_liubei` 威刘备、`v_caopi` 威曹丕、`v_zhangliao` 威张辽、`v_lvbu` 威吕布、`v_machao` 威马超、`v_mateng` 威马腾、`v_dongzhuo` 威董卓、`v_gongsunzan` 威公孙瓒、`v_sunshangxiang` 威孙尚香、`v_zhangxingcai` 威张星彩、`v_guanyinping` 威关银屏、`v_sunce` 威孙策（newjiang）

**乐系列**（huicui，sort `sp_zhengyin`）
`yue_caiwenji` 乐蔡琰（乐蔡文姬）、`yue_zhouyu` 乐周瑜、`yue_miheng` 乐祢衡、`yue_caozhi` 乐曹植、`yue_xiaoqiao` 乐小乔、`yue_daqiao` 乐大乔、`yue_diaochan` 乐貂蝉、`yue_zoushi` 乐邹氏、`yue_caiyong` 乐蔡邕、`yue_zhoufei` 乐周妃、`yue_zhugeguo` 乐诸葛果
（另有 OL 的 `ol_le_zhugeliang` 乐诸葛亮，非十周年，不收录）

**标杆神将 / 界将**
十周年神将：`dc_shen_guanyu` `dc_shen_zhangliao` `dc_shen_caopi` `dc_shen_sunquan` `dc_shen_huatuo` `shen_zhonghui` `shen_huangzhong` `shen_jiangwei` `shen_machao` `shen_zhangfei` `shen_zhangjiao` `shen_dengai` `shen_xuzhu` `shen_pangtong`
始计/一将神将：`shen_guojia` 神郭嘉、`shen_xunyu` 神荀彧、`shen_sunce` 神孙策、`shen_taishici` 神太史慈、`shen_lusu` 神鲁肃
经典神将：`shen_ganning` 神甘宁、`shen_caocao` `shen_simayi` `shen_lvbu` `shen_zhaoyun` `shen_zhugeliang` `shen_zhouyu` `shen_guanyu` `shen_lvmeng` `shen_liubei` `shen_luxun` `shen_zhangliao` `shen_sunquan` `shen_caopi` `shen_dianwei` `shen_zhenji` `shen_diaochan`
界将：`xin_xusheng` 界徐盛、`xin_zhonghui` 界钟会

**自创武将**（用户 Yidong 设计，全部由「十周年神仙精选」扩展提供）
`zc_shixu` 师勖（魏）、`zc_simayan` 威司马炎（晋）、`zc_zhuyuanzhang` 武朱元璋（明，势力 ID `daming`），都在将池里，强度定位是“比武诸葛亮略强”，不要再加无敌、直接获胜之类的效果。`zc_qinshihuang` 武秦始皇（秦 `daqin`）、`zc_hanwudi` 武汉武帝（汉 `dahan`）、`zc_lishimin` 武李世民（唐 `datang`）是第二批，也在将池里，用户要求 2v2 全电脑对打胜率落在 85%～90%，改技能后要用对战模拟重新测。`zc_taiqing` 太清道德天尊（群，体力 1/3）是第三批，用户要求“严格按照我要求的技能设计制作”，强弱都不要自行调整，手稿没写到的取舍见扩展 README。`zc_simazhong` 司马衷、`zc_zhuyunwen` 朱允炆只由技能中途换上，标了 `isUnseen`，不在任何列表里。

## 5. 将池实现与已知问题

- 将池通过包装 `lib.filter.characterDisabled` 实现，各模式选将都经过它，因此无需改任何模式代码。生效范围：斗地主（`doudizhu`）、欢乐成双（`versus` 且 `versus_mode === "two"`）、身份局（`identity`，默认 8 人军争）、单挑（`single` 且 `single_mode === "dianjiang"`，随机对手也从这里抽）。联机模式不生效。
- 将池可用武将少于 24 人时自动不过滤，防止选将框卡死。
- 斗地主「智斗三国」（`doudizhu_mode === "online"`）的选将不走 `characterDisabled`：本体 `game.chooseCharacterZhidou` 只从 `lib.characterOnline`（魏/蜀/吴/群/key 固定名单）里给每人随机一个势力发 4 个。扩展在 `content()` 里包装 `game.chooseCharacterZhidou`，开局前把 `lib.characterOnline` 换成“将池按势力分组”（不足 4 人的势力并进神将组，不足 3 个势力或玩家自定义了 `character_online` 时保持原样）。
- 谋卫瓘（`dc_sb_weiguan`）暂不入池：本体 1.11.7 `apps/core/character/xianding/skill.js` 中 `dcsbshedao_global` 的 `cardname/cardnature` mod 对虚拟牌调用 `card.hasGaintag` 会抛错。按红线不在本定制中改本体，等上游修复后把它加回 `main/pool.js`。别的武将（例如能学他人技能的）仍可能拿到【慑道】，报错会让牌局卡在半路，所以扩展里用 `mendShedao()` 在运行时垫了一层。
- 同类毛病不止这一处：拿没有实体的牌去问，本体 2174 条 `mod` 里有 58 条会因 `hasGaintag` 这类写法报错，武关羽【绝武】＋武皇甫嵩【连捷】就是这样停局的。现在由十周年UI 的「牌局护航」统一兜住，不必逐个垫。自己写 `mod` / `ai` 时，仍要先判断牌有没有实体。
- 开发态下 `/preload.js`、`/theme/style/card` 的 404 来自本体自身，与扩展无关。

## 6. 上游同步与合并策略

目标：随时能拉原作者的更新，并且几乎不冲突。原则是**只新增文件，不改上游文件**；实在要改的地方集中、可数，并在这里登记。

### 6.1 三个仓库的关系

```
libnoname/noname（无名杀原作者）──fork──> hyd070218/noname（本仓库）
zziyoo/decadeUI（十周年UI原作者）──fork──> hyd070218/decadeUI ──同步脚本──> 本仓库 apps/core/extension/十周年UI/
```

### 6.2 冲突面登记（改动了上游已有文件的地方，只有这些）

| 仓库 | 文件 | 改动 | 冲突时怎么处理 |
| --- | --- | --- | --- |
| noname | `apps/core/game/config.json` | `layout` 改为 `nova`；`extensions` 填入两个扩展并加两个 `extension_*_enable` | 先全部接受上游，再把这 3 处改回来 |
| noname | `apps/core/.gitignore` | 放行 `extension/十周年UI/`、`extension/十周年神仙精选/` 各两行 | 接受上游后补回这 4 行 |
| noname | `AGENTS.md` | 开头加了「0. 后续 AI 制作更新必读」一节（反重力、Codex 自动读的是这个文件，不读 `CLAUDE.md`） | 接受上游后补回这一节 |
| decadeUI | `extension.js` | 最后一个 import 之后加 `import "./src/plus/index.js";` 一行 | 接受上游后补回这一行 |

除此之外全是新增文件：`apps/core/extension/十周年神仙精选/`、`apps/core/extension/十周年UI/`（上游无此目录）、`scripts/custom/`、`.github/workflows/deploy-web.yml`、`.github/workflows/android-app.yml`、`CLAUDE.md`、`PLAY_GUIDE.md`；decadeUI 侧的 `src/plus/`、`src/styles/plus*.css`、`src/styles/plus-fonts/`、`docs/plus-customization.md`、`AGENTS.md`（给 AI 工具看的约定，不同步过来）。新功能请继续往这些位置加。默认值类的需求优先写成扩展里的一次性预设（参考 `十周年UI/src/plus/presets.js`），不要再往 `config.json` 里加键。

### 6.3 首次设置（每台电脑做一次）

```bash
# noname 仓库
git remote add upstream https://github.com/libnoname/noname.git
git config rerere.enabled true      # 记住冲突解决方式，同样的冲突下次自动解决

# decadeUI 仓库（建议与 noname 放在同一个父目录下，同步脚本默认找 ../decadeUI）
git clone https://github.com/hyd070218/decadeUI.git
cd decadeUI
git remote add upstream https://github.com/zziyoo/decadeUI.git
git config rerere.enabled true
```

### 6.4 日常更新流程

```bash
# 1) 无名杀本体
cd noname
git checkout main && git pull
git fetch upstream
git merge upstream/main             # 用 merge，不用 rebase：main 已推送，rebase 会改写历史、需要强推
pnpm install && pnpm build          # 构建通过再推
git push origin main

# 2) 十周年UI
cd ../decadeUI
git checkout main && git pull
git fetch upstream && git merge upstream/main
git push origin main

# 3) 把十周年UI 同步进本仓库
cd ../noname
node scripts/custom/sync-decadeui.mjs ../decadeUI --dry-run   # 先看会改哪些文件
node scripts/custom/sync-decadeui.mjs ../decadeUI
git add apps/core/extension/十周年UI && git commit -m "chore: 同步十周年UI"
```

- 两个 fork 在 GitHub 网页上也可以直接点「Sync fork → Update branch」，没冲突时等价于上面的 fetch + merge。
- 同步脚本以 decadeUI 为准镜像：新增、更新、删除；跳过 package.json、pnpm-lock.yaml、vite.config.ts、.github、.gitignore、AGENTS.md、dist；`image/character/dcloutou|ssloutou|lihui` 与 `assets/dynamic` 里玩家自己放的素材只增不删。
- 合并后自检：`pnpm dev` 打开先出现十周年主大厅（不闪原版模式选择页，停留 10 秒以上也不弹“游戏似乎未正常载入”），武将图鉴默认停在「精选 124」页（名单来自十周年神仙精选），左侧是金环书法势力徽记栏，搜“吴 摸牌”“zy”都有结果，点武将卡进入详情页（圆形木框立绘 + 木纹信息板 + 三块牌匾），按 Esc 先回列表；点模式卡能进牌桌、右上角「返回大厅」能回来；扩展菜单里「十周年神仙精选」和十周年UI的「十周年体验增强」分组都在；全新存档第一次进牌局直接开始、不弹新手向导；进牌局后出牌提示是按钮上方的一条深色提示条，下面紧贴倒计时细条；鼠标划过手牌时两侧的牌一张张横向让开、不上提，点一下才提起；提着牌时点亮着的技能键能直接换过去，再点一次取消；拆牌、五谷、观星这类弹窗底部有一栏说明，鼠标指着哪张写哪张；大厅底栏和牌桌右上角的「设置」打开同一个四页窗口（打开时牌局暂停，× / 点遮罩 / Esc 关闭；连点五下左下角「十周年定制版」进本体菜单）；选将时点「自由选将」是整屏浏览器，双击武将直接选定，选完牌桌上不留「确定」；有人发动技能时字在牌桌中央上方，不在立绘上；换模式、返回大厅时中间不闪灰底；把窗口拉到 1920×1080，武将牌高度约占窗口四分之一（整屏等比放大），拖动窗口时牌桌当帧跟上；武将牌右下是斜切血量栏配勾玉、卡面下方写“×号位”，轮到谁谁亮黄绿光；斗地主「欢乐」「智斗」叫分时是“抢地主”版式；第一次打开不弹十周年UI 原作者的欢迎长文；轮到自己时确认条最前面有玉色「提示」，点一下选好牌和目标但不打出，按 H 一样；自由选将换着看「收藏」「精选」「武庙」「全部」，武将卡一样大；手机横屏（约 771×360，触屏）手牌比技能键高得多，「整理」和手牌数并排在技能列最下面；悬停武将半秒出资料卡，右键、双击、触屏长按打开细看并暂停，点外面收起后牌局继续；右键空白处不会整屏变灰；没有可收回的东西时 Esc 开合暂停面板；图鉴详情「立即出战」直接用这名武将开局；自己阵亡后底下是「倍速观战 / 再来一局 / 返回大厅」；图鉴和自由选将里点「筛选」，八栏条件都能点、数字跟着变，Esc 先收起面板；大厅第五块牌匾是「一打七」，「指定七将」选满七名才能开战，进牌桌自己是主公、七名反贼身份全亮，结算页写击倒几名，「原班再战」八名都不换，之后进经典场仍是原来的人数、身份照常隐藏；大厅第四块牌匾是「单挑」，选「指定对手」能先选自己、再选对手，选「我先手」「我后手」后开局先后和选的一致，开场有左右对阵图，结算页有「原班再战」；让太清道德天尊学到武关羽和武皇甫嵩的技能（控制台 `game.me.addSkill("dcjuewu"); game.me.addSkill("dclianjie")`）再开托管打完一局，中途不弹报错窗口、不停住；暂停面板里有「牌局不动了」；字体状态在控制台 `[...document.fonts].filter(f => /Plus/.test(f.family))` 里是 loaded。
- 定制层对本体的接入点只有：`lib.onloadSplashes`（大厅启动页）、`lib.arenaReady`、`lib.onover`、`ui.create.control`（叫分牌匾）、`lib.element.Player.prototype.inits`（座次装饰）、`lib.config.splash_style`（开大厅时固定为大厅启动页）、`game.pause2`/`game.resume2` 与 `window.resetGameTimeout`（大厅盖着时暂停牌局并撤掉本体 10 秒载入自检）、`ui.deckMonitor` 与 `.popupContainer.deckMonitor`（记牌器浮标与弹窗皮肤）、body 下的 `CD/button3.png`/`CD/wenhao.png`（隐藏十周年UI 圆形按钮），以及 `$damage`/`$damagepop`/`$die`/`addLink`/`logSkill`/`useCard` 的“先调原方法再追加”包装；第四期「官方牌桌风格」另外接了：`body > .background`（只在背景是 `ol_bg` 时叠暖色）、十周年UI 的 `decadeUI.showHandTip`（包装返回的 `.hand-tip` 元素的 show/hide/close/clear）、`game.Jindutiaoplayer`（倒计时 `#jindutiaopl` 挪进 `#arena`）、`lib.hooks.checkEnd`（给出牌阶段本体的「结束回合」`event.endButton` 打标记）；第五期「官方实机质感精修」另外接了：`ui.updateSkillControl`（皮肤文件重新赋值后再包一层，给技能按钮写 `data-plus-kind` / `data-plus-yy`）、body 下的 `uibutton/zhenglix.png`「整理」图片（按十周年UI 内联样式里的 `305px` / `367.2px` 区分右手/左手布局重新定位）、`.skill-control` / `.skill-controlzuoshou` / `.gskill-control`、`.handcardNumber(1)`、本体斗地主智斗规则技 `online_juzhong` 的缺失翻译（运行时借用 `_juzhong`）、样式覆盖 `.dialog.prompt`、`#dui-controls .control`、`.damage.skill-popup`、`#autonode`、`.decade-welcome-*`；第六期「实机整改」另外接了：`lib.hooks.checkEnd` / `uncheckEnd`（同步「取消」可撤销/隐藏、分支选项行）、`chooseControl` 事件的 `controlbar` / `controlbars` / `choiceList` 与弹窗 `.caption > .popup.text`（选项行）、十周年UI 的 `ui.cardDialog` 提示条与 `ui.update`（选项事件换提示、重算弹窗高度）、`Player.prototype.$dieflip`（开 HUD 时阵亡不翻转）、`Player.prototype.tryCardAnimate` 与 `popup`（出牌期间不在头像上弹牌名）、本体 `ui.click.configMenu` 与大厅 `host.openMenu`（设置窗口里连点五下打开本体菜单）、十周年UI 配置 `extension_十周年UI_skillDieAudio`（「中二模式」台词气泡，预设 v4 默认关）与 `extension_十周年UI_rightLayout`（左右手布局，调用上游 `onRightLayoutClick`）、样式覆盖 `.handdisplays`、`.card.thrown.drawingcard`、`.cardsetion`；不再包装 `game.playAudio`；第七期另外接了——手牌：十周年UI 的 `decadeUI.layout.updateHand`、`decadeUI.layoutHandDraws`、`decadeUI.destroyCardDragSwap`、`lib.hooks.checkEnd` 里名为 `_decadeUI_autoSelect` 的钩子（没点牌之前不替玩家提牌），本体的 `lib.element.card.updateTransform`、`Player.prototype.$throw` / `$give`、`ui.click.cardmouseenter` / `cardmouseleave`，触屏长按手牌的 `card._longpresscallback` / `_waitingfordrag`（换成大牌预览），运行时把 `lib.config.enable_dragline` / `enable_touchdragline` 置为 false（换成自己的指向线，关掉「涟漪手牌」或「官方牌桌风格」时还回去），拖牌出牌时在本体处理鼠标之前先校正它的拖拽状态 `_status.mousedragging` / `mousedragorigin` / `mouseleft` / `dragstatuschanged` / `lastdragchange` / `selectionfull` / `dragged` / `clicked` / `touchnocheck`（规则写在 `src/plus/hand/aim.js` 开头；按在座位、弹窗选项上时也先把这几个状态收起来，松手前再还回去，见 `src/plus/interact.js` 的“按下就是点”）；提示：`event.respondTo`、`_info_map`（无懈）、`event.dying`、`targetprompt`、`event.promptbar`（本体提示框最后一行的“0/1”）、`player.node.prompt2`、`skillButtonTooltip` 的 `positionTooltip` / `show` / `hide`、`ui.skillControl` / `ui.gskillControl`（别人给的技能键紧接在自己技能列上面）；技能键：`event._skillChoice`（什么都没选时能发动哪些）、`event.skill` / `event.norestore`、挑选项那一步 `chooseToUse_button` 的父事件 `buttoned`、`ui.click.skill` / `ui.click.cancel`、`player.awakenedSkills` / `disabledSkills` 与 `get.skillCount`（写发动不了的原因）、`skillButtonTooltip.showDelay` / `currentButton`、`lib.hooks.checkEnd` 状态里的 `autoConfirm`（先挑一项的技能点了直接弹出选项）；武将资料：`ui.click.avatar` / `avatar2`（选目标时连点两下不弹资料卡）、`.menubg.charactercard` 与 `#window > .popup-container`（Esc 收起）；弹窗：`event.dialog` 与 `dialog.buttons` / `content` / `contentContainer`、`event.filterButton` / `selectButton` / `complexSelect` 与 `_status.multitarget`（多选时只收回点的那一项）、`ui.click.button` / `card` / `target`、`game.check` / `game.uncheck`、`chooseToMove` 事件的 `buttonss` / `moved` / `filterMove` / `custom.replace.button` 与拖拽时的 `card.copy`、`game.$elementGoto` / `game.$swapElement`（换位动画）、`chooseToMove_new` 弹窗的 `itemContainers` / `selectedCard` / `isBusy` 与 `dialog.forcebutton`（按行列排的分牌弹窗能拖能点）、`lib.hooks.checkOverflow` 与 `--ml`（一格里的牌怎么叠）、`.dialog.dclieqiong` 里的 `.position` / `.title` / `nodeTitle` / `nodeContent`（【裂穹】选部位）、`ui.click.checkdialogtranslate` 与 `_status.draggingdialog` / 弹窗的 `_dragtransform`（拖开弹窗时不许拖出牌桌）、`chooseNumbers` 弹窗里的 `select.add-setting`、`addNewRow` 弹窗的 `.row-container` / `.item-container`、`.buttons.guanxing` / `.choosetomove` / `.select-all`、`get.nodeintro` 与按钮的 `_hoverfunc` / `_nointro`、`_status.dieClose`（五谷这类摊开轮流挑的弹窗）、十周年UI 的 `decadeUI.zooms.card`；牌桌：`game.linexy`、`Player.prototype.$compare` / `$compareMultiple`、`discardPlayerCard` / `gainPlayerCard` / `choosePlayerCard` 弹窗里「手牌区 / 装备区 / 判定区」三个标题、十周年UI 的 `.playertip` / `.playertipQP`、`decadeUI.statics.registerCardSkin` 与 `src/ui/card-utils.js` 导出的 `cardEffectMap.taoyuan`、本体设置项 `cardback_style` 的 `onclick` / `visualMenu`；结算：`game.checkOnlineResult`（判断谁赢，MVP 从胜方里选）；开局：`new_tutorial` 与 `version`（新存档不弹向导和更新日志；玩家点「重置新手向导」会存成 false，照常弹）、向导讲菜单时的 `#arena.only_dialog.menupaused` 与 `.noclick_click_important`、`ui.arenalog`；本体高级菜单：`#window > .menu-container` 与紧跟着它的 `.popup-container`（下拉选项，要跟菜单一起提层，打开后再挪回窗口里）；性能（`perf.js`，全部运行时处理）：本体 `layout/default/menu.css` 里 4 条 `.hpbutton > div:nth-child(n) > div`、十周年UI `equip.css` 里一条 `.player:not(.selectable) > .equips > .card`、`decadeUI.APNode.prototype.update`、`ui.arena` 的 `offsetWidth` / `offsetHeight`、`lib.updateCanvas`。第八期另外接了——选将：`ui.create.characterDialog`（只接管身份局、斗地主、欢乐成双里 `("heightset"[, 过滤函数])` 这一种调用，返回一个空壳弹窗）、`ui.cheat2` 及其 `dialog`（返回候选）、`event.dialog` / `dialog.buttons` 与 `ui.create.button(id, "character")` + `ui.click.button` + `ui.click.ok(ui.confirm.node.ok)`（选定；不传按钮的话「确定」会一直留在牌桌上）、`lib.config.favouriteCharacter` / `recentCharacter`（收藏与最近，与本体共用）、`lib.config.banned`；技能播报：`Player.prototype.trySkillAnimate`（分清弹的是技能名还是别的字）与十周年UI `$damagepop` 建的 `.skill-popup`（换成播报或座位外的小牌）、十周年UI 的 `#decadeUI-canvas`（限定技全屏动画，z-index 7，播报要在它下面）；装备区：`player.node.equips` 与装备牌的 `.name2`、`_equipSkills`、十周年UI 的 `ui.equipSolts`、`ui.click.card` / `ui.click.skill`；技能问话：`chooseBool` 往上找带 `_trigger` 的技能事件（写因为谁的什么）、`ui.confirm.node.ok` / `cancel` 的文字；过场：本体的 `show_splash_off` / `directstart` 两个 localStorage 标记、`body > .background`、`game.reload`。第九期另外接了——整屏适配：`ui.updated`（由 `fit.js` 接管 `game.deviceZoom` 的算法，不再用本体按手机/电脑分档的比例）、`ui.updatez`、`game.documentZoom`、`lib.config.ui_zoom`，样式变量 `--plus-zoom`（给挂在 `html` 下的特效用）；座位：`#arena` 的 `data-number`、`.player` 的 `data-position`、十周年UI 的 `.timeai` / `.timePhase`（有它就算在思考）、`event.type === "wuxie"` / `_wuxie`、装备牌的 `.name2`（前面补攻击范围与 +1/-1）；抢地主：`chooseControl` 事件与 `game.zhu`、`player._control`（各人叫了几分）；悬停看技能：`.shizhounian-character-dialog` 与 `.popup-container.plus-hover-intro`；首启：十周年UI 自动弹出的 `.decade-welcome-overlay`（只收自动弹的这一次）、本体 `audioEasterEggs`（「武将彩蛋」，预设 v6 关）、`doudizhu_mode`（只有全新存档才设成 `huanle`）、大厅改名写本体的 `connect_nickname`。第十期另外接了——提示：`ai.basic.chooseCard` / `chooseTarget`、`chooseToUse` 事件的 `ai1` / `ai2`（临时包一层跳过已提示过的，用完还原）；手气卡：十周年UI 的 `lib._luckyCard`（`getPromptText` / `setupConfirmButton`）、`gameDraw` 事件、本体 `change_card`（预设 v7 设成 `once`）与 `change_identity`（预设 v7 关）；倍速：`lib.config.game_speed`；资料卡：`player._longpresscallback`、运行时把 `lib.config.doubleclick_intro` 置为 false、`player.marks` 与 `player.awakenedSkills` / `disabledSkills`；精简：运行时 `lib.config.right_click` 置为 `off`、`swipe` 置为 false、包装 `ui.click.pause`、Ctrl+Shift+R / Shift+F5 改走 `game.reload`；阵亡：`ui.restart`（隐藏，换成自己的三个键）；手机与平板：包装十周年UI 的 `decadeUI.layout.resize`，去掉它给 `#arena` 加的 `dui-mobile`（开着「官方牌桌风格」时手机、平板和电脑用同一套按钮与提示条）；声音：`game._decadeUI_uiClickAudioHandler`（定制音效开着时不让十周年UI 自己的点击音响）、`Player.prototype` 的 `$draw` / `$throw` / `$update`；牌桌：`#window { overflow: clip }`；武将名竖框：`ui.create.buttonPresets.character`（包装，含节点的 `refresh`，弹窗里的武将按钮统一换装）、观察 `player.node.name` / `name2`（本体改写后重新排字）、`campWrap.node.avatarDefaultName`；手牌区：包装十周年UI 的 `decadeUI.boundsCaches.hand.updateBefore`（只改手牌的 `cardScale`）与 `decadeUI.layout.resize`（之后重排一次）、`ui.me.style.height`、body 下的 `uibutton/zhengli*.png`（隐藏，换成自己的 `.plus-sort`）、`.popupContainer.deckMonitor`（返回键、Esc 能收起记牌器）。一打七另外接了：`game.chooseCharacter`（只在打开标记的八人经典身份局里换成自己的选将，其余原样）、身份局的 `player_number` / `identity_mode`（进经典场时还原人数）。单挑另外接了：`game.chooseCharacterDianjiang`（包装成和其它模式一样的选将，双将或单人控制开着时走原流程）、`_status.first_less` / `first_less_forced`、`Player.prototype.$dieAfter`（阵亡印章不写“反贼”）。牌局护航另外接了：`game.checkMod`、`get.effect` / `effect_use` / `value` / `useful` / `order` / `equipValue` / `damageEffect` / `recoverEffect` / `threaten`、`Player.prototype.hasSkillTag`、`ai.basic.chooseButton` / `chooseCard` / `chooseTarget`、`game.check`、`Player.prototype.getCards` / `getCardIndex`、`lib.filter.filterTrigger` / `filterEnable`、`GameEvent.prototype.setContent` / `trigger` / `start` / `goto` / `updateStep`、`game.callHook`、`window.onerror`（开局后只记录不弹窗，开发者模式照旧弹）、`ui.click.ok` / `cancel` / `control` / `dialogcontrol`、`game.resume`、`_status.pauseManager` 原型上的 `waitPause` 与它的 `delay`、`_status.eventManager.eventStack`、`lib.announce` 的 `Noname.Game.Event.Changed`（数牌局有没有往前走）。本体若改了这些名字，特效会静默失效但不会报错，按这个清单排查即可。去“新杀”字样（`src/plus/names.js`）在 `lib.arenaReady` 与 `lib.onfree` 时改写运行时数据：`lib.translate` 的武将名/`_ab`/`_prefix`、`lib.characterTitle`、`lib.duplicatePrefix`、`lib.configMenu.appearence.config.image_background.item`，以及十周年UI `src/features/welcomeUpdateHistory.js` 导出的 `UPDATE_HISTORY`；上游新增了别的“新杀”文字时，在这个文件里补一类即可。武将图鉴、势力徽记、勾玉还直接引用十周年UI 自带图片 `image/styles/decade/name_<势力>.png`、`image/ui/rarity/rarity_<品质>.png`、`image/styles/online/blood_green.png` / `blood_empty.png`、`image/ui/frame/long_gold1.png` / `long_gold2.png`，decadeUI 上游若改了这些文件名，对应装饰会变空白。
- 本体升级后如果将池里的武将 ID 改名，`main/pool.js` 会静默跳过不存在的 ID，记得对照第 4 节清单检查。

## 7. 网页版（GitHub Pages）

`main` 有新提交时，`.github/workflows/deploy-web.yml` 自动执行 `pnpm build` → `scripts/custom/web/build.mjs` → 发布到 https://hyd070218.github.io/noname/ ，手机、iPad、电脑打开同一个网址就能玩。给玩家看的说明在 `PLAY_GUIDE.md` 开头。

- 仓库需要打开两个开关（各一次）：Actions 页面启用工作流；Settings → Pages → Source 选 GitHub Actions。没打开时工作流会在第一步停下并写明差哪一步。
- 合并后要看「发布网页版」的结果是不是成功，再到线上核对。最后一步「发布」报找不到 `github-pages` 文件是 GitHub 刚传完还查不到，工作流里已经会等 20 秒并自动再试一次；还不成就在 Actions 页面点 Re-run jobs。
- 只看 noname 的 `main`。decadeUI 的改动要用同步脚本带进本仓库并合并，才会上线。
- GitHub Pages 的站点上限是 1 GB，现在约 815 MB（素材压缩后），`build.mjs` 超过 950 MB 会报错停止。以后往仓库里加大量高清素材时先看这个数。

`scripts/custom/web/` 里各文件的分工（都不改本体，也不改 `dist/`）：

| 文件 | 作用 |
| --- | --- |
| `build.mjs` | 挑文件、压图片（JPEG q85）和语音（单声道 56k）、裁字体；生成清单 `web/files.json`（每个文件一个内容哈希）和首次下载的整包（分段放在 `web/core.pack.0`、`.1`……）；产物里的 `node_modules` 改名 `vendor`。压缩结果缓存在 `node_modules/.cache/web-media` |
| `index.html` + `boot.js` | 启动壳：装缓存、对比版本、只下载变过的文件，然后注入 importmap 载入本体。本体启动时要用开发服务器的 `/checkFile`、`/readFile`、`/getFileList` 等接口，这里包装 `window.fetch` 按清单回答（只读） |
| `sw.js` | 本机缓存。清单里没有的文件直接回答 404；音频支持分段；断网时用留底的页面和文件 |
| `sound.js` | 只在苹果触屏设备生效：短音效和语音改走 WebAudio（苹果不许没点过的 `<audio>` 出声）。在电脑上试：控制台 `localStorage["web-sound"]="apple"` 后刷新 |
| `preload.js` | 顶替本体的 `/preload.js`，去掉写文件能力 |

- 首次整包里放哪些素材由 `build.mjs` 的 `CORE_DIRS` / `CORE_FILES` / 精选将池决定，其余素材用到时才下载。本体升级后如果多了启动必需的目录，补到这里。
- 字体按“游戏里出现过的字 + 常用字”裁剪，新加的文字会自动算进去，不用手动维护。
- 本机试网页版：`pnpm build && node scripts/custom/web/build.mjs --no-media`，再用任意静态服务器托管 `dist-web/`（`localhost` 或 HTTPS 才有缓存能力）。不要用 `pnpm serve` 测，它带文件接口，测不出问题。
- 断网能玩靠 `sw.js`，但它管不到空白 iframe：本体的沙盒脚本（`noname/util/sandbox/`）在空白 iframe 里载入，所以 `build.mjs` 把产物里 `initRealms.js` 的 `script.src = TARGET_URL` 换成问 `boot.js` 的 `webRealmScript` 要。本机试断网时要先清掉浏览器缓存（用户目录下的 `Default/Cache`），不然 10 分钟的临时缓存会把缺文件的毛病盖住。
- `build.mjs` 顺着 Cloudflare Pages 的限制做：单个文件不超过 25 MB、总数不超过 20000 个（现在约 18900，超了会报错停止）、不能有叫 `node_modules` 的文件夹、要有 `404.html`。这样哪天要换托管，产物直接能用。
- 开屏页面上的图片、样式必须在本机缓存里：网络半通不通时，只要有一个取不到，页面就算没载完，本体会一直等着，卡在“宫门开启中”。
- 本体升级后网页版打不开时，先看 `dist/index.html` 里的 importmap 和本体启动时请求了哪些 `/xxx` 接口，对照 `boot.js` 的 `installFileApi`。

## 8. 安卓应用（APK）

`scripts/custom/android/` 是一个几十 KB 的外壳：全屏、横屏打开第 7 节的网页版。游戏不在安装包里，检查更新、下载、断网能玩全由网页版负责，所以**改游戏不用重打安装包**，合并进 `main` 应用里自动就是新版。

- 上游的 `apps/mobile` 是另一回事：它把整个游戏打进安装包，每次更新都要重装，这里不用它。
- 外壳只做网页做不到的事：隐藏系统栏、屏幕常亮、返回键当 Esc 交给游戏（大厅里没东西可收时连按两次退出）、切到后台时停住、把导出的存档交给系统“另存为”、选文件、网页组件太旧或没网时给说明。能写在网页里的都写在 `web/boot.js`（页面里有 `window.SgsApp` 就是在应用里）。
- 签好名的 `sgs.apk` 直接入库，`web/build.mjs` 把它放进网页版，下载地址 https://hyd070218.github.io/noname/sgs.apk 。
- 改了外壳：`AndroidManifest.xml` 的 `versionCode` 加 1 → 用**原来那把签名钥匙**运行 `build.mjs`（用法写在文件开头）→ 连同新的 `sgs.apk` 一起提交。钥匙不入库（仓库是公开的），在 Claude 项目文件夹 `android/sgs-release.jks`，密码在旁边的 `sgs-release.pass.txt`；换了钥匙，手机会要求先卸载旧应用，存档就没了。手上没有钥匙时停下来问用户要。
- `.github/workflows/android-app.yml`（「检查安卓应用」）在安卓模拟器里真装一遍、走一遍（`check.mjs`），截图在运行结果的 Artifacts 里。它**只能手动运行**：选「分支」查这个分支里打出来的网页版（另打一个打开 `localhost` 的试装包），选「线上」查已发布的网页版和正式的 `sgs.apk`。外壳有改动时，合并前后各跑一次就够，平时在本机测。2026-12-28 一晚上推送触发了 14 次，GitHub 就把这个 fork 的 Actions 停了（Actions 页面黄条 “Workflows are not currently being run on this fork due to the scale of GitHub Actions usage”，只有仓库主人登录后能在那个页面上重新启用，接口不行），停了就发布不了网页版。
- `targetSdkVersion` 停在 34：再高系统会强制铺进刘海区，还会在大屏上忽略横屏设置。
