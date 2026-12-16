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
import { playSound } from "./audio.js";

const MIN_GAP = 18;
const CN_DIGITS = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

let installed = false;

const hasSelection = () => !!(ui.selected?.buttons?.length || ui.selected?.cards?.length || ui.selected?.targets?.length);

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

let confirmQueued = false;
const scheduleSync = () => {
	if (confirmQueued) return;
	confirmQueued = true;
	queueMicrotask(() => {
		confirmQueued = false;
		syncConfirm();
		syncChoiceRows();
		syncControlTip();
		scheduleClearance();
	});
};

/* ---------------- 选项事件的提示条 ---------------- */

/** 本体 chooseControl 不走 game.check，十周年UI 的出牌提示条会一直停在上一句（如“出牌阶段，请选择一张卡牌”） */
let tipOwner = null;
let tipNode = null;

function syncControlTip() {
	const event = _status.event;
	const active = event?.name === "chooseControl" && event.isMine?.() && !!(event.controlbar || event.controlbars || event.dialogcontrol);
	if (active) {
		if (tipOwner === event) return;
		const dui = window.decadeUI;
		if (typeof dui?.showHandTip !== "function") return;
		ui.cardDialog?.close?.();
		const tip = dui.showHandTip();
		tip.appendText(event.dialog?.dataset.plusChoice ? "请点选上方的一个选项" : "请作出选择");
		tip.strokeText?.();
		tip.show();
		ui.cardDialog = tip;
		tipOwner = event;
		tipNode = tip;
		return;
	}
	if (!tipOwner) return;
	if (ui.cardDialog === tipNode) {
		tipNode.close?.();
		delete ui.cardDialog;
	}
	tipOwner = null;
	tipNode = null;
}

/** 取消当前选择：与点击牌桌空白处的本体逻辑一致（ui.click.window） */
function deselectAll() {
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

const pressNode = node => {
	if (lib.config.touchscreen) node.dispatchEvent(new Event("touchend", { bubbles: true }));
	else node.click();
};

/** 选项序号：优先取文字里的“选项X：”，否则按顺序 */
function takeIndexLabel(item, index) {
	const match = item.innerHTML.match(/^\s*选项([一二三四五六七八九十]+)[：:]\s*/);
	if (match) {
		item.innerHTML = item.innerHTML.slice(match[0].length);
		return match[1];
	}
	return CN_DIGITS[index + 1] || String(index + 1);
}

function decorateRow(item, label, onPick) {
	if (item.classList.contains("plus-choice-row")) return;
	item.classList.add("plus-choice-row");
	const badge = document.createElement("span");
	badge.className = "plus-choice-no";
	badge.textContent = label;
	item.prepend(badge);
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
		items.forEach((item, i) => decorateRow(item, CN_DIGITS[i + 1] || String(i + 1), null));
		for (const item of items) item.classList.remove("plus-choice-off");
		if (ui.dialog === dialog) ui.update?.();
		return;
	}

	const choices = Array.isArray(event.choiceList) ? event.choiceList : null;
	// 本体把按钮放在一个 controlbar 里；开了“分离选项”（十周年UI 默认）时每个选项各自一个 controlbars[i]
	const bars = (event.controlbar ? [event.controlbar] : Array.isArray(event.controlbars) ? event.controlbars : []).filter(bar => bar?.isConnected);
	if (!choices?.length || !bars.length) return;
	const items = [...dialog.content.querySelectorAll(".popup.text")];
	if (items.length !== choices.length) return;
	const controls = bars.flatMap(bar => [...bar.children]).filter(node => node.link !== "cancel2" && node.link !== "cancel");
	if (!controls.length) return;

	// 控件与选项的对应：都叫“选项X”时按名字对，否则数量相同时按顺序对（与本体 result.index 的约定一致）
	const byName = controls.every(node => /^选项[一二三四五六七八九十]+$/.test(String(node.link)));
	const map = new Map();
	if (byName) {
		for (const node of controls) {
			const index = CN_DIGITS.indexOf(String(node.link).slice(2)) - 1;
			if (index >= 0 && index < items.length) map.set(index, node);
		}
	} else if (controls.length === items.length) {
		controls.forEach((node, i) => map.set(i, node));
	} else {
		return;
	}

	dialog.dataset.plusChoice = "rows";
	dialog.classList.add("plus-choice-dialog");
	items.forEach((item, i) => {
		const control = map.get(i);
		decorateRow(item, takeIndexLabel(item, i), control ? () => control.isConnected && pressNode(control) : null);
	});
	for (const node of map.values()) node.classList.add("plus-choice-dup");
	// 选项行比本体的纯文字行高：按新内容重新量一次弹窗高度（十周年UI 的 ui.update 取 min(内容高, 45% 屏高)），避免最后一项被裁掉
	if (ui.dialog === dialog) ui.update?.();
	for (const bar of bars) {
		bar.classList.add("plus-choice-bar");
		// 分离选项时整条控件都只剩重复按钮，就整条收起，免得留下空的按钮位
		if ([...bar.children].every(node => node.classList.contains("plus-choice-dup"))) bar.classList.add("plus-choice-dup");
	}
	scheduleClearance();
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
	const controls = document.getElementById("dui-controls");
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

function applyClearance() {
	if (!ui.arena || document.body.classList.contains("plus-choosing")) return;
	const dialogs = [...ui.arena.querySelectorAll(":scope > .dialog")].filter(d => !d.classList.contains("hidden") && !d.classList.contains("plus-choose-dialog") && d.offsetHeight > 0);
	for (const dialog of dialogs) {
		const box = boxInArena(dialog);
		if (!box) continue;
		const limit = obstacleTop(box);
		let lift = 0;
		if (Number.isFinite(limit)) {
			const overlap = box[1] + MIN_GAP - limit;
			// 最多上提到离牌桌顶 8px，不把弹窗推出牌桌
			if (overlap > 0) lift = Math.min(overlap, Math.max(0, box[0] - 8));
		}
		lift = Math.round(lift);
		const current = Number(dialog.dataset.plusLift || 0);
		if (current === lift) continue;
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
}

/* ---------------- 安装 ---------------- */

function watch() {
	const arenaObserver = new MutationObserver(records => {
		for (const record of records) {
			for (const node of record.addedNodes) {
				if (node.nodeType === 1 && (node.classList.contains("dialog") || node.id === "dui-controls")) {
					resizer?.observe(node);
				}
			}
		}
		scheduleSync();
	});
	arenaObserver.observe(ui.arena, { childList: true });
	const resizer = typeof ResizeObserver === "function" ? new ResizeObserver(scheduleClearance) : null;
	const controls = document.getElementById("dui-controls");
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
