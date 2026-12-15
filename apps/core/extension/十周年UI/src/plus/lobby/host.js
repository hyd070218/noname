/**
 * @fileoverview 大厅宿主：启动页接入、牌桌浮层、模式跳转、返回大厅
 * @description
 * 大厅以浮层形式盖在牌桌上（lib.arenaReady 之后），此时武将、技能、台词、稀有度等数据都已载入。
 * - 通过本体公开的 lib.onloadSplashes 注册「十周年大厅」启动页样式，开启大厅时强制使用它，
 *   老存档里记住的原版模式选择页不会再出现；
 * - 扩展导入那一刻就铺一层“宫门开启中”遮罩，一直盖到大厅浮层出现，中间不露牌桌；
 * - 大厅显示期间用 game.pause2() 暂停牌局（与本体打开菜单时相同），选将不会在大厅底下开始、计时不空转。
 * 全程只调用本体公开接口（saveConfig / reload / directstart / pause2），不改任何上游文件。
 */
import { lib, game, ui, get, _status } from "noname";
import { PLUS_KEYS, LOBBY_SPLASH_ID, plusOn } from "../keys.js";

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
 * 本次页面是怎么打开的（扩展导入时本体还没清理这些标记）：
 * directstart 是大厅进模式 / 再来一局写的，show_splash_off 是本体 game.reload 写的，都属于“牌局内刷新”，不弹大厅。
 */
const BOOT = (() => {
	try {
		return {
			directStart: !!localStorage.getItem(`${lib.configprefix}directstart`),
			reloaded: !!localStorage.getItem("show_splash_off"),
		};
	} catch {
		return { directStart: false, reloaded: false };
	}
})();

/** 这次打开页面是否要展示大厅 */
function wantLobby() {
	if (!lobbyEnabled()) return false;
	if (safeSession.get(GOTO_LOBBY_KEY) === "1") return true;
	return !BOOT.directStart && !BOOT.reloaded;
}

/* ---------------- 开屏遮罩 ---------------- */
let bootCover = null;

function showBootCover() {
	if (bootCover || !document.body) return;
	bootCover = document.createElement("div");
	bootCover.className = "plus-boot-cover";
	bootCover.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;z-index:100000;background:#0b0705;pointer-events:none;transition:opacity .4s ease";
	bootCover.innerHTML = `<div class="plus-splash-bg" style="background-image:url('${lib.assetURL}image/background/xinsha_bg.jpg')"></div><div class="plus-splash-text">十周年大厅<small>宫门开启中……</small></div>`;
	document.body.appendChild(bootCover);
	// 兜底：无论如何 20 秒后撤掉
	setTimeout(hideBootCover, 20000);
}

function hideBootCover() {
	const node = bootCover;
	if (!node) return;
	bootCover = null;
	node.classList.add("leaving");
	setTimeout(() => node.remove(), 420);
}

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
			// 画面由开屏遮罩负责（它会一直盖到大厅出现），这里直接进入上次的模式
			node.classList.add("plus-lobby-splash");
			showBootCover();
			resolve(startupMode());
		},
		dispose() {
			return false;
		},
		preview(node) {
			node.classList.add("plus-lobby-preview");
			node.innerHTML = `<div class="plus-lobby-preview-text">十周年大厅<br><small>宫殿月夜 · 三大模式 · 武将图鉴</small></div>`;
		},
	};
	if (lobbyEnabled()) {
		lib.onloadSplashes.unshift(splash);
		// 老存档会记住第一次见到的原版启动页（style1 等），开启大厅时改为大厅，否则一打开还是旧的模式选择页
		if (lib.config.splash_style !== LOBBY_SPLASH_ID) game.saveConfig("splash_style", LOBBY_SPLASH_ID);
		if (wantLobby()) showBootCover();
	} else {
		lib.onloadSplashes.push(splash);
	}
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
	const show = wantLobby();
	safeSession.remove(GOTO_LOBBY_KEY);
	if (!show || _status.connectMode || _status.video || !["identity", "doudizhu", "versus", "guozhan", "single", "boss", "brawl"].includes(lib.config.mode)) {
		hideBootCover();
		return;
	}

	// 大厅盖着的时候牌局不往下走：选将事件要等大厅收起后才开始
	const paused = !_status.paused2;
	if (paused) game.pause2();
	// 本体进入模式时挂了一个 10 秒的“游戏似乎未正常载入”自检（lib.init.reset），要等选将框弹出（onfree）才撤掉。
	// 大厅暂停期间选将框不会弹，玩家在大厅多待 10 秒就会被问“是否禁用扩展并重新打开”。
	// 能走到这里说明牌桌已正常建好，自检可以提前撤掉；lib.onfree 里排队的任务不受影响，选将框弹出时照常执行。
	if (window.resetGameTimeout) {
		clearTimeout(window.resetGameTimeout);
		delete window.resetGameTimeout;
	}

	const root = document.createElement("div");
	root.className = "plus-lobby-overlay";
	document.body.appendChild(root);
	let mounted = null;
	let closed = false;
	const close = () => {
		if (closed) return;
		closed = true;
		root.classList.add("closing");
		if (paused) {
			// 牌局从现在开始计时
			lib.status.date = new Date();
			lib.status.dateDelayed = 0;
			if (ui.time4) ui.time4.starttime = get.utc();
			game.resume2();
		}
		setTimeout(() => {
			mounted?.destroy();
			root.remove();
		}, 380);
	};
	mounted = mountLobby(root, { context: "overlay", close, openMenu: () => ui.click.configMenu?.() });
	// 大厅画好后再撤掉开屏遮罩，中间不露出牌桌
	requestAnimationFrame(() => requestAnimationFrame(hideBootCover));
}
