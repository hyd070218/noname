/**
 * @fileoverview 牌局护航 - 出错不停局
 * @description
 * 本体的规矩是：任何一个技能的代码报错，错误一路抛到最外层，整局就永远停在那里，按钮还亮着，点了没有反应。
 * 一个武将只带自己的技能时不容易碰到；太清道德天尊这种会学别人技能的，几个来路不同的技能凑到一起就会。
 * 2027-01 用户撞到的是【绝武】加【连捷】：【连捷】问一张没有实体的牌是几点，【绝武】只认得实体牌，当场报错。
 *
 * 这里在运行时把容易出错的地方各包一层，报错只影响出错的那一步：
 * 1. 技能修正（mod）：报错的当它没有意见，用原来的数值；
 * 2. 电脑的估算（get.effect、get.value、技能标签……）：报错的那一项算 0 分；
 * 3. 技能能不能发动（filterTrigger / filterEnable）：报错的当它不能发动；
 * 4. 事件内容（setContent）：报错就跳过这一步，往下走；同一个技能错到第三次，这一局不再发动它；
 * 5. 时机（trigger）、界面钩子（callHook）：一个出错不连累别的。
 * 出过的错记在 faults 里，并留底在 localStorage["plus-guard-log"]，玩家再说“卡住了”时先看它。
 */
import { ai, lib, game, ui, get, _status } from "noname";
import { toast } from "../dom.js";

const LOG_KEY = "plus-guard-log";
const LOG_SIZE = 30;
/** 同一个技能错到这么多次，这一局不再发动 */
const SKILL_STRIKES = 3;
/** 回合循环、排队触发这两种事件错了要接着转，最多接这么多次 */
const RESTART_LIMIT = 60;

/** 本体的标准询问：都是“摆好按钮、停住、等玩家点”。别的询问各有各的写法，不在这里代管 */
export const ASKS = new Set(["chooseToUse", "chooseToRespond", "chooseToDiscard", "chooseToGive", "chooseCard", "chooseTarget", "chooseCardTarget", "chooseBool", "chooseButton", "chooseButtonTarget", "chooseControl", "discardPlayerCard", "gainPlayerCard", "choosePlayerCard"]);

export const faults = [];

/* ---------------- 记录与提示 ---------------- */

const told = new Set();
/** 同一种报错出过几次：判断时机的每出一张牌就问一遍，只记头一次，免得反过来拖慢牌局 */
const repeats = new Map();

/** 技能在牌面上的名字；内部用的技能没有名字 */
function skillTitle(id) {
	const source = get.sourceSkillFor?.(id) ?? id;
	const name = lib.translate[source] ?? lib.translate[id];
	return /[\u4e00-\u9fff]/.test(name ?? "") ? name.replace(/<[^>]+>/g, "") : "";
}

/** 事件链，从里到外，查问题时用 */
export function chainOf(event) {
	const out = [];
	for (let evt = event; evt && out.length < 14; evt = evt.parent) out.push(`${evt.name}#${evt.step}${evt.skill ? `/${evt.skill}` : ""}${evt.player ? `@${evt.player.name1 ?? evt.player.name}` : ""}`);
	return out.join(" < ");
}

export function record(what, detail, event = _status.event) {
	const text = detail instanceof Error ? String(detail.stack ?? detail) : String(detail ?? "");
	faults.push({ at: new Date().toISOString(), what, mode: lib.config.mode, me: game.me?.name1, round: game.roundNumber, chain: chainOf(event), text: text.slice(0, 700) });
	if (faults.length > LOG_SIZE) faults.shift();
	try {
		localStorage.setItem(LOG_KEY, JSON.stringify(faults));
	} catch {
		// 存不下就算了，留底只是为了查问题
	}
}

/**
 * 记下一次报错
 * @param {string} what - 哪一类
 * @param {unknown} error
 * @param {{ skill?: string, quiet?: boolean, event?: object }} [options] - quiet：不影响玩家看到的结果，不弹提示
 */
export function report(what, error, { skill = "", quiet = false, event } = {}) {
	const title = skill ? `${what}：${skill}` : what;
	const count = (repeats.get(title) ?? 0) + 1;
	repeats.set(title, count);
	if (count === 1) {
		console.error(`[牌局护航] ${title}，已跳过`, error);
		record(title, error, event);
	}
	if (quiet || told.has(skill)) return;
	told.add(skill);
	const name = skill && skillTitle(skill);
	toast(name ? `<b>【${name}】</b>刚才出了点小毛病，已跳过，牌局继续` : "刚才有一步出了点小毛病，已跳过，牌局继续", { duration: 3200 });
}

/* ---------------- 1. 技能修正 ---------------- */

/**
 * 把技能里的一个函数换成不会抛错的：报错时给 fallback。换过的不再换，返回 false
 * 用时再换，不在开局把几千个技能全包一遍
 */
function soften(owner, key, { what, skill, fallback }) {
	const raw = owner?.[key];
	if (typeof raw !== "function" || raw.plusSoft) return false;
	owner[key] = function (...args) {
		try {
			return raw.apply(this, args);
		} catch (error) {
			report(what, error, { skill, quiet: true });
			return fallback;
		}
	};
	owner[key].plusSoft = true;
	return true;
}

/* 检查一遍哪些牌能点、电脑挑一次牌，都是一口气算完的，中间不会得到或失去牌和技能。手里一百多张牌时，同样的话要问上几十万遍，这期间问过的就记着 */
let notes = null;

/** 这一口气里记过的东西。中途换了要发动的技能，有些牌的名字会跟着变，重新记 */
function recall() {
	const skill = _status.event?.skill;
	if (notes.skill !== skill) notes = { skill, mods: new Map(), cards: new Map(), worth: new Map() };
	return notes;
}

function noted(shelf, subject, key, seek) {
	let mine = shelf.get(subject);
	if (!mine) shelf.set(subject, (mine = new Map()));
	if (!mine.has(key)) mine.set(key, seek());
	return mine.get(key);
}

/** 这名角色身上管这件事的技能，多数时候一个都没有 */
function modsOf(player, key) {
	const seek = () => player.getModableSkills().filter(skill => lib.skill[skill]?.mod?.[key]);
	return notes ? noted(recall().mods, player, key, seek) : seek();
}

function takeNotes(owner, key) {
	const raw = owner[key];
	owner[key] = function (...args) {
		if (notes) return raw.apply(this, args);
		notes = { skill: NaN };
		try {
			return raw.apply(this, args);
		} finally {
			notes = null;
		}
	};
}

function speedChoice() {
	for (const key of ["chooseButton", "chooseCard", "chooseTarget"]) takeNotes(ai.basic, key);
	takeNotes(game, "check");
	// 给一张牌打分要先数“手里同名的牌里它排第几”，每张都数一遍就是牌数的平方
	const proto = lib.element.Player.prototype;
	const { getCards, getCardIndex } = proto;
	proto.getCards = function (...args) {
		if (!notes || args.length !== 2 || typeof args[0] !== "string" || typeof args[1] !== "string") return getCards.apply(this, args);
		return noted(recall().cards, this, `${args[0]}:${args[1]}`, () => getCards.apply(this, args)).slice();
	};
	proto.getCardIndex = function (...args) {
		const [position, name, card, max] = args;
		if (!notes || typeof position !== "string") return getCardIndex.apply(this, args);
		const all = noted(recall().cards, this, `*${position}`, () => getCards.call(this, position).map(item => [item, get.name(item)]));
		let count = 0;
		for (const [item, itemName] of all) {
			if (itemName !== name) continue;
			if (item === card) return count;
			if (++count >= max) return count;
		}
		return -1;
	};
}

function guardMods() {
	const raw = game.checkMod;
	// 平时照常走本体；真报错了，才把这名角色身上的同类修正逐条换掉，再算一遍
	game.checkMod = function (...args) {
		const owner = args.at(-1);
		if (typeof owner?.getModableSkills === "function") {
			// 手牌几十张时一次弃牌要问上几十万遍，多数时候身上根本没有管这件事的技能：直接给原值，不再往下走
			const own = modsOf(owner, args.at(-2));
			if (!own.length) return args.at(-3);
			args[args.length - 1] = own;
		}
		try {
			return raw.apply(this, args);
		} catch (error) {
			const key = args.at(-2);
			const holder = args.at(-1);
			const skills = typeof holder?.getSkills === "function" ? game.expandSkills(holder.getSkills().concat(lib.skill.global)) : holder;
			let mended = false;
			for (const skill of Array.isArray(skills) ? skills : []) {
				mended = soften(lib.skill[skill]?.mod, key, { what: "技能修正报错", skill: `${skill}.${key}` }) || mended;
			}
			if (mended) return raw.apply(this, args);
			report("技能修正报错", error, { skill: String(key), quiet: true });
			return args.at(-3);
		}
	};
}

/* ---------------- 2. 电脑的估算 ---------------- */

/** 给牌、给效果打分的几个函数。托管和电脑出牌前要把每张牌、每个人都估一遍，一处报错就整步作废；改成那一项算 0 分 */
const SCORES = ["effect", "effect_use", "value", "useful", "order", "equipValue", "damageEffect", "recoverEffect", "threaten"];

function guardScores() {
	for (const key of SCORES) {
		const raw = get[key];
		get[key] = function (...args) {
			try {
				return raw.apply(this, args);
			} catch (error) {
				report("电脑估算时报错", error, { skill: `${key}：${error?.message}`, quiet: true });
				return 0;
			}
		};
	}
	// 挑好几张牌时，每挑一张都把整手牌重估一遍；牌本身值多少不会变，估过的直接用
	for (const key of ["value", "useful"]) {
		const weigh = get[key];
		get[key] = function (...args) {
			const [card, player = _status.event?.player, method] = args;
			if (!notes || !player || !(card instanceof HTMLElement)) return weigh.apply(this, args);
			return noted(recall().worth, card, `${key}:${method}:${player.playerid}`, () => weigh.apply(this, args));
		};
	}
	// 技能标签（“手牌越少越好”之类）的附加条件
	const proto = lib.element.Player.prototype;
	const raw = proto.hasSkillTag;
	proto.hasSkillTag = function (...args) {
		try {
			return raw.apply(this, args);
		} catch (error) {
			let mended = false;
			for (const skill of game.expandSkills(this.getSkills(args[1]).concat(lib.skill.global))) mended = soften(lib.skill[skill]?.ai, "skillTagFilter", { what: "技能标签报错", skill, fallback: false }) || mended;
			if (mended) return raw.apply(this, args);
			report("技能标签报错", error, { skill: String(args[0]), quiet: true });
			return false;
		}
	};
}

/* ---------------- 3. 能不能发动 ---------------- */

const strikesOf = new Map();
/** 这一局不再发动的技能 */
const benched = new Set();

const blame = skill => {
	const count = (strikesOf.get(skill) ?? 0) + 1;
	strikesOf.set(skill, count);
	if (count >= SKILL_STRIKES) benched.add(skill);
};

/** 别处还能再加规矩（防绕圈用）：返回 true 就不许发动 */
const vetoes = { trigger: [], enable: [] };
export const addVeto = (kind, fn) => vetoes[kind].push(fn);

/** 有的技能能拦住别的技能（hookTrigger.block）；它报错就当它不拦。换掉过至少一条时返回 true */
function softenBlocks(player) {
	let mended = false;
	for (const id of player._hookTrigger ?? []) mended = soften(lib.skill[id]?.hookTrigger, "block", { what: "技能拦截时报错", skill: id, fallback: false }) || mended;
	return mended;
}

function guardFilters() {
	const { filterTrigger, filterEnable } = lib.filter;
	lib.filter.filterTrigger = function (event, player, name, skill, ...rest) {
		if (benched.has(skill)) return false;
		const ask = () => filterTrigger.call(this, event, player, name, skill, ...rest) && !vetoes.trigger.some(fn => fn(player, skill));
		try {
			return ask();
		} catch (error) {
			report("技能判断时机报错", error, { skill, quiet: true });
			// 也可能错在“不许别的技能发动”的那个技能上，别让它把整个人的技能都拖下水
			if (!softenBlocks(player)) return false;
		}
		try {
			return ask();
		} catch {
			return false;
		}
	};
	lib.filter.filterEnable = function (event, player, skill, ...rest) {
		if (benched.has(skill)) return false;
		try {
			return filterEnable.call(this, event, player, skill, ...rest) && !vetoes.enable.some(fn => fn(player, skill));
		} catch (error) {
			report("技能判断能否使用时报错", error, { skill, quiet: true });
			return false;
		}
	};
}

/* ---------------- 4. 事件内容 ---------------- */

/** 编译好的内容 → 包过的内容 */
const shields = new WeakMap();
/** 正在跑的事件 → 从外面让它到此为止（技能等一个永远等不到的东西时，看门狗用） */
const exits = new WeakMap();
const strikes = new WeakMap();
/** 自己这一环坏掉的子事件，父事件不能再等它 */
const dead = new WeakSet();

const shut = node => {
	try {
		if (node instanceof HTMLElement) node.close?.();
	} catch {
		node.remove();
	}
};

/** 收掉一次询问留下的按钮、弹窗和选中的牌 */
export function closeAsk(event) {
	if (!event) return;
	shut(event.dialog);
	shut(event.skillDialog);
	shut(event.controlbar);
	event.controlbars?.forEach?.(shut);
	shut(ui.confirm);
	for (const key of ["skills", "skills2", "skills3"]) shut(ui[key]);
	try {
		if (_status.event === event) game.uncheck();
	} catch (error) {
		report("收回选择时报错", error, { quiet: true });
	}
	_status.imchoosing = false;
}

/** 这份内容一共几步；说不准的返回 1，出错就整件收场 */
function stepsOf({ type, original, originals }) {
	if (type === "async") return 1;
	if (Array.isArray(originals)) return originals.length;
	const source = typeof original === "string" ? (lib.element.content[original] ?? lib.element.contents?.[original]) : original;
	return Array.isArray(source) ? source.length : 1;
}

/** 出错的事件上面还压着没收走的子事件时，先清到它自己 */
function settleStack(event) {
	const { manager } = event;
	const at = manager.eventStack.lastIndexOf(event);
	while (at >= 0 && manager.eventStack.length - 1 > at) manager.popStatusEvent();
	while (event.next.length && dead.has(event.next[0])) event.next.shift();
}

/** 座位顺序上的下一名角色（阵亡的也算，本体自己会跳过） */
export function seatAfter(player) {
	const seat = one => parseInt(one.dataset.position);
	const all = game.players.concat(game.dead).sort((a, b) => seat(a) - seat(b));
	return all.find(one => seat(one) > seat(player)) ?? all[0];
}

const todoLeft = event => (event.doingList ?? []).reduce((sum, doing) => sum + doing.todoList.length, 0);

/** 出错以后怎么往下走 */
function carryOn(event, content) {
	const count = (strikes.get(event) ?? 0) + 1;
	strikes.set(event, count);
	if (event.name === "phaseLoop" && count <= RESTART_LIMIT) {
		event.player = seatAfter(event.player);
		event.goto(0);
		return;
	}
	if (event.name === "arrangeTrigger" && count <= RESTART_LIMIT) {
		// 出错的那个技能已经从名单上划掉了，接着问剩下的；名单没变短就是划不掉，到此为止
		const left = todoLeft(event);
		const stuck = event.plusTodo === left;
		event.plusTodo = left;
		if (!stuck) {
			event.goto(0);
			return;
		}
	}
	if (ASKS.has(event.name) && count === 1 && event.isMine()) {
		// 正在问玩家：再问一次，别替他放弃
		delete event.result;
		event.redo();
		return;
	}
	event.result ??= { bool: false };
	if (count >= SKILL_STRIKES || event.step + 1 >= stepsOf(content)) event.finish();
}

/** 事件自己就是某个技能时，是哪一个。摸牌、伤害这些本体自己的事件，名字和技能撞上了也不算 */
function skillOf(event) {
	const names = lib.element.content[event.name] || lib.card[event.name] ? [event.skill] : [event.skill, event.name];
	return names.map(id => String(id ?? "").replace(/(_cost|_backup)$/, "")).find(id => lib.skill[id]);
}

function mend(event, content, error) {
	const own = skillOf(event);
	const near = own ?? skillOf(event.parent ?? {}) ?? skillOf(event.parent?.parent ?? {});
	report("技能结算报错", error, { skill: near, event });
	if (own) blame(own);
	settleStack(event);
	if (ASKS.has(event.name)) closeAsk(event);
	carryOn(event, content);
	// 先停住、再报错的，没有人会来叫它继续
	if (_status.paused && !_status.imchoosing) game.resume();
}

/** 同一件事最多算走了这么多步，再多就是原地打转 */
const STEP_LIMIT = 400;
const steps = new WeakMap();
let pulse = null;
/** 每走一步叫一声。电脑举棋不定时会在同一件事里反反复复想好几秒，那不是停住 */
export const onStep = fn => (pulse = fn);

function tick(event) {
	const count = (steps.get(event) ?? 0) + 1;
	steps.set(event, count);
	if (count <= STEP_LIMIT) pulse?.();
}

function shield(content) {
	if (typeof content !== "function" || content.plusShield) return content;
	let safe = shields.get(content);
	if (safe) return safe;
	safe = async function (event) {
		tick(event);
		try {
			return await Promise.race([content.call(this, event), new Promise(resolve => exits.set(event, resolve))]);
		} catch (error) {
			mend(event, content, error);
		} finally {
			exits.delete(event);
		}
	};
	const { type, original, originals } = content;
	Object.assign(safe, { compiled: true, plusShield: true, type, original, originals });
	shields.set(content, safe);
	return safe;
}

/** 让卡住的事件到此为止；它不归这里管时返回 false */
export function abandon(event) {
	const exit = exits.get(event);
	if (!exit) return false;
	closeAsk(event);
	event.result ??= { bool: false };
	if (event.name === "phaseLoop") {
		event.player = seatAfter(event.player);
		event.goto(0);
	} else {
		event.finish();
	}
	exit();
	return true;
}

/* ---------------- 5. 时机与界面钩子 ---------------- */

/** 某个时机点上，名单里有坏掉的技能：没有定义的划掉，算次数会报错的当作一次也没有 */
function mendTiming(name) {
	const lists = [];
	for (const key of Object.keys(lib.hook)) if (key.endsWith(`_${name}`) && Array.isArray(lib.hook[key])) lists.push(lib.hook[key]);
	for (const [key, list] of Object.entries(lib.hook.globalskill ?? {})) if (key.endsWith(`_${name}`) && Array.isArray(list)) lists.push(list);
	for (const list of lists) {
		for (const skill of list.slice()) {
			const info = lib.skill[skill];
			if (typeof skill === "string" && !info) list.remove(skill);
			else soften(info, "getIndex", { what: "技能判断时机报错", skill, fallback: 0 });
		}
	}
}

function guardEvents() {
	const proto = lib.element.GameEvent.prototype;
	const { setContent, trigger, start } = proto;
	proto.setContent = function (...args) {
		setContent.apply(this, args);
		this.content = shield(this.content);
		return this;
	};
	proto.trigger = function (name) {
		try {
			return trigger.call(this, name);
		} catch (error) {
			report("触发时机报错", error, { skill: name, quiet: true, event: this });
			mendTiming(name);
			try {
				return trigger.call(this, name);
			} catch {
				return null;
			}
		}
	};
	proto.start = function () {
		const running = start.call(this);
		running.catch(error => {
			dead.add(this);
			if (!this.parent) report("牌局主线报错", error, { event: this });
		});
		return running;
	};
}

function guardHooks() {
	const raw = game.callHook;
	game.callHook = function (name, args) {
		if ("onload" in lib) return raw.call(this, name, args);
		for (const hook of lib.hooks[name] ?? []) {
			if (typeof hook !== "function") continue;
			try {
				hook(...args);
			} catch (error) {
				report("界面钩子报错", error, { skill: `${name}:${hook.name}`, quiet: true });
			}
		}
	};
}

/** 动画、定时器里的报错不影响结算：记下来就行，不再弹一个写满代码的窗口挡住牌桌 */
function guardAlerts() {
	const raw = window.onerror;
	window.onerror = function (message, source, line, column, error) {
		if (!_status.gameStarted || _status.over || lib.config.dev) return raw?.apply(this, arguments);
		report("界面报错", error ?? message, { skill: String(error?.message ?? message).slice(0, 80), quiet: true });
		return true;
	};
}

export function setupFaults() {
	speedChoice();
	guardMods();
	guardScores();
	guardFilters();
	guardEvents();
	guardHooks();
	guardAlerts();
}
