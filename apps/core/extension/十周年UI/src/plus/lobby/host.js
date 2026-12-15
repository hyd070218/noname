/**
 * @fileoverview 大厅宿主：启动页接入、牌桌浮层、模式跳转、返回大厅
 * @description
 * 大厅以浮层形式盖在牌桌上（lib.arenaReady 之后），此时武将、技能、台词、稀有度等数据都已载入。
 * 另外通过本体公开的 lib.onloadSplashes 注册一个「十周年大厅」启动页样式：它只显示一帧宫殿载入画面，
 * 随即进入上次的模式，由浮层接管大厅，避免本体原启动页与大厅重复出现。
 * 全程只调用本体公开接口（saveConfig / reload / directstart），不改任何上游文件。
 */
import { lib, game, ui, _status } from "noname";
import { PLUS_KEYS, LOBBY_SPLASH_ID, plusOn } from "../keys.js";

const SESSION_KEY = "dui-plus-session";
const GOTO_LOBBY_KEY = "dui-plus-goto-lobby";

/** 大厅三大模式 */
export const LOBBY_MODES = {
	doudizhu: { mode: "doudizhu", name: "斗地主" },
	duo: { mode: "versus", name: "欢乐成双" },
	identity: { mode: "identity", name: "经典身份" },
};

const safeSession = {
	get: key => {
		try {
			return sessionStorage.getItem(key);
		} catch {
			return null;
		}
	},
	set: (key, value) => {
		try {
			sessionStorage.setItem(key, value);
		} catch {
			/* 隐私模式下 sessionStorage 不可用时忽略 */
		}
	},
	remove: key => {
		try {
			sessionStorage.removeItem(key);
		} catch {
			/* ignore */
		}
	},
};

export const lobbyEnabled = () => plusOn(lib, "lobby");

/**
 * 写入模式相关设置，返回是否有改动（牌桌浮层据此判断能否直接关闭大厅）
 * @param {"doudizhu"|"duo"|"identity"} key
 * @param {{ players?: number }} [options]
 */
function applyModeOptions(key, options = {}) {
	let changed = false;
	const set = (item, value, mode) => {
		if (lib.config.mode_config?.[mode]?.[item] !== value) {
			game.saveConfig(item, value, mode);
			changed = true;
		}
	};
	if (key === "duo") {
		set("versus_mode", "two", "versus");
	} else if (key === "identity") {
		set("identity_mode", "normal", "identity");
		set("player_number", String(options.players || 8), "identity");
	} else if (key === "doudizhu") {
		if (options.style) set("doudizhu_mode", options.style, "doudizhu");
	}
	return changed;
}

/**
 * 从大厅进入模式
 * @param {"doudizhu"|"duo"|"identity"} key
 * @param {Object} options
 * @param {{ close: Function }} host
 */
export function enterMode(key, options, host) {
	const target = LOBBY_MODES[key]?.mode;
	if (!target) return;
	const changed = applyModeOptions(key, options);
	safeSession.set(SESSION_KEY, "1");
	safeSession.remove(GOTO_LOBBY_KEY);

	// 牌桌浮层下，底下已经是同一模式、同一设置的新局（还在选将）：直接收起大厅，免去一次刷新
	if (lib.config.mode === target && !changed && !game.me?.name1) {
		host.close();
		return;
	}
	game.saveConfig("mode", target);
	localStorage.setItem(`${lib.configprefix}directstart`, "true");
	game.reload();
}

/** 返回大厅：刷新后由启动页（或牌桌浮层）展示大厅 */
export function backToLobby() {
	safeSession.set(GOTO_LOBBY_KEY, "1");
	localStorage.removeItem(`${lib.configprefix}directstart`);
	game.reload();
	// game.reload 会写入 show_splash_off 以跳过启动页；返回大厅时需要启动页，因此紧接着清掉
	localStorage.removeItem("show_splash_off");
}

/** 再来一局：保持当前模式直接开局 */
export function playAgain() {
	safeSession.set(SESSION_KEY, "1");
	localStorage.setItem(`${lib.configprefix}directstart`, "true");
	game.reload();
}

/** 启动页阶段要进入的模式：上次的模式，若不可用则身份局 */
function startupMode() {
	const all = lib.config.all?.mode || [];
	return all.includes(lib.config.mode) ? lib.config.mode : all.includes("identity") ? "identity" : all[0];
}

/**
 * 注册「十周年大厅」启动页样式：显示宫殿载入画面后直接进入上次的模式，由牌桌浮层展示大厅
 */
export function registerLobbySplash() {
	if (!Array.isArray(lib.onloadSplashes) || lib.onloadSplashes.some(s => s.id === LOBBY_SPLASH_ID)) return;
	const splash = {
		id: LOBBY_SPLASH_ID,
		name: "十周年大厅",
		init(node, resolve) {
			node.classList.add("plus-lobby-splash");
			node.innerHTML = `<div class="plus-splash-bg" style="background-image:url('${lib.assetURL}image/background/xinsha_bg.jpg')"></div><div class="plus-splash-text">十周年大厅<small>宫门开启中……</small></div>`;
			requestAnimationFrame(() => setTimeout(() => resolve(startupMode()), 120));
		},
		dispose(node) {
			node.classList.add("leaving");
			setTimeout(() => node.remove(), 400);
			return true;
		},
		preview(node) {
			node.classList.add("plus-lobby-preview");
			node.innerHTML = `<div class="plus-lobby-preview-text">十周年大厅<br><small>宫殿月夜 · 三大模式 · 武将图鉴</small></div>`;
		},
	};
	// 开启大厅时排在第一位：首次启动（尚未选过启动页样式）就默认使用大厅
	if (lobbyEnabled()) lib.onloadSplashes.unshift(splash);
	else lib.onloadSplashes.push(splash);
}

/** 让启动页使用大厅（开启大厅时调用） */
export function adoptLobbySplash(enabled) {
	if (enabled) {
		if (lib.config.splash_style !== LOBBY_SPLASH_ID) game.saveConfig("splash_style", LOBBY_SPLASH_ID);
		if (lib.config.show_splash === "off") game.saveConfig("show_splash", "init");
	} else if (lib.config.splash_style === LOBBY_SPLASH_ID) {
		game.saveConfig("splash_style", lib.onloadSplashes.find(s => s.id !== LOBBY_SPLASH_ID)?.id || "style1");
	}
}

/**
 * 牌桌已建好时，判断是否需要用浮层显示大厅
 * @param {(root: HTMLElement, host: Object) => { destroy(): void }} mountLobby
 */
export function maybeShowLobbyOverlay(mountLobby) {
	const goto = safeSession.get(GOTO_LOBBY_KEY) === "1";
	const firstInSession = safeSession.get(SESSION_KEY) !== "1";
	safeSession.set(SESSION_KEY, "1");
	safeSession.remove(GOTO_LOBBY_KEY);
	if (!lobbyEnabled() || _status.connectMode || _status.video || !(goto || firstInSession)) return;
	if (!["identity", "doudizhu", "versus", "guozhan", "single", "boss", "brawl"].includes(lib.config.mode)) return;

	const root = document.createElement("div");
	root.className = "plus-lobby-overlay";
	document.body.appendChild(root);
	let mounted = null;
	const close = () => {
		root.classList.add("closing");
		setTimeout(() => {
			mounted?.destroy();
			root.remove();
		}, 380);
	};
	mounted = mountLobby(root, { context: "overlay", close, openMenu: () => ui.click.configMenu?.() });
}
