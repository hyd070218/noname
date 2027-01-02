/**
 * @fileoverview 出牌提示：出牌阶段在「确定」左边多一个「提示」，替玩家把这会儿最值得出的牌和目标选好
 * @description
 * 怎么算“最值得”用的是本体自己的出牌判断（托管时也是它），这里只让它选到“可以按确定”为止，按不按由玩家决定；
 * 再点一次换下一个主意。没有好牌可出时直说。快捷键 H。
 */
import { ai, game, get, ui, _status } from "noname";
import { playSound } from "./audio.js";
import { deselectAll, onControlsSync } from "./controls.js";
import { h, toast } from "./dom.js";
import { quietly } from "./selection.js";

/** 一次最多试几个主意 */
const TRIES = 12;

let installed = false;
let key = null;
/** 这一轮已经提示过的牌、技能：再点就换别的 */
let told = { event: null, hand: 0, list: [] };

const fits = event => event?.name === "chooseToUse" && event.type === "phase" && event.isMine?.() && !_status.auto && !_status.connectMode;

/** 选着的是哪张牌、哪个技能 */
const ideaOf = event => event.skill || ui.selected.cards[0] || null;

/** 让本体选一遍（跳过 skip 里的主意）；选到能按「确定」就返回 true */
function think(event, skip) {
	const worth = (item, all) => (skip.has(item) ? -1 : event.ai1(item, all));
	if (!ai.basic.chooseCard(worth)) return false;
	if (!ideaOf(event)) return false;
	return !!ai.basic.chooseTarget(event.ai2) && (!event.filterOk || !!event.filterOk());
}

const reset = event => {
	if (event.skill) ui.click.cancel();
	else {
		game.uncheck();
		game.check();
	}
};

export function giveHint() {
	const event = _status.event;
	if (!fits(event) || _status.paused2) return false;
	const hand = game.me.countCards("hes");
	if (told.event !== event || told.hand !== hand) told = { event, hand, list: [] };
	const skip = new Set(told.list);
	let done = false;
	try {
		quietly(event, false, () => {
			reset(event);
			for (let i = 0; i < TRIES && !done; i++) {
				done = think(event, skip);
				if (done) break;
				const idea = ideaOf(event);
				if (!idea) break;
				skip.add(idea);
				const source = typeof idea === "string" && get.info(idea)?.sourceSkill;
				if (source) skip.add(source);
				reset(event);
			}
		});
	} catch (e) {
		console.warn("[十周年UI·体验增强] 出牌提示没算出来：", e);
		done = false;
	}
	if (done) {
		told.list.push(ideaOf(event));
		for (const card of ui.selected.cards) card.updateTransform?.(true);
		quietly(event, false, () => game.check());
		playSound("aim");
		return true;
	}
	const more = told.list.length > 0;
	told.list = [];
	deselectAll();
	toast(more ? "没有别的好主意了" : "没有特别值得出的牌，可以结束回合", { duration: 1600 });
	playSound("drop");
	return true;
}

/** 十周年UI 每次询问都重建确认条，跟着补上 */
function placeKey() {
	const bar = ui.confirm;
	if (!bar?.isConnected || bar.classList.contains("closing") || !fits(_status.event)) {
		key?.remove();
		return;
	}
	key ??= h("div.control.plus-hint-key", {
		text: "提示",
		title: "替我选好该出的牌（H），再点换一个",
		onclick: e => {
			e.stopPropagation();
			giveHint();
		},
	});
	if (key.parentNode !== bar) bar.prepend(key);
}

export function setupHint() {
	if (installed) return;
	installed = true;
	onControlsSync(placeKey);
}
