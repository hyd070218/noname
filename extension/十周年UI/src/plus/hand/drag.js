/**
 * @fileoverview 手牌拖拽：横拖整理、横滑连选、拖出手牌区出牌
 * @description
 * 取代十周年UI 的 cardDragSort（它在 pointerdown 后隔一帧才挂监听，快点时会残留、误拖，换位也没有过渡）。
 * - 在手牌区里横着拖：牌跟手，其余牌实时让出空位，松手弹回牌位；
 * - 需要选两张以上时（弃牌、制衡等）横着滑过几张就连选几张，再滑回来取消；
 * - 拖出手牌区：拖到目标身上松手直接出牌（aim.js）。横拖、横滑的途中提出去也一样。
 */
import { lib, game, ui, _status } from "noname";
import { plusOn } from "../keys.js";
import { pickCard, selectRange, setTargets, TAP_PX } from "../selection.js";
import { cancelAim, clearDrag, endAim, moveAim, startAim } from "./aim.js";
import { cardAt } from "./ripple.js";
import { beginDrag, endDrag, moveDrag, dragState, handCards, handMetrics, handOn, handZone, toLocal, updateHand } from "./hand.js";
import { hidePreview } from "./preview.js";

/** 按住超过这么久，牌走出 START_PX 就开始跟手，慢慢拖时不会觉得粘；但没走出过 TAP_PX 就松手，仍然算点牌 */
const TAP_MS = 500;
const START_PX = 10;
/** 横向位移至少是纵向的几倍才算“横着”；连选要滑得更平，斜着往外拖多半是在拖这一张 */
const SORT_FLAT = 1.1;
const SWIPE_FLAT = 1.8;
/** 滑出手牌区时没有这么平，就改判为在拖起手的那一张 */
const SWIPE_KEEP_FLAT = 2.2;

/**
 * @type {null | { card: HTMLElement, others: HTMLElement[], targets: HTMLElement[], event: object, id: number, x: number, y: number, t: number, mode: ""|"sort"|"swipe"|"aim", far: boolean, wasSelected: boolean, undone: boolean, exit: number, last: {x:number,t:number}, vx: number, native: MouseEvent }}
 * others、targets 按下之前已经选着的别的牌、目标；t 按下的时刻；far 走出过 TAP_PX，不再是点牌；
 * undone 改成整理后，按下时的选中已经还原；native 本体自己记的按下状态，点牌途中先替它收着，松手时还回去
 */
let grab = null;
/** 最近一次拖拽松手的时刻（事件自己的时间，主线程卡住也不会算错） */
let droppedAt = -Infinity;
/** 手动排过序：在下一次摸牌前，自动整理不要把它打乱 */
let manualOrder = false;
export const hasManualOrder = () => manualOrder;
export const clearManualOrder = () => (manualOrder = false);

/** 当前是否处于需要多选手牌的场合 */
function multiPick() {
	const event = _status.event;
	if (!event?.isMine?.() || !event.filterCard || _status.auto || !ui.arena?.classList.contains("selecting")) return false;
	if (typeof event.custom?.replace?.card === "function") return false;
	const max = selectRange(event.selectCard)[1];
	return max > 1 || max === -1;
}

/** 按下时这张牌已经被顺手选中（或收回）；改成整理后要还原，免得拖一下牌就多选或少选了一张 */
function undoPressSelect() {
	if (grab.undone) return;
	const { card, event, others, targets, wasSelected } = grab;
	grab.undone = true;
	clearDrag();
	if (event !== _status.event || !event?.isMine?.() || wasSelected === card.classList.contains("selected")) return;
	const toggle = node => node.classList.contains("selectable") && pickCard(node);
	toggle(card);
	// 只能选一张时，按下就直接换成了这张：把换掉的那张、连同已经点好的目标一起点回来
	for (const other of others) if (!other.classList.contains("selected")) toggle(other);
	if (targets.length) setTargets(targets);
}

function startSort(e) {
	const { card } = grab;
	_status.dragged = true;
	grab.mode = "sort";
	const p = toLocal(grab.x, grab.y);
	const m = handMetrics();
	// 牌面左缘到手指的距离，拖动时保持不变
	grab.offset = p.x - (card.tx - (m.card - m.cw) / 2);
	// 判定成拖的时候指针已经走出一段：牌从原地起步，再走同样远就追上，不会猛跳一下
	grab.from = toLocal(e.clientX, e.clientY).x;
	grab.lag = grab.from - p.x;
	beginDrag(card);
	card.classList.add("plus-hand-drag");
	moveSort(e);
}

function moveSort(e) {
	const state = dragState();
	const m = handMetrics();
	if (!state || !m) return;
	const p = toLocal(e.clientX, e.clientY);
	const start = toLocal(grab.x, grab.y);
	const lag = Math.max(0, Math.abs(grab.lag) - Math.abs(p.x - grab.from));
	const x = p.x - grab.offset - Math.sign(grab.lag) * lag;
	const lift = Math.max(-46, Math.min(6, (p.y - start.y) * 0.5)) - 10;
	const now = performance.now();
	if (now > grab.last.t) {
		const v = ((x - grab.last.x) / (now - grab.last.t)) * 1000;
		grab.vx = grab.vx * 0.6 + v * 0.4;
		grab.last = { x, t: now };
	}
	moveDrag(x, lift);
	// 还没走远：牌只是跟着手，不排队，松手仍算点牌
	if (!grab.far) return;
	undoPressSelect();
	const others = state.order.filter(card => card !== grab.card);
	const center = x + m.card / 2;
	// 用让位后的牌位判断插到哪里：中心越过谁的中线就排到谁后面
	const total = handCards().length;
	const lefts = others.map(card => card.tx - (m.card - m.cw) / 2);
	const step = total > 1 && lefts.length > 1 ? Math.min(m.card, (lefts[lefts.length - 1] - lefts[0]) / (lefts.length - 1)) : m.card;
	let index = 0;
	while (index < others.length && center > lefts[index] + step / 2 + (m.card - step) * 0.35) index++;
	others.splice(index, 0, grab.card);
	if (others.some((card, i) => card !== state.order[i])) {
		state.order = others;
		updateHand("flow");
	}
}

/** 横滑连选：起手那张决定是“选”还是“取消”；从起手到手指之间的牌跟着变，滑回来就恢复原样 */
function moveSwipe(e) {
	const x = toLocal(e.clientX, e.clientY).x;
	const m = handMetrics();
	if (!m) return;
	const cards = handCards();
	const from = cards.indexOf(grab.card);
	const to = cardAt(
		x + 0.01,
		cards.map(card => card.tx - (m.card - m.cw) / 2)
	);
	if (from < 0 || to === grab.to) return;
	grab.to = to;
	const [lo, hi] = from < to ? [from, to] : [to, from];
	cards.forEach((card, i) => {
		const want = i >= lo && i <= hi ? grab.pick : grab.before.has(card);
		if (card.classList.contains("selected") === want) return;
		if (!card.classList.contains("selectable") || card.classList.contains("noclick")) return;
		pickCard(card);
	});
}

function startSwipe(e) {
	grab.mode = "swipe";
	clearDrag();
	grab.pick = !grab.wasSelected;
	grab.before = new Set(handCards().filter(card => (card === grab.card ? grab.wasSelected : card.classList.contains("selected"))));
	moveSwipe(e);
}

function undoSwipe() {
	for (const card of handCards()) {
		if (card.classList.contains("selected") !== grab.before.has(card) && card.classList.contains("selectable")) pickCard(card);
	}
}

/** 拖出了手牌区：接到“拖到目标出牌” */
function toAim(e) {
	if (grab.mode === "sort") finishSort(false);
	if (grab.mode === "swipe") undoSwipe();
	grab.mode = "aim";
	startAim(grab.card, e);
}

function finishSort(keepOrder = true) {
	const state = dragState();
	const { card } = grab;
	if (!state) return;
	if (!keepOrder) state.order = handCards();
	else if (state.order.some((c, i) => c !== handCards()[i])) manualOrder = true;
	card.classList.remove("plus-hand-drag");
	endDrag(Math.max(-2200, Math.min(2200, grab.vx || 0)));
	_status.dragged = false;
}

/** 玩家自己对本体那条白色虚线的设置，由我们画鎏金线时先收着 */
const nativeLines = {};

/** 由我们画指向线时关掉本体的白色虚线，关了「涟漪手牌」或「官方牌桌风格」再还给它（只改运行时的值，不写进玩家存档） */
function syncNativeLine() {
	const own = handOn() && plusOn(lib, "theme");
	for (const key of ["enable_dragline", "enable_touchdragline"]) {
		if (own && lib.config[key]) {
			nativeLines[key] = lib.config[key];
			lib.config[key] = false;
		} else if (!own && key in nativeLines) {
			lib.config[key] = nativeLines[key];
			delete nativeLines[key];
		}
	}
}

function onDown(e) {
	syncNativeLine();
	if (!handOn()) return;
	// 上游的拖拽排序会在载入一秒后把监听挂回来，按下时先摘掉（没挂时是空操作）
	window.decadeUI?.destroyCardDragSwap?.();
	if (grab || (e.pointerType === "mouse" && e.button !== 0)) return;
	const card = e.target?.closest?.(".card");
	if (!card || card.parentNode !== ui.handcards1 || card.classList.contains("removing")) return;
	const others = handCards().filter(node => node !== card && node.classList.contains("selected"));
	grab = { card, others, targets: [...ui.selected.targets], event: _status.event, id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, mode: "", far: false, wasSelected: card.classList.contains("selected"), undone: false, last: { x: 0, t: performance.now() }, vx: 0 };
}

function onMove(e) {
	if (!grab || e.pointerId !== grab.id) return;
	// 在窗口外松了手，或牌已经不在手里
	if ((e.pointerType === "mouse" && !(e.buttons & 1)) || grab.card.parentNode !== ui.handcards1) {
		release(e.timeStamp, true);
		return;
	}
	const { mode } = grab;
	if (mode === "aim") return moveAim(e);
	const dx = Math.abs(e.clientX - grab.x);
	const dy = Math.abs(e.clientY - grab.y);
	const dist = Math.hypot(dx, dy);
	grab.far ||= dist >= TAP_PX;
	if (!mode) {
		// 动作没定之前先按住本体自己的拖拽：它会把路过的牌也点上，松在别的牌上还会直接打出去；
		// 牌还在让位时手抖一下，指针下面换成了旁边那张，它也会当成拖拽，把刚点的牌又收回去
		if (_status.mousedragorigin === grab.card) grab.native = _status.mousedragging;
		clearDrag();
		delete grab.card._waitingfordrag;
		if (dist < START_PX || (!grab.far && e.timeStamp - grab.t < TAP_MS)) return;
		grab.exit ??= handZone().exit;
		hidePreview();
	}
	const out = grab.far && e.clientY < grab.exit;
	if (mode === "swipe") return out && dx < dy * SWIPE_KEEP_FLAT ? toAim(e) : moveSwipe(e);
	if (out) return toAim(e);
	if (mode === "sort") return moveSort(e);
	// 横竖还看不出来就再等等
	const many = multiPick();
	if (dx < dy * (many ? SWIPE_FLAT : SORT_FLAT)) return;
	if (many) {
		if (grab.far) startSwipe(e);
	} else if (lib.config.enable_drag && !game.me?.hasSkillTag?.("noSortCard") && !_status.auto) startSort(e);
}

/**
 * @param {number} time - 松手的时刻
 * @param {boolean} [aborted] - 不是正常松手（切走窗口、系统打断），往外拖的牌收回手里
 */
function release(time, aborted = false) {
	if (!grab) return;
	const { card, event, far, mode, native } = grab;
	// 只是点牌时晃了一下，或按得久、牌跟着手挪了一点
	const tap = !mode || (mode === "sort" && !far);
	let handled = !tap;
	if (mode === "sort") finishSort();
	else if (mode === "aim") handled = aborted ? cancelAim() : endAim();
	if (tap && !aborted) {
		// 触屏上本体会当成拖动而不理，桌面端则要靠按下时的状态收尾（「自动确认」就在那一步）
		_status.dragged = false;
		if (native && event === _status.event && card.classList.contains("selected")) {
			_status.mousedragging = native;
			_status.mousedragorigin = card;
		}
	}
	grab = null;
	if (!handled) return;
	droppedAt = time;
	_status.clicked = false;
	if (lib.config.touchscreen) {
		// 触屏点牌听的是紧跟着的 touchend：标成“拖动过”它就不会再点一次，本体收尾时自己清掉（计时器只是保底）
		_status.dragged = true;
		setTimeout(() => (_status.dragged = false), 60);
	}
}

function onUp(e) {
	if (grab && e.pointerId === grab.id) release(e.timeStamp, e.type === "pointercancel");
}

/** 拖拽结束时浏览器仍会补发一次 click，拦掉，避免把刚放下的牌又点选 / 取消 */
function onClickCapture(e) {
	if (e.timeStamp - droppedAt > 60) return;
	droppedAt = -Infinity;
	e.stopImmediatePropagation();
	e.preventDefault();
	_status.clicked = false;
}

export function setupHandDrag() {
	// 捕获阶段先于本体与十周年UI；移动中只做坐标运算
	window.addEventListener("pointerdown", onDown, true);
	window.addEventListener("pointermove", onMove, true);
	window.addEventListener("pointerup", onUp, true);
	window.addEventListener("pointercancel", onUp, true);
	window.addEventListener("blur", e => release(e.timeStamp, true));
	window.addEventListener("click", onClickCapture, true);
}
