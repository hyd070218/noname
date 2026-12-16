/**
 * @fileoverview 十周年官方选牌 / 选目标 / 选将直接切换交互
 * @description
 * 解决本体「选中一张牌后，其余合法牌全部移除 .selectable，必须先手动取消当前牌才能点另一张牌」的别扭体验：
 * - 单选场景（selectCard / selectTarget / selectButton 上限为 1，例如出牌阶段、响应杀闪无懈、单张弃牌、单将选将）中，
 *   直接点击另一张合法手牌 / 另一个合法目标 / 另一名候选武将即可一步无缝切换，无需先取消当前已选项；
 * - 兼容本体 enable_drag 开启时在 mousedown 阶段选牌的机制（在 window 捕获阶段先完成切换，使本体 windowmousedown 与拖拽出牌无缝衔接），
 *   同时也兼容关闭拖拽与触屏模式（click / touchend）；
 * - 修正上游 cardDragSort 在极快点击（<16ms 抬起）后因异步 rAF 残留的幽灵拖拽监听，避免点第二张牌时误把第一张牌拖走重排；
 * - 多选场景（如弃牌 2+ 张、制衡、丈八蛇矛需 2 张牌、国战双将等上限 > 1）完全保持原有累加多选行为；
 * - 同步给其余可切换的合法项加上 .plus-switchable 类，保持亮态与手型光标（与官方《三国杀十周年》一致）。
 * - 双击出牌（可选，默认关）：双击一张能直接使用的手牌，选中后若「确定」已可用就立即出牌；
 * - 手牌自动整理（可选，默认关）：手牌变化后按十周年UI「整理」按钮同一规则排序，正在选牌时不动。
 * 完全通过自定义模块与钩子实现，不修改任何上游文件。
 */
import { lib, game, ui, get, _status } from "noname";
import { plusOn } from "./keys.js";

const SWITCHABLE_CLASS = "plus-switchable";
const markedNodes = new Set();
const legalCache = new WeakMap();

let installed = false;
let probing = false;

/** 追踪主按键按下状态，修复上游 cardDragSort 快点残留拖拽监听 */
let handDownAt = 0;
let pointerDown = false;

/**
 * 读取当前事件某类选择的 [min, max] 区间
 * @param {unknown} select
 * @returns {[number, number]}
 */
function selectRange(select) {
	if (select === undefined) return [1, 1];
	try {
		const range = get.select(select);
		if (Array.isArray(range) && range.length >= 2) return [range[0], range[1]];
	} catch {
		/* 部分动态 select 函数在非预期时机可能抛错，安全回退为不可切换 */
	}
	return [0, 0];
}

function getCache(event) {
	let entry = legalCache.get(event);
	if (!entry) {
		entry = {
			cardKey: "",
			cards: new Set(),
			targetKey: "",
			targets: new Set(),
			buttonKey: "",
			buttons: new Set(),
		};
		legalCache.set(event, entry);
	}
	return entry;
}

function clearSwitchableMarks() {
	for (const node of markedNodes) node.classList?.remove(SWITCHABLE_CLASS);
	markedNodes.clear();
}

function markSwitchable(node) {
	if (!node || !node.isConnected) return;
	if (node.classList.contains("selected") || node.classList.contains("selectable")) return;
	node.classList.add(SWITCHABLE_CLASS);
	markedNodes.add(node);
}

/** 在不触发自动选牌的前提下运行一次本体合法性检测 */
function runQuietCheck(event) {
	const prevNoAuto = event.noAutoSelect;
	const prevProbing = probing;
	event.noAutoSelect = true;
	probing = true;
	try {
		game.check();
	} finally {
		probing = prevProbing;
		if (prevNoAuto === undefined) delete event.noAutoSelect;
		else event.noAutoSelect = prevNoAuto;
	}
}

function clearSelectedTargets(list) {
	for (const target of list) {
		target.unprompt?.();
		target.classList.remove("selected");
		ui.selected.targets.remove(target);
	}
}

function restoreSelectedTargets(list) {
	for (const target of list) {
		ui.selected.targets.add(target);
		target.classList.add("selected");
	}
}

function clearSelectedCards(list) {
	for (const card of list) {
		card.classList.remove("selected");
		ui.selected.cards.remove(card);
		card.updateTransform?.();
	}
}

function restoreSelectedCards(list) {
	for (const card of list) {
		ui.selected.cards.add(card);
		card.classList.add("selected");
		card.updateTransform?.(true);
	}
}

function clearSelectedButtons(list) {
	for (const button of list) {
		button.classList.remove("selected");
		ui.selected.buttons.remove(button);
	}
}

function restoreSelectedButtons(list) {
	for (const button of list) {
		ui.selected.buttons.add(button);
		button.classList.add("selected");
	}
}

/** 计算当前状态下（清空已选牌时）哪些手牌/装备牌可合法切换，用于兼容 autoSelect 首选即已选中的情形 */
function computeLegalCards(event) {
	const player = event.player;
	if (!player || typeof event.filterCard !== "function") return new Set();
	const cards = player.getCards?.(event.position || "h") || [];
	const result = new Set();

	if (event._cardChoice) {
		let cacheId = 0;
		for (const btn of ui.selected.buttons || []) cacheId ^= btn.buttonid;
		const cached = event._cardChoice[cacheId];
		if (Array.isArray(cached) && cached.length) {
			for (const c of cached) result.add(c);
			return result;
		}
	}

	const saved = ui.selected.cards.slice();
	ui.selected.cards.length = 0;
	try {
		for (const card of cards) {
			if (!card || card.classList.contains("uncheck") || player.isOut?.()) continue;
			if (!lib.filter.cardAiIncluded?.(card) || !lib.filter.cardRespondable?.(card, player)) continue;
			if (event.filterCard(card, player)) result.add(card);
		}
	} catch {
		/* 过滤器异常时不阻断正常流程 */
	} finally {
		ui.selected.cards.length = 0;
		for (const c of saved) ui.selected.cards.push(c);
	}
	return result;
}

/** 同步 .plus-switchable 视觉标记（挂在 lib.hooks.checkEnd） */
function syncSwitchableVisuals(event) {
	if (probing) return;
	clearSwitchableMarks();
	if (!plusOn(lib, "switchPick")) return;
	if (!event || _status.event !== event || !event.isMine?.() || _status.auto) return;

	const entry = getCache(event);

	// 1. 单选卡牌：其余合法手牌保持亮态可点击
	if (event.filterCard && typeof event.custom?.replace?.card !== "function" && selectRange(event.selectCard)[1] === 1) {
		const cardKey = `${event.skill || ""}|${(ui.selected.buttons || []).map(b => b.buttonid ?? "").join(",")}`;
		const cards = event.player?.getCards?.(event.position || "h") || [];
		if (ui.selected.cards.length === 0) {
			entry.cardKey = cardKey;
			entry.cards = new Set(cards.filter(c => c.classList.contains("selectable")));
		} else if (ui.selected.cards.length === 1) {
			if (entry.cardKey !== cardKey) {
				entry.cardKey = cardKey;
				entry.cards = computeLegalCards(event);
			}
			for (const c of entry.cards) markSwitchable(c);
		}
	}

	// 2. 单选目标：其余合法目标保持可点击手型
	if (event.filterTarget && typeof event.custom?.replace?.target !== "function" && selectRange(event.selectTarget)[1] === 1) {
		const targetKey = `${event.skill || ""}|${(ui.selected.cards || []).map(c => c.cardid ?? "").join(",")}`;
		const players = [...(game.players || []), ...(event.deadTarget ? game.dead || [] : [])];
		if (ui.selected.targets.length === 0) {
			entry.targetKey = targetKey;
			entry.targets = new Set(players.filter(p => p.classList.contains("selectable")));
		} else if (ui.selected.targets.length === 1 && entry.targetKey === targetKey) {
			for (const p of entry.targets) markSwitchable(p);
		}
	}

	// 3. 单选按钮（如开局单将选将、势力选择、五谷丰登等）
	if (event.filterButton && typeof event.custom?.replace?.button !== "function" && selectRange(event.selectButton)[1] === 1 && event.dialog?.buttons) {
		const buttonKey = `${event.skill || ""}|${event.dialog.buttons.length}`;
		if (ui.selected.buttons.length === 0) {
			entry.buttonKey = buttonKey;
			entry.buttons = new Set(event.dialog.buttons.filter(b => b.classList.contains("selectable")));
		} else if (ui.selected.buttons.length === 1 && entry.buttonKey === buttonKey) {
			for (const b of entry.buttons) markSwitchable(b);
		}
	}
}

/** 尝试直接切换手牌 / 装备牌 */
function trySwitchCard(card, event) {
	if (card.classList.contains("selected") || card.classList.contains("selectable")) return;
	if (card.parentNode?.classList.contains("judges") || card.parentNode?.classList.contains("marks")) return;
	if (!card.closest(".handcards, .equips, .hand-special")) return;
	if (!event.filterCard || typeof event.custom?.replace?.card === "function") return;
	if (!ui.selected.cards?.length) return;
	if (selectRange(event.selectCard)[1] !== 1) return;

	const prevCards = [...ui.selected.cards];
	const prevTargets = [...ui.selected.targets];
	clearSelectedTargets(prevTargets);
	clearSelectedCards(prevCards);
	runQuietCheck(event);

	if (card.classList.contains("selectable")) {
		// 牌已被本体判定为合法：继续放行事件给 windowmousedown / ui.click.card 完成一步选中与目标刷新
		return;
	}

	// 点到不可出的牌（如出牌阶段点「闪」）：无损恢复原选牌与目标
	restoreSelectedCards(prevCards);
	restoreSelectedTargets(prevTargets);
	runQuietCheck(event);
}

/** 尝试直接切换弹窗选项（如选将、选势力、五谷丰登） */
function trySwitchButton(button, event) {
	if (button.classList.contains("selected") || button.classList.contains("selectable")) return;
	if (!button.closest(".dialog")) return;
	if (!event.filterButton || typeof event.custom?.replace?.button === "function") return;
	if (!ui.selected.buttons?.length) return;
	if (selectRange(event.selectButton)[1] !== 1) return;

	const prevButtons = [...ui.selected.buttons];
	const prevCards = [...ui.selected.cards];
	const prevTargets = [...ui.selected.targets];
	clearSelectedTargets(prevTargets);
	clearSelectedCards(prevCards);
	clearSelectedButtons(prevButtons);
	runQuietCheck(event);

	if (button.classList.contains("selectable")) return;

	restoreSelectedButtons(prevButtons);
	restoreSelectedCards(prevCards);
	restoreSelectedTargets(prevTargets);
	runQuietCheck(event);
}

/** 尝试直接切换单目标（如已选杀+A，直接点B一步切换目标） */
function trySwitchTarget(player, event) {
	if (player.classList.contains("selected") || player.classList.contains("selectable")) return;
	if (!event.filterTarget || typeof event.custom?.replace?.target === "function") return;
	if (!ui.selected.targets?.length) return;
	if (selectRange(event.selectTarget)[1] !== 1) return;

	const prevTargets = [...ui.selected.targets];
	clearSelectedTargets(prevTargets);
	runQuietCheck(event);

	if (player.classList.contains("selectable")) return;

	restoreSelectedTargets(prevTargets);
	runQuietCheck(event);
}

function onSwitchCapture(e) {
	if (!plusOn(lib, "switchPick")) return;
	// mousedown 仅在开启拖拽且左键按下时抢先切换（配合本体 windowmousedown 在按下时立即选牌）
	if (e.type === "mousedown") {
		if (!lib.config.enable_drag || e.button !== 0) return;
	}
	if (_status.dragged || _status.clicked || ui.intro || _status.auto) return;
	const event = _status.event;
	if (!event || !event.isMine?.()) return;

	const target = e.target;
	if (!target || target.nodeType !== 1 || !ui.arena?.contains(target)) return;

	// 弹窗里的按钮（含 .card.button / .button.character）优先走按钮切换
	const button = target.closest?.(".dialog .button");
	if (button) {
		trySwitchButton(button, event);
		return;
	}

	// 仅自己的手牌区 / 装备区卡牌走选牌切换；点击敌方装备牌或判定牌应穿透给目标座位切换
	const card = target.closest?.(".card");
	if (card) {
		const ownerSeat = card.closest("#arena > .player");
		const isOwnCard = Boolean(card.closest("#me, #arena > .equips-wrap, .hand-special")) || (ownerSeat && ownerSeat === game.me);
		if (isOwnCard) {
			trySwitchCard(card, event);
			return;
		}
	}

	// 牌桌目标座位切换
	const player = target.closest?.("#arena > .player");
	if (player) {
		trySwitchTarget(player, event);
	}
}

/**
 * 防护上游 cardDragSort.js 的异步 rAF 泄漏：
 * 当玩家快速点击手牌（pointerup 在 1 帧 rAF 内完成）时，cardDragSort.onStart 会在按键已抬起后才把 pointermove/pointerup 挂到 document，
 * 导致随后移动鼠标去点第二张牌时误触发拖拽排序并清空选牌。此处仅在确认主按键已松开的快点结束后重置一次拖拽状态。
 */
function resetStaleCardDrag() {
	if (pointerDown) return;
	const dui = window.decadeUI;
	if (typeof dui?.destroyCardDragSwap === "function" && typeof dui?.initCardDragSwap === "function") {
		dui.destroyCardDragSwap();
		dui.initCardDragSwap();
	}
	if (_status.dragged) _status.dragged = false;
}

function onHandPointerDown(e) {
	if (e.pointerType === "mouse" && e.button !== 0) return;
	pointerDown = true;
	const card = e.target?.closest?.(".card");
	handDownAt = card && card.parentNode === ui.handcards1 ? performance.now() : 0;
}

function onHandPointerUp() {
	pointerDown = false;
	if (!handDownAt) return;
	const elapsed = performance.now() - handDownAt;
	handDownAt = 0;
	if (elapsed < 60) {
		requestAnimationFrame(() => {
			requestAnimationFrame(resetStaleCardDrag);
		});
	}
}

function onPointerMoveGuard(e) {
	if (e.pointerType === "mouse" && e.buttons === 0 && !pointerDown && _status.dragged) {
		resetStaleCardDrag();
	}
}

/* ---------------- 双击出牌 ---------------- */

function onDoubleClick(e) {
	if (!plusOn(lib, "dblPlay", false) || e.button !== 0) return;
	const card = e.target?.closest?.(".card");
	if (!card || !ui.handcards1 || card.parentNode !== ui.handcards1) return;
	const event = _status.event;
	if (!event?.isMine?.() || _status.auto || _status.dragged) return;
	// 两次单击会先选中再取消，这里按“最终想选它”处理
	if (!card.classList.contains("selected")) {
		if (!card.classList.contains("selectable") || typeof ui.click?.card !== "function") return;
		ui.click.card.call(card);
	}
	const ok = ui.confirm?.node?.ok;
	if (card.classList.contains("selected") && ok && !ok.classList.contains("disabled")) ui.click.ok(ok);
}

/* ---------------- 手牌自动整理 ---------------- */

let sortTarget = null;
let sortObserver = null;
let sortTimer = 0;

const suitRank = card => {
	const index = lib.suit.indexOf(card.suit);
	return index < 0 ? 99 : index;
};
const cmpText = (x, y) => (x === y ? 0 : x < y ? -1 : 1);

/**
 * 与十周年UI「整理」按钮（ui/lbtn/skins/base.js sortHandCards）同样按牌名 → 花色 → 点数排，
 * 但补成严格的全序：上游比较花色时传的是整张牌（lib.suit.indexOf(card) 恒为 -1），同名不同花色会被当成相等，
 * 自动整理每次重排后再比较就会来回翻转、反复重排。这里按花色序号比较，最后用牌的 id 兜底，同样的手牌永远排出同样的顺序。
 */
function sortedHand() {
	const cards = game.me?.getCards?.("hs") || [];
	return cards.slice().sort((b, a) => {
		if (a.name !== b.name) return lib.sort.card(a.name, b.name) || cmpText(a.name, b.name);
		if (a.suit !== b.suit) return suitRank(a) - suitRank(b);
		if (a.number !== b.number) return a.number - b.number;
		return cmpText(String(a.cardid), String(b.cardid));
	});
}

function autoSortNow() {
	sortTimer = 0;
	if (!plusOn(lib, "autoSort", false) || !game.me || game.me.hasSkillTag?.("noSortCard")) return;
	if (_status.dragged || ui.selected?.cards?.length) return;
	const box = game.me.node?.handcards1;
	if (!box) return;
	const order = sortedHand();
	if (order.length <= 1) return;
	// 目标顺序：sortHandCards 依次 insertBefore(firstChild)，最终 DOM 顺序是排序结果的倒序
	const want = order.slice().reverse();
	const current = [...box.children].filter(node => want.includes(node));
	if (current.length === want.length && current.every((node, i) => node === want[i])) return;
	for (const card of order) box.insertBefore(card, box.firstChild);
	const dui = window.decadeUI;
	if (dui?.queueNextFrameTick && dui.layoutHand) dui.queueNextFrameTick(dui.layoutHand, dui);
}

function bindAutoSort() {
	const box = game.me?.node?.handcards1;
	if (!box || box === sortTarget) return;
	sortObserver?.disconnect();
	sortTarget = box;
	sortObserver = new MutationObserver(() => {
		if (!plusOn(lib, "autoSort", false)) return;
		clearTimeout(sortTimer);
		sortTimer = setTimeout(autoSortNow, 260);
	});
	sortObserver.observe(box, { childList: true });
}

export function setupInteract() {
	if (installed || !ui.arena) return;
	installed = true;

	// 在 window 捕获阶段介入：mousedown 优先于本体 windowmousedown，click/touchend 优先于节点监听
	window.addEventListener("mousedown", onSwitchCapture, true);
	window.addEventListener(lib.config.touchscreen ? "touchend" : "click", onSwitchCapture, true);

	// 守护上游手牌拖拽排序模块，杜绝快点后移鼠标误拖手牌（bubble 阶段确保在 cardDragSort 之后纠正）
	window.addEventListener("pointerdown", onHandPointerDown, true);
	window.addEventListener("pointerup", onHandPointerUp, true);
	window.addEventListener("pointercancel", onHandPointerUp, true);
	window.addEventListener("pointermove", onPointerMoveGuard, false);
	window.addEventListener("blur", () => {
		pointerDown = false;
		handDownAt = 0;
	});

	window.addEventListener("dblclick", onDoubleClick, true);

	const hooks = lib.hooks?.checkEnd;
	if (hooks && typeof hooks.push === "function") {
		hooks.push(function plusInteract_checkEnd(event) {
			syncSwitchableVisuals(event);
			bindAutoSort();
		});
	}
	bindAutoSort();
	const uncheckHooks = lib.hooks?.uncheckEnd;
	if (uncheckHooks && typeof uncheckHooks.push === "function") {
		uncheckHooks.push(function plusInteract_uncheckEnd() {
			clearSwitchableMarks();
		});
	}
}
