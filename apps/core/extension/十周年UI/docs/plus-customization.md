# 定制层：十周年体验增强

本 fork（hyd070218/decadeUI）在原作者仓库 zziyoo/decadeUI 之上加了一层「十周年体验增强」。这一层的目标是让动画更顺、界面更接近《三国杀十周年》，同时保证以后从原作者拉取更新时几乎不会冲突。

## 一、改了什么

| 位置 | 类型 | 作用 |
| --- | --- | --- |
| `extension.js` | 改动 1 行 | 末尾 import 之后加了 `import "./src/plus/index.js";`，这是唯一的挂载点 |
| `src/plus/index.js` | 新增 | 入口：把配置项追加进菜单；推入 `lib.arenaReady`，牌桌建好后启动 |
| `src/plus/config.js` | 新增 | 菜单分组「十周年体验增强」 |
| `src/plus/keys.js` | 新增 | 配置键名，统一 `extension_十周年UI_plus*` 前缀 |
| `src/plus/presets.js` | 新增 | 十周年官方体验预设（首次启用自动应用一次） |
| `src/plus/fpsMeter.js` | 新增 | 帧率显示 |
| `src/styles/plus.css` | 新增 | 界面润色与 bug 修复样式 |
| `docs/plus-customization.md` | 新增 | 本文档 |

上游的其它文件一个字都没动。定制层只调用上游自己的配置处理函数（如 `onCardGhostEffectClick`、`onMeanPrettifyClick`），所以效果和玩家手动在菜单里点选完全一致。

## 二、功能

### 1. 流畅度

- **默认关闭「幻影出牌」拖尾**。性能分析显示这是最大的单项卡顿来源：它每帧对移动中的牌调用 `getBoundingClientRect`（强制同步布局），再生成带模糊滤镜和阴影的残影。8 人身份局托管 25 秒的 CPU 采样里，约 3 秒耗在这一处。
  用固定随机种子让前后两边打**同一局**（8 人身份局、AI 托管、每次采 30 秒、各 3 次取中位数，无 GPU 的 Chromium），应用预设前后：

  | 指标 | 之前 | 之后 | 变化 |
  | --- | --- | --- | --- |
  | 超过 33ms 的卡顿帧 | 219 | 134 | −39% |
  | 99 分位帧时间 | 50ms | 33ms | 约少掉一帧 |
  | 布局计算次数 | 2537 | 917 | −64% |
  | 主线程繁忙时间（30 秒内） | 22.1 秒 | 18.0 秒 | −19% |
  | 实际渲染帧数 | 1531 | 1639 | +7% |

  有独立显卡的电脑上绝对数值会好得多，但改善方向相同。
- **帧率显示**（默认关）：牌桌顶部显示实时 FPS 和每秒卡顿帧数，自己的电脑上可以直接看到效果。关闭时不占任何性能。

### 2. 十周年官方体验预设（首次启用自动应用一次）

| 项目 | 预设值 | 说明 |
| --- | --- | --- |
| 幻影出牌 | 关 | 见上 |
| 更换光标+loading框 | 十周年暗金框（`on`） | 局内选将、选牌、结算对话框换成十周年边框 |
| 菜单美化 | 开 | 选项菜单换成全屏暗金样式 |
| 游戏背景 | `xinsha_bg` | 本体自带的十周年风格牌桌背景；只替换灰色默认背景，不覆盖你自己选的背景 |

之后你在菜单里改的设置一律以你为准，不会被再次覆盖。想恢复，点菜单里的「一键恢复十周年官方体验预设」。

### 3. 界面润色（菜单开关「十周年界面润色」，默认开）

只在十周年样式下生效，切到移动版、一将成名等其它样式时不影响。

- 顶栏的「选项 / 暂停 / 托管 / 牌堆 / 显示身份…」从本体灰色方块换成暗漆金边小签，开启中的按钮亮金描边。
- 对话框标题（选择角色、战斗胜利等）用十周年金字。
- 结算统计表：表头金色、数据米白、隔行浅底、武将名不折行。

### 4. Bug 修复

- 首次启动的「欢迎来到无名杀，是否进入新手向导？」只有文字、看不到「跳过向导 / 继续」按钮。原因是本体用 `#arena.only_dialog > div:not(.dialog):not(#control)` 隐藏牌桌，而十周年UI 把控制栏 id 改成了 `dui-controls`。`plus.css` 里补回了控制栏的显示。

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

1. 打开游戏，扩展菜单最下面能看到「十周年体验增强」分组。
2. 首次启动的新手向导能看到「跳过向导 / 继续」按钮（上游如果自己修了，`plus.css` 里那条规则也不会冲突，可以留着）。
3. 如果上游新增了同名配置项，`src/plus/keys.js` 里的 `plus` 前缀可以避免撞名。

## 四、给 noname 整合包同步

hyd070218/noname 里的 `apps/core/extension/十周年UI/` 是本仓库的副本。在 noname 仓库根目录执行：

```bash
node scripts/custom/sync-decadeui.mjs ../decadeUI
```

脚本会镜像同步（跳过 package.json、vite.config.ts、.github 等独立打包文件，保留玩家放入的露头、立绘、动皮素材），详见 noname 仓库的 `CLAUDE.md`。
