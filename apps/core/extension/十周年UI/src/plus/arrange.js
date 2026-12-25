/**
 * @fileoverview 观星、分牌弹窗的拖动手感
 * @description
 * 本体 chooseToMove 拖牌时，原来那张牌留在原处毫无变化；松手后拖着的影子直接消失，原牌再从老位置匀速滑过去，
 * 起步还会跳一小下（十周年UI 给牌排加了 zoom，本体换算位移时没有除掉）；拖出弹窗，影子就停在边上，松手也收不回来。
 * 这里在这类弹窗里改成：
 * - 拖动时原位置只留淡影，指到哪张牌、哪个区域就亮哪里，不能放的地方不亮；拖出弹窗，影子照样跟着走；
 * - 松手后牌从松手的地方滑进新位置，其余的牌同时让位，先快后慢；放不下的地方松手，牌滑回原处。
 * 能不能放、放到哪都由本体判断，这里只接管 game.$elementGoto 在这类弹窗里的动画。
 *
 * 本体另有一种按行列排的分牌弹窗（chooseToMove_new，【孤熠】【拓域】），只能点一张再点一处，拖牌反倒把整个弹窗拖走。
 * 这里补上同样的拖动：松手时替玩家点一下那张牌、再点一下松手的地方，规则仍由本体判断。
 */
import { lib, game, ui, _status } from "noname";
import { pointOf } from "./selection.js";

const GLIDE_MS = 260;
/** 搬完多久能接着抓下一张：不必等滑动结束，只要躲开这次松手附带的那次点击 */
const FREE_MS = 60;
const EASE = "cubic-bezier(0.22, 0.8, 0.3, 1)";
/** 观星、分牌（chooseToMove） */
const MOVE_DIALOG = ".dialog.plus-fit-move";
/** 按行列排的分牌（chooseToMove_new），类名由 dialogs.js 加上 */
const ROWS = "plus-rows-move";
const ANY_DIALOG = `${MOVE_DIALOG}, .dialog.${ROWS}`;
/** 按住牌走出这么远才算拖 */
const DRAG_PX = 8;

let installed = false;
/** 同一拍里要搬的几张牌：先记下所有牌原来的位置，再一起搬、一起滑 */
let batch = null;
/** 松手那一刻影子在哪、是哪张牌的 */
let dropped = null;
/** 影子左上角与指针的距离 */
let grab = null;
/** 这一帧里指针最后在哪 */
let moving = null;
/** 按行列排的弹窗里，正按着的那张牌和按下的位置 */
let held = null;
let marked = null;
/** 牌 → 正在播的滑动动画 */
const sliding = new WeakMap();

const isRows = dialog => dialog.classList.contains(ROWS);

const activeDialog = () => {
	const event = _status.event;
	const dialog = event?.dialog;
	if (!dialog?.classList) return null;
	return isRows(dialog) || (event.buttonss && dialog.classList.contains("plus-fit-move")) ? dialog : null;
};

const cardsOf = dialog => [...dialog.querySelectorAll(".buttons.guanxing > .button, .item-container > .button")];

/** 本体拖牌时在 #window 下放的那张影子 */
const findGhost = cards => cards.find(card => card.copy?.isConnected);

function mark(node) {
	if (marked === node) return;
	marked?.classList.remove("plus-drop-on");
	marked = node;
	marked?.classList.add("plus-drop-on");
}

const allowed = (from, to) => {
	const event = _status.event;
	try {
		return !!event.filterMove(from, to, event.moved);
	} catch {
		return true;
	}
};

/** 按行列排的弹窗里：第几格由本体的 itemContainers 定，名称和牌各占一格，第 0 格是标题 */
function rowSpot(dialog, source, node) {
	const box = node?.closest?.(".item-container");
	const index = box ? dialog.itemContainers.indexOf(box) / 2 - 1 : -1;
	if (index < 0 || !Number.isInteger(index)) return null;
	const card = [...box.children].find(child => child.contains(node));
	if (card) return card !== source && allowed(source, card) ? card : null;
	return !box.contains(source) && allowed(source, index) ? box : null;
}

/** 现在松手会换到哪张牌 / 哪个区域 */
function dropSpot(source, x, y) {
	const node = document.elementFromPoint(x, y);
	const { dialog } = _status.event;
	if (isRows(dialog)) return rowSpot(dialog, source, node);
	const row = node?.closest?.(".buttons.guanxing");
	if (!row || !_status.event.buttonss.includes(row)) return null;
	const card = [...row.children].find(child => child.contains(node));
	if (card === source) return null;
	if (card) return allowed(card, source) ? card : null;
	return allowed(source, row._link) ? row : null;
}

/** 影子跟手：弹窗里由本体移动，这里只记下它与指针的距离；出了弹窗本体收不到事件，接着替它移动 */
function follow(ghost, x, y, inside) {
	if (inside) grab = [parseFloat(ghost.style.left) - x, parseFloat(ghost.style.top) - y];
	else if (grab) {
		ghost.style.left = `${x + grab[0]}px`;
		ghost.style.top = `${y + grab[1]}px`;
	}
}

/** 按行列排的弹窗：按住牌走远了，拿出一张影子跟着指针（样子与本体观星弹窗的影子一致） */
function liftHeld(x, y) {
	const { card } = held;
	if (card.copy || !card.isConnected || Math.hypot(x - held.x, y - held.y) < DRAG_PX) return;
	const scale = game.documentZoom || 1;
	const rect = card.getBoundingClientRect();
	const ghost = card.cloneNode(true);
	ghost.classList.remove("selected", "item");
	Object.assign(ghost.style, { position: "absolute", margin: "0", transition: "none", pointerEvents: "none", zIndex: "100", left: `${rect.left / scale}px`, top: `${rect.top / scale}px` });
	grab = [(rect.left - held.x) / scale, (rect.top - held.y) / scale];
	card.copy = ghost;
	card.classList.add("plus-move-from");
	ui.window.appendChild(ghost);
}

function trackDrag({ clientX, clientY, inside }) {
	const dialog = activeDialog();
	if (!dialog) return;
	const rows = isRows(dialog);
	if (rows && held) liftHeld(clientX, clientY);
	const source = findGhost(cardsOf(dialog));
	dialog.classList.toggle("plus-move-dragging", !!source);
	if (!source) return mark(null);
	const ghost = source.copy;
	const scale = game.documentZoom || 1;
	if (!ghost.style.scale) ghost.style.scale = String(Math.round((source.getBoundingClientRect().width / ghost.offsetWidth / scale) * 1000) / 1000);
	follow(ghost, clientX / scale, clientY / scale, inside && !rows);
	mark(dropSpot(source, clientX, clientY));
}

/** 本体会拦下弹窗里的触摸事件，所以在捕获阶段记下位置，等这一帧里本体都处理完了再跟 */
function onMove(e) {
	const dialog = activeDialog();
	if (!dialog) return;
	const { clientX, clientY } = pointOf(e);
	if (!moving) requestAnimationFrame(() => (trackDrag(moving), (moving = null)));
	moving = { clientX, clientY, inside: dialog.contains(e.target) };
}

/** 按在空着的区域里多半是要往里放牌，手一抖不该把整个弹窗拖走；想挪开弹窗，按住标题或边上 */
function onPress(e) {
	held = null;
	const box = e.target.closest?.(`${MOVE_DIALOG} .buttons.guanxing, .dialog.${ROWS} .item-container`);
	if (!box) return;
	const card = box.classList.contains("item-container") && activeDialog()?.contains(box) ? [...box.children].find(child => child.classList.contains("button") && child.contains(e.target)) : null;
	if (card) {
		const { clientX, clientY } = pointOf(e);
		held = { card, x: clientX, y: clientY };
	}
	const dialog = _status.draggingdialog;
	if (!dialog) return;
	delete dialog._dragorigin;
	delete _status.draggingdialog;
}

/** 本体处理松手之前：记住影子的位置 */
function beforeUp() {
	dropped = null;
	const dialog = activeDialog();
	const source = dialog && findGhost(cardsOf(dialog));
	if (source) dropped = { card: source, rect: source.copy.getBoundingClientRect(), used: false };
}

/**
 * 本体处理完：没有搬成的牌滑回原处，也不再算“选中”（否则下一次点到空处，它会莫名其妙地搬过去）。
 * 影子一律收走：在弹窗外松手时本体不会清理；留着旧影子，下次按在空处拖动又会把上次那张牌拖出来
 */
function afterUp(e) {
	mark(null);
	grab = null;
	held = null;
	document.querySelector(".plus-move-dragging")?.classList.remove("plus-move-dragging");
	const dialog = activeDialog();
	for (const card of dialog ? cardsOf(dialog) : []) {
		card.copy?.remove();
		delete card.copy;
		card.classList.remove("plus-move-from");
	}
	const { clientX, clientY } = pointOf(e);
	if (dialog && dropped && isRows(dialog) && clientX !== undefined) placeRow(dialog, dropped.card, clientX, clientY);
	const drop = dropped;
	dropped = null;
	if (!dialog || !drop || drop.used || !drop.card.isConnected) return;
	// 在牌自己身上松手的，本体随后会按一次点击处理
	const home = clientX !== undefined && drop.card.contains(document.elementFromPoint(clientX, clientY));
	if (!home && drop.card.classList.contains("glow2")) _status.event.custom?.replace?.button?.(drop.card);
	slide(new Map([[drop.card, drop.rect]]));
}

/** 按行列排的弹窗里松手：替玩家点一下这张牌，再点一下松手的地方 */
function placeRow(dialog, card, x, y) {
	const spot = dropSpot(card, x, y);
	if (!spot || dialog.isBusy) return;
	if (dialog.selectedCard && dialog.selectedCard !== card) {
		dialog.selectedCard.classList.remove("selected");
		dialog.selectedCard = null;
	}
	if (!dialog.selectedCard) card.click();
	spot.click();
}

/** 让每张牌从 first 里记的位置滑到现在的位置；还在滑的牌从它此刻看上去的地方接着滑 */
function slide(first) {
	for (const card of first.keys()) sliding.get(card)?.cancel();
	for (const [card, from] of first) {
		if (!card.isConnected || !card.offsetWidth) continue;
		const to = card.getBoundingClientRect();
		const zoom = to.width / card.offsetWidth;
		const dx = (from.left - to.left) / zoom;
		const dy = (from.top - to.top) / zoom;
		if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
		sliding.set(card, card.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: GLIDE_MS, easing: EASE }));
	}
}

/** 两张牌对调（chooseToMove_new 用） */
function swap(a, b) {
	const seat = document.createComment("");
	a.replaceWith(seat);
	b.replaceWith(a);
	seat.replaceWith(b);
}

function insert(element, parent, position) {
	const before = position === "first" ? parent.firstChild : typeof position === "number" ? parent.children[position] : position instanceof Node && parent.contains(position) ? position : null;
	parent.insertBefore(element, before ?? null);
}

function flush({ first, moves }) {
	batch = null;
	for (const move of moves) move();
	slide(first);
	return new Promise(resolve => setTimeout(resolve, FREE_MS));
}

function glide(dialog, move) {
	if (!batch) {
		const mine = { first: new Map(cardsOf(dialog).map(card => [card, card.getBoundingClientRect()])), moves: [] };
		if (dropped) {
			dropped.used = true;
			mine.first.set(dropped.card, dropped.rect);
		}
		mine.done = Promise.resolve().then(() => flush(mine));
		batch = mine;
	}
	batch.moves.push(move);
	return batch.done;
}

export function setupArrange() {
	if (installed || typeof game.$elementGoto !== "function") return;
	installed = true;
	const base = game.$elementGoto;
	game.$elementGoto = function (element, parent, position = "last", duration, ...rest) {
		const dialog = duration === 0 ? null : element?.closest?.(ANY_DIALOG);
		if (!dialog?.contains(parent)) return base.call(this, element, parent, position, duration, ...rest);
		return glide(dialog, () => insert(element, parent, position));
	};
	const baseSwap = game.$swapElement;
	game.$swapElement = function (a, b, duration, ...rest) {
		const dialog = duration === 0 ? null : a?.closest?.(`.dialog.${ROWS}`);
		if (!dialog?.contains(b)) return baseSwap.call(this, a, b, duration, ...rest);
		return glide(dialog, () => swap(a, b));
	};
	const touch = lib.config.touchscreen;
	// 本体在 document 上判断按住的是不是弹窗空白处，这里紧随其后
	window.addEventListener(touch ? "touchstart" : "mousedown", onPress, { passive: true });
	window.addEventListener(touch ? "touchmove" : "mousemove", onMove, { capture: true, passive: true });
	window.addEventListener(touch ? "touchend" : "mouseup", beforeUp, true);
	window.addEventListener(touch ? "touchend" : "mouseup", afterUp);
	ui.window?.addEventListener("touchcancel", afterUp);
}
