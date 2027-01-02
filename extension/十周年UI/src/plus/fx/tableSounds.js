/**
 * @fileoverview 牌桌动作的声音：摸牌、弃牌、得牌、贴判定、翻判定、别人回合开始、濒死
 * @description
 * 出牌、装备、受伤、回复、铁索本体和十周年UI 已经有声音；这里补上原来一声不响的动作。只包装 Player 的表现方法，
 * 先执行原方法再发声，声音按座位分左右（左边的人在左边响），和结算无关。
 */
import { lib, game, ui, get, _status } from "noname";
import { playSound } from "../audio.js";

/** 一次最多听见几张牌的声音，以及相邻两张隔多久 */
const MOST_CARDS = 5;
const CARD_GAP = 0.075;

let installed = false;
let dealt = 0;

const quiet = () => _status.over || _status.video || !!document.querySelector(".plus-lobby-overlay:not(.closing)");

/** 座位在屏幕左边还是右边：-1～1。用百分比定位的样式值不好读，直接看座位号对应的横坐标缓存 */
function panOf(player) {
	if (!player || player === game.me) return 0;
	const width = ui.arena?.offsetWidth || 1;
	const x = player.cacheLeft ?? player.offsetLeft;
	return Math.max(-1, Math.min(1, ((x + 60) / width) * 2 - 1)) * 0.6;
}

const countOf = value => (Array.isArray(value) ? value.length : typeof value === "number" ? value : 1);

function soundDraw(player, num) {
	const count = Math.min(MOST_CARDS, countOf(num));
	const mine = player === game.me;
	// 开局给全桌发牌：只听自己这一叠
	if (!mine && !_status.gameStarted) return;
	for (let i = 0; i < count; i++) playSound(`deal${(dealt++ % 3) + 1}`, { gain: mine ? 1 : 0.45, pan: panOf(player), delay: i * CARD_GAP });
}

/** 甩到桌上的牌是用出去的还是弃掉的：用牌、打出牌有自己的声音 */
function isPlaying(event) {
	for (let evt = event; evt; evt = evt.parent) {
		if (evt.name === "discard" || evt.name === "loseToDiscardpile") return false;
		if (evt.name === "useCard" || evt.name === "respond") return true;
	}
	return false;
}

function soundThrow(player, cards) {
	const event = _status.event;
	if (event?.name === "judge" || event?.name === "phaseJudge" || isPlaying(event)) return;
	playSound("discard", { pan: panOf(player) });
	if (countOf(cards) > 2) playSound("deal2", { pan: panOf(player), delay: 0.07 });
}

const wrap = (proto, method, after) => {
	const original = proto[method];
	if (typeof original !== "function" || original._plusSounded) return;
	const wrapped = function (...args) {
		const result = original.apply(this, args);
		if (!quiet()) {
			try {
				after(this, args);
			} catch {
				/* 出不了声不影响牌局 */
			}
		}
		return result;
	};
	// 别的模块按这些记号认自己包过没有，带上原来的
	Object.assign(wrapped, original, { _plusSounded: true });
	proto[method] = wrapped;
};

/** 轮到某人的回合：别的模块（回合横幅）也从这里得知 */
const turnFollowers = [];
export const onTurn = fn => turnFollowers.push(fn);

export function setupTableSounds() {
	if (installed) return;
	installed = true;
	const proto = lib.element.Player.prototype;
	wrap(proto, "$draw", (player, [num, init]) => init !== "nobroadcast" && soundDraw(player, num));
	wrap(proto, "$throw", (player, [cards]) => soundThrow(player, cards));
	wrap(proto, "$throwordered2", player => _status.event?.name === "judge" && playSound("judge", { pan: panOf(player) }));
	wrap(proto, "$gain2", (player, [cards]) => playSound("gain", { gain: player === game.me ? 1 : 0.7, pan: panOf(player), rate: countOf(cards) > 1 ? 0.94 : 1 }));
	wrap(proto, "$give", (player, [, target]) => playSound("gain", { gain: player === game.me || target === game.me ? 1 : 0.7, pan: panOf(get.itemtype(target) === "player" ? target : player) }));
	wrap(proto, "addJudge", player => playSound("seal", { pan: panOf(player), delay: 0.12 }));
	wrap(proto, "dying", player => player.hp <= 0 && playSound("dying", { pan: panOf(player), delay: 0.25 }));
	wrap(proto, "phaseZhunbei", player => {
		if (player !== game.me) playSound("turn", { pan: panOf(player) });
		for (const fn of turnFollowers) fn(player);
	});
}
