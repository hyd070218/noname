/**
 * @fileoverview 十周年体验增强 - 官方牌桌风格
 * @description
 * 样式都在 src/styles/plus-theme.css，这里只做几件需要脚本配合的小事：
 * - body.dui-plus-theme 开关；
 * - 给十周年UI 的手牌提示打标记（有内容时提示条才显示底色；有提示时让本体提示框让位），
 *   做法是包装 decadeUI.showHandTip 返回的提示元素的 show/hide/close，不改上游文件；
 * - 包装 game.Jindutiaoplayer：倒计时建好后挪进牌桌并加类名，好让它紧贴在提示条下方；
 * - 手机、平板上去掉十周年UI 的 dui-mobile，和电脑用同一套按钮、提示条；
 * - 出牌阶段本体会在左侧再放一个「结束回合」，十周年UI 已把取消键改成「回合结束」，
 *   给本体那个打上标记，样式里只在取消键确实存在时把它藏起来（官方只有「确定 / 回合结束」两个键）。
 * 都是在原方法调用之后追加，原逻辑一行不动；关掉开关后只剩几个无样式的类名。
 */
import { lib, game, ui, _status } from "noname";
import { deck, layoutDeck } from "./deck.js";
import { plusOn } from "./keys.js";

const COUNTDOWN_ID = "jindutiaopl";
let installed = false;

/** 菜单开关「官方牌桌风格」 */
export function setThemeEnabled(bool) {
	document.body.classList.toggle("dui-plus-theme", bool);
	layoutDeck();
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

/** 按钮上方写着字的几条：提示条、说明栏、本体自己的提示框（有提示条时它让位，不算）。浮窗摆位置时要避开它们 */
export const STRIPS = "#arena > .hand-tip.plus-tip-filled, #arena > .plus-guide.plus-guide-on, #arena:not(.plus-tip-on) > .dialog.prompt:not(.hidden):not(.removing) > .content-container > .content";

/** 提示条只有一行：字多时把字缩小，而不是截成“是否使用【无懈可…”；缩到最小还放不下的交给说明栏（guide.js） */
const TIP_SIZE = 20;
const TIP_SIZE_MIN = 15;
/** 两头的端饰各占 48px，离牌桌两边各 30px，人名两侧的空留 20px */
const TIP_EDGE = 176;

/** 一行放得下这段字的字号。按字数估算，不读排版：汉字和全角标点占一格，字母数字占半格多，每个字另有 1px 字距 */
const tipSizeOf = text => {
	let cells = 0;
	for (const char of text) cells += char > "\u1fff" ? 1 : 0.6;
	return Math.floor((ui.arena.offsetWidth - TIP_EDGE - text.length) / Math.max(cells, 1));
};

/** 这段字在提示条里放得下吗 */
export const tipFits = text => tipSizeOf(text) >= TIP_SIZE_MIN;

const fitTip = tip => {
	const size = `${Math.max(TIP_SIZE_MIN, Math.min(TIP_SIZE, tipSizeOf(tip.textContent)))}px`;
	if (tip.style.getPropertyValue("--plus-tip-size") !== size) tip.style.setProperty("--plus-tip-size", size);
};

/** 提示条写完之后、画到屏幕之前改写它的函数（guide.js 用） */
const tipWriters = [];
export const onTipWrite = fn => tipWriters.push(fn);

const applyTipState = () => {
	// 改写期间 syncQueued 仍为 true，改写本身不会再排一次微任务
	for (const fn of tipWriters) {
		try {
			fn();
		} catch (e) {
			// 个别技能的条件函数会报错：不能让提示条从此停在这一步
			console.warn("[十周年UI·体验增强] 提示条改写失败：", e);
		}
	}
	syncQueued = false;
	let anyOn = false;
	for (const tip of handTips()) {
		if (!tip?.classList) continue;
		const filled = tip.isConnected && !tip.classList.contains("hidden") && !(tip.isEmpty?.() ?? !tip.textContent);
		tip.classList.toggle("plus-tip-filled", filled);
		if (!filled) continue;
		anyOn = true;
		fitTip(tip);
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
	// 上游用 innerText 取字，读它会让浏览器当场排一次版；提示条里只有纯文字 span，textContent 结果相同
	if (typeof tip.strokeText === "function") {
		tip.strokeText = function () {
			this.dataset.text = this.textContent;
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

/** 十周年UI 倒计时剩余这么多格时变红 */
const COUNTDOWN_RED = 395 / 3;

/**
 * 十周年UI 用定时器每几十毫秒改一次进度条的 width，等于整局都在不停地触发重新排版。
 * 这里停掉那个定时器，换成合成线程播放的一段位移动画：总时长、变红时机、到点自动消失都与原来一致，走得更匀、不占主线程。
 */
const smoothCountdown = bar => {
	const box = bar.firstElementChild;
	const total = Number(box?.data);
	const tick = parseFloat(lib.config.extension_十周年UI_jindutiaoST);
	if (!(total > 0) || !(tick > 0) || typeof box.animate !== "function") return;
	clearInterval(window.timer);
	box.getAnimations().forEach(animation => animation.cancel());
	box.style.width = `${total}px`;
	box.style.backgroundColor = total <= COUNTDOWN_RED ? "rgba(230,56,65,0.88)" : "rgb(230,151,91)";
	box.animate([{ transform: "translateX(0)" }, { transform: "translateX(-100%)" }], { duration: total * tick, easing: "linear", fill: "forwards" });
	const finish = () => {
		delete window.timer;
		bar.remove();
	};
	const redIn = Math.max(0, total - COUNTDOWN_RED) * tick;
	window.timer = setTimeout(() => {
		box.style.backgroundColor = "rgba(230,56,65,0.88)";
		window.timer = setTimeout(finish, total * tick - redIn);
	}, redIn);
	if (window.timer2) {
		// 第二条（特殊贴图）在本风格里不显示，只保留它走完时清掉标记的作用
		const second = bar.querySelectorAll(":scope > div")[1];
		clearInterval(window.timer2);
		window.timer2 = setTimeout(
			() => {
				delete window.timer2;
				delete window.jindutiaoTeshu;
			},
			((Number(second?.data) || 0) * tick) / 2
		);
	}
};

/** 是不是真的在等自己做选择（观星一类的挪牌界面本体不写 imchoosing） */
const isAsked = () => _status.imchoosing || ui.arena.classList.contains("choose-to-move");

/** 倒计时细条左端的小绿牌：现在是哪个阶段在等自己 */
const PHASES = { phaseZhunbei: "准备阶段", phaseJudge: "判定阶段", phaseDraw: "摸牌阶段", phaseUse: "出牌阶段", phaseDiscard: "弃牌阶段", phaseJieshu: "结束阶段" };

const phaseText = () => {
	for (let event = _status.event, i = 0; event && i < 14; event = event.parent, i++) {
		if (event.type === "wuxie" || event.name === "_wuxie") return "无懈响应";
		if (event.name === "dying" || event.name === "_save") return "濒死求援";
		if (PHASES[event.name]) return event.player === game.me ? PHASES[event.name] : "响应";
	}
	return _status.gameStarted ? "响应" : "";
};

const phaseTag = () => {
	let tag = ui.arena.querySelector(":scope > .plus-phase-tag");
	if (!tag) {
		tag = document.createElement("div");
		tag.className = "plus-phase-tag";
		ui.arena.appendChild(tag);
	}
	return tag;
};

/**
 * 十周年UI 只看“自己的事件暂停了没有”，自己用牌后的动画停顿也会让倒计时在桌面中间闪一下。
 * 这里等真正轮到自己选择时才露出来，并从头开始走。
 */
const showWhenAsked = (bar, smooth) => {
	let shown = null;
	let watch = 0;
	const tag = phaseTag();
	const sync = () => {
		if (!bar.isConnected) {
			if (document.getElementById(COUNTDOWN_ID) === null) tag.classList.remove("show");
			return clearInterval(watch);
		}
		const asked = !!isAsked();
		const text = asked ? phaseText() : "";
		if (text && tag.textContent !== text) tag.textContent = text;
		tag.classList.toggle("show", !!text);
		if (asked === shown) return;
		shown = asked;
		bar.classList.toggle("plus-asked", asked);
		if (!smooth) return;
		if (asked) smoothCountdown(bar);
		else clearTimeout(window.timer); // 没在问的时候不走，免得半路走完把条删掉
	};
	watch = setInterval(sync, 100);
	sync();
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
			const smooth = document.body.dataset.style === "on" && !ui.arena.classList.contains("dui-mobile");
			showWhenAsked(bar, smooth);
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
		syncControlBarClearance();
	});
};

let barFrame = 0;
let barKey = "";

/** 影响按钮条高度的只有：有哪些按钮、几个字、牌桌多大。没变就不必再量 */
const controlBarKey = (arena, controls) => {
	let key = `${arena.offsetWidth}x${arena.offsetHeight}|${game.documentZoom || 1}|${controls.className}`;
	for (const child of controls.children) key += `|${child.className},${child.childElementCount},${child.textContent.length}`;
	return key;
};

const measureControlBar = () => {
	cancelAnimationFrame(barFrame);
	barFrame = 0;
	const arena = ui.arena;
	const controls = ui.control;
	if (!arena || !controls || !plusOn(lib, "theme")) return;
	if (document.body.classList.contains("plus-choosing")) {
		barKey = "";
		return;
	}
	const key = controlBarKey(arena, controls);
	if (key === barKey) return;
	barKey = key;
	// 窗口大小变了，提示条的字号也要重算
	syncTips();
	const zoom = game.documentZoom || 1;
	const arenaRect = arena.getBoundingClientRect();
	if (!arenaRect.height) return;
	let topFromBottom = 0;
	for (const child of controls.children) {
		if (child.nodeType !== 1 || child.offsetHeight === 0) continue;
		const rect = child.getBoundingClientRect();
		if (!rect.height) continue;
		const dist = (arenaRect.bottom - rect.top) / zoom;
		if (dist > topFromBottom) topFromBottom = dist;
	}
	// 没有按钮时沿用上一次的位置：这两个变量挂在牌桌上，改一次全桌元素都要重算样式，不要随按钮出没来回改
	if (!topFromBottom) return;
	const plan = deck();
	const base = plan?.countdown ?? Math.round((arenaRect.height / zoom) * 0.2 + 82);
	const bottom = Math.max(base, Math.round(topFromBottom + (plan?.short ? 8 : 10)));
	if (arena.style.getPropertyValue("--plus-countdown-bottom") === `${bottom}px`) return;
	arena.style.setProperty("--plus-countdown-bottom", `${bottom}px`);
	arena.style.setProperty("--plus-bar-bottom", `${bottom + (plan?.short ? 10 : 12)}px`);
};

/**
 * 动态测量 #dui-controls 顶部相对牌桌底边的位置，把出牌提示条与倒计时始终托举在其上方，
 * 彻底根治弃牌阶段出现「确定/取消 + 反选/AI代选」等双排按钮时遮挡提示条与倒计时的问题。
 * 放到下一帧绘制前统一量，避免选牌途中强制排版。
 */
const syncControlBarClearance = () => {
	if (!barFrame) barFrame = requestAnimationFrame(measureControlBar);
};

/** 自己这一片重排过（deck.js），按钮条挪了位置：重新量 */
export const remeasureControlBar = () => {
	barKey = "";
	syncControlBarClearance();
};

/** 弹窗留距（controls.js）要用提示条的位置：还没量的话先量 */
export const flushControlBar = () => {
	if (barFrame) measureControlBar();
};

const watchControls = () => {
	// 这时十周年UI 还没给它起 id（#dui-controls），不能按 id 找
	const controls = ui.control;
	if (!controls) return;
	if (typeof ResizeObserver === "function") {
		// 此时刚排完版，量尺寸不花钱
		new ResizeObserver(() => {
			barKey = "";
			measureControlBar();
		}).observe(controls);
	}
	new MutationObserver(syncControlBarClearance).observe(controls, {
		childList: true,
	});
	window.addEventListener("resize", syncControlBarClearance);
	syncControlBarClearance();
};

/**
 * 十周年UI 在手机、平板上会给牌桌加 dui-mobile，换成它的老式按钮和提示框，挡掉整套官方牌桌样式。
 * 整屏等比适配之后手机和电脑是同一张画布，不需要另一套摆法：它每次重排加上，这里随即去掉。
 */
const unifyTouchTable = () => {
	const layout = window.decadeUI?.layout;
	if (typeof layout?.resize !== "function" || layout.resize._plusTheme) return;
	const original = layout.resize;
	layout.resize = function (...args) {
		const result = original.apply(this, args);
		if (plusOn(lib, "theme")) ui.arena?.classList.remove("dui-mobile");
		return result;
	};
	layout.resize._plusTheme = true;
	if (plusOn(lib, "theme")) ui.arena?.classList.remove("dui-mobile");
};

/** 牌桌建好时调用一次 */
export function setupTheme() {
	setThemeEnabled(plusOn(lib, "theme"));
	if (installed) return;
	installed = true;
	unifyTouchTable();
	hookHandTip();
	hookCountdown();
	hookEndButton();
	watchControls();
}
