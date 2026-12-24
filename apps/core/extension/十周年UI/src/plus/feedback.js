/**
 * @fileoverview 点了没反应时告诉玩家为什么
 * @description
 * 本体点到不能选的牌、角色或弹窗选项是完全没有反应的，新手会以为卡住了。这里让它轻晃一下，并在上方浮出一句原因
 * （“本回合次数已用完”“距离不够”“最多选 2 张”……）。只读本体的合法性判断，不参与选择。
 */
import { lib, game, ui, get, _status } from "noname";
import { optionAt } from "./dialogs.js";
import { plusOn } from "./keys.js";

const NOTE_MS = 1300;
let installed = false;
let note = null;
let noteTimer = 0;

const maxOf = select => {
	const range = get.select(select);
	return Array.isArray(range) ? range[1] : 1;
};

function whyNotCard(card, event) {
	const player = event.player;
	if (!event.filterCard) return "现在不用选手牌";
	// 只选一张时可以直接换牌，点不动说明这张本来就不合法，不能归因于“已选满”
	const max = maxOf(event.selectCard);
	if (max > 1 && ui.selected.cards.length >= max) return `最多选 ${max} 张`;
	if (event.name === "chooseToDiscard") return "这张牌不能弃置";
	if (event.name !== "chooseToUse" || event.type !== "phase" || event.skill) return "这张牌不符合要求";
	const info = get.info(card, false);
	if (!info?.enable) return info?.notarget ? "只能在响应时使用" : "现在不能使用";
	if (card.name === "tao" && player.isHealthy()) return "体力已满";
	if (!lib.filter.cardUsable(card, player, event)) return "本回合次数已用完";
	if (!lib.filter.cardEnabled(card, player, event)) return "现在不能使用";
	return "没有合适的目标";
}

function whyNotTarget(target, event) {
	const player = event.player;
	const max = maxOf(event.selectTarget);
	const { targets } = ui.selected;
	// 桃、酒、装备这类牌的目标是固定的
	if (max < 0) return targets.length === 1 && targets[0] === player ? "这张牌只对自己使用" : "不能成为目标";
	if (max > 1 && targets.length >= max) return `最多选 ${max} 名`;
	const lack = event.filterCard ? get.select(event.selectCard)?.[0] - ui.selected.cards.length : 0;
	if (lack > 0) return `还差 ${lack} 张牌`;
	const card = get.card();
	if (!card?.name) return "";
	if (card.name === "sha" && target !== player && !player.inRange(target)) return "攻击距离不够";
	const near = get.info(card)?.range?.global;
	if (near && target !== player && get.distance(player, target) > near) return "距离太远";
	return "不能成为目标";
}

/** 先不管已选的，这一项本身能不能选 */
function fitsAlone(button, event) {
	const { buttons } = ui.selected;
	const saved = buttons.splice(0);
	try {
		return !button.classList.contains("unselectable") && lib.filter.buttonIncluded(button) && !!event.filterButton(button, event.player);
	} finally {
		buttons.push(...saved);
	}
}

function whyNotButton(button, event) {
	const { buttons } = ui.selected;
	const max = maxOf(event.selectButton);
	if (max > 1 && buttons.length >= max) return `最多选 ${max} 项，先收回一项`;
	return buttons.length && fitsAlone(button, event) ? "和已选的不能一起选" : "这一项现在不能选";
}

function hideNote() {
	note?.classList.remove("plus-note-on");
	document.querySelector("#arena > .dialog.plus-noting")?.classList.remove("plus-noting");
}

/** 在 (x, y) 上方居中浮出一句话，约 1.3 秒后自己消失 */
function floatNote(x, y, text) {
	if (!text) return;
	hideNote();
	const zoom = game.documentZoom || 1;
	const arena = ui.arena.getBoundingClientRect();
	if (!note?.isConnected) {
		note = document.createElement("div");
		note.className = "plus-note";
		ui.arena.appendChild(note);
	}
	note.textContent = text;
	note.style.left = `${Math.round((x - arena.left) / zoom)}px`;
	note.style.top = `${Math.round((y - arena.top) / zoom)}px`;
	void note.offsetWidth;
	note.classList.add("plus-note-on");
	clearTimeout(noteTimer);
	noteTimer = setTimeout(hideNote, NOTE_MS);
}

/** 浮在元素上方 */
function showNote(node, text) {
	const rect = node.getBoundingClientRect();
	floatNote(rect.left + rect.width / 2, rect.top, text);
}

/** 弹窗里的选项挨得紧，浮在选项上方会挡住别的选项：写在弹窗最下面一行（“已选几项”的位置） */
function showDialogNote(dialog, text) {
	const rect = dialog.getBoundingClientRect();
	floatNote(rect.left + rect.width / 2, rect.bottom - 7 * (game.documentZoom || 1), text);
	dialog.classList.add("plus-noting");
}

function shake(node) {
	node.classList.remove("plus-hand-refuse");
	void node.offsetWidth;
	node.classList.add("plus-hand-refuse");
	node.addEventListener("animationend", () => node.classList.remove("plus-hand-refuse"), { once: true });
}

/** 读取原因时用到牌的规则函数，个别牌依赖特殊状态会抛错；读不出来就不提示 */
function safely(fn) {
	try {
		fn();
	} catch (err) {
		console.warn("[十周年UI·体验增强] 点选提示读取失败：", err);
	}
}

/** 拖牌时用：把一张不能用的牌往外拖 */
export const explainCard = card =>
	safely(() => {
		shake(card);
		showNote(card, whyNotCard(card, _status.event));
	});

/** 拖牌时用：指着不能选的人松了手 */
export const explainTarget = seat => safely(() => showNote(seat, whyNotTarget(seat, _status.event) || "不能选这名角色"));

const pickable = node => node.classList.contains("selectable") || node.classList.contains("selected") || node.classList.contains("plus-switchable");

function onClick(e) {
	if (!plusOn(lib, "hand") || _status.dragged || _status.auto || ui.intro) return;
	const event = _status.event;
	if (!event?.isMine?.() || !event._checked || !ui.arena?.classList.contains("selecting")) return;
	const option = optionAt(e.target, event);
	if (option) {
		if (pickable(option) || typeof event.custom?.replace?.button === "function") return;
		shake(option);
		showDialogNote(event.dialog, whyNotButton(option, event));
		return;
	}
	const card = e.target?.closest?.(".card");
	if (card) {
		if (card.parentNode !== ui.handcards1 || pickable(card) || typeof event.custom?.replace?.card === "function") return;
		shake(card);
		showNote(card, whyNotCard(card, event));
		return;
	}
	const seat = e.target?.closest?.("#arena > .player");
	if (!seat || seat === game.me || pickable(seat) || !event.filterTarget || !ui.selected.cards.length) return;
	if (!game.players.some(player => pickable(player))) return;
	showNote(seat, whyNotTarget(seat, event));
}

export function setupFeedback() {
	if (installed || !ui.arena) return;
	installed = true;
	// 冒泡到最后再判断：选中、换牌、收回都已经处理完，仍然点不动的才提示
	window.addEventListener("click", e => safely(() => onClick(e)));
}
