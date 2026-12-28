/**
 * @fileoverview 自己这一片：手牌、技能键、「整理」、手牌数、装备栏的大小和位置
 * @description
 * 原来手牌按窗口高度的 18% 算，手机横屏（画布高 500）上只有 90 高，技能键反而另外放大过：键比牌还宽，牌小得看不清。
 * 这里按同一套算法给手机、平板、电脑排：
 * - 手牌：画布高 500 时约 120，高 720 时约 138，矮屏上占得更多，指头点得准、字看得清；
 * - 技能键：一列 124～132 宽，两个一排，紧挨着自己的武将牌；底下一行是「整理」和手牌数，左右各半；
 * - 手牌区：左边让出装备栏、右边让出技能列，剩下的全给手牌；
 * - 按钮、倒计时、提示条跟着手牌往上让，提起来的牌不会顶到「确定」。
 * 尺寸算好以后写成 #arena 上的 CSS 变量，样式在 plus-deck.css（全部挂在 body.plus-deck 下）。只在窗口、座位大小变化时算一次。
 */
import { lib, game, ui } from "noname";
import { playSound } from "./audio.js";
import { h } from "./dom.js";
import { LIFT } from "./hand/hand.js";
import { remeasureControlBar } from "./theme.js";

/** 牌桌上沿让给顶栏的高度（plus-official.css） */
const TOPBAR = 52;
/** 画布矮过这个数按手机横屏排 */
const SHORT = 600;
/** 画布窄过这个数，装备栏收一点，给手牌腾地方 */
const NARROW = 1180;
/** 顶排武将牌的下沿离牌桌上沿：2px + 180px × 座位缩放 + 座次字 */
const TOP_ROW = scale => 2 + 180 * scale + 15;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * 纯计算
 * @param {{ w: number, h: number, seat: number, ratio?: number }} o - 牌桌宽高（不含顶栏）、座位缩放、玩家自己调过的手牌大小
 */
export function deckGeometry({ w, h: height, seat, ratio = 1 }) {
	const canvas = height + TOPBAR;
	const short = canvas < SHORT;
	const narrow = w < NARROW;
	const bottom = short ? 6 : 8;
	const card = Math.round(clamp((120 + (canvas - 500) * 0.082) * ratio, 84, 150));
	const side = Math.round(15 + 150 * seat);
	const column = narrow ? 124 : 132;
	const key = short ? 35 : 29;
	const row = short ? 32 : 29;
	const gearLeft = narrow ? 6 : 14;
	const gear = narrow ? 140 : 148;
	const controls = bottom + card + LIFT + (short ? 0 : 2);
	const button = short ? 40 : 42;
	const countdown = controls + button + (short ? 9 : 12);
	const bar = countdown + (short ? 10 : 12);
	const barHeight = short ? 30 : 34;
	// 打出去的牌原来摆在牌桌正中：提示条占上来以后往上让，但不盖到顶排武将
	const thrown = canvas * 0.07;
	const need = bar + barHeight + 6 + thrown - height / 2;
	const room = height / 2 - thrown - TOP_ROW(seat) + 4;
	const up = Math.round(clamp(need, 0, Math.max(0, room)));
	return { short, bottom, card, side, column, key, row, gearLeft, gear, controls, button, countdown, bar, barHeight, up, thrown: Math.round(thrown) };
}

let now = null;
/** 眼下的排法；没接管时为 null */
export const deck = () => now;

/** 「官方牌桌风格」和「局内十周年 HUD」都开着才接管；这两个开关先改 body 的类名再叫我们 */
const wanted = () => {
	const { classList, dataset } = document.body;
	return dataset.style === "on" && classList.contains("dui-plus-theme") && classList.contains("dui-plus-hud") && ui.arena.dataset.layout === "nova" && !game.chess;
};

const setVar = (name, value) => {
	const text = typeof value === "number" ? `${value}px` : value;
	if (ui.arena.style.getPropertyValue(name) !== text) ui.arena.style.setProperty(name, text);
};

/** 十周年UI「手牌大小」一项（默认 0.18）玩家改过的话照样算数 */
const userRatio = () => {
	const value = Number.parseFloat(lib.config.extension_十周年UI_cardScale);
	return value > 0 ? clamp(value / 0.18, 0.6, 1.5) : 1;
};

/** 重新算一遍并写回；窗口、座位大小、开关变化时调用 */
export function layoutDeck() {
	const arena = ui.arena;
	if (!arena) return;
	const on = wanted();
	document.body.classList.toggle("plus-deck", on);
	const before = now;
	if (!on) {
		now = null;
		if (before) window.decadeUI?.layout?.resize?.();
		return;
	}
	const w = arena.offsetWidth;
	const height = arena.offsetHeight;
	if (!w || !height) return;
	const next = deckGeometry({ w, h: height, seat: Number.parseFloat(arena.style.getPropertyValue("--plus-seat-scale")) || 1, ratio: userRatio() });
	arena.classList.toggle("plus-short", next.short);
	setVar("--deck-bottom", next.bottom);
	setVar("--deck-card", next.card);
	setVar("--deck-side", next.side);
	setVar("--deck-col", next.column);
	setVar("--deck-key", next.key);
	setVar("--deck-row", next.row);
	setVar("--deck-gear-left", next.gearLeft);
	setVar("--deck-gear", next.gear);
	setVar("--deck-controls", next.controls);
	setVar("--deck-button", next.button);
	setVar("--deck-tip", next.barHeight);
	setVar("--deck-up", next.up);
	now = next;
	sizeHand();
	if (before && JSON.stringify(before) === JSON.stringify(next)) return;
	// 先按一排按钮放好倒计时和提示条；眼下的按钮有两排的话，量过以后会再往上让
	setVar("--plus-countdown-bottom", next.countdown);
	setVar("--plus-bar-bottom", next.bar);
	remeasureControlBar();
	window.decadeUI?.layout?.invalidate?.();
}

/** 手牌区的高度：牌高 + 上面 30 给提起来的牌 */
function sizeHand() {
	const caches = window.decadeUI?.boundsCaches;
	if (caches?.hand) caches.hand.updated = false;
	if (now && ui.me) ui.me.style.height = `${now.card + 30}px`;
}

/** 手牌的缩放只在量手牌区时换掉；弹窗里的牌、打出去的牌仍按十周年UI 的比例 */
function hookBounds() {
	const hand = window.decadeUI?.boundsCaches?.hand;
	const layout = window.decadeUI?.layout;
	if (!hand || hand._plusDeck || typeof layout?.resize !== "function") return;
	hand._plusDeck = true;
	const measure = hand.updateBefore;
	hand.updateBefore = function (...args) {
		measure?.apply(this, args);
		if (now && this.cardHeight) this.cardScale = Math.min(1, now.card / this.cardHeight);
	};
	const resize = layout.resize;
	const wrapped = function (...args) {
		const result = resize.apply(this, args);
		layoutDeck();
		return result;
	};
	// 别的模块按这个标记判断自己包过没有
	Object.assign(wrapped, resize);
	layout.resize = wrapped;
}

/* ---------------- 「整理」 ---------------- */

let sortKey = null;
let sortHand = () => {};

/** 十周年UI 的「整理」是挂在 body 上的一张图，手机上还是另一张：藏起来，换成和手牌数一套的键 */
function buildSortKey() {
	if (sortKey?.isConnected || !ui.arena) return;
	sortKey = h("div.plus-sort", { title: "按牌名、花色、点数排好" }, [h("i"), h("span", { text: "整理" })]);
	// 牌桌空白处点一下会取消选择，这里点了不能往外传
	for (const type of ["mousedown", "mouseup", "touchstart", "touchend"]) sortKey.addEventListener(type, e => e.stopPropagation(), { passive: true });
	sortKey.addEventListener("click", e => {
		e.stopPropagation();
		if (sortKey.classList.contains("off")) return;
		playSound("card");
		sortHand();
	});
	ui.arena.appendChild(sortKey);
	setInterval(syncSortKey, 400);
	syncSortKey();
}

function syncSortKey() {
	const count = ui.handcards1?.childElementCount ?? 0;
	const off = count < 2 || !!game.me?.hasSkillTag?.("noSortCard");
	if (sortKey.classList.contains("off") !== off) sortKey.classList.toggle("off", off);
}

/** @param {{ onSort: () => void }} options */
export function setupDeck({ onSort }) {
	sortHand = onSort;
	hookBounds();
	buildSortKey();
	layoutDeck();
}
