/**
 * 十周年体验增强 - 座位：官方实机的大小与排布、“某某思考中”
 *
 * 样式在 src/styles/plus-seat.css。这里只做两件事：
 * 1. 按牌桌大小算座位的缩放（八人局右侧要竖着放下三个人，窗口矮了自动收一点）；
 * 2. 十周年UI 给正在想的人挂计时条时，写明他在想什么（恃才思考中、无懈思考中……）。
 */
import { lib, game, ui, get, _status } from "noname";
import { layoutDeck } from "./deck.js";
import { h } from "./dom.js";

/** 座位原始尺寸与官方比例：1280×720 的画布上武将牌是 143×198 */
const SEAT_W = 130;
const SEAT_H = 180;
const BEST = 1.1;
const LEAST = 0.62;
/** 顶排相邻两人中心的距离（占牌桌宽度的比例），与样式里的位置对应 */
const TOP_SPACING = { 3: 0.35, 4: 0.3, 5: 0.3, 6: 0.22, 7: 0.24, 8: 0.2 };
/** 左侧势力条伸出立绘的宽度、相邻座位至少留的空、座次牌与徽记占的高度 */
const CAMP_OUT = 21;
const GAP_X = 26;
const GAP_Y = 26;
const FOOT = 16;

let scaleInstalled = false;
let stateTimer = 0;

export function updateSeatScale() {
	const arena = ui.arena;
	if (!arena) return;
	const on = arena.dataset.layout === "nova" && document.body.classList.contains("dui-plus-hud");
	let scale = 1;
	if (on) {
		const count = Number(arena.dataset.number);
		const width = arena.offsetWidth;
		const height = arena.offsetHeight;
		scale = Math.min(BEST, (BEST * height) / 668);
		if (TOP_SPACING[count]) scale = Math.min(scale, (TOP_SPACING[count] * width - GAP_X) / (SEAT_W + CAMP_OUT));
		// 七、八人局：角上、第二排、自己（或空出来的角落）竖着排三个
		if (count >= 7) scale = Math.min(scale, (height - FOOT - 2 - GAP_Y * 2) / (SEAT_H * 3));
		scale = Math.max(LEAST, scale);
	}
	scale = Math.round(scale * 100) / 100;
	if (arena.style.getPropertyValue("--plus-seat-scale") !== String(scale)) arena.style.setProperty("--plus-seat-scale", String(scale));
	arena.classList.toggle("plus-seat-scaled", on);
	// 自己的武将牌大小变了，技能键、手牌区跟着重排
	layoutDeck();
}

function installSeatScale() {
	if (scaleInstalled || !ui.arena) return;
	scaleInstalled = true;
	let timer = 0;
	const schedule = () => {
		clearTimeout(timer);
		timer = setTimeout(updateSeatScale, 60);
	};
	window.addEventListener("resize", schedule);
	lib.onresize?.push?.(schedule);
	new MutationObserver(schedule).observe(ui.arena, { attributes: true, attributeFilter: ["data-number", "data-layout"] });
	updateSeatScale();
}

/* ---------------- 正在想什么 ---------------- */

const NATIVE = { phaseUse: "出牌", phaseDiscard: "弃牌" };

/** 从眼前这一步往上找：先看是不是无懈（无懈是所有人一起想的，不管这一刻问到谁），再看是哪个技能在问、哪个阶段 */
function thinkingAbout(player) {
	let event = _status.event;
	for (let up = event, i = 0; up && i < 6; i++, up = up.parent) if (up.type === "wuxie" || up.name === "_wuxie") return "无懈";
	if (event?.player !== player) return _status.currentPhase === player ? "出牌" : "";
	for (let i = 0; event && i < 8; i++, event = event.parent) {
		const name = event.name;
		if (NATIVE[name]) return event.player === player ? NATIVE[name] : "响应";
		if (name === "dying" || name === "_save") return "求桃";
		if (event.skill && typeof event.skill === "string" && lib.translate[event.skill] && !event.skill.startsWith("_")) return get.translation(event.skill);
		if (lib.skill[name]?.trigger && lib.translate[name] && !name.startsWith("_")) return get.translation(name);
	}
	return "";
}

function refreshStates() {
	const seats = ui.arena?.querySelectorAll(":scope > .player");
	if (!seats) return;
	for (const player of seats) {
		// 手牌多过体力，到弃牌阶段要弃：手牌数染成朱红
		const over = !player.classList.contains("dead") && player.countCards?.("h") > Math.max(player.hp, 0);
		if (player.classList.contains("plus-over-limit") !== over) player.classList.toggle("plus-over-limit", over);
		const busy = player !== game.me && !!player.querySelector(":scope > :is(.timeai, .timePhase)");
		if (player.classList.contains("plus-thinking") !== busy) player.classList.toggle("plus-thinking", busy);
		const node = player.querySelector(":scope > .plus-seat-state");
		if (!busy) {
			// 上一次在想的事不留到下一次
			if (node?.dataset.plusAbout) delete node.dataset.plusAbout;
			continue;
		}
		const about = thinkingAbout(player);
		if (node && about && node.dataset.plusAbout !== about) node.dataset.plusAbout = about;
	}
}

/* ---------------- 座次牌、装饰层 ---------------- */

/** 追加在最后，便于用兄弟选择器读取势力 */
export function decorateSeat(player, rarity) {
	if (!player || !player.classList?.contains("player")) return;
	if (rarity) player.dataset.plusRarity = rarity;
	if (!player.querySelector(":scope > .plus-seat-fx")) player.appendChild(h("div.plus-seat-fx"));
	// 选目标反馈层：可选目标四角金色括框、已选目标朱红准星（不裁切，可略超出卡面）
	if (!player.querySelector(":scope > .plus-seat-aim")) player.appendChild(h("div.plus-seat-aim"));
	// 计时细条上的“某某思考中”
	if (!player.querySelector(":scope > .plus-seat-state")) player.appendChild(h("div.plus-seat-state"));
}

export function setupSeat() {
	installSeatScale();
	if (!stateTimer) stateTimer = setInterval(refreshStates, 200);
}
