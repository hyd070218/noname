/**
 * @fileoverview 键盘快捷键与右键取消
 * @description
 * - 空格 / 回车：等于点「确定」（按钮亮着才有反应）；
 * - Esc：收回正在发动的技能或已选的牌；响应、询问类场合等于点「取消」。出牌阶段什么都没选时不起作用，免得误结束回合；
 *   武将资料盖着牌桌时先收起资料；
 * - 1~9、0：选中第几张手牌（再按一次收回）；弹窗里列着选项、数字或一排牌时改为点第几项，按钮上写着数字的就点那个数；
 * - 右键点牌桌空白处、弹窗空白处或已选中的牌：收回选择；没有选择时仍是本体原来的右键功能。右键武将看完整立绘不变。
 * 菜单、大厅、弹出资料盖着牌桌时全部不响应；正在输入文字时不响应；避开本体已占用的 A（托管）与 W（不询问无懈）。
 */
import { lib, game, ui, _status } from "noname";
import { plusOn } from "./keys.js";
import { controlKeys, declineAsk, deselectAll, hasSelection } from "./controls.js";
import { optionGroup } from "./dialogs.js";
import { pressNode } from "./selection.js";

let installed = false;

const typing = node => !!node?.closest?.("input, textarea, select, [contenteditable='true'], [contenteditable='']");

/** 牌桌正在等我操作，而且没有别的界面盖着 */
const ready = () => plusOn(lib, "shortcuts") && !!ui.arena && !_status.paused2 && !_status.auto && !window.inSplash && !ui.arena.classList.contains("paused") && !ui.intro && !(ui.menuContainer && !ui.menuContainer.classList.contains("hidden")) && !document.querySelector(".plus-confirm-mask, #window > .popup-container:not(.hidden)") && !!_status.event?.isMine?.();

const usable = node => !!node?.isConnected && node.offsetHeight > 0 && !node.classList.contains("disabled") && !node.classList.contains("plus-cancel-void");

function pressOk() {
	const ok = ui.confirm?.node?.ok;
	if (!usable(ok)) return false;
	pressNode(ok);
	return true;
}

function pressEscape() {
	const event = _status.event;
	if (event.name === "chooseControl") return declineAsk(event);
	const idlePhase = event.name === "chooseToUse" && event.type === "phase" && !event.skill;
	const cancel = ui.confirm?.node?.cancel;
	if (!idlePhase && usable(cancel) && !cancel.classList.contains("plus-cancel-deselect")) {
		pressNode(cancel);
		return true;
	}
	if (!hasSelection() && !event.skill) return false;
	deselectAll();
	return true;
}

/** 在牌露出来的那一截上补一次完整的鼠标点击，选牌、换牌、收回都走与真实点击相同的路径 */
function tapCard(card) {
	const rect = card.getBoundingClientRect();
	const x = rect.left + Math.min(14, rect.width / 4);
	const y = rect.top + rect.height / 3;
	if (document.elementFromPoint(x, y)?.closest?.(".card") !== card) return;
	for (const type of ["mousedown", "mouseup", "click"]) {
		card.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0, buttons: type === "mousedown" ? 1 : 0 }));
	}
}

/** 按数字能点到的东西：弹窗里带序号的选项行 → 写着数字的按钮（按数值） → 只有一组时的牌 / 武将 / 小牌 */
function numbered(event) {
	const digits = event.name === "chooseControl" ? controlKeys(event).filter(node => /^\d$/.test(node.textContent.trim())) : [];
	if (digits.length) return index => digits.find(node => Number(node.textContent) === (index + 1) % 10);
	const dialog = event.dialog;
	if (!dialog?.isConnected || dialog.classList.contains("hidden")) return null;
	const rows = [...dialog.querySelectorAll(".plus-option")];
	if (rows.length) return index => rows[index];
	const chips = [...dialog.querySelectorAll(".plus-num")];
	if (chips.length) {
		const box = chips[0].parentNode;
		return index => chips.find(chip => chip.parentNode === box && Number(chip.dataset.value) === (index + 1) % 10);
	}
	if (!event.filterButton || event.filterCard || !dialog.buttons?.length) return null;
	return dialog.buttons.every(button => optionGroup(button) === optionGroup(dialog.buttons[0])) ? index => dialog.buttons[index] : null;
}

function pressNumber(index) {
	const find = numbered(_status.event);
	if (find) {
		const node = find(index);
		if (!node) return false;
		pressNode(node);
		return true;
	}
	if (lib.config.touchscreen || !ui.arena.classList.contains("selecting") || !_status.event.filterCard) return false;
	const card = [...(ui.handcards1?.children ?? [])].filter(node => node.classList.contains("card") && !node.classList.contains("removing"))[index];
	if (!card) return false;
	tapCard(card);
	return true;
}

/** 盖着牌桌的武将资料、资料卡：和点它外面一样收起来（悬停出来的那张由 seatHover.js 自己收） */
function closeCover() {
	const cover = [...document.querySelectorAll("#window > .popup-container:not(.hidden):not(.removing):not(.plus-hover-intro)")].at(-1);
	if (!cover) return false;
	pressNode(cover);
	return true;
}

/** 按下的键有没有用上 */
function pressKey(key) {
	if (key === "Escape" && closeCover()) return true;
	if (!ready()) return false;
	if (key === " " || key === "Enter") return pressOk();
	if (key === "Escape") return pressEscape();
	return /^[0-9]$/.test(key) && pressNumber((Number(key) + 9) % 10);
}

function onKeyDown(e) {
	if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || !plusOn(lib, "shortcuts") || !pressKey(e.key)) return;
	e.preventDefault();
	e.stopPropagation();
}

function onContextMenu(e) {
	if (lib.config.touchscreen || !ready() || (!hasSelection() && !_status.event.skill)) return;
	const target = e.target;
	if (!target?.closest || !ui.arena.contains(target) || target.closest(".player, .control")) return;
	const dialog = target.closest(".dialog");
	// 弹窗里的牌和武将，右键是看说明；其余地方和牌桌空白处一样
	if (dialog && (dialog !== _status.event.dialog || target.closest(".card, .character, .nodeintro"))) return;
	const card = target.closest(".card");
	if (card && !card.classList.contains("selected")) return;
	e.preventDefault();
	e.stopImmediatePropagation();
	game.closePopped?.();
	deselectAll();
}

export function setupShortcuts() {
	if (installed) return;
	installed = true;
	document.addEventListener("keydown", onKeyDown);
	window.addEventListener("contextmenu", onContextMenu, true);
}
