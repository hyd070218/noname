# CLAUDE.md —《三国杀十周年定制版》开发约定

本仓库是基于无名杀（noname，Vite + TypeScript monorepo）的个人定制版。通用工程规范见 `AGENTS.md`，本文件只记录定制相关的约定。

## 1. 启动与构建（pnpm）

```bash
pnpm install          # 首次安装依赖（Node ^20.19 或 >=22.12，pnpm >= 9）
pnpm dev              # 本地开发：文件服务 :8089 + Vite :8081，自动打开浏览器
pnpm build            # 全量构建，产物在 dist/（含 apps/core/extension 下所有扩展）
pnpm serve            # 用本地文件服务托管 dist/（默认 http://127.0.0.1:8089）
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
| 十周年UI | `apps/core/extension/十周年UI/` | 来自 hyd070218/decadeUI（v1.5.2）的源码，直接以未打包源码运行（只依赖 `noname` 模块，开发态走 Vite 别名、生产态走 importmap）。已删去其独立的 package.json / vite.config.ts。已在 noname 1.11.7 下实测可用。 |
| 十周年神仙精选 | `apps/core/extension/十周年神仙精选/` | T0 将池开关 + 冥势力 + 冥赵云。将池名单在 `main/pool.js`。 |

## 4. 五大系列武将 ID 清单（来自本仓库 `apps/core/character/` 的翻译表）

**武庙系列**（xianding，sort `sp2_wumiao`）
`wu_zhugeliang` 武诸葛亮、`wu_luxun` 武陆逊、`wu_guanyu` 武关羽、`wu_huangfusong` 武皇甫嵩、`wu_lukang` 武陆抗、`wu_zhangfei` 武张飞

**冥系列**
`ming_zhaoyun` 冥赵云（本体未收录，由「十周年神仙精选」扩展提供）

**十周年谋系列**（新杀谋，前缀“新杀谋”。注意：`sb_*` 是手杀谋攻篇、`ol_sb_*` 是 OL 谋，均不收录）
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
新将包：`yj_sb_guojia` 新杀谋郭嘉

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

## 5. 将池实现与已知问题

- 将池通过包装 `lib.filter.characterDisabled` 实现，各模式选将都经过它，因此无需改任何模式代码。生效范围：斗地主（`doudizhu`）、欢乐成双（`versus` 且 `versus_mode === "two"`）、身份局（`identity`，默认 8 人军争）。联机模式不生效。
- 将池可用武将少于 24 人时自动不过滤，防止选将框卡死。
- 谋卫瓘（`dc_sb_weiguan`）暂不入池：本体 1.11.7 `apps/core/character/xianding/skill.js` 中 `dcsbshedao_global` 的 `cardname/cardnature` mod 对虚拟牌调用 `card.hasGaintag` 会抛错。按红线不在本定制中改本体，等上游修复后把它加回 `main/pool.js`。
- 开发态下 `/preload.js`、`/theme/style/card` 的 404 来自本体自身，与扩展无关。
