/**
 * @fileoverview 牌局护航 - 不抢占、不绕圈
 * @description
 * 1. 喘气：本体的结算是一长串接力，中间没有动画时会一口气跑到底，这段时间页面不刷新、点什么都没反应，
 *    平板上几十个技能连着结算就像死机。跑满一小段就让一下，浏览器先画面、先收点按，再接着算；
 * 2. 绕圈：两个技能互相引发（一个“弃牌就摸牌”，一个“摸牌就弃牌”）会没完没了。实测再热闹的一局，
 *    同一名角色的同一个技能一回合最多发动三十来次、套进自己里面最多三层，界限放在它的好几倍以外，
 *    到了才拦，只拦那一个技能；
 * 3. 打不完的回合：开着托管把整副牌都摸到手里后，用一张摸两张，能一直打下去。出手一百五十次就收。
 */
import { ai, lib, _status } from "noname";
import { ASKS, addVeto, record } from "./faults.js";

/* ---------------- 喘气 ---------------- */

/** 连着算这么久（毫秒）就让一下 */
const BURST = 24;

const channel = new MessageChannel();
const resting = [];
channel.port1.onmessage = () => resting.shift()?.();
/** 排到浏览器的下一个任务。setTimeout 有 4 毫秒的下限，页面在后台时更久，所以不用它 */
const breathe = () =>
	new Promise(resolve => {
		resting.push(resolve);
		channel.port2.postMessage(0);
	});

function guardPace() {
	const proto = Object.getPrototypeOf(_status.pauseManager);
	const raw = proto.waitPause;
	let since = performance.now();
	proto.waitPause = async function () {
		await raw.call(this);
		if (performance.now() - since < BURST) return;
		// 玩家刚答完、答案还没结算的这一小段不能让：让出去就会再收进一次点按，把答案写乱
		const event = _status.event;
		if (ASKS.has(event?.name) && event.isMine()) return;
		await breathe();
		since = performance.now();
		// 让出去的这一下里玩家可能按了暂停
		await raw.call(this);
	};
}

/* ---------------- 绕圈 ---------------- */

/** 出一张牌（或发动一次技能）引出的连锁里，同一个技能最多发动几次 */
const CHAIN_LIMIT = 150;
const NEST_LIMIT = 12;
/** 电脑一回合主动用同一个技能最多几次（实测最多五次）；玩家自己点的不限 */
const USE_LIMIT = 30;
/** 电脑一个回合最多主动出手几次。整副牌都摸到手里时，用掉的牌洗回去又摸上来，可以一直打下去 */
const ACTION_LIMIT = 150;

/** 这一次出手引出的连锁：角色加技能 → 发动了几次 */
let chain = new Map();
/** 这个回合：角色加技能 → 主动用了几次 */
let uses = new Map();
let actions = 0;

const keyOf = (player, skill) => `${player.playerid}:${String(skill).replace(/_backup$/, "")}`;
const bump = (map, key) => {
	const count = (map.get(key) ?? 0) + 1;
	map.set(key, count);
	return count;
};

function isSpinning(player, skill) {
	// 本体和界面自己的规矩（出牌、濒死……）不是技能，拦了反而乱
	if (/^(_|decadeUI)/.test(skill)) return false;
	const key = keyOf(player, skill);
	const count = chain.get(key) ?? 0;
	if (count >= CHAIN_LIMIT) return true;
	// 次数不多时不必去数套了几层
	if (count < NEST_LIMIT) return false;
	let nest = 0;
	for (const event of _status.eventManager.eventStack) if (event.name === "trigger" && event.skill === skill && event.player === player) nest++;
	if (nest < NEST_LIMIT) return false;
	chain.set(key, CHAIN_LIMIT);
	record(`技能绕圈，这一次不再发动：${skill}`, `套了 ${nest} 层`);
	return true;
}

const isOverused = (player, skill) => (uses.get(keyOf(player, skill)) ?? 0) >= USE_LIMIT && !player.isMine();

const counted = new WeakSet();

/** 看门狗每见到一件事就报一次；子事件结算完回到它身上时还会再报，只算头一回 */
export function countTurn(event) {
	if (counted.has(event)) return;
	counted.add(event);
	const { name, player, skill } = event;
	if (name === "phase") {
		chain = new Map();
		uses = new Map();
		actions = 0;
	} else if (name === "chooseToUse" && event.type === "phase") {
		chain = new Map();
		actions++;
	} else if (player && skill && name === "trigger") {
		if (bump(chain, keyOf(player, skill)) === CHAIN_LIMIT) record(`技能绕圈，这一次不再发动：${skill}`, `发动了 ${CHAIN_LIMIT} 次`);
	} else if (player && skill && name === "useSkill") {
		if (bump(uses, keyOf(player, skill)) === USE_LIMIT) record(`技能绕圈，这个回合不再发动：${skill}`, `用了 ${USE_LIMIT} 次`);
	}
}

/** 出手次数到头了，电脑就当没有想用的牌，结束出牌阶段 */
function limitActions() {
	const { chooseCard } = ai.basic;
	ai.basic.chooseCard = function (...args) {
		const event = _status.event;
		if (actions > ACTION_LIMIT && event.name === "chooseToUse" && event.type === "phase" && !event.isMine()) {
			record("电脑这个回合出手太多，结束出牌", `出手 ${ACTION_LIMIT} 次`);
			return false;
		}
		return chooseCard.apply(this, args);
	};
}

export function setupPace() {
	if (!lib.element.GameEvent || !_status.pauseManager) return;
	guardPace();
	limitActions();
	addVeto("trigger", isSpinning);
	addVeto("enable", isOverused);
}
