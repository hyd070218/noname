/**
 * @fileoverview 十周年体验增强 - 入口
 * @description
 * 定制层唯一入口，由 extension.js 末尾的一行 import 挂载（这是与上游唯一的接触点）。
 * - 模块加载时：注册菜单配置、加载样式、把「十周年大厅」注册为本体启动页样式、开放 window.decadePlus 接口；
 * - 牌桌建好时（lib.arenaReady）：应用预设、挂载局内 HUD / 龙纹选将 / 结算大屏 / 打击特效，必要时以浮层显示大厅。
 * 详见 docs/plus-customization.md。
 */
import { lib, ui } from "noname";
import { config } from "../config/index.js";
import { plusConfigs } from "./config.js";
import { PLUS_KEYS, plusOn } from "./keys.js";
import { applyPresets, quietStart } from "./presets.js";
import { setFpsMeterEnabled } from "./fpsMeter.js";
import { registerRoster, getRoster } from "./roster.js";
import { getProfile } from "./store.js";
import { registerLobbySplash, maybeShowLobbyOverlay, backToLobby, setupMenuChrome } from "./lobby/host.js";
import { hideCover } from "./lobby/curtain.js";
import { applyFit, installFit } from "./fit.js";
import { mountLobby } from "./lobby/lobby.js";
import { setupHud } from "./hud.js";
import { setupChoose } from "./choose.js";
import { setupPicker } from "./picker.js";
import { setupDuel } from "./duel.js";
import { setupSiege } from "./siege.js";
import { setupResults } from "./results.js";
import { setupFx } from "./fx/hooks.js";
import { setupCombo } from "./combo.js";
import { setupDeck } from "./deck.js";
import { setupTheme } from "./theme.js";
import { setupNames } from "./names.js";
import { setupHandFeel } from "./hand/index.js";
import { setupInteract, sortHandNow } from "./interact.js";
import { setupSeatHover } from "./seatHover.js";
import { setupSkillDress } from "./skillDress.js";
import { setupSkillKeys } from "./skillKeys.js";
import { setupControls } from "./controls.js";
import { setupDialogs } from "./dialogs.js";
import { setupArrange } from "./arrange.js";
import { setupInfoBar } from "./infoBar.js";
import { setupGuide } from "./guide.js";
import { setupHint } from "./hint.js";
import { setupTrim } from "./trim.js";
import { setupLuckyCard } from "./luckyCard.js";
import { setupShortcuts } from "./shortcuts.js";
import { setupFeedback } from "./feedback.js";
import { setupEquips } from "./equips.js";
import { setupAimLine } from "./aimLine.js";
import { setupCardFace } from "./cardFace.js";
import { setupTable } from "./table.js";
import { setupPerf } from "./perf.js";
import { setupGuard } from "./guard/index.js";
import { keepSpineRect } from "./rect.js";
import { playSound } from "./audio.js";
import { setupClicks, setupTableClicks } from "./clicks.js";
import { setupTableSounds } from "./fx/tableSounds.js";

const EXTENSION_NAME = "十周年UI";
const STYLES = ["plus-theme", "plus", "plus-lobby", "plus-codex", "plus-game", "plus-fx", "plus-official", "plus-refine", "plus-system", "plus-tune", "plus-hand", "plus-guide", "plus-dialogs", "plus-cast", "plus-equip", "plus-picker", "plus-combo", "plus-seat", "plus-polish", "plus-deck", "plus-name", "plus-motion", "plus-hero", "plus-duel", "plus-siege", "plus-perf"];
let started = false;

const loadStyles = () => {
	const basePath = `${lib.assetURL}extension/${EXTENSION_NAME}/`;
	for (const file of STYLES) lib.init.css(`${basePath}src/styles`, file);
};

const step = (name, fn) => {
	try {
		fn();
	} catch (e) {
		console.error(`[十周年UI·体验增强] ${name}失败：`, e);
	}
};

const start = () => {
	if (started) return;
	if (!window.decadeUI || !ui.arena) {
		hideCover();
		return;
	}
	started = true;
	step("牌局护航", setupGuard);
	step("等比适配", applyFit);
	document.body.classList.toggle("dui-plus", plusOn(lib, "polish"));
	document.body.classList.toggle("dui-plus-choose", plusOn(lib, "choose"));
	step("去除新杀字样", setupNames);
	step("预设应用", () => applyPresets());
	step("安静开局", quietStart);
	step("帧率护航", setupPerf);
	step("骨骼动画量尺寸", keepSpineRect);
	step("官方牌面补全", setupCardFace);
	step("帧率显示", () => setFpsMeterEnabled(lib.config[PLUS_KEYS.fps] === true));
	step("官方牌桌风格", setupTheme);
	step("系统菜单增强", setupMenuChrome);
	step("涟漪手牌", setupHandFeel);
	step("单选直接切牌", setupInteract);
	step("武将悬停查技", setupSeatHover);
	step("技能键点选与说明", setupSkillKeys);
	step("技能键分类着装", setupSkillDress);
	step("操作按钮与分支选项", setupControls);
	step("装备区", setupEquips);
	step("弹窗拖动范围", setupDialogs);
	step("观星分牌手感", setupArrange);
	step("弹窗说明栏", setupInfoBar);
	step("操作引导", setupGuide);
	step("出牌提示", setupHint);
	step("精简老入口", setupTrim);
	step("手气卡", setupLuckyCard);
	step("快捷键与右键取消", setupShortcuts);
	step("点选反馈", setupFeedback);
	step("鎏金指向线", setupAimLine);
	step("阵亡端正与出牌弹字", setupTable);
	step("局内 HUD", setupHud);
	step("手牌区与技能键排布", () => setupDeck({ onSort: sortHandNow }));
	step("点按发声", setupTableClicks);
	step("牌桌动作音", setupTableSounds);
	step("龙纹选将", setupChoose);
	step("自由选将", setupPicker);
	step("单挑", setupDuel);
	step("一打七", setupSiege);
	step("结算大屏", setupResults);
	step("打击特效", setupFx);
	step("连招技键与动画", setupCombo);
	step("大厅浮层", () => maybeShowLobbyOverlay(mountLobby));
};

/** 对外接口：其他扩展可登记图鉴名单、读取档案、播放音效 */
const api = {
	version: 2,
	registerRoster,
	getRoster,
	getProfile,
	playSound,
	backToLobby,
};
window.decadePlus = api;
const queue = Array.isArray(window.decadePlusQueue) ? window.decadePlusQueue : [];
for (const item of queue.splice(0)) {
	if (item?.series) registerRoster(item.series, item.options);
}

Object.assign(config, plusConfigs);
step("样式加载", loadStyles);
step("等比适配", installFit);
step("按钮手感", setupClicks);
step("大厅启动页注册", registerLobbySplash);
if (Array.isArray(lib.arenaReady)) lib.arenaReady.push(start);
else if (ui.arena) setTimeout(start, 0);

export { start as startPlus };
