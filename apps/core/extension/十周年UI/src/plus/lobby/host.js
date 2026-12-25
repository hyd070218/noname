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

/** 支持十周年大厅浮层的模式 */
export const SUPPORTED_LOBBY_MODES = ["identity", "doudizhu", "versus", "guozhan", "single", "boss", "brawl"];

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
	const host = document.documentElement || document.body;
	if (bootCover || !host) return;
	bootCover = document.createElement("div");
	bootCover.className = "plus-boot-cover";
	bootCover.style.cssText =
		"position:fixed;inset:0;width:100vw;height:100vh;z-index:100000;background:#0b0705;overflow:hidden;pointer-events:none;display:flex;align-items:center;justify-content:center;margin:0;padding:0;transform:none;opacity:1;transition:opacity .28s ease";
	bootCover.innerHTML =
		`<div class="plus-splash-bg" style="position:absolute;inset:-3%;width:auto;height:auto;background-size:cover;background-position:center;opacity:.55;transform:none;transition:none;background-image:url('${lib.assetURL}image/background/xinsha_bg.jpg')"></div>` +
		`<div class="plus-splash-text" style="position:relative;z-index:1;left:auto;right:auto;top:auto;text-align:center;font-family:'FZBeiWeiKaiShu','Kaiti SC','STKaiti','KaiTi',serif;font-size:52px;line-height:1.25;letter-spacing:12px;text-indent:12px;color:#ffe08a;text-shadow:0 -1px 0 #fff6d0,0 3px 0 #8a5412,0 6px 14px rgba(0,0,0,.9);transform:none;transition:none">十周年大厅` +
		`<small style="display:block;margin-top:12px;font-family:'FZBeiWeiKaiShu','Noto Serif SC','Songti SC',serif;font-size:16px;line-height:1.4;letter-spacing:4px;text-indent:4px;color:#e9d6aa;text-shadow:0 1px 3px #000;transform:none;transition:none">宫门开启中……</small></div>`;
	host.appendChild(bootCover);
	// 兜底：无论如何 20 秒后撤掉
	setTimeout(hideBootCover, 20000);
}

export function hideBootCover() {
	const node = bootCover;
	if (!node) return;
	bootCover = null;
	node.classList.add("leaving");
	node.style.opacity = "0";
	setTimeout(() => node.remove(), 320);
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
	if (!SUPPORTED_LOBBY_MODES.includes(lib.config.mode)) {
		game.saveConfig("mode", "identity");
	}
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

/** 启动页阶段要进入的模式：优先上次的模式（若在大厅支持列表中），否则身份局 */
function startupMode() {
	const all = lib.config.all?.mode || [];
	if (wantLobby()) {
		if (SUPPORTED_LOBBY_MODES.includes(lib.config.mode) && all.includes(lib.config.mode)) return lib.config.mode;
		return all.includes("identity") ? "identity" : SUPPORTED_LOBBY_MODES.find(m => all.includes(m)) || all[0];
	}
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

/** 高级菜单的下拉选项从点的地方往右下排，靠窗口边时会伸出去；打开后整块挪回窗口里 */
function keepPopupInside() {
	const menu = document.querySelector("#window > .popup-container:not(.hidden) > .menu");
	if (!menu) return;
	const box = menu.parentNode;
	const right = box.offsetWidth - 10 - menu.offsetWidth;
	const lowest = box.offsetHeight - 10 - menu.offsetHeight;
	if (menu.offsetLeft > right) menu.style.left = `${Math.max(10, right)}px`;
	if (menu.offsetTop > lowest) menu.style.top = `${Math.max(10, lowest)}px`;
}

/** 为本体系统设置菜单统一挂载右上角 × 关闭按钮、暗底点击关闭与全局 Esc 快捷键（大厅与牌局内均生效） */
let menuChromeInstalled = false;

export function enhanceMenuContainer() {
	const container = ui.menuContainer;
	if (!container) return;
	if (!container._plusBackdropBound) {
		container._plusBackdropBound = true;
		container.addEventListener("click", e => {
			if (e.target !== container) return;
			if (!container.classList.contains("hidden")) {
				ui.click?.configMenu?.();
			}
		});
		// 选项行自己拦下了冒泡，要在捕获阶段听
		container.addEventListener(lib.config.touchscreen ? "touchend" : "click", () => requestAnimationFrame(keepPopupInside), true);
		// 放下拉选项的弹层，本体紧跟着菜单建
		const drop = container.nextElementSibling;
		if (drop?.classList.contains("popup-container")) drop.classList.add("plus-menu-drop");
	}
	const main = container.querySelector(".menu.main");
	if (main && !main.querySelector(".plus-menu-close")) {
		const closeBtn = document.createElement("button");
		closeBtn.type = "button";
		closeBtn.className = "plus-menu-close";
		closeBtn.setAttribute("aria-label", "关闭系统设置");
		closeBtn.title = "关闭（Esc）";
		closeBtn.textContent = "×";
		closeBtn.addEventListener("click", e => {
			e.stopPropagation();
			if (!container.classList.contains("hidden")) {
				ui.click?.configMenu?.();
			}
		});
		main.appendChild(closeBtn);
	}
}

export function setupMenuChrome() {
	if (menuChromeInstalled || !ui.window) return;
	menuChromeInstalled = true;
	enhanceMenuContainer();
	const obs = new MutationObserver(() => {
		if (ui.menuContainer) enhanceMenuContainer();
	});
	obs.observe(ui.window, { childList: true });
	window.addEventListener(
		"keydown",
		e => {
			if (e.key !== "Escape") return;
			if (!ui.menuContainer || ui.menuContainer.classList.contains("hidden")) return;
			e.stopPropagation();
			const openPopup = document.querySelector("#window > .popup-container:not(.hidden)");
			if (openPopup) {
				if (lib.config.touchscreen) openPopup.dispatchEvent(new Event("touchend", { bubbles: true }));
				else openPopup.click();
				return;
			}
			ui.click?.configMenu?.();
		},
		true
	);
}

/**
 * 牌桌已建好时，判断是否需要用浮层显示大厅
 * @param {(root: HTMLElement, host: Object) => { destroy(): void }} mountLobby
 */
export function maybeShowLobbyOverlay(mountLobby) {
	const show = wantLobby();
	safeSession.remove(GOTO_LOBBY_KEY);
	if (!show || _status.connectMode || _status.video || !SUPPORTED_LOBBY_MODES.includes(lib.config.mode)) {
		hideBootCover();
		return;
	}

	// 大厅盖着的时候牌局不往下走：选将事件要等大厅收起后才开始
	const paused = !_status.paused2;
	if (paused) game.pause2();
	// 拦截大厅打开期间由系统设置菜单关闭触发的同步 game.resume2()，防止底下牌局偷跑进选将
	const rawResume2 = paused && typeof game.resume2 === "function" ? game.resume2 : null;
	let blockResume = paused;
	if (rawResume2) {
		game.resume2 = function (...args) {
			if (blockResume) return;
			return rawResume2.apply(this, args);
		};
	}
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
	let menuObserver = null;
	let prewarmTimer = null;

	const ensureMenuReady = () => {
		if (closed) return;
		if (!ui.menuContainer && typeof ui.create?.menu === "function") {
			const rawCreateMenu = ui.create.menu;
			rawCreateMenu.call(ui.create);
			ui.config2?.classList.remove("hidden");
			ui.roundmenu?.classList.remove("transparent2");
			ui.create.menu = function (connectMenu, ...rest) {
				if (!connectMenu && ui.menuContainer) return;
				return rawCreateMenu.call(this, connectMenu, ...rest);
			};
		}
		enhanceMenuContainer();
	};

	const close = () => {
		if (closed) return;
		closed = true;
		clearTimeout(prewarmTimer);
		prewarmTimer = null;
		menuObserver?.disconnect();
		menuObserver = null;
		document.body.classList.remove("plus-lobby-menu-open");
		root.classList.add("closing");
		blockResume = false;
		if (rawResume2 && game.resume2 !== rawResume2) {
			game.resume2 = rawResume2;
		}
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
	const openMenu = () => {
		if (closed) return;
		clearTimeout(prewarmTimer);
		prewarmTimer = null;
		// 大厅暂停期间本体的 lib.onfree 尚未执行，原地初始化一次系统菜单（不关闭大厅、不恢复底下的牌局）
		ensureMenuReady();
		if (typeof ui.click?.configMenu !== "function") return;
		const wasHidden = ui.menuContainer?.classList.contains("hidden");
		if (ui.menuContainer && !menuObserver) {
			menuObserver = new MutationObserver(() => {
				if (closed) return;
				const isOpen = !ui.menuContainer.classList.contains("hidden");
				document.body.classList.toggle("plus-lobby-menu-open", isOpen);
			});
			menuObserver.observe(ui.menuContainer, { attributes: true, attributeFilter: ["class"] });
		}
		if (wasHidden) document.body.classList.add("plus-lobby-menu-open");
		ui.click.configMenu();
		// 从大厅点击「系统设置」默认直达「选项」页，而不是易误解的「开始」模式页
		if (wasHidden && typeof ui.click?.menuTab === "function") {
			ui.click.menuTab("选项");
		}
	};
	mounted = mountLobby(root, { context: "overlay", close, openMenu });
	// 大厅画好后再撤掉开屏遮罩，并在空闲片刻后静默预建系统菜单，保证点击「系统设置」秒开无卡顿
	requestAnimationFrame(() =>
		requestAnimationFrame(() => {
			hideBootCover();
			prewarmTimer = setTimeout(ensureMenuReady, 350);
		})
	);
}
