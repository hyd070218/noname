/**
 * @fileoverview 选牌 / 选目标的底层小工具，供直接切换（interact.js）与手牌拖拽（hand/）共用
 * @description 只读写本体公开的 ui.selected 与 .selected 类，合法性一律交给本体 game.check 判断。
 */
import { lib, game, ui, get, _status } from "noname";
import { plusOn } from "./keys.js";

/** 手还在移动时顺手点一下，按下到松开之间难免带着走一小段：这么近的都算点，走得更远才算拖 */
export const TAP_PX = 26;

/** 鼠标与触摸事件里的指针位置 */
export const pointOf = e => e.touches?.[0] ?? e.changedTouches?.[0] ?? e;

/** 替玩家按一下这个节点 */
export const pressNode = node => {
	// 上一次拖牌、松手可能留下“已点过”的标记，本体会因此吞掉这一下
	_status.clicked = false;
	if (!lib.config.touchscreen) return node.click();
	// 本体在整个页面上还要读手指个数
	node.dispatchEvent(Object.assign(new Event("touchend", { bubbles: true, cancelable: true }), { touches: [], changedTouches: [] }));
};

let probing = false;
/** 正在试探“换成这张 / 这个人行不行”，结果还会再改，不必同步界面 */
export const isProbing = () => probing;

/**
 * 读取当前事件某类选择的 [min, max] 区间
 * @param {unknown} select
 * @returns {[number, number]}
 */
export function selectRange(select) {
	if (select === undefined) return [1, 1];
	try {
		const range = get.select(select);
		if (Array.isArray(range) && range.length >= 2) return [range[0], range[1]];
	} catch {
		/* 部分动态 select 函数在非预期时机可能抛错，安全回退为不可切换 */
	}
	return [0, 0];
}

/** 弹窗里的这一项合不合技能的规则；不看个数选没选满 */
export const buttonFits = (button, event) => !button.classList.contains("unselectable") && lib.filter.buttonIncluded(button) && !!event.filterButton(button, event.player);

/** 假如弹窗里选着的是 list，fn 会得到什么；算完立刻还原 */
export function supposing(list, fn) {
	const { buttons } = ui.selected;
	const saved = buttons.splice(0, buttons.length, ...list);
	try {
		return fn();
	} finally {
		buttons.splice(0, buttons.length, ...saved);
	}
}

/**
 * 执行 fn 期间，十周年UI 不自动选择、本体不「自动确认」
 * @param {boolean} probe - 是否只是试探
 */
export function quietly(event, probe, fn) {
	const { noAutoSelect } = event;
	const { touchnocheck } = _status;
	const wasProbing = probing;
	event.noAutoSelect = true;
	_status.touchnocheck = true;
	probing = probe;
	try {
		return fn();
	} finally {
		probing = wasProbing;
		_status.touchnocheck = touchnocheck;
		if (noAutoSelect === undefined) delete event.noAutoSelect;
		else event.noAutoSelect = noAutoSelect;
	}
}

/**
 * 运行一次本体的合法性检测，但不触发十周年UI 的自动选择，也不触发本体的「自动确认」
 * @param {boolean} [probe] - 是否只是试探
 * @returns {boolean} 是否已经选全、可以确定
 */
export const quietCheck = (event, probe = true) => quietly(event, probe, () => game.check());

export function clearSelectedTargets(list) {
	for (const target of list) {
		target.unprompt?.();
		target.classList.remove("selected");
		ui.selected.targets.remove(target);
	}
}

export function restoreSelectedTargets(list) {
	for (const target of list) {
		ui.selected.targets.add(target);
		target.classList.add("selected");
	}
}

export function clearSelectedCards(list) {
	for (const card of list) {
		card.classList.remove("selected");
		ui.selected.cards.remove(card);
		card.updateTransform?.();
	}
}

export function restoreSelectedCards(list) {
	for (const card of list) {
		ui.selected.cards.add(card);
		card.classList.add("selected");
		card.updateTransform?.(true);
	}
}

export function clearSelectedButtons(list) {
	for (const button of list) {
		button.classList.remove("selected");
		ui.selected.buttons.remove(button);
	}
}

export function restoreSelectedButtons(list) {
	for (const button of list) {
		ui.selected.buttons.add(button);
		button.classList.add("selected");
	}
}

/** 目标分先后（“先出杀”“后出杀”、借刀的“被借刀”“出杀目标”）：前一个撤了，后一个的身份就变了 */
const orderedTargets = event => !!(event.targetprompt || lib.skill[event.skill]?.targetprompt || (event.name === "chooseToUse" && get.info(get.card() || {})?.targetprompt));

/**
 * 收回一项，其余的尽量保住。
 * 本体在“几项之间互相影响”的选择里（弹窗多选全都算）收回一项，会把别的也全部清掉，选三张点错一张就得从头来。
 * 这里也全部放下，再按原来的顺序逐个点回去；每一步都由本体判断还合不合法，不合法的留在外面
 * @returns {boolean} 是否已经处理；false 表示没有别的要保，交给本体
 */
export function dropOne(node, event) {
	if ((!_status.multitarget && !event.complexSelect) || !node.classList.contains("selected")) return false;
	const { buttons, cards, targets } = ui.selected;
	const cut = targets.includes(node) && orderedTargets(event) ? targets.indexOf(node) : targets.length;
	const kept = [...buttons.map(item => ["button", item]), ...cards.map(item => ["card", item]), ...targets.slice(0, cut).map(item => ["target", item])].filter(([, item]) => item !== node);
	if (!kept.length) return false;
	quietly(event, true, () => {
		game.uncheck();
		game.check();
		const pick = ([kind, item]) => {
			if (!item.classList.contains("selectable") || item.classList.contains("selected")) return false;
			_status.clicked = false;
			_status.dragged = false;
			ui.click[kind].call(item);
			return true;
		};
		// 有的牌要等别的选项点上才能点（【姊希】的牌要有牌名）：没点上的下一轮再试，直到一轮下来谁也没点上
		let left = kept;
		let before;
		do {
			before = left.length;
			left = left.filter(entry => !pick(entry));
		} while (left.length && left.length < before);
	});
	_status.clicked = false;
	quietCheck(event, false);
	return true;
}

/**
 * 只能选一张时，已经选着的牌（连同它的目标）给这张让位；换上来也不合法，就原样放回去
 * @returns {boolean} 位置有没有空出来，这张牌现在可以点了
 */
export function makeRoom(card, event) {
	const cards = [...ui.selected.cards];
	if (!cards.length || !event.filterCard || typeof event.custom?.replace?.card === "function" || selectRange(event.selectCard)[1] !== 1) return false;
	const targets = [...ui.selected.targets];
	clearSelectedTargets(targets);
	clearSelectedCards(cards);
	quietCheck(event);
	if (card.classList.contains("selectable")) return true;
	restoreSelectedCards(cards);
	restoreSelectedTargets(targets);
	quietCheck(event);
	return false;
}

/** 把已选目标换成 list，并刷新可选状态 */
export function setTargets(list) {
	clearSelectedTargets([...ui.selected.targets]);
	restoreSelectedTargets(list);
	quietCheck(_status.event, false);
}

/** 拖动途中按本体的规则点一下某张牌（选中或收回） */
export function pickCard(card) {
	if (plusOn(lib, "switchPick") && dropOne(card, _status.event)) return;
	const { touchnocheck } = _status;
	_status.clicked = false;
	// 触屏上手指移动超过 10px，本体就把这一下算成拖动，随后的点牌一律不理
	_status.dragged = false;
	// 手还没松开，不要触发本体的「自动确认」
	_status.touchnocheck = true;
	ui.click.card.call(card);
	_status.touchnocheck = touchnocheck;
	_status.clicked = false;
}
