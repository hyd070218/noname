/**
 * @fileoverview 牌桌上“有反应”的那一下：挨打时整张武将牌一震、发红；勾玉掉一颗飞出去、回一颗弹进来；轮到自己时亮出横幅
 * @description
 * 只在事情发生的那一刻放一段一次性的动画（transform / opacity，走合成层），平时不占任何开销。
 * 位置只在开始时量一次；对局结束、弹层盖着牌桌时不放。
 */
import { lib, game, ui, get, _status } from "noname";
import { PLUS_KEYS } from "../keys.js";
import { h } from "../dom.js";
import { onTurn } from "./tableSounds.js";

let installed = false;

const strong = () => lib.config[PLUS_KEYS.fx] !== "off";
const covered = () => _status.over || !!document.querySelector(".plus-lobby-overlay:not(.closing), .plus-result.shown");
const active = () => strong() && !covered() && !document.hidden;

/** 放完就拿走的小装饰 */
function flash(parent, className, keyframes, options) {
	const node = parent?.appendChild(h(className));
	if (!node) return null;
	const anim = node.animate(keyframes, { fill: "both", ...options });
	anim.onfinish = anim.oncancel = () => node.remove();
	return node;
}

/* ---------------- 挨打 ---------------- */

/** 牌越疼震得越开；属性伤害按属性着色 */
export function hitSeat(player, kind, num = 1) {
	if (!active() || !player?.isConnected) return;
	const far = Math.min(9, 4 + num * 1.6);
	player.animate([{ translate: "0 0" }, { translate: `${far}px ${-far * 0.4}px`, offset: 0.16 }, { translate: `${-far * 0.8}px ${far * 0.35}px`, offset: 0.38 }, { translate: `${far * 0.45}px ${-far * 0.15}px`, offset: 0.62 }, { translate: `${-far * 0.2}px 0`, offset: 0.82 }, { translate: "0 0" }], { duration: 300, easing: "ease-out" });
	flash(player.querySelector(":scope > .plus-seat-fx"), `div.plus-hit.${kind}`, { opacity: [0, 1, 0.75, 0], offset: [0, 0.12, 0.45, 1] }, { duration: 520, easing: "ease-out" });
}

/* ---------------- 勾玉 ---------------- */

const gemsOf = player => [...(player.node?.hp?.children ?? [])];
const litOf = player => gemsOf(player).map(node => !node.classList.contains("lost"));

/** 掉的那颗在原处炸开成一圈红光 */
function burst(player, gem, index) {
	const box = player.node.hpWrap;
	if (!box?.offsetHeight) return;
	const zoom = game.documentZoom || 1;
	const a = box.getBoundingClientRect();
	const b = gem.getBoundingClientRect();
	const node = flash(box, "div.plus-gem-burst", { opacity: [1, 0.9, 0], transform: ["scale(0.9)", "scale(1.7)", "scale(2.6)"] }, { duration: 460, delay: index * 60, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" });
	node.style.left = `${(b.left - a.left) / zoom}px`;
	node.style.top = `${(b.top - a.top) / zoom}px`;
	node.style.width = `${b.width / zoom}px`;
	node.style.height = `${b.height / zoom}px`;
}

const POP_IN = { transform: ["scale(0.2)", "scale(1.75)", "scale(0.9)", "scale(1)"], offset: [0, 0.45, 0.75, 1] };
const THUMP = { transform: ["scale(1)", "scale(1.45)", "scale(0.94)", "scale(1)"], offset: [0, 0.3, 0.7, 1] };

function onHp(player, before, lit) {
	const gems = gemsOf(player);
	// 体力上限多的武将写成数字：数字跳一下
	if (player.node.hp.classList.contains("textstyle")) {
		player.node.hp.animate(THUMP, { duration: 380, easing: "ease-out" });
		return;
	}
	if (gems.length !== before.length) return;
	const lost = gems.filter((_, i) => before[i] && !lit[i]);
	const back = gems.filter((_, i) => !before[i] && lit[i]);
	lost.forEach((gem, i) => burst(player, gem, i));
	back.forEach((gem, i) => gem.animate(POP_IN, { duration: 420, delay: i * 70, easing: "ease-out", fill: "backwards" }));
}

function watchHp(proto) {
	const original = proto.$update;
	if (typeof original !== "function" || original._plusPulse) return;
	const wrapped = function (...args) {
		const hp = this.hp;
		const known = this._plusHp;
		this._plusHp = hp;
		// $update 调得很勤，体力没变就什么也不多做
		if (known === undefined || known === hp || !active() || !_status.gameStarted) return original.apply(this, args);
		const before = litOf(this);
		const result = original.apply(this, args);
		try {
			onHp(this, before, litOf(this));
		} catch {
			/* 只是装饰 */
		}
		return result;
	};
	Object.assign(wrapped, original, { _plusPulse: true });
	proto.$update = wrapped;
}

/* ---------------- 轮到自己 ---------------- */

function showTurn(player) {
	if (player !== game.me || !active() || _status.auto) return;
	ui.arena.querySelector(":scope > .plus-turn")?.remove();
	const node = h("div.plus-turn", null, [h("i.plus-turn-ink"), h("i.plus-turn-line"), h("i.plus-turn-line.low"), h("b", { text: "你的回合" }), h("i.plus-turn-shine")]);
	node.addEventListener("animationend", e => e.target === node && node.remove());
	ui.arena.appendChild(node);
	setTimeout(() => node.remove(), 1800);
}

/* ---------------- 安装 ---------------- */

export function setupPulse() {
	if (installed) return;
	installed = true;
	const proto = lib.element.Player.prototype;
	watchHp(proto);
	onTurn(showTurn);
}

export const kindOfDamage = event => {
	const natures = get.natureList?.(event?.nature) ?? String(event?.nature || "").split(lib.natureSeparator || "|");
	return ["fire", "thunder", "ice"].find(kind => natures.includes(kind)) || "normal";
};
