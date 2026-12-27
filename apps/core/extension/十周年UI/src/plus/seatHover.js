/**
 * @fileoverview 牌桌武将 0.5 秒悬停复用右键武将详情页（紧凑贴边、不挡牌局视角）
 * @description
 * - 只有鼠标真正落在某个角色的卡面矩形里（player.getBoundingClientRect() 内缩 2px）满 500ms 才弹出；
 *   卡面外凸的势力条、标记、座位号、选目标准星都不算。矩形在鼠标进入角色时读一次并缓存（300ms 内复用），
 *   之后每次 pointermove 只做坐标比较，不逐帧读布局。
 * - 鼠标一离开卡面矩形立即取消计时并关闭悬停框（0 延迟、不粘连）；悬停框本身不接收鼠标，想细看长技能请右键固定查看。
 * - 直接复用鼠标右键单击打开的原生十周年武将详情弹窗（.popup-container > .shizhounian-character-dialog，
 *   关掉武将详情插件时回退到原生右键 get.nodeintro）；悬停预览不暂停牌局。
 * - 无论是悬停还是右键，弹窗都用紧凑比例并按所指武将位置贴边避让，不遮住整个牌桌。
 */
import { lib, game, ui, _status } from "noname";
import { plusOn } from "./keys.js";

const HOVER_DELAY_MS = 500;
const COMPACT_SCALE = 0.66;
/** 命中矩形内缩 */
const HIT_INSET = 2;
/** 同一角色卡面矩形的缓存有效期 */
const RECT_TTL_MS = 300;

let installed = false;
let openTimer = 0;
let pendingPlayer = null;
/** 当前鼠标所在的角色及其卡面矩形 */
let track = null;
/** @type {WeakMap<HTMLElement, { rect: { l: number, t: number, r: number, b: number }, at: number }>} */
const rectCache = new WeakMap();
let hoverPlayer = null;
let hoverContainer = null;
let hoverDialog = null;
let lastRightClickPlayer = null;
let lastRightClickAt = 0;

function isBlockedUI() {
	if (_status.dragged || _status.mousedragging || document.body.classList.contains("plus-choosing")) return true;
	if (document.querySelector(".plus-lobby-overlay:not(.closing), .plus-panel-layer > .plus-panel, .plus-result.shown, .plus-sys-layer")) return true;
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

	const gap = 6;
	const margin = 10;
	const topLimit = 40;
	let rawW = dialog.offsetWidth || 460;
	let rawH = dialog.offsetHeight || 248;
	let scale = COMPACT_SCALE;

	// 悬停预览：取消滚动条，只保留武将技能，自适应宽高与缩放确保全部技能一次完整展示（右键固定仍保留完整信息与滚动）
	if (isHover) {
		dialog.classList.add("plus-hover-full-skills");
		const rightInner = dialog.querySelector(":scope > div.right > div");
		if (rightInner) {
			let afterSkills = false;
			for (const child of [...rightInner.children]) {
				if (child.classList.contains("xcaption")) afterSkills = true;
				if (afterSkills || child.classList.contains("underlinenode")) {
					child.classList.add("plus-hover-hidden");
				}
			}
			rightInner.querySelectorAll(".skillbutton").forEach(btn => btn.classList.add("plus-hover-hidden"));
			const measureHeight = () => Math.max(168, Math.ceil(rightInner.scrollHeight) + 64);
			rawH = measureHeight();
			// 长文本多技能武将适当加宽面板，减少折行并保持字号清晰可读
			if (rawH > 420) {
				rawW = Math.min(580, Math.max(460, Math.round((vw - 180) / COMPACT_SCALE)));
				dialog.style.width = `${rawW}px`;
				rawH = measureHeight();
			}
			dialog.style.height = `${rawH}px`;
			const maxBoxH = Math.max(220, vh - topLimit - margin);
			if (rawH * scale > maxBoxH) {
				scale = Math.max(0.46, maxBoxH / rawH);
			}
			dialog.style.setProperty("--plus-hover-scale", scale.toFixed(3));
		}
	}

	// 悬停预览隐藏左侧超宽重复立绘，面板紧贴武将；主动右键保留完整立绘
	const skinOverhang = isHover ? 0 : Math.round(210 * scale);
	const boxW = Math.round(rawW * scale);
	const boxH = Math.round(rawH * scale);
	const totalW = skinOverhang + boxW;

	// visualLeft 是整个可视化区域（含立绘）的左边界；dialog 自身 left = visualLeft + skinOverhang
	let visualLeft;
	let top;
	const isBottomSeat = player === game.me || pBottom > vh * 0.72;
	const isTopRow = pTop < vh * 0.28 && pCenterX > vw * 0.2 && pCenterX < vw * 0.8;

	if (isBottomSeat) {
		// 自己座次：优先紧贴自己武将卡正上方；技能很长放不下时自动侧移到自己卡左侧，绝不遮挡自己头像或截断顶边
		if (pTop - boxH - gap >= topLimit) {
			visualLeft = pCenterX > vw * 0.5 ? pRight - totalW : pLeft;
			top = pTop - boxH - gap;
		} else {
			visualLeft = pCenterX > vw * 0.5 ? pLeft - totalW - gap : pRight + gap;
			top = vh - boxH - margin;
		}
	} else if (isTopRow) {
		// 顶排座次：优先紧贴该武将正下方；会压住出牌提示、按钮或别人的卡面时，在正下方错开一点，或移到旁边，挑压得最少的位置
		const boxOf = node => {
			const b = node.getBoundingClientRect();
			return { left: b.left / zoom, right: b.right / zoom, top: b.top / zoom, bottom: b.bottom / zoom };
		};
		const asks = isHover ? [...document.querySelectorAll("#arena .hand-tip:not(.hidden), #dui-controls > .control > div")].filter(node => node.offsetHeight).map(boxOf) : [];
		const seats = [...document.querySelectorAll("#arena > .player")].map(boxOf);
		const clampX = x => Math.max(margin, Math.min(vw - totalW - margin, x));
		const below = pBottom + gap;
		const beside = Math.max(topLimit, Math.min(vh - boxH - margin, pTop));
		const spots = [];
		if (below + boxH <= vh - margin) {
			spots.push({ left: clampX(pCenterX - totalW / 2), top: below });
			const near = asks.filter(b => b.bottom > below && b.top < below + boxH);
			if (near.length) {
				spots.push({ left: clampX(Math.max(...near.map(b => b.right)) + gap), top: below });
				spots.push({ left: clampX(Math.min(...near.map(b => b.left)) - gap - totalW), top: below });
			}
		}
		spots.push({ left: clampX(pCenterX > vw * 0.5 ? pLeft - totalW - gap : pRight + gap), top: beside });
		spots.push({ left: clampX(pCenterX > vw * 0.5 ? pRight + gap : pLeft - totalW - gap), top: beside });
		const covered = (spot, boxes) => boxes.reduce((sum, b) => sum + Math.max(0, Math.min(b.right, spot.left + totalW) - Math.max(b.left, spot.left)) * Math.max(0, Math.min(b.bottom, spot.top + boxH) - Math.max(b.top, spot.top)), 0);
		// 离得远的也不好：错开得太多，看不出写的是谁
		const cost = spot => covered(spot, asks) * 3 + covered(spot, seats) + Math.max(0, Math.abs(spot.left + totalW / 2 - pCenterX) - totalW / 2) * 120;
		const spot = spots.reduce((best, one) => (cost(one) < cost(best) ? one : best));
		visualLeft = spot.left;
		top = spot.top;
	} else if (pCenterX > vw * 0.54) {
		// 右侧座次：紧贴其左侧，纵向居中贴合该座次并避开顶栏/底边
		visualLeft = pLeft - totalW - gap;
		top = Math.round(pTop + (pBottom - pTop - boxH) / 2);
	} else {
		// 左侧座次：紧贴其右侧，纵向居中贴合该座次并避开顶栏/底边
		visualLeft = pRight + gap;
		top = Math.round(pTop + (pBottom - pTop - boxH) / 2);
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
	openTimer = 0;
	pendingPlayer = null;
	hoverPlayer = null;
	track = null;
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

/** 0.5 秒悬停后直接复用鼠标右键单击的弹窗逻辑 */
function openHoverPopup(player) {
	openTimer = 0;
	if (!canInspectPlayer(player) || isBlockedUI()) return;
	// 若当前已有用户主动右键打开的固定弹窗，不强行抢占
	const existingPinned = findCharPopups().find(c => !c.classList.contains("plus-hover-intro"));
	if (existingPinned) return;

	// 只清掉旧弹窗，保留当前“鼠标在哪张卡面里”的跟踪，移出时才能立即关闭
	const keepTrack = track;
	closeHoverPopup();
	track = keepTrack;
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
		if (dialog) placeCompactDialog(dialog, player);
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
	} else {
		if (!wasPaused2 && _status.paused2) game.resume2();
		_status.clickedplayer = false;
	}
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
	if (pendingPlayer || hoverPlayer || hoverContainer) closeHoverPopup();
}

function onPointerMove(e) {
	if (e.pointerType === "touch") return;
	if (!plusOn(lib, "seatHover")) {
		if (track) leaveTracked();
		return;
	}
	// 指着装备条时看的是装备（equips.js），不弹武将资料
	if (e.target?.closest?.(".equips > .card")) {
		leaveTracked();
		return;
	}
	const x = e.clientX;
	const y = e.clientY;
	if (track) {
		if (track.player.isConnected && inside(track.rect, x, y)) return;
		leaveTracked();
	} else if (hoverContainer || pendingPlayer) {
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
	if (hoverPlayer === player && hoverContainer?.isConnected) return;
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
	// 挂在 document 上：鼠标移到牌桌外的浮层（提示条、顶栏等）时也能立即判定“已离开卡面”
	document.addEventListener("pointermove", onPointerMove, {
		passive: true,
		capture: true,
	});
	document.documentElement.addEventListener("pointerleave", onArenaLeave);
	ui.arena.addEventListener("contextmenu", onContextMenuCapture, true);
	document.addEventListener("pointerdown", onPointerDown, true);
	document.addEventListener("keydown", onKeyDown);
	window.addEventListener("blur", closeHoverPopup);
	window.addEventListener("resize", closeHoverPopup);
	window.addEventListener("scroll", closeHoverPopup, true);
	watchRightClickDialogs();
}
