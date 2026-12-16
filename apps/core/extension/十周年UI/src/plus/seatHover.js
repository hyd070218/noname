/**
 * @fileoverview 牌桌武将 0.5 秒悬停复用右键武将详情页（紧凑贴边、不挡牌局视角）
 * @description
 * - 鼠标停留在牌桌任意可见武将座次（#arena > .player）满 500ms，直接复用鼠标右键单击打开的原生十周年武将详情弹窗
 *   （.popup-container > .shizhounian-character-dialog，若用户关闭了武将详情插件则自动回退到原生右键 get.nodeintro）；
 * - 悬停触发时保持非阻塞：透明穿透底板、不暂停牌局进程，移入弹窗本体可滚动/查看技能，移开或点击/按 Esc 立即关闭；
 * - 无论是 0.5 秒悬停还是鼠标右键单击，弹窗均采用紧凑比例并按所指武将位置智能贴边避让，不再遮住整个牌桌视角。
 */
import { lib, game, ui, _status } from "noname";

const HOVER_DELAY_MS = 500;
const HIDE_GRACE_MS = 160;
const COMPACT_SCALE = 0.66;

let installed = false;
let openTimer = 0;
let closeTimer = 0;
let pendingPlayer = null;
let hoverPlayer = null;
let hoverContainer = null;
let hoverDialog = null;
let lastRightClickPlayer = null;
let lastRightClickAt = 0;

function isBlockedUI() {
	if (_status.dragged || document.body.classList.contains("plus-choosing")) return true;
	if (document.querySelector(".plus-lobby-overlay:not(.closing), .plus-panel-layer > .plus-panel, .plus-result.shown")) return true;
	if (ui.menuContainer && !ui.menuContainer.classList.contains("hidden")) return true;
	return false;
}

function canInspectPlayer(player) {
	if (!player || !player.isConnected) return false;
	const primaryId = player.name1 || player.name;
	if (!primaryId || !lib.character?.[primaryId]) return false;
	if (player !== game.me && player.isUnseen?.(0)) return false;
	return true;
}

/** 找到当前打开的十周年/其他皮肤右键武将弹窗容器 */
function findCharPopups() {
	return [...document.querySelectorAll("#window > .popup-container")].filter(node => node.querySelector('[class*="-character-dialog"], .character-dialog'));
}

/** 计算并应用紧凑缩放、半透明背景与紧贴武将的避让定位（绝不遮挡血条/牌桌中心/手牌区） */
function placeCompactDialog(dialog, player) {
	if (!dialog || !dialog.isConnected) return;
	const isShizhounian = dialog.classList.contains("shizhounian-character-dialog");
	if (!isShizhounian) return;
	dialog.classList.add("plus-compact-char-dialog");
	// 将行内势力底图转入独立 span 底板单独控透明（避免 CSS var 相对路径失效，且不干扰 > div 相对流定位）
	const rawBg = dialog.style.backgroundImage;
	if (rawBg && rawBg !== "none" && !dialog.querySelector(":scope > .plus-char-bg-layer")) {
		const bgLayer = document.createElement("span");
		bgLayer.className = "plus-char-bg-layer";
		bgLayer.style.backgroundImage = rawBg;
		dialog.prepend(bgLayer);
		dialog.style.backgroundImage = "none";
		dialog.classList.add("plus-translucent-bg");
	}
	if (!player || !player.isConnected) return;

	const isHover = !!dialog.closest?.(".popup-container.plus-hover-intro");
	const zoom = game.documentZoom || 1;
	const vw = document.body.offsetWidth || window.innerWidth / zoom;
	const vh = document.body.offsetHeight || window.innerHeight / zoom;
	const rect = player.getBoundingClientRect();
	const pLeft = rect.left / zoom;
	const pRight = rect.right / zoom;
	const pTop = rect.top / zoom;
	const pBottom = rect.bottom / zoom;
	const pCenterX = (pLeft + pRight) / 2;

	// 悬停预览隐藏左侧超宽重复立绘，面板紧贴武将仅 ~305×165px；主动右键保留完整立绘
	const rawW = dialog.offsetWidth || 460;
	const rawH = dialog.offsetHeight || 248;
	const skinOverhang = isHover ? 0 : Math.round(210 * COMPACT_SCALE);
	const boxW = Math.round(rawW * COMPACT_SCALE);
	const boxH = Math.round(rawH * COMPACT_SCALE);
	const totalW = skinOverhang + boxW;
	const gap = 6;
	const margin = 10;
	const topLimit = 40;

	// visualLeft 是整个可视化区域（含立绘）的左边界；dialog 自身 left = visualLeft + skinOverhang
	let visualLeft;
	let top;
	const isBottomSeat = player === game.me || pBottom > vh * 0.72;
	const isTopRow = pTop < vh * 0.28 && pCenterX > vw * 0.2 && pCenterX < vw * 0.8;

	if (isBottomSeat) {
		// 自己座次：紧贴自己武将卡正上方，右缘与自己卡右缘齐平（左手模式左缘齐平），完全避开底部手牌区、出牌提示条与中央牌桌
		visualLeft = pCenterX > vw * 0.5 ? pRight - totalW : pLeft;
		top = pTop - boxH - gap;
	} else if (isTopRow) {
		// 顶排座次：紧贴该武将正下方弹出，水平贴合该武将，极简紧凑不遮中央牌局
		visualLeft = pCenterX - totalW / 2;
		top = pBottom + gap;
	} else if (pCenterX > vw * 0.54) {
		// 右侧座次：紧贴其左侧并下移避开顶排武将底角与座次号，绝不漂到牌桌正中
		visualLeft = pLeft - totalW - gap;
		top = pTop + 68;
	} else {
		// 左侧座次：紧贴其右侧并下移避开顶排武将底角与座次号，绝不漂到牌桌正中
		visualLeft = pRight + gap;
		top = pTop + 68;
	}

	visualLeft = Math.max(margin, Math.min(vw - totalW - margin, Math.round(visualLeft)));
	top = Math.max(topLimit, Math.min(vh - boxH - margin, Math.round(top)));

	dialog.style.left = `${visualLeft + skinOverhang}px`;
	dialog.style.top = `${top}px`;
	dialog.style.right = "auto";
	dialog.style.bottom = "auto";
}

function closeHoverPopup() {
	clearTimeout(openTimer);
	clearTimeout(closeTimer);
	openTimer = 0;
	closeTimer = 0;
	pendingPlayer = null;
	hoverPlayer = null;
	if (hoverContainer) {
		const container = hoverContainer;
		hoverContainer = null;
		hoverDialog = null;
		if (container.isConnected) {
			// 悬停弹窗打开时未暂停游戏，关闭时直接移除 DOM，避免误多调用一次 game.resume2()
			container.remove();
		}
	}
}

function scheduleCloseHover() {
	clearTimeout(openTimer);
	openTimer = 0;
	pendingPlayer = null;
	clearTimeout(closeTimer);
	closeTimer = setTimeout(closeHoverPopup, HIDE_GRACE_MS);
}

/** 0.5 秒悬停后直接复用鼠标右键单击的弹窗逻辑 */
function openHoverPopup(player) {
	openTimer = 0;
	if (!canInspectPlayer(player) || isBlockedUI()) return;
	// 若当前已有用户主动右键打开的固定弹窗，不强行抢占
	const existingPinned = findCharPopups().find(c => !c.classList.contains("plus-hover-intro"));
	if (existingPinned) return;

	closeHoverPopup();
	if (typeof player.oncontextmenu !== "function") return;

	const wasPaused2 = !!_status.paused2;
	const beforePopups = new Set(findCharPopups());
	const beforeIntros = new Set(document.querySelectorAll("#window > .dialog.popped.static"));
	const pRect = player.getBoundingClientRect();

	try {
		player.oncontextmenu.call(player, {
			preventDefault() {},
			stopPropagation() {},
			clientX: Math.round(pRect.left + pRect.width / 2),
			clientY: Math.round(pRect.top + pRect.height / 2),
		});
	} catch {
		if (!wasPaused2 && _status.paused2) game.resume2();
		_status.clickedplayer = false;
		return;
	}

	// 找到刚刚由右键处理器创建的武将详情弹窗（兼容十周年及其他皮肤）
	const createdPopup = findCharPopups().find(c => !beforePopups.has(c));
	if (createdPopup) {
		// 悬停预览不应冻结牌局与 AI 动画
		if (!wasPaused2 && _status.paused2) game.resume2();
		_status.clickedplayer = false;
		createdPopup.classList.add("plus-hover-intro");
		const dialog = createdPopup.querySelector('[class*="-character-dialog"], .character-dialog');
		if (dialog) {
			placeCompactDialog(dialog, player);
			dialog.addEventListener("pointerenter", () => {
				clearTimeout(closeTimer);
				closeTimer = 0;
			});
			dialog.addEventListener("pointerleave", e => {
				if (hoverPlayer && e.relatedTarget && hoverPlayer.contains(e.relatedTarget)) return;
				scheduleCloseHover();
			});
		}
		// 覆盖 delete，避免点击弹窗内按钮关闭时再次触发 game.resume2()
		const rawDelete = createdPopup.delete;
		createdPopup.delete = function () {
			if (this.classList.contains("plus-hover-intro")) {
				if (hoverContainer === this) {
					hoverContainer = null;
					hoverDialog = null;
					hoverPlayer = null;
				}
				this.remove();
				return;
			}
			rawDelete?.call(this);
		};
		hoverContainer = createdPopup;
		hoverDialog = dialog;
		hoverPlayer = player;
		return;
	}

	// 回退：若用户手动关掉了「武将详情插件」，则复用原生右键生成的 #nodeintro / .dialog.popped.static
	const createdIntro = [...document.querySelectorAll("#window > .dialog.popped.static")].find(n => !beforeIntros.has(n));
	if (createdIntro) {
		// 恢复暂停与右键状态标志，防止悬停回退路径永久卡死牌局
		if (!wasPaused2 && _status.paused2) game.resume2();
		_status.clickedplayer = false;
		if (_status.removePop) delete _status.removePop;
		const poplayer = document.querySelector("#window > .poplayer:last-of-type");
		if (poplayer) poplayer.remove();
		createdIntro.classList.add("plus-hover-intro-fallback");
		hoverContainer = createdIntro;
		hoverDialog = createdIntro;
		hoverPlayer = player;
		createdIntro.addEventListener("pointerenter", () => {
			clearTimeout(closeTimer);
			closeTimer = 0;
		});
		createdIntro.addEventListener("pointerleave", e => {
			if (hoverPlayer && e.relatedTarget && hoverPlayer.contains(e.relatedTarget)) return;
			scheduleCloseHover();
		});
	} else {
		if (!wasPaused2 && _status.paused2) game.resume2();
		_status.clickedplayer = false;
	}
}

function onPointerOver(e) {
	if (e.pointerType === "touch") return;
	if (isBlockedUI()) {
		closeHoverPopup();
		return;
	}
	if (e.target.closest?.(".handcards, .skill-control, .gskill-control, #dui-controls, .dialog")) {
		if (pendingPlayer || hoverPlayer) scheduleCloseHover();
		return;
	}
	const player = e.target.closest?.("#arena > .player");
	if (!player || !canInspectPlayer(player)) return;

	clearTimeout(closeTimer);
	closeTimer = 0;

	if (hoverPlayer === player && hoverContainer?.isConnected) return;
	if (pendingPlayer === player && openTimer) return;

	clearTimeout(openTimer);
	pendingPlayer = player;
	openTimer = setTimeout(() => openHoverPopup(player), HOVER_DELAY_MS);
}

function onPointerOut(e) {
	if (e.pointerType === "touch") return;
	const player = e.target.closest?.("#arena > .player");
	if (!player) return;
	const next = e.relatedTarget;
	if (next && (player.contains(next) || hoverDialog?.contains(next))) return;
	if (pendingPlayer === player) {
		clearTimeout(openTimer);
		openTimer = 0;
		pendingPlayer = null;
	}
	if (hoverPlayer === player) scheduleCloseHover();
}

function onContextMenuCapture(e) {
	const player = e.target?.closest?.("#arena > .player");
	if (!player) return;
	// 用户主动右键单击武将：先清掉悬停预览，再记录所指武将，让右键弹出的同一页面也应用紧凑贴边布局
	closeHoverPopup();
	lastRightClickPlayer = player;
	lastRightClickAt = performance.now();
}

function onPointerDown(e) {
	if (hoverDialog && hoverDialog.contains(e.target)) return;
	if (e.button === 2) return;
	closeHoverPopup();
}

function onKeyDown(e) {
	if (e.key === "Escape") closeHoverPopup();
}

/** 监听用户主动右键打开的 .shizhounian-character-dialog，同样自动紧凑缩放并贴边，不遮挡整个牌局 */
function watchRightClickDialogs() {
	if (!ui.window) return;
	const observer = new MutationObserver(mutations => {
		for (const m of mutations) {
			for (const node of m.addedNodes) {
				if (node.nodeType !== 1 || !node.classList.contains("popup-container")) continue;
				if (node.classList.contains("plus-hover-intro")) continue;
				const dialog = node.querySelector('[class*="-character-dialog"], .character-dialog');
				if (!dialog) continue;
				const targetPlayer = performance.now() - lastRightClickAt < 500 ? lastRightClickPlayer : null;
				// 同步在首次绘制前定位，避免受全局 transition 影响发生滑屏
				placeCompactDialog(dialog, targetPlayer);
			}
		}
	});
	observer.observe(ui.window, { childList: true });
}

export function setupSeatHover() {
	if (installed || !ui.arena) return;
	installed = true;
	ui.arena.addEventListener("pointerover", onPointerOver);
	ui.arena.addEventListener("pointerout", onPointerOut);
	ui.arena.addEventListener("contextmenu", onContextMenuCapture, true);
	document.addEventListener("pointerdown", onPointerDown, true);
	document.addEventListener("keydown", onKeyDown);
	window.addEventListener("blur", closeHoverPopup);
	window.addEventListener("resize", closeHoverPopup);
	watchRightClickDialogs();
}
