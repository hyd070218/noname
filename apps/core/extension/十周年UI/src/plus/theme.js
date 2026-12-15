/**
 * @fileoverview 十周年体验增强 - 官方牌桌风格
 * @description
 * 样式都在 src/styles/plus-theme.css，这里只做三件需要脚本配合的小事：
 * - body.dui-plus-theme 开关；
 * - 给十周年UI 的手牌提示打标记（有内容时提示条才显示底色；有提示时让本体提示框让位），
 *   做法是包装 decadeUI.showHandTip 返回的提示元素的 show/hide/close，不改上游文件；
 * - 包装 game.Jindutiaoplayer：倒计时建好后挪进牌桌并加类名，好让它紧贴在提示条下方；
 * - 出牌阶段本体会在左侧再放一个「结束回合」，十周年UI 已把取消键改成「回合结束」，
 *   给本体那个打上标记，样式里只在取消键确实存在时把它藏起来（官方只有「确定 / 回合结束」两个键）。
 * 都是在原方法调用之后追加，原逻辑一行不动；关掉开关后只剩几个无样式的类名。
 */
import { lib, game, ui, _status } from "noname";
import { plusOn } from "./keys.js";

const COUNTDOWN_ID = "jindutiaopl";
let installed = false;

/** 菜单开关「官方牌桌风格」 */
export function setThemeEnabled(bool) {
	document.body.classList.toggle("dui-plus-theme", bool);
}

const handTips = () => {
	const tips = window.decadeUI?.statics?.handTips;
	return Array.isArray(tips) ? tips : [];
};

let syncQueued = false;

/**
 * 同步提示条状态：每个提示是否有字可显示，以及牌桌上是否有任何一条在显示。
 * 十周年UI 常常先 show 再追加文字、或先清空再重写，放到微任务里等这一串同步操作做完再看，避免提示条闪一下。
 */
const syncTips = () => {
	if (syncQueued) return;
	syncQueued = true;
	queueMicrotask(applyTipState);
};

const applyTipState = () => {
	syncQueued = false;
	let anyOn = false;
	for (const tip of handTips()) {
		if (!tip?.classList) continue;
		const filled = tip.isConnected && !tip.classList.contains("hidden") && !(tip.isEmpty?.() ?? !tip.textContent);
		tip.classList.toggle("plus-tip-filled", filled);
		if (filled) anyOn = true;
	}
	ui.arena?.classList.toggle("plus-tip-on", anyOn);
};

const patchTip = tip => {
	if (!tip || tip._plusThemePatched) return tip;
	tip._plusThemePatched = true;
	for (const name of ["show", "hide", "close", "clear"]) {
		const original = tip[name];
		if (typeof original !== "function") continue;
		tip[name] = function (...args) {
			const result = original.apply(this, args);
			syncTips();
			return result;
		};
	}
	return tip;
};

const hookHandTip = () => {
	const dui = window.decadeUI;
	if (!dui || typeof dui.showHandTip !== "function" || dui.showHandTip._plusTheme) return;
	const original = dui.showHandTip;
	const wrapped = function (...args) {
		const tip = patchTip(original.apply(this, args));
		syncTips();
		return tip;
	};
	wrapped._plusTheme = true;
	dui.showHandTip = wrapped;
	handTips().forEach(patchTip);
};

const hookCountdown = () => {
	const original = game.Jindutiaoplayer;
	if (typeof original !== "function" || original._plusTheme) return;
	const wrapped = function (...args) {
		const result = original.apply(this, args);
		const bar = document.getElementById(COUNTDOWN_ID);
		if (bar && ui.arena && plusOn(lib, "theme")) {
			bar.classList.add("plus-countdown");
			bar.dataset.plusStyle = String(lib.config.extension_十周年UI_jindutiaoYangshi ?? "2");
			ui.arena.appendChild(bar);
		}
		return result;
	};
	wrapped._plusTheme = true;
	game.Jindutiaoplayer = wrapped;
};

const markEndButton = () => {
	const event = _status.event;
	if (event?.name !== "chooseToUse" || event.type !== "phase") return;
	event.endButton?.classList?.add("plus-end-dup");
};

const hookEndButton = () => {
	const hooks = lib.hooks?.checkEnd;
	if (!hooks || typeof hooks.push !== "function") return;
	hooks.push(function plusTheme_markEndButton() {
		markEndButton();
	});
};

/** 牌桌建好时调用一次 */
export function setupTheme() {
	setThemeEnabled(plusOn(lib, "theme"));
	if (installed) return;
	installed = true;
	hookHandTip();
	hookCountdown();
	hookEndButton();
}
