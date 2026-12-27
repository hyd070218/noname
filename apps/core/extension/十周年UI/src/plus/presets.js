/**
 * @fileoverview 十周年体验增强 - 官方体验预设
 * @description
 * 首次启用时自动应用一次（按版本号记录），之后玩家在菜单里改动的设置一律以玩家为准；
 * 菜单里的「一键恢复」按钮会强制重新应用。
 *
 * 这里不改任何上游默认值，只调用上游自己的配置处理函数，保证行为与玩家手动点选完全一致。
 */
import { lib, game, ui } from "noname";
import { onCardGhostEffectClick, onCardPrettifyClick } from "../config/handlers/card-handlers.js";
import { onMeanPrettifyClick } from "../config/handlers/appearance-handlers.js";
import { onLoadingStyleUpdate } from "../config/handlers/component-handlers.js";
import { PLUS_KEYS } from "./keys.js";
import { adoptLobbySplash } from "./lobby/host.js";
import { TOGGLES, setFxLevel, setToggle } from "./toggles.js";

/** 预设版本：以后新增预设时 +1，老玩家只会补应用新增的部分 */
const PRESET_VERSION = 7;

/** 官方十周年牌桌是米黄色云纹石桌，本体自带的 ol_bg 最接近（image/background/ol_bg.jpg） */
const DECADE_BACKGROUND = "ol_bg";

/** 预设 v1/v2 用过的宫殿夜景背景；v3 换成米黄桌面时，只替换它和本体默认背景 */
const OLD_PRESET_BACKGROUND = "xinsha_bg";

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

/**
 * 牌桌背景：只替换本体灰色默认背景（以及我们早先预设的背景），不覆盖玩家自己选的背景
 * @param {boolean} force
 * @param {string[]} [replaceable] - 当前背景属于这些时才替换
 */
const presetBackground = (force, replaceable = ["default"]) => {
	const items = lib.configMenu?.appearence?.config?.image_background?.item;
	if (!items || !(DECADE_BACKGROUND in items)) return;
	if (lib.config.hiddenBackgroundPack?.includes(DECADE_BACKGROUND)) return;

	const current = lib.config.image_background || "default";
	if (!force && !replaceable.includes(current)) return;
	if (current === DECADE_BACKGROUND && !lib.config.image_background_random) return;

	game.saveConfig("image_background", DECADE_BACKGROUND);
	game.saveConfig("image_background_random", false);
	lib.init.background?.();
	game.updateBackground?.();
};

/**
 * 第二期（v2）：启动页使用十周年大厅；强制恢复时把体验增强各开关恢复为默认
 * @param {boolean} force
 */
const presetLobby = force => {
	if (force) {
		for (const { key, init } of TOGGLES) setToggle(key, init);
		setFxLevel("mid");
	}
	if (lib.config[PLUS_KEYS.lobby] !== false) adoptLobbySplash(true);
};

/**
 * 第六期（v4）：十周年UI「中二模式」会把技能/阵亡台词做成文字气泡盖在武将头像上。
 * 只关掉文字气泡，技能语音照常播放（上游 game.trySkillAudio 只用这个开关决定要不要 player.say）。
 * @param {boolean} force
 */
const presetSkillQuoteOff = force => {
	if (force || cfg("skillDieAudio") !== false) game.saveConfig("extension_十周年UI_skillDieAudio", false);
};

/**
 * 第七期（v5）：手牌换成十周年UI 自带、与官方牌桌同款的「online」水墨牌面（缺的牌由 cardFace.js 补齐）。
 * 只替换默认的「decade」，玩家自己选过别的牌面就不动。
 * @param {boolean} force
 */
const presetCardFace = force => {
	const current = cfg("cardPrettify");
	if (force || !current || current === "decade") onCardPrettifyClick("online");
};

/**
 * 第七期（v5）：双击出牌改为默认打开。本体第一次载入扩展时就把当时的默认值（关）写进了存档，
 * 老玩家不补这一次就一直是关着的；补完以后以玩家自己的选择为准。
 */
const presetDoublePlay = () => {
	if (lib.config[PLUS_KEYS.dblPlay] === false) game.saveConfig(PLUS_KEYS.dblPlay, true);
};

/**
 * 十周年UI 首次载入和升级后，会隔一秒弹出原作者的欢迎窗（一首诗配头像），盖在大厅上。
 * 只收走这一次自动弹出的；玩家在扩展设置里主动点开的不受影响。
 */
function skipAuthorWelcome() {
	const watcher = new MutationObserver(records => {
		for (const { addedNodes } of records) {
			for (const node of addedNodes) {
				if (!node.classList?.contains("decade-welcome-overlay")) continue;
				node.remove();
				watcher.disconnect();
			}
		}
	});
	watcher.observe(document.body, { childList: true });
	setTimeout(() => watcher.disconnect(), 5000);
	document.querySelector(".decade-welcome-overlay")?.remove();
}

/**
 * 第一次进牌桌不再弹“欢迎来到无名杀，是否进入新手向导”，本体升级后也不再插一屏更新日志，直接开局。
 * 只替从没看过向导的新存档跳过：玩家在「选项 → 其它」里点了“重置新手向导”（本体把它存成 false），下一局照常弹出来。
 * 更新日志在「选项 → 其它 → 更新」里随时可看。
 */
export function quietStart() {
	if (lib.config.new_tutorial === undefined) {
		game.saveConfig("new_tutorial", true);
		ui.arena?.classList.remove("only_dialog");
	}
	if (lib.config.version !== lib.version) game.saveConfig("version", lib.version);
	skipAuthorWelcome();
	// 全新存档第一次载入时，牌桌比「历史记录栏：关闭」这个默认值先建好，整局都会在桌面中间滚动文字
	if (lib.config.show_log === "off" && ui.arenalog) ui.arenalog.style.display = "none";
}

/**
 * 第九期（v6）：十周年UI「武将彩蛋」会让武将在头像上弹玩笑话（如蔡文姬回合开始时的“镇魂曲”），官方没有，默认关掉。
 */
const presetEasterEggsOff = force => {
	if (force || cfg("audioEasterEggs") !== false) game.saveConfig("extension_十周年UI_audioEasterEggs", false);
};

/**
 * 第十期（v7）：
 * - 选将时不再摆出“选择身份”一行，身份和座位随机，和官方一样；想自己挑的可以在「设置 → 模式与数据」里打开。
 * - 开局送一张手气卡：起手牌不好可以整手换一次（本体自带，身份局和斗地主生效，智斗除外）。
 */
const presetOfficialStart = () => {
	for (const mode of ["identity", "versus"]) game.saveConfig("change_identity", false, mode);
	for (const mode of ["identity", "doudizhu"]) game.saveConfig("change_card", "once", mode);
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
	if (!force && applied < 3) {
		presetBackground(false, ["default", OLD_PRESET_BACKGROUND]);
	}
	if (force || applied < 4) {
		presetSkillQuoteOff(force);
	}
	if (force || applied < 5) {
		presetCardFace(force);
		presetDoublePlay();
	}
	if (force || applied < 6) {
		presetEasterEggsOff(force);
	}
	if (force || applied < 7) {
		presetOfficialStart();
	}
	// 全新存档的斗地主默认走官方的抢地主；玩过的存档保留玩家上次选的玩法
	if (!force && applied === 0) game.saveConfig("doudizhu_mode", "huanle", "doudizhu");

	game.saveConfig(PLUS_KEYS.presetVersion, PRESET_VERSION);
}
