/**
 * @fileoverview 牌桌上看武将：鼠标在卡面停半秒浮出资料卡；右键、双击（触屏长按）打开细看
 * @description
 * - 只有鼠标真正落在某个角色的卡面矩形里（内缩 2px）满 500ms 才弹出；卡面外凸的势力条、标记、座位号、选目标准星都不算。
 *   矩形在鼠标进入角色时读一次并缓存（300ms 内复用），之后每次 pointermove 只做坐标比较，不逐帧读布局。
 * - 鼠标一离开卡面矩形立即收起；悬停的卡本身不接收鼠标，也不暂停牌局。细看时暂停，点空白处、再点右键或按 Esc 关闭。
 * - 卡片按所指武将贴边避让，不压出牌提示和按钮。内容见 heroCard.js，样式见 plus-hero.css。
 */
import { lib, game, ui, _status } from "noname";
import { playSound } from "./audio.js";
import { h } from "./dom.js";
import { buildHeroCard } from "./heroCard.js";
import { plusOn } from "./keys.js";

const HOVER_DELAY_MS = 500;
/** 命中矩形内缩 */
const HIT_INSET = 2;
/** 同一角色卡面矩形的缓存有效期 */
const RECT_TTL_MS = 300;
const GAP = 6;
/** 名字竖条伸出卡面左边多少 */
const STRIP = 24;
const MARGIN = 10;
/** 顶栏下沿 */
const TOP = 40;

let installed = false;
let openTimer = 0;
let pendingPlayer = null;
/** 当前鼠标所在的角色及其卡面矩形 */
let track = null;
/** @type {WeakMap<HTMLElement, { rect: { l: number, t: number, r: number, b: number }, at: number }>} */
const rectCache = new WeakMap();
/** 悬停浮出的那张：{ player, node } */
let hover = null;
/** 打开细看的那张：{ layer, close } */
let pinned = null;

/** 有别的界面盖着牌桌 */
function isCovered() {
	if (document.body.classList.contains("plus-choosing")) return true;
	if (document.querySelector(".plus-lobby-overlay:not(.closing), .plus-panel-layer > .plus-panel, .plus-result.shown, .plus-sys-layer, .plus-hero-layer")) return true;
	if (ui.menuContainer && !ui.menuContainer.classList.contains("hidden")) return true;
	return false;
}

const isBlockedUI = () => !!(_status.dragged || _status.mousedragging) || isCovered();

function canInspectPlayer(player) {
	if (!player || !player.isConnected) return false;
	const primaryId = player.name1 || player.name;
	if (!primaryId || !lib.character?.[primaryId]) return false;
	if (player !== game.me && player.isUnseen?.(0)) return false;
	return true;
}

/** 紧贴所指武将落位，避开按钮、提示文字和别人的卡面 */
function place(card, player) {
	const zoom = game.documentZoom || 1;
	const vw = document.body.offsetWidth || window.innerWidth / zoom;
	const vh = document.body.offsetHeight || window.innerHeight / zoom;
	const boxOf = node => {
		const b = node.getBoundingClientRect();
		return { left: b.left / zoom, right: b.right / zoom, top: b.top / zoom, bottom: b.bottom / zoom };
	};
	card.style.maxHeight = `${vh - TOP - MARGIN}px`;
	const w = card.offsetWidth;
	const hgt = card.offsetHeight;
	const p = boxOf(player);
	const cx = (p.left + p.right) / 2;
	const clampX = x => Math.max(MARGIN, Math.min(vw - w - MARGIN, x));
	const clampY = y => Math.max(TOP, Math.min(vh - hgt - MARGIN, y));
	// 武将牌左边伸出一条名字竖条，放在左侧时让开它
	const beside = cx > vw * 0.5 ? p.left - w - STRIP : p.right + GAP;
	let left;
	let top;
	if (player === game.me || p.bottom > vh * 0.72) {
		// 自己：先放在自己卡的正上方，放不下就挪到旁边
		if (p.top - hgt - GAP >= TOP) {
			left = cx > vw * 0.5 ? p.right - w : p.left;
			top = p.top - hgt - GAP;
		} else {
			left = beside;
			top = vh - hgt - MARGIN;
		}
	} else if (p.top < vh * 0.28 && cx > vw * 0.2 && cx < vw * 0.8) {
		// 顶排：正下方优先；会压住提示、按钮或别人的卡面时错开一点或移到旁边，挑压得最少的位置
		const asks = [...document.querySelectorAll("#arena .hand-tip:not(.hidden), #dui-controls > .control > div")].filter(node => node.offsetHeight).map(boxOf);
		const seats = [...document.querySelectorAll("#arena > .player")].map(boxOf);
		const below = p.bottom + GAP;
		const spots = [];
		if (below + hgt <= vh - MARGIN) {
			spots.push({ left: clampX(cx - w / 2), top: below });
			const near = asks.filter(b => b.bottom > below && b.top < below + hgt);
			if (near.length) {
				spots.push({ left: clampX(Math.max(...near.map(b => b.right)) + GAP), top: below });
				spots.push({ left: clampX(Math.min(...near.map(b => b.left)) - GAP - w), top: below });
			}
		}
		spots.push({ left: clampX(p.left - w - STRIP), top: clampY(p.top) }, { left: clampX(p.right + GAP), top: clampY(p.top) });
		const covered = (spot, boxes) => boxes.reduce((sum, b) => sum + Math.max(0, Math.min(b.right, spot.left + w) - Math.max(b.left, spot.left)) * Math.max(0, Math.min(b.bottom, spot.top + hgt) - Math.max(b.top, spot.top)), 0);
		// 离得远的也不好：错开得太多，看不出写的是谁
		const cost = spot => covered(spot, asks) * 3 + covered(spot, seats) + Math.max(0, Math.abs(spot.left + w / 2 - cx) - w / 2) * 120;
		({ left, top } = spots.reduce((best, one) => (cost(one) < cost(best) ? one : best)));
	} else {
		left = beside;
		top = p.top + (p.bottom - p.top - hgt) / 2;
	}
	card.style.left = `${Math.round(clampX(left))}px`;
	card.style.top = `${Math.round(clampY(top))}px`;
}

function closeHoverPopup() {
	clearTimeout(openTimer);
	openTimer = 0;
	pendingPlayer = null;
	track = null;
	hover?.node.remove();
	hover = null;
}

function openHoverPopup(player) {
	if (!canInspectPlayer(player) || isBlockedUI()) return;
	const keepTrack = track;
	closeHoverPopup();
	track = keepTrack;
	const node = buildHeroCard(player);
	document.body.appendChild(node);
	place(node, player);
	hover = { player, node };
}

/** 打开细看：牌局暂停，关掉再继续 */
function openPinned(player) {
	closeHoverPopup();
	pinned?.close();
	const paused = !_status.paused2 && !_status.over;
	if (paused) game.pause2();
	const card = buildHeroCard(player, { pinned: true });
	const close = () => {
		if (pinned?.layer !== layer) return;
		pinned = null;
		window.removeEventListener("keydown", onEsc, true);
		layer.classList.add("closing");
		setTimeout(() => layer.remove(), 160);
		if (paused && _status.paused2) game.resume2();
	};
	const dismiss = () => {
		playSound("close");
		close();
	};
	const onEsc = e => {
		if (e.key !== "Escape") return;
		e.preventDefault();
		e.stopPropagation();
		dismiss();
	};
	// 触屏长按打开时，松手那一下也会落在这层上：在它上面重新按下过才算点它
	let pressed = false;
	const layer = h(
		"div.plus-hero-layer",
		{
			onpointerdown: () => (pressed = true),
			onclick: e => pressed && e.target === layer && dismiss(),
			oncontextmenu: e => {
				e.preventDefault();
				e.stopPropagation();
				dismiss();
			},
		},
		[card]
	);
	card.addEventListener("plus-card-close", close);
	document.body.appendChild(layer);
	place(card, player);
	pinned = { layer, close };
	window.addEventListener("keydown", onEsc, true);
	playSound("open");
}

/** 角色卡面矩形（内缩 2px），短时间内复用缓存 */
function hitRect(player) {
	const now = performance.now();
	const cached = rectCache.get(player);
	if (cached && now - cached.at < RECT_TTL_MS) return cached.rect;
	const r = player.getBoundingClientRect();
	const rect = {
		l: r.left + HIT_INSET,
		t: r.top + HIT_INSET,
		r: r.right - HIT_INSET,
		b: r.bottom - HIT_INSET,
	};
	rectCache.set(player, { rect, at: now });
	return rect;
}

const inside = (rect, x, y) => x >= rect.l && x <= rect.r && y >= rect.t && y <= rect.b;

/** 鼠标离开当前角色卡面：立即取消计时并关闭悬停框 */
function leaveTracked() {
	if (!track) return;
	track = null;
	if (pendingPlayer || hover) closeHoverPopup();
}

function onPointerMove(e) {
	if (e.pointerType === "touch") return;
	if (!plusOn(lib, "seatHover")) {
		if (track) leaveTracked();
		return;
	}
	// 指着装备条、标记、判定牌时看的是它们自己的说明，不弹武将资料，免得两块叠在一起
	if (e.target?.closest?.(".equips > .card, .marks > *, .dui-marks > *, .judges > *")) {
		leaveTracked();
		return;
	}
	const x = e.clientX;
	const y = e.clientY;
	if (track) {
		if (track.player.isConnected && inside(track.rect, x, y)) return;
		leaveTracked();
	} else if (hover || pendingPlayer) {
		// 兜底：没有跟踪却留着悬停框（例如被其他逻辑清掉了跟踪），鼠标一动就收起
		closeHoverPopup();
	}
	// 按着鼠标多半是在拖牌
	if (e.buttons || isBlockedUI()) return;
	const target = e.target;
	if (target?.closest?.(".handcards, .skill-control, .gskill-control, #dui-controls, .dialog")) return;
	const player = target?.closest?.("#arena > .player");
	if (!player || !canInspectPlayer(player)) return;
	const rect = hitRect(player);
	if (!inside(rect, x, y)) return;
	track = { player, rect };
	if (hover?.player === player) return;
	clearTimeout(openTimer);
	pendingPlayer = player;
	openTimer = setTimeout(() => {
		openTimer = 0;
		if (track?.player !== player) return;
		openHoverPopup(player);
	}, HOVER_DELAY_MS);
}

/** 鼠标离开整个页面 */
function onArenaLeave(e) {
	if (e.pointerType === "touch") return;
	leaveTracked();
}

/** 牌桌上某个武将的卡面；指着装备、标记、判定牌这些小东西时不算（它们各有自己的说明） */
const seatOf = target => (target?.closest?.(".equips, .marks, .dui-marks, .judges, .card, .identity, .button") ? null : target?.closest?.("#arena > .player"));

function onContextMenu(e) {
	const player = seatOf(e.target);
	if (!player) return;
	e.preventDefault();
	e.stopImmediatePropagation();
	closeHoverPopup();
	if (canInspectPlayer(player) && !isCovered()) openPinned(player);
}

const aiming = player => player.classList.contains("selectable") || player.classList.contains("selected");

/** 正在选目标时连点两下是在点人，不弹资料 */
function onDoubleClick(e) {
	const player = seatOf(e.target);
	if (!player || lib.config.touchscreen || !canInspectPlayer(player) || isCovered()) return;
	if (game.players.some(aiming)) return;
	openPinned(player);
}

function onPointerDown(e) {
	if (e.pointerType === "touch") {
		// 触屏按住半秒：本体在 touchstart 时才读这个回调，这里先换成我们的
		const player = seatOf(e.target);
		if (player?._longpresscallback) player._longpresscallback = () => canInspectPlayer(player) && !isCovered() && openPinned(player);
	}
	if (e.button !== 2) closeHoverPopup();
}

export function setupSeatHover() {
	if (installed || !ui.arena) return;
	installed = true;
	// 本体的双击资料页（禁用、简介、换肤）不再弹出，由 onDoubleClick 代替
	lib.config.doubleclick_intro = false;
	// 挂在 document 上：鼠标移到牌桌外的浮层（提示条、顶栏等）时也能立即判定“已离开卡面”
	document.addEventListener("pointermove", onPointerMove, {
		passive: true,
		capture: true,
	});
	document.documentElement.addEventListener("pointerleave", onArenaLeave);
	ui.arena.addEventListener("contextmenu", onContextMenu, true);
	ui.arena.addEventListener("dblclick", onDoubleClick);
	document.addEventListener("pointerdown", onPointerDown, true);
	window.addEventListener("blur", closeHoverPopup);
	window.addEventListener("resize", closeHoverPopup);
}
