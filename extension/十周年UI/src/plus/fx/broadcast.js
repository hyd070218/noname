/**
 * @fileoverview 技能播报：发动技能时不再把技能名盖在武将脸上
 * @description
 * 对照官方《三国杀十周年》牌桌：技能名写在牌桌中央上方的一行字里（“唐姬 发动了 节烈”），武将卡面只亮一圈金框。
 * - 技能（本体 Player.prototype.trySkillAnimate 里弹出的字）→ 中央播报；接连发动时最多两行，旧的往上让一行；
 *   限定技、觉醒技、使命技用带小半身像的加宽条幅；
 * - 其它弹字（判定生效、拼点胜负、质疑、选了哪一项……）→ 座位外沿的一块小牌：顶排在卡下方，两侧在靠牌桌中间的一侧，
 *   自己在卡上方，都不压立绘；
 * - 「回合开始」「弃牌阶段」这类流程提示不再弹：当前行动角色本来就有流光框和阶段小字。
 * 十周年UI 的 $damagepop 照常执行（录像、联机广播都在里面），只把它随后建的那块浮层换成这里的。
 * 位置只在出现那一刻读一次；动画只动 translate / scale / opacity。
 */
import { lib, game, ui, get } from "noname";
import { deck } from "../deck.js";
import { h, plain, setCharacterImage } from "../dom.js";
import { plusOn } from "../keys.js";

const MAX_ROWS = 2;
const ROW_H = 38;
const GRAND_H = 74;
const LIFE = 1900;
const GRAND_LIFE = 2300;
/** 流程提示，牌桌上已经有别的方式表示 */
const SKIP = new Set(["回合开始", "弃牌阶段"]);
/** 播报条下沿比牌桌正中高这么多：打出去的牌摆在正中，紧贴在它们上面 */
const ABOVE_CENTER = 59;

let box = null;
/** @type {Array<{ node: HTMLElement, key: string, grand: boolean, timer: number, times: number }>} */
let rows = [];
/** 正在执行 trySkillAnimate 的技能，$damagepop 用它区分“技能名”和其它弹字 */
let casting = null;
/** @type {WeakMap<object, HTMLElement[]>} */
const tags = new WeakMap();

const enabled = () => plusOn(lib, "theme");
const isGrand = skill => {
	const info = lib.skill[skill];
	return !!(info && (info.limited || info.juexingji || info.dutySkill));
};

/* ---------------- 中央播报 ---------------- */

const heightOf = row => (row.grand ? GRAND_H : ROW_H) + 4;

/** 最新的一行贴着下沿，旧的依次往上 */
function layout() {
	let y = 0;
	for (const row of [...rows].reverse()) {
		y -= heightOf(row);
		row.node.style.translate = `0 ${y}px`;
	}
}

/** 牌桌中间摊着弹窗时挪到弹窗上沿之上，不压标题和选项 */
export function settleCast() {
	if (!box || !rows.length) return;
	const need = rows.reduce((sum, row) => sum + heightOf(row), 0);
	const zoom = game.documentZoom || 1;
	const arena = ui.arena.getBoundingClientRect();
	const base = arena.top;
	const plan = deck();
	const center = arena.height / zoom / 2 - (plan?.up ?? 0);
	// 手机横屏上牌和顶排武将之间没有空，改成盖在牌的下半截（那里只有画）：牌名点数看得见，也不压武将
	let bottom = plan?.short ? center + plan.thrown : center - ABOVE_CENTER;
	for (const dialog of document.querySelectorAll("#arena > .dialog:not(.hidden):not(.removing):not(.prompt)")) {
		const rect = dialog.getBoundingClientRect();
		if (!rect.height) continue;
		const from = (rect.top - base) / zoom;
		const to = (rect.bottom - base) / zoom;
		if (from < bottom && to > bottom - need) bottom = Math.max(need - 8, from - 4);
	}
	box.style.top = `${Math.round(bottom)}px`;
}

function dropRow(row) {
	const index = rows.indexOf(row);
	if (index < 0) return;
	rows.splice(index, 1);
	clearTimeout(row.timer);
	row.node.classList.add("leaving");
	setTimeout(() => row.node.remove(), 260);
	layout();
}

function arm(row) {
	clearTimeout(row.timer);
	row.timer = setTimeout(dropRow, row.grand ? GRAND_LIFE : LIFE, row);
}

/**
 * 中央播报一次技能发动
 * @param {object} player
 * @param {string} text - 技能名（纯文字）
 * @param {{ grand?: boolean }} [options]
 */
export function announce(player, text, { grand = false } = {}) {
	if (!ui.arena || !text) return;
	if (!box?.isConnected) {
		box = h("div.plus-cast");
		ui.arena.appendChild(box);
		rows = [];
	}
	const who = plain(get.translation(player.name1 || player.name) || "") || get.translation(player);
	const key = `${player.playerid}|${text}`;
	const same = rows.find(row => row.key === key);
	if (same) {
		// 同一个人短时间里反复发动同一个技能：原来那行记次数，不刷屏
		same.times++;
		const count = same.node.querySelector(".plus-cast-times") ?? same.node.querySelector(".plus-cast-line").appendChild(h("i.plus-cast-times"));
		count.textContent = `×${same.times}`;
		arm(same);
		return;
	}
	const mine = player === game.me;
	const line = h("div.plus-cast-line", null, [h("b", { text: mine ? "你" : who }), h("span", { text: "发动了" }), h("em", { text })]);
	const node = h(`div.plus-cast-row${grand ? ".grand" : ""}${mine ? ".mine" : ""}`, { dataset: { group: player.group || "" } }, [h("div.plus-cast-ink"), grand ? setCharacterImage(h("div.plus-cast-img"), player.name1 || player.name) : null, line]);
	const row = { node, key, grand, timer: 0, times: 1 };
	// 大条幅占两行高，出来时把旧的都收掉
	while (rows.length >= (grand || deck()?.short ? 1 : MAX_ROWS)) dropRow(rows[0]);
	rows.push(row);
	layout();
	box.appendChild(node);
	settleCast();
	arm(row);
}

/** 发动者卡面外圈亮一下金框，告诉你是谁发动的 */
function seatPulse(player) {
	if (!player.isConnected) return;
	const ring = h("div.plus-cast-ring");
	player.appendChild(ring);
	setTimeout(() => ring.remove(), 900);
}

/* ---------------- 座位外沿的小牌 ---------------- */

const TAG_GAP = 30;

/**
 * 座位外沿写一小块字，不压立绘
 * @param {object} player
 * @param {string} text
 * @param {string} [nature] - 本体的配色名：fire 红、wood 绿，其余鎏金
 */
export function seatTag(player, text, nature) {
	if (!ui.arena || !player.isConnected || !text) return;
	const zoom = game.documentZoom || 1;
	const arena = ui.arena.getBoundingClientRect();
	const seat = player.getBoundingClientRect();
	const left = (seat.left - arena.left) / zoom;
	const top = (seat.top - arena.top) / zoom;
	const width = seat.width / zoom;
	const height = seat.height / zoom;
	const arenaW = arena.width / zoom;
	const arenaH = arena.height / zoom;
	const node = h("div.plus-seat-tag", {
		text,
		dataset: {
			tone: nature === "fire" ? "bad" : nature === "wood" ? "good" : "",
		},
	});
	const alive = (tags.get(player) ?? []).filter(item => item.isConnected);
	const offset = alive.length * TAG_GAP;
	let side;
	if (top > arenaH * 0.55) {
		side = "up";
		node.style.left = `${left + width / 2}px`;
		node.style.top = `${top - 46 - offset}px`;
	} else if (left < arenaW * 0.12) {
		side = "right";
		node.style.left = `${left + width + 12}px`;
		node.style.top = `${top + height / 2 - 14 + offset}px`;
	} else if (left + width > arenaW * 0.9) {
		side = "left";
		node.style.left = `${left - 24}px`;
		node.style.top = `${top + height / 2 - 14 + offset}px`;
	} else {
		side = "down";
		node.style.left = `${left + width / 2}px`;
		node.style.top = `${top + height + 20 + offset}px`;
	}
	node.dataset.side = side;
	tags.set(player, [...alive, node]);
	ui.arena.appendChild(node);
	setTimeout(() => node.remove(), 1500);
}

/* ---------------- 接管弹字 ---------------- */

/**
 * 十周年UI 刚在牌桌上建好弹字浮层（盖在立绘正中），换成播报或小牌
 * @param {object} player
 * @param {string} nature
 * @param {boolean} silent - 结算大屏、大厅盖着时什么都不弹
 */
export function replacePopup(player, nature, silent) {
	if (!enabled()) return;
	const popup = ui.arena?.lastElementChild;
	if (!popup?.classList.contains("skill-popup")) return;
	const text = popup.textContent.trim();
	popup.remove();
	if (silent || !text || SKIP.has(text)) return;
	if (casting?.player === player) {
		announce(player, text, { grand: isGrand(casting.skill) });
		seatPulse(player);
	} else seatTag(player, text, nature);
}

let installed = false;
export function setupBroadcast() {
	if (installed) return;
	installed = true;
	const proto = lib.element.Player.prototype;
	const original = proto.trySkillAnimate;
	if (typeof original !== "function") return;
	proto.trySkillAnimate = function (name, ...rest) {
		const outer = casting;
		casting = { player: this, skill: name };
		try {
			return original.call(this, name, ...rest);
		} finally {
			casting = outer;
		}
	};
}
