/**
 * @fileoverview 牌桌操作区：取消键语义、分支选项弹窗内点选、弹窗与底部按钮留距
 * @description
 * 十周年UI 的确认条（ui/lbtn/skins/base.js 的 create.confirm）总是同时建出「确定 / 取消」，
 * 不能取消的事件里「取消」一直带 .disabled，样式却和可点的按钮一样，玩家点了没反应。这里在本体每次
 * game.check 之后（lib.hooks.checkEnd / uncheckEnd）以及确认条类名变化时同步一次状态：
 * - 「取消」被禁用、但玩家已经选中了武将/牌/目标：让它可点，点一下等于“取消当前选择”（与点牌桌空白处相同）；
 * - 「取消」被禁用、也没有可取消的选择（强制选将、强制选势力等）：直接隐藏，不摆点不动的假按钮；
 * - 「确定」禁用时由样式画成暗石置灰态（降对比 + 禁止光标），见 plus-tune.css。
 *
 * 分支选项（chooseControl + choiceList，如「是否发动〖挥锐〗？ 选项一/二/三」）：
 * 弹窗里已经逐条列出选项，下方 #dui-controls 又摆一排同义大按钮压住弹窗。这里把弹窗里的每一条做成可点的选项行
 * （序号徽章 + 悬停高亮 + 点击音），点哪条就替玩家按下对应的原生按钮，并把那排重复按钮藏起来，只留「取消」。
 *
 * 弹窗留距：任何牌桌弹窗的下沿与底部按钮条 / 出牌提示条 / 倒计时之间至少留 18px，不够就把弹窗整体上提
 * （只写一个 translate，不改本体定位）。只在弹窗或按钮条变化时量一次 offsetTop/offsetHeight，不逐帧读布局。
 * 全部只调用本体公开接口（game.uncheck / game.check / 原生按钮自己的点击），不改上游文件。
 */
import { lib, game, ui, _status } from "noname";
import { wordConfirm } from "./ask.js";
import { playSound } from "./audio.js";
import { deck } from "./deck.js";
import { dropLoneQuote } from "./dom.js";
import { dressBottom, dressDialog, fitDialog, keepInside, markFit } from "./dialogs.js";
import { syncCause, syncTip } from "./guide.js";
import { settleInfo } from "./infoBar.js";
import { pressNode } from "./selection.js";
import { flushControlBar } from "./theme.js";
import { arrangeZones, layZones } from "./zones.js";

const MIN_GAP = 18;
/** 手机横屏上高度金贵，只留出倒计时左边那块阶段牌的高度 */
const MIN_GAP_SHORT = 10;
/** 叠着两块弹窗时，它们之间留多宽 */
const STACK_GAP = 10;
const CN_DIGITS = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

let installed = false;

export const hasSelection = () => !!(ui.selected?.buttons?.length || ui.selected?.cards?.length || ui.selected?.targets?.length);

const toggle = (node, cls, on) => {
	if (node && node.classList.contains(cls) !== on) node.classList.toggle(cls, on);
};

/* ---------------- 取消键 ---------------- */

function syncConfirm() {
	const confirm = ui.confirm;
	const cancel = confirm?.node?.cancel;
	if (!cancel || !confirm.isConnected) return;
	const disabled = cancel.classList.contains("disabled") && cancel.dataset.type !== "endButton";
	const mine = !!_status.event?.isMine?.();
	const deselect = disabled && mine && hasSelection();
	const hidden = disabled && !deselect;
	toggle(cancel, "plus-cancel-deselect", deselect);
	toggle(cancel, "plus-cancel-void", hidden);
	toggle(confirm, "plus-cancel-hidden", hidden);
}

const followers = [];
/** 按钮、弹窗有进出，或选择有变化，同步完以后再叫一声（chooseControl 不经过 game.check，只有这里知道） */
export const onControlsSync = fn => followers.push(fn);

let confirmQueued = false;
const scheduleSync = () => {
	if (confirmQueued) return;
	confirmQueued = true;
	queueMicrotask(() => {
		confirmQueued = false;
		syncConfirm();
		wordConfirm();
		arrangeZones();
		syncChoiceRows();
		syncManyOptions();
		if (_status.event?.dialog?.isConnected) dressDialog(_status.event.dialog);
		syncTip();
		syncCause();
		scheduleClearance();
		for (const fn of followers) fn();
	});
};

/* ---------------- 收回选择 ---------------- */

/** 取消当前选择：与点击牌桌空白处的本体逻辑一致（ui.click.window） */
export function deselectAll() {
	const event = _status.event;
	if (!event?.isMine?.()) return;
	if (typeof event.custom?.replace?.window === "function") {
		event.custom.replace.window();
	} else if (event.skill && event.name === "chooseToUse") {
		ui.click.cancel();
	} else if (event._checked) {
		game.uncheck();
		game.check();
	}
	scheduleSync();
}

function onCancelCapture(e) {
	const node = e.target?.closest?.(".plus-cancel-deselect");
	if (!node || !node.closest("#dui-controls")) return;
	if (e.type === "click" && lib.config.touchscreen) return;
	if (e.type === "touchend" && !lib.config.touchscreen) return;
	e.stopPropagation();
	e.preventDefault();
	deselectAll();
}

/* ---------------- 分支选项：弹窗内直接点选 ---------------- */

/** 选项序号：优先取文字里的“选项X：”，否则按顺序。写成阿拉伯数字，和数字键对得上 */
function takeIndexLabel(item, index) {
	const match = item.innerHTML.match(/^\s*选项([一二三四五六七八九十]+)[：:]\s*/);
	if (!match) return String(index + 1);
	item.innerHTML = item.innerHTML.slice(match[0].length);
	const digit = CN_DIGITS.indexOf(match[1]);
	return digit > 0 ? String(digit) : match[1];
}

function decorateRow(item, label, onPick) {
	if (item.classList.contains("plus-choice-row")) return;
	item.classList.add("plus-choice-row", "plus-option");
	item.dataset.plusNo = label;
	item.parentElement?.classList.add("plus-option-wrap");
	if (!onPick) {
		item.classList.add("plus-choice-off");
		return;
	}
	item.addEventListener(lib.config.touchscreen ? "touchend" : "click", e => {
		e.stopPropagation();
		playSound("confirm");
		onPick();
	});
}

/** 眼下不能选的，本体把整句写成半透明 */
const fadedText = item => [...item.querySelectorAll("span")].find(span => span.style.opacity && Number(span.style.opacity) < 1);

/** 本体把选项按钮放在一个 controlbar 里；开了“分离选项”（十周年UI 默认）时每个选项各自一个 controlbars[i] */
const barsOf = event => (event.controlbar ? [event.controlbar] : Array.isArray(event.controlbars) ? event.controlbars : []).filter(bar => bar?.isConnected);

const pressable = node => node.isConnected && node.offsetHeight > 0 && !node.classList.contains("disabled");

/** 多选一（chooseControl）能点的按钮：在底部排成一排，或写在弹窗里；它的「取消」也是其中一个 */
export const controlKeys = event => [...barsOf(event).flatMap(bar => [...bar.children]), ...(event.dialogcontrol ? event.dialog.querySelectorAll(".pointerdiv") : [])].filter(pressable);

/** 不选了：退出这次询问。必须选的不能退，返回 false */
export function declineAsk(event) {
	if (event.name === "chooseControl") {
		const cancel = controlKeys(event).find(node => node.link === "cancel2");
		if (cancel) pressNode(cancel);
		return !!cancel;
	}
	if (event.forced) return false;
	ui.click.cancel();
	return true;
}

/**
 * 把 chooseControl 的选项列表变成弹窗内可点的选项行，并隐藏下方重复的按钮
 */
function syncChoiceRows() {
	const event = _status.event;
	if (!event || event.name !== "chooseControl" || !event.isMine?.()) return;
	const dialog = event.dialog;
	if (!dialog?.isConnected || !dialog.content || dialog.dataset.plusChoice) return;

	// dialogcontrol：选项本来就在弹窗里、可点，只统一成选项行样式
	if (event.dialogcontrol) {
		const items = [...dialog.content.querySelectorAll(".popup.text.pointerdiv")].filter(n => n.link !== "cancel2");
		if (!items.length) return;
		dialog.dataset.plusChoice = "inline";
		dialog.classList.add("plus-choice-dialog");
		items.forEach((item, i) => decorateRow(item, String(i + 1), null));
		for (const item of items) item.classList.remove("plus-choice-off");
		if (ui.dialog === dialog) ui.update?.();
		return;
	}

	const choices = Array.isArray(event.choiceList) ? event.choiceList : null;
	const bars = barsOf(event);
	if (!choices?.length || !bars.length) return;
	const items = [...dialog.content.querySelectorAll(".popup.text")];
	if (items.length !== choices.length) return;
	const keys = bars.flatMap(bar => [...bar.children]).filter(node => node.link !== "cancel2" && node.link !== "cancel");
	// 用过的选项，个别技能留了一个没有字的按钮（【诱夷】），按下去什么也不会发生
	const controls = keys.filter(node => node.link !== "");
	if (!controls.length) return;

	// 控件与选项的对应：都叫“选项X”时按名字对，否则数量相同时按顺序对（与本体 result.index 的约定一致）；
	// 眼下不能选的没有按钮（【挥锐】没有“骑”可移动），按钮就和其余几项按顺序对
	const byName = controls.every(node => /^选项[一二三四五六七八九十]+$/.test(String(node.link)));
	const open = items.filter(item => !fadedText(item));
	const map = new Map();
	if (byName) {
		for (const node of controls) {
			const index = CN_DIGITS.indexOf(String(node.link).slice(2)) - 1;
			if (index >= 0 && index < items.length) map.set(index, node);
		}
	} else if (controls.length === items.length) {
		controls.forEach((node, i) => map.set(i, node));
	} else if (controls.length === open.length) {
		controls.forEach((node, i) => map.set(items.indexOf(open[i]), node));
	} else {
		return;
	}

	dialog.dataset.plusChoice = "rows";
	dialog.classList.add("plus-choice-dialog");
	items.forEach((item, i) => {
		const control = map.get(i);
		const faded = fadedText(item);
		if (faded) faded.innerHTML = dropLoneQuote(faded.innerHTML);
		decorateRow(item, takeIndexLabel(item, i), control ? () => control.isConnected && pressNode(control) : null);
	});
	for (const node of [...map.values(), ...keys.filter(node => node.link === "")]) node.classList.add("plus-choice-dup");
	// 选项行比本体的纯文字行高：按新内容重新量一次弹窗高度（十周年UI 的 ui.update 取 min(内容高, 45% 屏高)），避免最后一项被裁掉
	if (ui.dialog === dialog) ui.update?.();
	for (const bar of bars) {
		bar.classList.add("plus-choice-bar");
		// 分离选项时整条控件都只剩重复按钮，就整条收起，免得留下空的按钮位
		if ([...bar.children].every(node => node.classList.contains("plus-choice-dup"))) bar.classList.add("plus-choice-dup");
	}
	scheduleClearance();
}

/** 一排大按钮最多摆几个；再多就换小一号的，连同间距每个占这么宽 */
const ROOMY = 7;
const SMALL_KEY = 82;

/** 一次摆出十几个选项（【砥贤】的 A～K）：换成小按钮、每排个数相近，不伸到两侧的座位和技能键上 */
function syncManyOptions() {
	if (!ui.control) return;
	const event = _status.event;
	const bars = event?.name === "chooseControl" && event.isMine?.() ? barsOf(event) : [];
	const nodes = bars.flatMap(bar => [...bar.children]).filter(node => !node.classList.contains("plus-choice-dup"));
	const many = nodes.length > ROOMY;
	toggle(ui.control, "plus-many", many);
	if (!many) return;
	const short = nodes.every(node => node.textContent.trim().length <= 3);
	const width = short ? `${Math.ceil(nodes.length / Math.ceil(nodes.length / ROOMY)) * SMALL_KEY + 6}px` : "100%";
	if (ui.control.style.getPropertyValue("--plus-many-w") !== width) ui.control.style.setProperty("--plus-many-w", width);
}

/* ---------------- 弹窗与底部按钮留距 ---------------- */

let clearanceRaf = 0;
const scheduleClearance = () => {
	if (clearanceRaf) return;
	clearanceRaf = requestAnimationFrame(() => {
		clearanceRaf = 0;
		applyClearance();
	});
};

/** 元素在牌桌坐标里的 [上, 下, 左, 右]（offset 系列不受 transform 动画影响） */
function boxInArena(node) {
	let top = 0;
	let left = 0;
	let el = node;
	while (el && el !== ui.arena) {
		top += el.offsetTop || 0;
		left += el.offsetLeft || 0;
		el = el.offsetParent;
	}
	if (el !== ui.arena) return null;
	return [top, top + node.offsetHeight, left, left + node.offsetWidth];
}

/** 底部障碍物（按钮条里每个可见按钮、出牌提示条、倒计时）的最高点 */
function obstacleTop(dialogBox) {
	const nodes = [];
	const controls = ui.control;
	if (controls) {
		for (const control of controls.children) {
			if (control.offsetHeight === 0) continue;
			const kids = [...control.children].filter(kid => kid.offsetHeight > 0);
			nodes.push(...(kids.length ? kids : [control]));
		}
	}
	nodes.push(...ui.arena.querySelectorAll(":scope > .hand-tip.plus-tip-filled, :scope > #jindutiaopl.plus-countdown"));
	let top = Infinity;
	for (const node of nodes) {
		if (node.offsetHeight === 0 || getComputedStyle(node).visibility === "hidden") continue;
		const box = boxInArena(node);
		if (!box) continue;
		// 只算和弹窗水平方向有重叠的
		if (box[3] <= dialogBox[2] || box[2] >= dialogBox[3]) continue;
		top = Math.min(top, box[0]);
	}
	return top;
}

function setLift(dialog, lift) {
	if (Number(dialog.dataset.plusLift || 0) === lift) return;
	if (lift > 0) {
		dialog.dataset.plusLift = String(lift);
		dialog.style.setProperty("--plus-dialog-lift", `${lift}px`);
		dialog.classList.add("plus-lifted");
	} else {
		delete dialog.dataset.plusLift;
		dialog.style.removeProperty("--plus-dialog-lift");
		dialog.classList.remove("plus-lifted");
	}
}

/**
 * 五谷的牌还摊在桌上，本体又问了一句别的（要不要无懈、自己的技能怎么发动）：
 * 问话是一条文字的，摊着的牌收起说明栏、往上让出位置；问话自己也是一块大弹窗的，摊着的先隐去，问完再回来
 */
function stepBack(dialog, kind, front) {
	const asking = front ? dialog === front : _status.event?.dialog === dialog || !ui.arena.querySelector(":scope > .hand-tip.plus-tip-filled");
	const covered = !!kind && !asking && !!front && !front.classList.contains("prompt");
	toggle(dialog, "plus-covered", covered);
	toggle(dialog, "plus-behind", !!kind && !asking && !covered);
	return covered;
}

function applyClearance() {
	if (!ui.arena || document.body.classList.contains("plus-choosing")) return;
	// 先只看类名：没有弹窗时不碰任何会触发排版的属性。提示条亮着时，本体那条同样内容的文字框是看不见的，不算
	const prompt = ui.arena.classList.contains("plus-tip-on") ? ":not(.prompt)" : "";
	const dialogs = [...ui.arena.querySelectorAll(`:scope > .dialog:not(.hidden):not(.removing):not(.plus-choose-dialog)${prompt}`)];
	const front = dialogs.length > 1 ? ui.dialogs.find(dialog => dialogs.includes(dialog)) : null;
	// 最前面那块先定位置，后面的才知道要让到哪
	if (front) dialogs.sort((a, b) => (b === front) - (a === front));
	let ceiling = Infinity;
	for (const dialog of dialogs) {
		const kind = markFit(dialog);
		// 隐去的那块留在原处，回来时不用再挪
		if (stepBack(dialog, kind, front) || dialog.offsetHeight === 0) continue;
		dressBottom(dialog, kind);
		flushControlBar();
		let box = boxInArena(dialog);
		if (!box) continue;
		const floor = () => Math.min(obstacleTop(box) - (deck()?.short ? MIN_GAP_SHORT : MIN_GAP), dialog.classList.contains("plus-behind") ? ceiling : Infinity);
		if (kind || dialog._plusZones) {
			const bottom = Math.round(Math.min(box[1], floor()));
			if (kind) fitDialog(dialog, kind, bottom);
			else layZones(dialog, bottom);
			box = boxInArena(dialog);
		}
		if (!kind && dialog._plusInfo) settleInfo(dialog);
		// 最多上提到离牌桌顶 8px，不把弹窗推出牌桌
		let lift = Math.round(Math.min(Math.max(0, box[1] - floor()), Math.max(0, box[0] - 8)));
		// 【评才】擦宝物、【整经】接牌这类自绘的弹窗，玩完还要停一会儿看结果：倒计时收走了也别掉回原处
		if (dialog.classList.contains("noupdate")) lift = Math.max(lift, Number(dialog.dataset.plusLift || 0));
		setLift(dialog, lift);
		if (dialog === front) ceiling = box[0] - lift - STACK_GAP;
		keepInside(dialog);
	}
}

/* ---------------- 安装 ---------------- */

/** 打出的牌、指向线、飘字也都是 #arena 的直接子元素，每秒进出几十次；只有这几样进出才和按钮、留距有关 */
const isOperateNode = node => node.nodeType === 1 && (node.id === "dui-controls" || node.id === "jindutiaopl" || node.classList.contains("dialog") || node.classList.contains("hand-tip"));

function watch() {
	const arenaObserver = new MutationObserver(records => {
		let relevant = false;
		for (const record of records) {
			for (const node of record.addedNodes) {
				if (!isOperateNode(node)) continue;
				relevant = true;
				if (node.id === "dui-controls" || node.classList.contains("dialog")) resizer?.observe(node);
			}
			for (const node of record.removedNodes) relevant ||= isOperateNode(node);
		}
		if (relevant) scheduleSync();
	});
	arenaObserver.observe(ui.arena, { childList: true });
	const resizer = typeof ResizeObserver === "function" ? new ResizeObserver(scheduleClearance) : null;
	// 这时十周年UI 还没给它起 id（#dui-controls），不能按 id 找
	const controls = ui.control;
	if (controls) {
		resizer?.observe(controls);
		// 确认条的禁用状态由十周年UI 直接改类名，跟着类名变化同步
		new MutationObserver(scheduleSync).observe(controls, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["class"],
		});
	}
	for (const dialog of ui.arena.querySelectorAll(":scope > .dialog")) resizer?.observe(dialog);
	window.addEventListener("resize", scheduleClearance);
}

export function setupControls() {
	if (installed || !ui.arena) return;
	installed = true;
	document.addEventListener("click", onCancelCapture, true);
	document.addEventListener("touchend", onCancelCapture, true);
	lib.hooks?.checkEnd?.push?.(function plusControls_checkEnd() {
		scheduleSync();
	});
	lib.hooks?.uncheckEnd?.push?.(function plusControls_uncheckEnd() {
		scheduleSync();
	});
	watch();
	scheduleSync();
}

/** 测试与其他模块用：立即同步一次 */
export const syncControlsNow = () => {
	syncConfirm();
	syncChoiceRows();
	applyClearance();
};
