/**
 * @fileoverview 十周年体验增强 - 官方体验预设
 * @description
 * 首次启用时自动应用一次（按版本号记录），之后玩家在菜单里改动的设置一律以玩家为准；
 * 菜单里的「一键恢复」按钮会强制重新应用。
 *
 * 这里不改任何上游默认值，只调用上游自己的配置处理函数，保证行为与玩家手动点选完全一致。
 */
import { lib, game } from "noname";
import { onCardGhostEffectClick } from "../config/handlers/card-handlers.js";
import { onMeanPrettifyClick } from "../config/handlers/appearance-handlers.js";
import { onLoadingStyleUpdate } from "../config/handlers/component-handlers.js";
import { PLUS_KEYS } from "./keys.js";
import { adoptLobbySplash } from "./lobby/host.js";
import { setHudEnabled } from "./hud.js";

/** 预设版本：以后新增预设时 +1，老玩家只会补应用新增的部分 */
const PRESET_VERSION = 2;

/** 十周年风格牌桌背景，本体自带素材（image/background/xinsha_bg.jpg） */
const DECADE_BACKGROUND = "xinsha_bg";

const cfg = key => lib.config[`extension_十周年UI_${key}`];

/**
 * 关闭「幻影出牌」拖尾。
 * 它每帧对移动中的牌调用 getBoundingClientRect（强制同步布局）并生成带模糊滤镜的残影。
 * 固定种子同一局对比：卡顿帧（>33ms）−39%，布局计算次数 −64%，详见 docs/plus-customization.md。
 */
const presetGhostOff = force => {
	if (force || cfg("cardGhostEffect") !== false) onCardGhostEffectClick(false);
};

/** 局内选项框使用十周年暗金边框（上游已有的 loadingStyle=on，素材 dialog2.png） */
const presetDialogStyle = force => {
	const current = cfg("loadingStyle");
	if (force || !current || current === "off") {
		game.saveConfig("extension_十周年UI_loadingStyle", "on");
		onLoadingStyleUpdate();
	}
};

/** 选项菜单使用上游的「菜单美化」全屏样式 */
const presetMenuStyle = force => {
	if (force || !cfg("meanPrettify")) onMeanPrettifyClick(true);
};

/** 牌桌背景：只替换本体灰色默认背景，不覆盖玩家自己选的背景 */
const presetBackground = force => {
	const items = lib.configMenu?.appearence?.config?.image_background?.item;
	if (!items || !(DECADE_BACKGROUND in items)) return;
	if (lib.config.hiddenBackgroundPack?.includes(DECADE_BACKGROUND)) return;

	const current = lib.config.image_background || "default";
	if (!force && current !== "default") return;
	if (current === DECADE_BACKGROUND && !lib.config.image_background_random) return;

	game.saveConfig("image_background", DECADE_BACKGROUND);
	game.saveConfig("image_background_random", false);
	lib.init.background?.();
	game.updateBackground?.();
};

/**
 * 第二期（v2）：启动页使用十周年大厅；强制恢复时把体验增强各开关恢复为默认开启
 * @param {boolean} force
 */
const presetLobby = force => {
	if (force) {
		for (const key of ["lobby", "hud", "choose", "results", "sound", "polish"]) game.saveConfig(PLUS_KEYS[key], true);
		game.saveConfig(PLUS_KEYS.fx, "mid");
		document.body.classList.add("dui-plus", "dui-plus-choose");
		document.documentElement.dataset.plusFx = "mid";
		setHudEnabled(true);
	}
	if (lib.config[PLUS_KEYS.lobby] !== false) adoptLobbySplash(true);
};

/**
 * 应用十周年官方体验预设
 * @param {{ force?: boolean }} [options] - force 为 true 时无视版本记录，强制恢复全部预设
 */
export function applyPresets({ force = false } = {}) {
	const applied = Number(lib.config[PLUS_KEYS.presetVersion]) || 0;
	if (!force && applied >= PRESET_VERSION) return;

	if (force || applied < 1) {
		presetGhostOff(force);
		presetDialogStyle(force);
		presetMenuStyle(force);
		presetBackground(force);
	}
	if (force || applied < 2) {
		presetLobby(force);
	}

	game.saveConfig(PLUS_KEYS.presetVersion, PRESET_VERSION);
}
