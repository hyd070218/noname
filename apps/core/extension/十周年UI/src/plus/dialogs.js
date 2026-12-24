/**
 * @fileoverview 牌桌弹窗：大小跟着内容走，文字 / 数字 / 花色选项画成看得清、好点的样子
 * @description
 * 本体把弹窗宽度定死（630 或 400），十周年UI 又把高度限在屏高的 45%：牌一多，写在牌下面的选项就整个被裁掉，
 * 玩家不知道要往下滚；牌只有两三张时又空着一大片。这里在弹窗打开的同一帧里：
 * - 宽度跟着内容收放，最宽到两侧座位为止；牌放不下一排时，几排的张数尽量相近；
 * - 高度跟着内容撑开，最高到牌桌顶；还放不下就把牌缩小几档，实在放不下才滚动；
 * - 文字选项（textbutton）画成带序号的鎏金选项行，花色、类别这类小牌（tdnodes）放大；
 * - 数字选择（chooseNumbers）的白色下拉框换成一排数字牌；要选两项以上时写明已选几项；
 * - 观星、分牌（chooseToMove）给每个区域画出边框，空着的区域也看得出能放牌；
 * - 有牌的弹窗底部留一栏写说明（infoBar.js）；
 * - 按住空白处能把弹窗拖开（本体功能），但拖不出牌桌。
 * 只加类名、样式变量和说明用的小节点；点选、拖牌、AI 逻辑都是本体的。弹窗与按钮的距离由 controls.js 负责。
 */
import { lib, game, ui, _status } from "noname";
import { dressInfo, settleInfo, trimInfo } from "./infoBar.js";
import { plusOn } from "./keys.js";
import { selectRange } from "./selection.js";

/** 自己有一套排法的弹窗不碰：纯文字提示框、选将、分区、小游戏、技能自绘的大窗口 */
const SKIP = ["prompt", "fixed", "noupdate", "popped", "slim", "character", "halfleft", "halfright", "plus-choose-dialog", "plus-group-dialog", "plus-zone-dialog"];
/** 牌缩小的档位 */
const DENSITY = [1, 0.9, 0.82, 0.75, 0.68, 0.62, 0.56];
/** 弹窗左右内边距与边框 */
const PAD = 46;
/** 观星类弹窗里，区域左边的名牌（连同间距、边框）和右边的「全选」各占多宽 */
const NAME_SIDE = 56;
const ALL_SIDE = 74;
/** 上沿比这高的是上排座位 */
const TOP_ROW = 60;
/** 只有标题和一排牌时，弹窗大约这么高 */
const ROW_REACH = 216;
/** 一排数字牌最多几个，再多就留着下拉框 */
const MAX_CHIPS = 14;
/** 拖开弹窗时，四周至少留这么宽 */
const EDGE = 6;

/** 观星类弹窗底部的说明：能多选、有几个区域、只有一排，操作各不相同 */
const HINTS = {
	batch: "拖动牌换位置；也可以点选几张，再点另一个区域一起移过去",
	areas: "拖动牌换位置；也可以先点一张，再点另一张牌或另一个区域",
	single: "拖动牌换位置；也可以先点一张，再点另一张交换",
};

const toggle = (node, cls, on) => {
	if (node.classList.contains(cls) !== on) node.classList.toggle(cls, on);
};

const setVar = (node, name, value) => {
	if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
};

const enabled = () => plusOn(lib, "theme") && !game.chess;

/** "fit" 普通弹窗；"move" 观星、分牌；"rows" 本体按行列排的弹窗（addNewRow）；空字符串表示不处理 */
function kindOf(dialog) {
	if (!enabled() || !dialog.content || SKIP.some(cls => dialog.classList.contains(cls))) return "";
	if (dialog.classList.contains("addNewRow")) return "rows";
	return dialog.content.querySelector(":scope > .buttons.guanxing") ? "move" : "fit";
}

/* ---------------- 选项 ---------------- */

const isTextOption = node => node.classList.contains("popup") && node.classList.contains("text");

/** 点到的是当前弹窗里的哪一项（牌、武将、文字选项、花色小牌、整个花色框……） */
export function optionAt(target, event = _status.event) {
	const dialog = event?.dialog;
	const buttons = dialog?.buttons;
	if (!buttons?.length || !event.filterButton || !dialog.contains(target)) return null;
	for (let node = target; node && node !== dialog; node = node.parentElement) {
		if (buttons.includes(node)) return node;
	}
	return null;
}

/** 同一组选项：一排牌、一排小牌各算一组；文字选项合起来算一组，按行列摆的大格子（addNewRow）也是 */
export const optionGroup = node => (isTextOption(node) ? node.closest(".content") : node.classList.contains("item-container") ? node.closest(".content-container") : node.parentNode);

/** 已选几项。区间写成“2”“1~3”，不限张数时只写已选数 */
function progressText(event) {
	const [min, max] = selectRange(event.selectButton);
	if (!(max > 1)) return "";
	const count = ui.selected.buttons.length;
	if (!Number.isFinite(max) || max >= event.dialog.buttons.length) return min > 1 ? `已选 ${count} 项（至少 ${min} 项）` : `已选 ${count} 项`;
	return min === max ? `已选 ${count}/${max} 项` : `已选 ${count} 项（最多 ${max} 项）`;
}

function dressOptions(dialog) {
	const event = _status.event;
	const picking = event?.dialog === dialog && !!event.filterButton && !!event.isMine?.();
	toggle(dialog, "plus-picking", picking);
	const progress = picking ? progressText(event) : "";
	if ((dialog.dataset.plusPick || "") !== progress) {
		if (progress) dialog.dataset.plusPick = progress;
		else delete dialog.dataset.plusPick;
	}

	let no = 0;
	for (const button of dialog.buttons || []) {
		if (!button.classList || button.classList.contains("plus-choice-row")) continue;
		if (isTextOption(button)) {
			no++;
			if (button.dataset.plusNo) continue;
			button.dataset.plusNo = String(no);
			button.classList.add("plus-option");
			button.parentElement?.classList.add("plus-option-wrap");
		} else if (button.classList.contains("tdnodes")) {
			if (button.dataset.plusTd) continue;
			button.dataset.plusTd = /^[♥♦]\uFE0E?$/.test(button.textContent.trim()) ? "red" : "on";
			button.parentElement?.classList.add("plus-td-row");
		} else if (button.owner && lib.skill[button.link]) {
			button.classList.add("plus-skill-card");
		}
	}
}

/* ---------------- 数字选择 ---------------- */

function drawChips(select, box) {
	box.replaceChildren(
		...[...select.options].map(option => {
			const chip = document.createElement("div");
			chip.className = "plus-num";
			chip.textContent = option.textContent;
			chip.dataset.value = option.value;
			chip.classList.toggle("on", option.selected);
			chip.classList.toggle("off", option.disabled);
			return chip;
		})
	);
}

function dressNumbers(dialog) {
	if (_status.event?.name !== "chooseNumbers" || _status.event.dialog !== dialog) return;
	const selects = [...dialog.content.querySelectorAll(":scope > select.add-setting")].filter(select => !select.dataset.plusNums && select.options.length <= MAX_CHIPS);
	// 本体在最后垫了一行空白，撑出一截空地方
	const last = dialog.content.lastElementChild;
	if (last?.classList.contains("caption") && !last.textContent.trim()) last.remove();
	for (const select of selects) {
		select.dataset.plusNums = "on";
		const box = document.createElement("div");
		box.className = "plus-nums";
		select.after(box);
		drawChips(select, box);
		box.addEventListener(lib.config.touchscreen ? "touchend" : "click", e => {
			const chip = e.target.closest?.(".plus-num");
			if (!chip || chip.classList.contains("off") || chip.classList.contains("on")) return;
			select.value = chip.dataset.value;
			// 本体改完一个数会重建所有下拉框的选项（几个数有总和限制时，别的数可选范围跟着变）
			select.onchange?.();
			for (const other of dialog.content.querySelectorAll(":scope > select[data-plus-nums]")) {
				drawChips(other, other.nextElementSibling);
			}
		});
	}
}

/** 按行列排的弹窗，标题是第一行里的一个格子：没有牌也没有按钮的首行就是标题 */
function dressRowTitle(dialog) {
	const first = dialog.classList.contains("addNewRow") ? dialog.content.querySelector(":scope > .row-container") : null;
	if (first && first === dialog.content.firstElementChild && !first.querySelector(".card, .button, .popup")) first.classList.add("plus-row-title");
}

/* ---------------- 底部说明 ---------------- */

/** 本体写在观星类弹窗最后一行的长句，换成按实际操作写的短句 */
function moveHint(dialog) {
	const raw = [...dialog.content.children].findLast(node => node.classList.contains("choosetomove"));
	if (!raw?.textContent.startsWith("点击或拖动两张牌")) return null;
	const areas = dialog.content.querySelectorAll(":scope > .buttons.guanxing").length;
	return { raw, text: HINTS[dialog.content.querySelector(":scope > .select-all") ? "batch" : areas > 1 ? "areas" : "single"] };
}

/** 加上说明栏（infoBar.js）；观星类弹窗的操作说明并到这一栏里 */
export function dressBottom(dialog, kind) {
	if (dialog._plusInfo || (!kind && !dialog.classList.contains("plus-zone-dialog")) || !enabled()) return;
	const hint = kind === "move" ? moveHint(dialog) : null;
	dressInfo(dialog, hint?.text);
	if (!hint) return;
	hint.raw.firstElementChild.textContent = hint.text;
	if (dialog._plusInfo) hint.raw.classList.add("plus-hint-raw");
}

/* ---------------- 大小 ---------------- */

/** 两侧座位之间能放多宽。只避开左右两边、高度上够得着的座位；上排座位本来就在弹窗后面，不算 */
export function roomWidth(bottom, reach) {
	const mid = ui.arena.offsetWidth / 2;
	let half = mid - 16;
	for (const player of [...game.players, ...game.dead]) {
		const top = player.offsetTop;
		if (player === game.me || !player.offsetHeight || top < TOP_ROW || top + player.offsetHeight <= bottom - reach) continue;
		const left = player.offsetLeft;
		const right = left + player.offsetWidth;
		if (right < mid) half = Math.min(half, mid - right - 14);
		else if (left > mid) half = Math.min(half, left - mid - 14);
	}
	return Math.round(Math.max(420, Math.min(980, half * 2)));
}

/**
 * 一排牌（或武将）缩放多少、一行放几张
 * @param {number} total - 观星类弹窗一共几张牌；0 表示普通弹窗
 */
function measureRow(row, room, density, total) {
	const first = row.firstElementChild;
	const count = Math.max(total ? 3 : 1, total || row.childElementCount);
	const people = !!first?.classList.contains("character");
	const zoom = (window.decadeUI?.zooms?.card || 0.864) * density * (people ? (count <= 6 ? 1.35 : 1.15) : 1);
	const step = (first?.offsetWidth || 108) + 12;
	const fit = Math.max(1, Math.floor((room - PAD) / (step * zoom)));
	const lines = Math.ceil(count / fit);
	// 观星类：牌会在几个区域间搬来搬去，每排都按“全放在这里”留宽
	return { zoom, lines, width: (total ? Math.min(count, fit) : Math.ceil(count / lines)) * step + 2 };
}

/**
 * 牌从大到小一档档试，直到弹窗里不用滚动。
 * 缩小一档就能少一排的，直接从那一档开始；观星类的牌有先后，尽量缩到一排放得下
 */
function layRows(dialog, rows, width, total) {
	setVar(dialog, "--plus-room-w", `${width}px`);
	if (!rows.length) return;
	const room = width - (total ? NAME_SIDE + (dialog.querySelector(".select-all") ? ALL_SIDE : 0) : 0);
	const lines = density => Math.max(...rows.map(row => measureRow(row, room, density, total).lines));
	const box = dialog.contentContainer;
	const start = total ? DENSITY.findIndex(density => lines(density) === 1) : lines(DENSITY[1]) < lines(1) ? 1 : 0;
	for (const density of DENSITY.slice(Math.max(0, start))) {
		for (const row of rows) {
			const { zoom, width } = measureRow(row, room, density, total);
			row.style.setProperty("zoom", String(Math.round(zoom * 1000) / 1000), "important");
			setVar(row, "--plus-row", `${width}px`);
		}
		if (box.scrollHeight <= box.clientHeight + 1) break;
	}
}

/** 给弹窗打上类名（宽高从此跟着内容走），返回它的种类 */
export function markFit(dialog) {
	const kind = kindOf(dialog);
	toggle(dialog, "plus-fit", !!kind);
	toggle(dialog, "plus-fit-rows", kind === "rows");
	toggle(dialog, "plus-fit-move", kind === "move");
	if (!kind && dialog._plusFit) {
		delete dialog._plusFit;
		for (const row of dialog.content.querySelectorAll(":scope > .buttons")) row.style.removeProperty("zoom");
	}
	return kind;
}

/**
 * 按内容定弹窗大小
 * @param {HTMLElement} dialog
 * @param {string} kind - markFit 的结果
 * @param {number} bottom - 弹窗下沿最低能到哪（牌桌坐标）
 */
export function fitDialog(dialog, kind, bottom) {
	const rows = kind === "rows" ? [] : [...dialog.content.querySelectorAll(":scope > .buttons:not(.smallzoom):not(.plus-td-row):not(.scrollbuttons)")];
	const total = kind === "move" ? rows.reduce((sum, row) => sum + row.childElementCount, 0) : 0;
	// 退到后面的弹窗收起了说明栏（controls.js 的 stepBack），这时不去量它、也不撤掉它
	const info = !!dialog._plusInfo && !dialog.classList.contains("plus-behind");
	const sign = [kind, Math.round(bottom), ui.arena.offsetWidth, total || rows.map(row => row.childElementCount).join("."), dialog.content.childElementCount, info].join("|");
	if (dialog._plusFit === sign) return;
	dialog._plusFit = sign;
	setVar(dialog, "--plus-room-h", `${Math.max(200, Math.round(bottom - 4))}px`);
	const room = roomWidth(bottom, ROW_REACH);
	layRows(dialog, rows, room, total);
	// 比一排牌高的弹窗会伸到两侧座位旁边，再收窄一次
	const height = dialog.offsetHeight;
	const width = Math.min(room, height > ROW_REACH ? roomWidth(bottom, height) : room);
	if (width < room) layRows(dialog, rows, width, total);
	// 牌缩到最小仍要滚动时，先让说明栏让位；还不够，才亮出滚动条
	const box = dialog.contentContainer;
	const over = () => box.scrollHeight - box.clientHeight;
	if (over() > 1 && info && trimInfo(dialog, over())) layRows(dialog, rows, width, total);
	toggle(box, "plus-scroll-gold", over() > 1);
	if (info) settleInfo(dialog);
}

/* ---------------- 拖开弹窗 ---------------- */

const clamp = (value, min, max) => Math.min(Math.max(value, Math.min(min, 0)), Math.max(max, 0));

/** 拖动的位移不超出牌桌（直接改传进来的数组）：拖到顶栏下面或屏幕外面，里面的牌就点不到了 */
function limitDrag(dialog, shift) {
	const left = ui.arena.offsetLeft + dialog.offsetLeft;
	const top = ui.arena.offsetTop + dialog.offsetTop - Number(dialog.dataset.plusLift || 0);
	const ceiling = ui.window.querySelector(":scope > .plus-official-topbar")?.offsetHeight || 0;
	shift[0] = clamp(shift[0], EDGE - left, ui.window.offsetWidth - EDGE - left - dialog.offsetWidth);
	shift[1] = clamp(shift[1], ceiling + EDGE - top, ui.window.offsetHeight - EDGE - top - dialog.offsetHeight);
}

/** 弹窗自己变大、窗口变小，或本体开了“记住对话框位置”时，拖开过的弹窗也要留在牌桌里 */
export function keepInside(dialog) {
	const shift = dialog._dragtransform;
	if (!shift || dialog._dragorigin || !enabled()) return;
	const next = [...shift];
	limitDrag(dialog, next);
	if (next[0] === shift[0] && next[1] === shift[1]) return;
	dialog._dragtransform = next;
	dialog.style.transform = `translate(${next[0]}px, ${next[1]}px)`;
}

let installed = false;

export function setupDialogs() {
	if (installed || typeof ui.click.checkdialogtranslate !== "function") return;
	installed = true;
	const base = ui.click.checkdialogtranslate;
	ui.click.checkdialogtranslate = function (translate, dialog, ...rest) {
		if (dialog?.parentNode === ui.arena && enabled()) limitDrag(dialog, translate || dialog._dragtransform);
		return base.call(this, translate, dialog, ...rest);
	};
}

/* ---------------- 着装 ---------------- */

/** 弹窗里的选项统一着装；重复调用无副作用 */
export function dressDialog(dialog) {
	if (!kindOf(dialog)) return;
	dressOptions(dialog);
	dressNumbers(dialog);
	dressRowTitle(dialog);
	if (dialog._plusInfo) dressInfo(dialog);
}
