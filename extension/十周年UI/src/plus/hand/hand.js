/**
 * @fileoverview 手牌手感：涟漪让位、点击提牌、摸牌飞入
 * @description
 * 接管十周年UI 的手牌布局（decadeUI.layout.updateHand），关掉开关即原样交还。规则：
 * - 悬停：牌只做横向让位。被指着的那张露出完整牌面，两侧的牌由近及远一张张让开，像水波荡出去；鼠标停住就不动；
 * - 点击：牌才向上提起（纯 CSS translate，见 plus-hand.css），再点一次或取消时落回；
 * - 摸牌 / 整理 / 出牌后补位：全部走同一套弹簧轨迹（motion.js），随时可以被下一次变化接手，不跳变。
 *
 * 性能：鼠标移动时只做坐标比较；只有“指着的牌变了”才重新排一次，动画由合成线程播放，不逐帧读写布局。
 */
import { lib, game, ui, _status } from "noname";
import { deck } from "../deck.js";
import { plusOn } from "../keys.js";
import { Track, clock, FRAME_MS } from "./motion.js";
import { cardAt, layoutHand, waveDelay } from "./ripple.js";

/** 弹簧角频率：悬停让位最干脆，补位稍缓，摸牌飞入最舒展 */
const W_HOVER = 25;
const W_FLOW = 19;
const W_DEAL = 12.5;
/** 选中上提高度（与 plus-hand.css 的 --plus-hand-lift 一致） */
export const LIFT = 26;
const LIFT_MS = 180;
/** 鼠标离开手牌区多久后收拢（毫秒），滑出一点点再回来不会闪 */
const LEAVE_MS = 90;
const RECT_TTL = 600;
/** 往外拖时，手牌区左右放宽多少像素仍算在手牌里 */
const SIDE_PX = 24;
/** 摸牌时相邻两张起飞的间隔，以及一批牌最多用多久发完（毫秒） */
const DEAL_STEP_MS = 55;
const DEAL_ALL_MS = 480;

/** @type {WeakMap<HTMLElement, Track>} */
const tracks = new WeakMap();
/** 离开手牌区那一刻的位置，供出牌 / 给牌动画从牌的真实位置起飞 */
const departed = new WeakMap();
/** 刚摸到 / 得到的牌从哪里来 */
const origins = new WeakMap();

let installed = false;
let rawUpdateHand = null;
let observer = null;
let observed = null;

/** 当前重点展示的牌（鼠标指着的） */
let focus = null;
/** 指到它那一刻鼠标在手牌区里的横坐标 */
let focusHold;
let nextHold;
let waveFrom = -1;
let leaveTimer = 0;
let layoutRaf = 0;
let pointer = null;
let rectCache = null;
/** 拖拽中的牌：{ card, order }，由 drag.js 写入 */
let dragging = null;

/** 鼠标正在动；以及指到现在这张以后，鼠标真的动过没有 */
let moving = false;
let pointed = false;

/** 供预览模块订阅“指着的牌变了”。牌自己滑到鼠标底下的，先说一声 false；鼠标真的动了，再说一声 true */
const focusListeners = new Set();
export const onFocusChange = fn => focusListeners.add(fn);
const tellFocus = () => {
	pointed = moving;
	for (const fn of focusListeners) fn(focus, moving);
};

export const handOn = () => plusOn(lib, "hand") && !game.chess;

/** 当前参与排布的手牌（跳过正在移除的） */
export function handCards() {
	const box = ui.handcards1;
	if (!box) return [];
	return [...box.children].filter(node => node.classList.contains("card") && !node.classList.contains("removing") && !node.classList.contains("display-none"));
}

const metrics = () => {
	const bounds = window.decadeUI?.boundsCaches?.hand;
	if (!bounds) return null;
	bounds.check();
	const { width, cardWidth: cw, cardHeight: ch, cardScale: cs, x } = bounds;
	if (!width || !cw) return null;
	return { width, cw, ch, cs, card: cw * cs, y: Math.round((ch * cs - ch) / 2), boundsX: x };
};

const layoutParams = (cards, m) => {
	const style = lib.config.extension_十周年UI_newDecadeStyle;
	// 十周年UI 在手机布局里让手牌靠左；手牌区由我们排的时候各端一样居中
	const center = style === "codename" || ((style === "on" || style === "othersOff") && (!lib.config.phonelayout || !!deck()));
	return {
		n: cards.length,
		card: m.card,
		width: m.width,
		center,
		// 手牌区不在牌桌正中时，十周年UI 按牌桌居中
		centerOffset: center ? ui.arena.offsetWidth / 2 - m.boundsX - m.width / 2 : 0,
		picked: i => cards[i]?.classList.contains("selected"),
	};
};

/** 牌多到每张露不出一个点数时，交回十周年UI 的横向滚动布局 */
const needScroll = (cards, m) => {
	if (!lib.config.fold_card || cards.length < 2) return false;
	const base = (m.width - m.card) / (cards.length - 1);
	return base < m.cs * (parseFloat(lib.config.extension_十周年UI_handFoldMin) || 9);
};

/** 没有指着任何牌时，唯一选中的那张保持完整露出，去点目标时不会缩回牌堆里 */
const restingIndex = cards => {
	const picked = cards.filter(card => card.classList.contains("selected"));
	return picked.length === 1 ? cards.indexOf(picked[0]) : -1;
};

/* ---------------- 播放 ---------------- */

const toTransform = (x, y, cs) => `translate(${x}px,${y}px) scale(${cs})`;

function play(card, track, cs, now) {
	track.anim?.cancel();
	track.anim = null;
	if (document.hidden || typeof card.animate !== "function") return;
	const points = track.frames(now);
	if (!points) return;
	const anim = card.animate(
		points.map(p => ({ transform: toTransform(p.x.toFixed(2), p.y.toFixed(2), cs) })),
		{ duration: (points.length - 1) * FRAME_MS, easing: "linear" }
	);
	// 直接对齐到时间轴，省掉“等一帧再开始”，连续改目标时速度才接得上
	anim.startTime = now;
	track.anim = anim;
	anim.onfinish = () => {
		if (track.anim === anim) track.anim = null;
	};
}

/** 新牌第一次进手牌区：从牌堆 / 弃牌堆 / 给牌的人那里起步 */
function enterTrack(card, x, y, m) {
	const from = origins.get(card);
	origins.delete(card);
	const known = card.scaled && Number.isFinite(card.tx) && Number.isFinite(card.ty) && card.style.transform;
	const kind = from || (known ? "flow" : "fade");
	const track = known ? new Track(card.tx, card.ty) : new Track(x + m.card * 0.5, y + 14);
	tracks.set(card, track);
	return [track, kind];
}

/* ---------------- 布局 ---------------- */

/**
 * 重排手牌
 * @param {"hover"|"flow"} reason - hover 为涟漪（由近及远依次出发），flow 为增减牌 / 整理后的补位
 */
export function updateHand(reason = "flow") {
	if (layoutRaf) {
		cancelAnimationFrame(layoutRaf);
		layoutRaf = 0;
	}
	watchBox();
	const cards = handCards();
	const m = cards.length ? metrics() : null;
	if (!m) {
		if (!cards.length) setFocus(null, { silent: true });
		return;
	}
	if (needScroll(cards, m)) {
		for (const card of cards) forget(card);
		focus = null;
		rawUpdateHand.call(window.decadeUI.layout);
		return;
	}
	const container = ui.handcards1Container;
	if (container.classList.contains("scrollh")) {
		container.classList.remove("scrollh");
		container.style.overflowX = container.style.overflowY = "";
	}
	if (ui.handcards1.style.width !== "100%") ui.handcards1.style.width = "100%";

	const order = dragging?.order?.filter(card => cards.includes(card)) ?? cards;
	const params = layoutParams(order, m);
	let index = focus ? order.indexOf(focus) : -1;
	if (index < 0 && !dragging) index = restingIndex(order);
	const { x } = layoutHand(focus && !dragging ? { ...params, focus: index, hold: focusHold, picked: undefined } : { ...params, focus: dragging ? -1 : index });
	const shift = (m.card - m.cw) / 2;
	const now = clock();
	const origin = index >= 0 ? index : waveFrom;
	// 一次来很多牌时把间隔压短，整批在半秒内发完
	const dealStep = Math.min(DEAL_STEP_MS, DEAL_ALL_MS / Math.max(1, order.filter(card => !tracks.has(card)).length));
	let dealt = 0;

	order.forEach((card, i) => {
		const tx = Math.round(x[i] + shift);
		const ty = m.y;
		const transform = toTransform(tx, ty, m.cs);
		if (card === dragging?.card) return;
		let track = tracks.get(card);
		let kind = "flow";
		if (!track) [track, kind] = enterTrack(card, tx, ty, m);
		let omega = reason === "hover" ? W_HOVER : W_FLOW;
		let delay = reason === "hover" && origin >= 0 ? waveDelay(Math.abs(i - origin)) : 0;
		if (kind === "draw" || kind === "table" || kind === "give" || kind === "fade") {
			omega = W_DEAL;
			delay = dealt++ * dealStep;
		}
		const moved = track.aim(tx, ty, omega, now, delay);
		if (card.style.transition) card.style.transition = "";
		if (card.style.transform !== transform) card.style.transform = transform;
		card._transform = card.style.transform;
		card.tx = tx;
		card.ty = ty;
		card.scaled = true;
		if (moved || kind !== "flow") play(card, track, m.cs, now);
		if ((kind === "draw" || kind === "fade") && !document.hidden) {
			card.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay, easing: "ease-out", fill: "backwards" });
		}
		syncLift(card, track);
	});
}

/** 合并到下一帧重排一次 */
export function scheduleHand(reason = "flow") {
	if (layoutRaf) return;
	layoutRaf = requestAnimationFrame(() => {
		layoutRaf = 0;
		updateHand(reason);
	});
}

function forget(card) {
	const track = tracks.get(card);
	track?.anim?.cancel();
	tracks.delete(card);
	card.classList.remove("plus-hand-focus");
}

/** 选中 / 取消选中只改样式类，上提动画由 CSS 播放；这里记下切换时刻，用来估算任意时刻的真实高度 */
function syncLift(card, track) {
	const lifted = card.classList.contains("selected");
	if (track.lifted === lifted) return false;
	track.lifted = lifted;
	track.liftAt = clock();
	return true;
}

function liftOf(track, now) {
	const k = Math.min(1, Math.max(0, (now - track.liftAt) / LIFT_MS));
	const eased = 1 - (1 - k) ** 3;
	return -LIFT * (track.lifted ? eased : 1 - eased);
}

/* ---------------- 指着哪张 ---------------- */

function setFocus(card, { silent = false } = {}) {
	if (focus === card) return;
	const cards = handCards();
	const before = focus ? cards.indexOf(focus) : -1;
	focus?.classList.remove("plus-hand-focus");
	focus = card;
	card?.classList.add("plus-hand-focus");
	focusHold = card ? nextHold : undefined;
	waveFrom = card ? cards.indexOf(card) : before;
	tellFocus();
	if (!silent) updateHand("hover");
}

export const getFocus = () => focus;

/** 正往外拖的牌保持整张露出，不跟着鼠标路过的牌变 */
export function holdOpen(card) {
	nextHold = undefined;
	setFocus(card);
}

/** 手牌区在屏幕上的位置；它自己不动，短时间内复用 */
function boxRect() {
	const now = performance.now();
	if (rectCache && now - rectCache.at < RECT_TTL) return rectCache;
	const r = ui.handcards1.getBoundingClientRect();
	rectCache = { left: r.left, top: r.top, bottom: r.bottom, scale: r.width / (ui.handcards1.offsetWidth || r.width || 1) || 1, at: now };
	return rectCache;
}
export const invalidateRect = () => (rectCache = null);

/** 屏幕坐标 → 手牌区内坐标 */
export function toLocal(clientX, clientY) {
	const r = boxRect();
	return { x: (clientX - r.left) / r.scale, y: (clientY - r.top) / r.scale, bottom: (r.bottom - r.top) / r.scale, scale: r.scale };
}

/** 手牌区在屏幕上的左右边界，以及往上越过哪条线算拖出去了、回到哪条线算拖回来了（略有间隔，不会在线上来回跳） */
export function handZone() {
	const r = ui.handcards1Container.getBoundingClientRect();
	const { top, scale } = boxRect();
	return { left: r.left - SIDE_PX, right: r.right + SIDE_PX, exit: top - (LIFT + 6) * scale, enter: top };
}

/** 某张手牌提起后上沿中点在屏幕上的位置；按排好以后的牌位算，不受正在播放的动画影响 */
export function cardAnchor(card) {
	const m = metrics();
	const r = boxRect();
	return { x: r.left + (card.tx + m.cw / 2) * r.scale, y: r.top - LIFT * r.scale };
}

const coveredByOverlay = target => {
	if (!target || target.nodeType !== 1) return true;
	return !target.closest(".hand-wrap") && target !== ui.arena && target !== ui.window;
};

/** 鼠标位置对应的手牌；不在手牌区时返回 null */
function cardUnder(clientX, clientY, target) {
	if (!ui.handcards1?.isConnected || coveredByOverlay(target)) return null;
	const cards = handCards();
	if (!cards.length) return null;
	const m = metrics();
	if (!m || needScroll(cards, m)) return null;
	const p = toLocal(clientX, clientY);
	if (p.y < (target.closest(".handcards") ? -LIFT - 6 : 0) || p.y > p.bottom + 40) return null;
	// 以“排好以后”的位置判断，看得见哪张就开哪张；鼠标停住时结果不变，不会来回抢
	const params = layoutParams(cards, m);
	const current = focus ? cards.indexOf(focus) : -1;
	const { x } = layoutHand(current >= 0 ? { ...params, focus: current, hold: focusHold, picked: undefined } : { ...params, focus: restingIndex(cards) });
	if (p.x < x[0] - 6 || p.x > x[x.length - 1] + m.card + 6) return null;
	const index = cardAt(p.x, x);
	if (index !== current) nextHold = p.x;
	return cards[index] ?? null;
}

function leaveSoon() {
	if (leaveTimer || !focus) return;
	leaveTimer = setTimeout(() => {
		leaveTimer = 0;
		setFocus(null);
	}, LEAVE_MS);
}

function trackPointer(clientX, clientY, target) {
	if (dragging || _status.mousedragging) {
		if (dragging) setFocus(null, { silent: true });
		return;
	}
	const card = cardUnder(clientX, clientY, target);
	if (!card) {
		leaveSoon();
		return;
	}
	if (leaveTimer) {
		clearTimeout(leaveTimer);
		leaveTimer = 0;
	}
	setFocus(card);
}

function onPointerMove(e) {
	if (e.pointerType === "touch" || !handOn()) return;
	moving = pointer?.x !== e.clientX || pointer.y !== e.clientY;
	pointer = { x: e.clientX, y: e.clientY };
	trackPointer(e.clientX, e.clientY, e.target);
	if (moving && focus && !pointed) tellFocus();
	moving = false;
}

/** 牌面增减后鼠标可能指着另一张牌了：按最后一次鼠标位置重新判断一次 */
export function refreshFocus() {
	if (!pointer || !handOn()) return;
	const target = document.elementFromPoint(pointer.x, pointer.y);
	trackPointer(pointer.x, pointer.y, target);
}

function onPointerLeave() {
	pointer = null;
	leaveSoon();
}

/* ---------------- 拖拽模块接口 ---------------- */

export function beginDrag(card) {
	dragging = { card, order: handCards() };
	setFocus(null, { silent: true });
	const track = tracks.get(card);
	track?.anim?.cancel();
	return dragging;
}

/** 拖拽中的牌跟手 */
export function moveDrag(x, y) {
	const m = metrics();
	if (!dragging || !m) return;
	dragging.card.style.transform = toTransform(x + (m.card - m.cw) / 2, m.y + y, m.cs * 1.07);
	dragging.x = x;
	dragging.y = y;
}

/** 松手：从手里的位置和速度弹回自己的牌位 */
export function endDrag(vx = 0) {
	if (!dragging) return;
	const { card, order, x, y } = dragging;
	const m = metrics();
	dragging = null;
	const box = ui.handcards1;
	if (card.parentNode === box) {
		const next = order[order.indexOf(card) + 1];
		if (next?.parentNode === box) {
			if (card.nextElementSibling !== next) box.insertBefore(card, next);
		} else if (box.lastElementChild !== card) {
			box.appendChild(card);
		}
	}
	const track = tracks.get(card);
	if (track && m && x !== undefined) track.jump(x + (m.card - m.cw) / 2, m.y + y, vx, 0);
	updateHand("flow");
}

export const dragState = () => dragging;
export const handMetrics = metrics;
export const cardTrack = card => tracks.get(card);

/* ---------------- 手牌增减 ---------------- */

function onBoxChange(records) {
	for (const record of records) {
		for (const node of record.removedNodes) {
			if (node.nodeType !== 1 || node.parentNode === ui.handcards1) continue;
			const track = tracks.get(node);
			if (track) {
				const now = clock();
				const p = track.at(now);
				departed.set(node, { x: p.x, y: p.y + liftOf(track, now), at: performance.now() });
			}
			forget(node);
			if (focus === node) setFocus(null, { silent: true });
		}
	}
	scheduleHand("flow");
	// 等补位排好以后再看鼠标指着谁
	requestAnimationFrame(() => requestAnimationFrame(refreshFocus));
}

function watchBox() {
	const box = ui.handcards1;
	if (!box || box === observed) return;
	observer?.disconnect();
	observed = box;
	observer = new MutationObserver(onBoxChange);
	observer.observe(box, { childList: true });
	invalidateRect();
}

/** 出牌 / 给牌的飞行动画以 card.tx / card.ty 为起点：换成牌离手那一刻真实的位置（含上提与让位），起飞时不会先掉下去一截 */
function useRealStart(cards) {
	if (observer) {
		const pending = observer.takeRecords();
		if (pending.length) onBoxChange(pending);
	}
	const list = Array.isArray(cards) ? cards : [cards];
	for (const card of list) {
		const left = card && typeof card === "object" ? departed.get(card) : null;
		if (!left) continue;
		departed.delete(card);
		if (performance.now() - left.at > 1200) continue;
		card.tx = left.x;
		card.ty = left.y;
	}
}

function wrapBefore(obj, key, before) {
	const raw = obj?.[key];
	if (typeof raw !== "function" || raw._plusHand) return;
	const wrapped = function (...args) {
		if (handOn()) {
			try {
				before.apply(this, args);
			} catch (e) {
				console.warn("[十周年UI·体验增强] 手牌动画起点修正失败（已忽略）：", e);
			}
		}
		return raw.apply(this, args);
	};
	wrapped._plusHand = true;
	obj[key] = wrapped;
}

/* ---------------- 安装 ---------------- */

export function setHandEnabled(enabled) {
	document.body.classList.toggle("dui-plus-hand", enabled);
	if (!installed) return;
	if (!enabled) {
		setFocus(null, { silent: true });
		for (const card of handCards()) forget(card);
		rawUpdateHand?.call(window.decadeUI.layout);
	} else {
		updateHand();
	}
}

export function setupHand() {
	const layout = window.decadeUI?.layout;
	if (installed || !layout || typeof layout.updateHand !== "function") return;
	installed = true;

	rawUpdateHand = layout.updateHand;
	layout.updateHand = function () {
		if (!handOn()) return rawUpdateHand.call(this);
		if (!game.me || !ui.handcards1) return;
		updateHand("flow");
	};

	const dui = window.decadeUI;
	if (typeof dui.layoutHandDraws === "function") {
		const raw = dui.layoutHandDraws;
		dui.layoutHandDraws = function (cards, ...rest) {
			const result = raw.call(this, cards, ...rest);
			if (handOn() && Array.isArray(cards)) {
				const source = cards.duiMod;
				for (const card of cards) {
					const fromTable = card.clone && !card.clone.fixed && card.clone.parentNode === ui.arena;
					origins.set(card, source && source !== game.me ? "give" : fromTable ? "table" : "draw");
				}
			}
			return result;
		};
	}

	const proto = lib.element.Player.prototype;
	wrapBefore(proto, "$throw", useRealStart);
	wrapBefore(proto, "$give", useRealStart);

	// 选中 / 取消选中：十周年UI 把上提写进 transform，这里只记录状态，上提交给 CSS
	const cardProto = lib.element.card;
	if (typeof cardProto?.updateTransform === "function") {
		const raw = cardProto.updateTransform;
		const wrapped = function (...args) {
			if (!handOn() || this.parentNode !== ui.handcards1) return raw.apply(this, args);
			const track = tracks.get(this);
			if (track && syncLift(this, track)) scheduleHand("hover");
		};
		cardProto.updateTransform = wrapped;
	}

	// 本体的悬停展开由 ui._handcardHover 驱动，这里用不到
	for (const key of ["cardmouseenter", "cardmouseleave"]) {
		const raw = ui.click?.[key];
		if (typeof raw !== "function") continue;
		ui.click[key] = function (...args) {
			if (!handOn()) return raw.apply(this, args);
		};
	}

	document.addEventListener("pointermove", onPointerMove, { passive: true, capture: true });
	document.documentElement.addEventListener("pointerleave", onPointerLeave);
	window.addEventListener("blur", onPointerLeave);
	window.addEventListener("resize", () => {
		invalidateRect();
		scheduleHand("flow");
	});
	setHandEnabled(handOn());
}
