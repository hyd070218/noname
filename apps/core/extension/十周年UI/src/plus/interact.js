/**
 * @fileoverview 十周年官方选牌 / 选目标 / 选将直接切换交互
 * @description
 * 解决本体「选中一张牌后，其余合法牌全部移除 .selectable，必须先手动取消当前牌才能点另一张牌」的别扭体验：
 * - 单选场景（selectCard / selectTarget / selectButton 上限为 1，例如出牌阶段、响应杀闪无懈、单张弃牌、单将选将）中，
 *   直接点击另一张合法手牌 / 另一个合法目标 / 另一名候选武将即可一步无缝切换，无需先取消当前已选项；
 * - 兼容本体 enable_drag 开启时在 mousedown 阶段选牌的机制（在 window 捕获阶段先完成切换，使本体 windowmousedown 与拖拽出牌无缝衔接），
 *   同时也兼容关闭拖拽与触屏模式（click / touchend）；
 * - 多选场景（如弃牌 2+ 张、制衡、丈八蛇矛需 2 张牌、国战双将等上限 > 1）完全保持原有累加多选行为；
 * - 同步给其余可切换的合法项加上 .plus-switchable 类，保持亮态与手型光标（与官方《三国杀十周年》一致）。
 * - 弹窗里“一张牌 + 一项”这类各组各选一个的，点同组的另一个也直接换；
 * - 多选时收回一项，其余的保持选中（本体会一起清掉，点错一张就得从头选）；
 * - 双击出牌（可关）：快速双击一张能直接使用的手牌立即出牌；第二下不会先把牌放回去再提起来；
 *   弹窗里（拆牌、顺牌、五谷、多选一……）双击一项等于选中并确定；
 * - 先挑一项的技能（【绝武】【激潮】），点技能就直接弹出选项，不用再点「确定」；
 * - 按下就是点：点座位、弹窗选项时手还在移动、带出了边缘，也只算点了它，不会当成“拖出去”直接打出或把选好的清掉；
 * - 手牌自动整理（可选，默认关）：手牌变化后按十周年UI「整理」按钮同一规则排序，正在选牌时不动。
 * 手牌的让位、提牌动画与拖拽在 hand/ 目录。
 * 完全通过自定义模块与钩子实现，不修改任何上游文件。
 */
import { lib, game, ui, get, _status } from "noname";
import { plusOn } from "./keys.js";
import { optionAt, optionGroup } from "./dialogs.js";
import { clearDrag } from "./hand/aim.js";
import { clearManualOrder, hasManualOrder } from "./hand/drag.js";
import { clearSelectedButtons, clearSelectedCards, clearSelectedTargets, dropOne, isProbing, makeRoom, quietCheck, restoreSelectedButtons, restoreSelectedCards, restoreSelectedTargets, selectRange, pointOf, TAP_PX } from "./selection.js";

const SWITCHABLE_CLASS = "plus-switchable";
const markedNodes = new Set();
const legalCache = new WeakMap();

let installed = false;

/** 两次按下间隔在这以内算双击（与浏览器 dblclick 的常见阈值接近，略短，免得慢点两下也被当成双击） */
const DOUBLE_MS = 360;
/** 最近一次由按下选中的手牌与时间：紧接着的第二下当作双击，不把牌放回去 */
let pickedCard = null;
let pickedAt = 0;

/** 只有一个合法目标时，十周年UI 会替玩家选好；记下是哪张牌的哪个目标 */
let autoTarget = null;

/** 实现 mousedown 即时选 / 取消零延迟 */
let wasSelectedOnDown = null;
let switchedCardOnDown = null;
/** 按下时就已经点过的牌：紧跟着松手的那次 click 不能再算一次，按得再久也一样 */
let suppressClickCard = null;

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

/** 某一组里只选了一项时，如果把它换掉，这组里还有哪些能选。只读判断，不动界面 */
function computeGroupSwap(event, picked) {
	const { buttons } = ui.selected;
	const saved = buttons.slice();
	const group = optionGroup(picked);
	const result = [];
	buttons.remove(picked);
	try {
		for (const button of event.dialog.buttons) {
			if (button === picked || saved.includes(button) || optionGroup(button) !== group || button.classList.contains("unselectable")) continue;
			if (lib.filter.buttonIncluded(button) && event.filterButton(button, event.player)) result.push(button);
		}
	} catch {
		/* 过滤器异常时不阻断正常流程 */
	} finally {
		buttons.length = 0;
		buttons.push(...saved);
	}
	return result;
}

/** 弹窗里各组分别选了几项：只有一项的那些组可以直接换 */
function swappable(event) {
	const groups = new Map();
	for (const button of ui.selected.buttons) {
		const group = optionGroup(button);
		groups.set(group, groups.has(group) ? null : button);
	}
	return [...groups.values()].filter(Boolean);
}

/** 同步 .plus-switchable 视觉标记（挂在 lib.hooks.checkEnd） */
function syncSwitchableVisuals(event) {
	if (isProbing()) return;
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

	// 3. 弹窗选项：单选（选将、选势力、五谷丰登、多选一等）；或者几组里各选一个，同组可换
	if (event.filterButton && typeof event.custom?.replace?.button !== "function" && event.dialog?.buttons) {
		const max = selectRange(event.selectButton)[1];
		const buttonKey = `${event.skill || ""}|${event.dialog.buttons.length}`;
		if (max > 1) {
			for (const picked of swappable(event)) for (const b of computeGroupSwap(event, picked)) markSwitchable(b);
		} else if (max === 1 && ui.selected.buttons.length === 0) {
			entry.buttonKey = buttonKey;
			entry.buttons = new Set(event.dialog.buttons.filter(b => b.classList.contains("selectable")));
		} else if (max === 1 && ui.selected.buttons.length === 1 && entry.buttonKey === buttonKey) {
			for (const b of entry.buttons) markSwitchable(b);
		}
	}
}

/** 尝试直接切换手牌 / 装备牌；空出了位置就放行，由本体接着选上这张 */
function trySwitchCard(card, event) {
	if (card.classList.contains("selected") || card.classList.contains("selectable")) return false;
	if (card.parentNode?.classList.contains("judges") || card.parentNode?.classList.contains("marks")) return false;
	if (!card.closest(".handcards, .equips, .hand-special")) return false;

	// 快速短路：若已缓存本阶段合法牌集且点击的是不可出牌（如出牌阶段点「闪」），直接忽略，避免反复取消/恢复导致牌面闪烁
	const entry = legalCache.get(event);
	const cardKey = `${event.skill || ""}|${(ui.selected.buttons || []).map(b => b.buttonid ?? "").join(",")}`;
	if (entry && entry.cardKey === cardKey && entry.cards.size > 0 && !entry.cards.has(card)) return false;
	return makeRoom(card, event);
}

/** 尝试直接切换弹窗选项（如选将、选势力、五谷丰登；“一张牌 + 一项”时换同组的那个） */
function trySwitchButton(button, event) {
	if (button.classList.contains("selected") || button.classList.contains("selectable")) return;
	if (typeof event.custom?.replace?.button === "function") return;
	if (!ui.selected.buttons?.length) return;
	const max = selectRange(event.selectButton)[1];
	// 同组已经选了好几项的，本来就是多选，照旧要先收回一项
	const prevButtons = max === 1 ? [...ui.selected.buttons] : max > 1 ? swappable(event).filter(b => optionGroup(b) === optionGroup(button)) : [];
	if (!prevButtons.length) return;
	const prevCards = [...ui.selected.cards];
	const prevTargets = [...ui.selected.targets];
	clearSelectedTargets(prevTargets);
	clearSelectedCards(prevCards);
	clearSelectedButtons(prevButtons);
	quietCheck(event);

	if (button.classList.contains("selectable")) return;

	restoreSelectedButtons(prevButtons);
	restoreSelectedCards(prevCards);
	restoreSelectedTargets(prevTargets);
	quietCheck(event);
}

/** 尝试直接切换单目标（如已选杀+A，直接点B一步切换目标） */
function trySwitchTarget(player, event) {
	if (player.classList.contains("selected") || player.classList.contains("selectable")) return;
	if (!event.filterTarget || typeof event.custom?.replace?.target === "function") return;
	if (!ui.selected.targets?.length) return;
	if (selectRange(event.selectTarget)[1] !== 1) return;

	const prevTargets = [...ui.selected.targets];
	clearSelectedTargets(prevTargets);
	quietCheck(event);

	if (player.classList.contains("selectable")) return;

	restoreSelectedTargets(prevTargets);
	quietCheck(event);
}

/** 十周年UI 刚替玩家选好了唯一的目标 */
export function noteAutoTarget(event) {
	autoTarget = { event, card: ui.selected.cards[0], target: ui.selected.targets[0] };
}

/** 系统已经选好的人，玩家照习惯再点他一下是在确认，不能当成取消；再点第二下才取消 */
function confirmAutoTarget(player, event) {
	const mine = autoTarget?.target === player && autoTarget.event === event && autoTarget.card === ui.selected.cards[0] && player.classList.contains("selected");
	if (mine) autoTarget = null;
	return mine;
}

/** 文字选项、分行的选项要到松手才算点到。记下按的是哪个 @type {null | { node: HTMLElement, was: boolean, x: number, y: number }} */
let pressedOption = null;

/** 松手时已经带出了边缘，浏览器就不认这次点击；走得不远的，补点给按下的那一个 */
function clickStray(e) {
	const from = pressedOption;
	pressedOption = null;
	if (!from || from.node.contains(e.target) || optionAt(from.node) !== from.node) return false;
	if (from.node.classList.contains("selected") !== from.was || Math.hypot(e.clientX - from.x, e.clientY - from.y) > TAP_PX) return false;
	e.stopImmediatePropagation();
	e.preventDefault();
	from.node.click();
	return true;
}

function onSwitchCapture(e) {
	if (e.type === "click" && clickStray(e)) return;
	if (e.type === "click" && suppressClickCard) {
		const again = e.target?.closest?.(".card") === suppressClickCard;
		suppressClickCard = null;
		if (again) {
			_status.clicked = false;
			e.stopImmediatePropagation();
			e.preventDefault();
			return;
		}
	}

	// mousedown 在左键按下时抢先切换（配合本体 windowmousedown 在按下时立即选牌；未开拖拽时也在 bubble 阶段即时选中）
	if (e.type === "mousedown") {
		if (lib.config.touchscreen || e.button !== 0) return;
		const hitCard = e.target?.closest?.(".card");
		wasSelectedOnDown = hitCard && hitCard.parentNode === ui.handcards1 && hitCard.classList.contains("selected") ? hitCard : null;
		switchedCardOnDown = null;
		suppressClickCard = null;
		pressedOption = null;
		// 本体 windowmouseup 不清 _status.clicked（依赖后续 click 冒泡到 window 才清）；按下新键时必须清掉残留标记，否则会静默吞掉单选直接切牌
		_status.clicked = false;
	}
	if (!plusOn(lib, "switchPick")) return;
	if (_status.dragged || (e.type !== "mousedown" && _status.clicked) || ui.intro || _status.auto) return;
	const event = _status.event;
	if (!event || !event.isMine?.()) return;

	const target = e.target;
	if (!target || target.nodeType !== 1 || !ui.arena?.contains(target)) return;

	// 松手时才算点到；标成“已处理”，本体这次就不再理会，随后自己清掉
	const release = e.type !== "mousedown";
	const drop = node => {
		if (release && dropOne(node, event)) _status.clicked = true;
	};

	// 弹窗里的选项（牌、武将、文字、花色小牌）优先走选项切换
	const button = optionAt(target, event);
	if (button) {
		if (!release) pressedOption = { node: button, was: button.classList.contains("selected"), x: e.clientX, y: e.clientY };
		if (typeof event.custom?.replace?.button !== "function") drop(button);
		trySwitchButton(button, event);
		return;
	}

	// 仅自己的手牌区 / 装备区卡牌走选牌切换（十周年UI 的 ui.me 为 .hand-wrap，无 #me ID）；点击敌方装备牌或判定牌应穿透给目标座位切换
	const card = target.closest?.(".card");
	if (card) {
		const ownerSeat = card.closest("#arena > .player");
		const isOwnCard = Boolean(ui.me?.contains(card) || ui.equipSolts?.contains(card) || card.closest("#me, .hand-wrap, #arena > .equips-wrap, .hand-special")) || (ownerSeat && ownerSeat === game.me);
		if (isOwnCard) {
			if (typeof event.custom?.replace?.card !== "function") drop(card);
			if (trySwitchCard(card, event) && e.type === "mousedown" && card.parentNode === ui.handcards1) {
				switchedCardOnDown = card;
			}
			return;
		}
	}

	// 牌桌目标座位切换
	const player = target.closest?.("#arena > .player");
	if (!player) return;
	if (release && confirmAutoTarget(player, event)) _status.clicked = true;
	else {
		if (typeof event.custom?.replace?.target !== "function") drop(player);
		trySwitchTarget(player, event);
	}
}

/**
 * 桌面端手牌即时按下响应（bubble 阶段，晚于本体 windowmousedown）：
 * 1. 点已选中的手牌：按下瞬间立刻取消选中并平滑回落，不再等松开鼠标 click；
 * 2. 关闭 enable_drag 或 windowmousedown 未命中刚切换的手牌时：同样按下瞬间立刻选中抬起，确保切牌 100% 一步到位。
 */
function onHandImmediateMouseDown(e) {
	if (lib.config.touchscreen || e.button !== 0) return;
	if (_status.dragged || ui.intro || _status.auto) return;
	const event = _status.event;
	if (!event || !event.isMine?.() || !ui.arena?.classList.contains("selecting")) return;
	if (typeof event.custom?.replace?.card === "function") return;

	const card = e.target?.closest?.(".card");
	const switched = switchedCardOnDown;
	switchedCardOnDown = null;
	if (!card || card.parentNode !== ui.handcards1) {
		wasSelectedOnDown = null;
		return;
	}

	// 已选中的手牌：windowmousedown 会跳过它，这里立刻取消选中并拦截松手后的冗余 click
	if (wasSelectedOnDown === card && card.classList.contains("selected") && card.classList.contains("selectable") && !card.classList.contains("noclick")) {
		wasSelectedOnDown = null;
		_status.clicked = false;
		suppressClickCard = card;
		// detail 是浏览器数的连击次数；数字键补发的点击没有它，连按两下仍是选中再收回
		const second = e.detail === 2 && pickedCard === card && e.timeStamp - pickedAt < DOUBLE_MS;
		pickedCard = null;
		// 双击的第二下：牌留在手里不放回，由 dblclick 直接打出
		if (second && canDoublePlay(event)) return;
		if (!plusOn(lib, "switchPick") || !dropOne(card, event)) ui.click?.card?.call(card);
		return;
	}
	wasSelectedOnDown = null;

	// 关闭 enable_drag 或刚完成切牌但 windowmousedown 因卡牌位移动画未选中时，这里立刻补选并拦截松手后的冗余 click
	if ((!lib.config.enable_drag || switched === card) && card.classList.contains("selectable") && !card.classList.contains("selected") && !card.classList.contains("noclick")) {
		_status.clicked = false;
		ui.click?.card?.call(card);
		suppressClickCard = card;
	}
	if (card.classList.contains("selected")) {
		pickedCard = card;
		// 用事件自己的时间：卡了一下的时候，两次按下会挤在一起处理
		pickedAt = e.timeStamp;
	}
}

/* ---------------- 按下就是点 ---------------- */

/** 本体按下时记着的拖拽状态，松手前替它收着 @type {null | { node: HTMLElement, event: object, native: { clientX: number, clientY: number } }} */
let press = null;

/**
 * 按在座位或弹窗选项上，本体随时准备当成“拖”：带出边缘再松手，选全了就直接打出，没选全就全部清掉，
 * 点得快一点、靠边一点就会误出牌。手牌由 hand/drag.js 管；自己装备区里的牌能拖到目标身上，走远了交还给本体
 */
function holdPress(e) {
	const node = press?.node ?? _status.mousedragorigin;
	if (!node || node.parentNode === ui.handcards1 || !plusOn(lib, "switchPick")) return;
	const native = press?.native ?? _status.mousedragging;
	const { clientX, clientY } = pointOf(e);
	const drag = get.itemtype(node) === "card" && Math.hypot(clientX - native.clientX, clientY - native.clientY) > TAP_PX;
	if (drag) return releasePress();
	press = { node, event: press?.event ?? _status.event, native };
	clearDrag();
}

/** 还给本体：松手时它照常收尾（「自动确认」就在那一步） */
function releasePress() {
	if (press?.event === _status.event && press.node.classList.contains("selected")) {
		_status.mousedragging = press.native;
		_status.mousedragorigin = press.node;
	}
	press = null;
}

function onPressMove(e) {
	if (e.buttons === 0) press = null;
	else holdPress(e);
}

function onPressEnd(e) {
	// 触屏上本体到第一次移动时才记下，可能紧接着就松手了
	holdPress(e);
	releasePress();
}

/* ---------------- 双击出牌 ---------------- */

/** 只在“选一张牌”的场合支持双击；弃牌、制衡这类要选多张的，双击仍是选中再收回 */
const canDoublePlay = event => plusOn(lib, "dblPlay") && !!event.filterCard && selectRange(event.selectCard)[1] === 1;

/** 弹窗里的双击：第一下已选中，第二下按本体规则会取消选中，这里补选回来再确定 */
function confirmButton(button) {
	const event = _status.event;
	if (!event?.isMine?.() || _status.auto || !plusOn(lib, "dblPlay") || selectRange(event.selectButton)[1] !== 1) return;
	if (!button.classList.contains("selected") && button.classList.contains("selectable")) ui.click.button.call(button);
	const ok = ui.confirm?.node?.ok;
	if (button.classList.contains("selected") && ok && !ok.classList.contains("disabled")) ui.click.ok(ok);
}

function onDoubleClick(e) {
	if (e.button !== 0) return;
	const button = optionAt(e.target);
	if (button) return confirmButton(button);
	const card = e.target?.closest?.(".card");
	if (!card || !ui.handcards1 || card.parentNode !== ui.handcards1 || !card.classList.contains("selected")) return;
	const event = _status.event;
	if (!event?.isMine?.() || _status.auto || _status.dragged || !canDoublePlay(event)) return;
	const ok = ui.confirm?.node?.ok;
	if (ok && !ok.classList.contains("disabled")) ui.click.ok(ok);
}

/* ---------------- 先挑一项的技能 ---------------- */

/**
 * 【绝武】【激潮】这类技能要先在弹窗里挑一项。十周年UI 默认关掉了本体的「自动确认」，点完技能还得再点一次「确定」，选项才弹出来。
 * 这一步没有牌要选、没有人要点，弹窗里又照样能取消，就只对它打开自动确认：点技能，直接看到选项
 */
function openOptions(event, state) {
	const info = event.skill && event.isMine?.() ? get.info(event.skill) : null;
	if (info?.chooseButton && !event.filterCard && !event.filterTarget && !event.filterButton) state.autoConfirm = true;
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
	let known = new Set(box.children);
	sortObserver = new MutationObserver(() => {
		const grew = [...box.children].some(node => !known.has(node));
		known = new Set(box.children);
		if (!plusOn(lib, "autoSort", false)) return;
		// 玩家自己拖过顺序：摸到新牌之前按他的排法来
		if (grew) clearManualOrder();
		else if (hasManualOrder()) return;
		clearTimeout(sortTimer);
		sortTimer = setTimeout(autoSortNow, 260);
	});
	sortObserver.observe(box, { childList: true });
}

/**
 * 本体连点两下武将会弹出资料卡、暂停牌局。正在选目标时不算：选上又收回、接连两步都点同一个人、
 * 够不着的人多点了一下，都不该冒出一张资料卡
 */
function guardAvatar() {
	const aiming = player => player.classList.contains("selectable") || player.classList.contains("selected");
	for (const key of ["avatar", "avatar2"]) {
		const base = ui.click[key];
		if (typeof base !== "function") continue;
		ui.click[key] = function (...args) {
			if (!game.players.some(aiming)) return base.apply(this, args);
		};
	}
}

export function setupInteract() {
	if (installed || !ui.arena) return;
	installed = true;
	const touch = lib.config.touchscreen;

	// 在 window 捕获阶段介入：mousedown 优先于本体 windowmousedown，click/touchend 优先于节点监听
	window.addEventListener("mousedown", onSwitchCapture, true);
	window.addEventListener("mousedown", onHandImmediateMouseDown, false);
	window.addEventListener(touch ? "touchend" : "click", onSwitchCapture, true);

	window.addEventListener("blur", () => {
		wasSelectedOnDown = null;
		switchedCardOnDown = null;
		press = null;
	});

	window.addEventListener("dblclick", onDoubleClick, true);
	window.addEventListener(touch ? "touchmove" : "mousemove", onPressMove, { capture: true, passive: true });
	window.addEventListener(touch ? "touchend" : "mouseup", onPressEnd, true);

	guardAvatar();

	const hooks = lib.hooks?.checkEnd;
	if (hooks && typeof hooks.push === "function") {
		// 要排在本体的自动确认前面
		hooks.unshift(openOptions);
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
