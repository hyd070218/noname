/**
 * @fileoverview 打击特效挂载：包装 Player 原型上的表现层方法（与十周年UI自身的做法一致）
 * @description
 * 只包装纯表现方法（$damage / $damagepop / $die / addLink / logSkill / useCard 返回后），先执行原方法再追加特效，
 * 特效内任何异常都被吞掉，绝不影响结算。所有画面效果走 fx/stage.js 的独立画布或 transform/opacity 动画。
 */
import { lib, game, ui, get, _status } from "noname";
import { onControlsSync } from "../controls.js";
import { h, setCharacterImage } from "../dom.js";
import { isAsking } from "../guide.js";
import { PLUS_KEYS } from "../keys.js";
import { playSound } from "../audio.js";
import { seriesOf } from "../roster.js";
import { skillName } from "../skilltext.js";
import { rectOf } from "./stage.js";
import { slash, bagua, chainLock, runeRing, armorBreak, goldRing, flames } from "./effects.js";

const LEVELS = { off: 0, low: 1, mid: 2, high: 3 };
const level = () => LEVELS[lib.config[PLUS_KEYS.fx]] ?? 2;

const STREAK_TITLES = ["一破·卧龙出山", "双连·一战成名", "三连·举世皆惊", "四连·天下无双", "五连·万夫莫敌", "六连·诛天灭地", "七连·横扫千军"];

/** @type {WeakMap<object, number>} */
const kills = new WeakMap();
export const getKillCount = player => kills.get(player) || 0;

const safe = fn => {
	try {
		fn();
	} catch (e) {
		console.warn("[十周年UI·体验增强] 特效异常（已忽略，不影响结算）：", e);
	}
};

const isPlayer = p => get.itemtype(p) === "player";

/** 当对局已结束、大厅/结算大屏/系统设置/确认框处于前台时抑制特效，防止叠在弹层之上 */
function isFxSuppressed() {
	if (_status.over) return true;
	if (ui.menuContainer && !ui.menuContainer.classList.contains("hidden")) return true;
	if (document.querySelector(".plus-lobby-overlay:not(.closing), .plus-result.shown, .plus-ingame-layer, .plus-sys-layer, .plus-confirm-mask.show")) return true;
	return false;
}

/** 牌桌中间正摊着弹窗等我选 */
function isChoosing() {
	const event = _status.event;
	const dialog = isAsking(event) ? event.dialog : null;
	return !!dialog?.isConnected && !dialog.classList.contains("prompt") && !dialog.classList.contains("hidden");
}

/** 弹窗摊出来等我选时，连杀大字和技能横幅马上淡出：它们叠在弹窗上，会把选项盖住一两秒 */
function clearTitles() {
	if (!isChoosing()) return;
	for (const node of document.querySelectorAll(".plus-streak:not(.plus-fx-gone), .plus-banner:not(.plus-fx-gone)")) {
		node.classList.add("plus-fx-gone");
		node.animate({ opacity: 0 }, { duration: 160, fill: "forwards" }).onfinish = () => node.remove();
	}
}

/* ---------------- 浮字 ---------------- */
function floatText(player, text, kind) {
	if (isFxSuppressed()) return;
	const rect = rectOf(player);
	if (!rect) return;
	const node = h(`div.plus-float.${kind}`, { text });
	node.style.left = `${rect.x}px`;
	node.style.top = `${rect.y}px`;
	document.documentElement.appendChild(node);
	node.addEventListener("animationend", () => node.remove(), { once: true });
	setTimeout(() => node.remove(), 2000);
}

/* ---------------- 震屏（120ms，transform 合成层） ---------------- */
let shaking = false;
function shake(strength = 6) {
	if (shaking || !ui.window?.animate) return;
	shaking = true;
	const s = strength;
	const anim = ui.window.animate([{ translate: "0 0" }, { translate: `${-s}px ${s / 2}px` }, { translate: `${s}px ${-s / 2}px` }, { translate: `${-s / 2}px ${s / 3}px` }, { translate: "0 0" }], { duration: 120, easing: "linear" });
	anim.onfinish = anim.oncancel = () => (shaking = false);
}

/* ---------------- 伤害：刀光 / 雷火 / 护甲碎裂 / 重击震屏 ---------------- */
function onDamage(player, source) {
	const L = level();
	if (!L || isFxSuppressed()) return;
	const rect = rectOf(player);
	if (!rect) return;
	const evt = _status.event?.name === "damage" ? _status.event : null;
	const natures = String(evt?.nature || "").split(lib.natureSeparator || "|");
	const kind = natures.includes("fire") ? "fire" : natures.includes("thunder") ? "thunder" : natures.includes("ice") ? "ice" : "normal";
	if (isPlayer(source) || kind !== "normal") {
		slash(rect, kind, L);
		playSound(kind === "fire" ? "fire" : kind === "thunder" ? "thunder" : "slash");
	}
	const jiu = !!evt?.getParent?.("useCard")?.jiu;
	if (L >= 2 && ((evt?.num || 1) >= 2 || jiu)) {
		shake(jiu ? 7 : 5);
		playSound("impact");
	}
	if (player.hujia > 0 && !player.hasSkillTag?.("nohujia")) {
		armorBreak(rect);
		playSound("clang");
	}
}

/** 浮字：十周年UI 已对 ≥2 点伤害与回复播放数字动画，这里只补它不显示的部分，避免重复 */
/* ---------------- 技能名弹字 ---------------- */
/** 两行弹字之间隔多高 */
const POPUP_ROW = 46;
/** 座位 → 还在显示的技能名弹字，先弹的在前 */
const popups = new WeakMap();

/** 同一个人接连弹出几个技能名（“回合开始”紧跟着“权谋”），十周年UI 都写在同一处，字叠成一团：先弹的往上让一行 */
function stackPopups(player) {
	const node = ui.arena?.lastElementChild;
	if (!node?.classList.contains("skill-popup")) return;
	const alive = (popups.get(player) ?? []).filter(item => item.isConnected && !item.classList.contains("removing"));
	alive.forEach((item, i) => (item.style.translate = `0 ${-POPUP_ROW * (alive.length - i)}px`));
	popups.set(player, [...alive, node]);
	// 五个字以上（“青龙偃月刀”）按座位宽度缩小，不伸到旁边座位上
	const count = node.textContent.length;
	if (count > 4) node.style.fontSize = `${Math.max(20, Math.floor((parseFloat(node.style.width) * 1.15) / count) - 2)}px`;
}

function onDamagePop(player, num, nature) {
	if (typeof num === "string") return stackPopups(player);
	if (typeof num !== "number" || !num || !level() || isFxSuppressed()) return;
	const decadeNumbers = lib.config.extension_十周年UI_newDecadeStyle && lib.config.extension_十周年UI_newDecadeStyle !== "off";
	if (num < 0 && nature === "water") floatText(player, `失去 ${-num}`, "lose");
	else if (num < 0 && (num === -1 || !decadeNumbers)) floatText(player, String(num), "damage");
	else if (num > 0 && nature === "wood" && (!decadeNumbers || num > 9)) {
		floatText(player, `+${num}`, "heal");
		playSound("heal");
	}
	if (num > 0 && nature === "wood" && level() >= 2) {
		const rect = rectOf(player);
		if (rect) goldRing(rect.x, rect.y, rect.w * 0.6);
	}
}

/* ---------------- 连杀大字 ---------------- */
let streakBusy = 0;

/**
 * 全屏连杀大字（一破·卧龙出山 … 七连·横扫千军）
 * @param {object} source - 击杀者
 * @param {number} count - 本局第几次击杀
 */
export function showKillStreak(source, count) {
	const L = level();
	if (!L || !isPlayer(source) || isFxSuppressed()) return;
	const title = STREAK_TITLES[Math.min(count, STREAK_TITLES.length) - 1];
	const [head, tail] = title.split("·");
	const delay = Math.max(0, streakBusy - performance.now()) + 700;
	streakBusy = performance.now() + delay + 2200;
	setTimeout(
		() =>
			safe(() => {
				if (isFxSuppressed()) return;
				playSound("wardrum2");
				setTimeout(() => playSound("clang"), 260);
				if (isChoosing()) return;
				const dragon = `url("${window.decadeUIPath || `${lib.assetURL}extension/十周年UI/`}image/ui/frame/long_gold1.png")`;
				const node = h(`div.plus-streak.lv${Math.min(count, 7)}`, null, [h("div.plus-streak-ink"), h("div.plus-streak-dragon.left", { style: { backgroundImage: dragon } }), h("div.plus-streak-dragon.right", { style: { backgroundImage: dragon } }), h("div.plus-streak-who", { text: get.translation(source.name1 || source.name) }), h("div.plus-streak-head", { text: head }), h("div.plus-streak-tail", { text: tail })]);
				document.documentElement.appendChild(node);
				node.addEventListener("animationend", e => e.target === node && node.remove());
				setTimeout(() => node.remove(), 3000);
				if (L >= 2) goldRing(window.innerWidth / 2, window.innerHeight / 2, 260);
			}),
		delay
	);
}

function onKill(source, victim) {
	if (!isPlayer(source) || source === victim) return;
	const count = (kills.get(source) || 0) + 1;
	kills.set(source, count);
	showKillStreak(source, count);
}

/* ---------------- 技能横幅 ---------------- */
let bannerUntil = 0;
const bannerSeen = new Set();

function bannerAllowed(player, skill) {
	const L = level();
	if (L < 2 || !isPlayer(player) || typeof skill !== "string") return false;
	const info = lib.skill[skill];
	if (!info || skill.startsWith("_") || info.popup === false || info.skillAnimation || info.charlotte) return false;
	if (!lib.translate[skill]) return false;
	const owner = player.name1 || player.name;
	const special = info.limited || info.juexingji || info.zhuanhuanji || info.dutySkill;
	const series = seriesOf(owner);
	if (!special && !series) return false;
	if (!special && L < 3) {
		const key = `${player.playerid}|${skill}|${game.roundNumber}`;
		if (bannerSeen.has(key)) return false;
		bannerSeen.add(key);
	}
	return true;
}

/**
 * 技能横幅：侧边一条窄墨带 + 武将小半身像 + 金字技能名（第六期起不显示台词字幕，语音照常由本体播放）
 * @param {object} player
 * @param {string} skill
 */
export function showBanner(player, skill) {
	if (isFxSuppressed() || isChoosing()) return;
	const now = performance.now();
	if (now < bannerUntil) return;
	bannerUntil = now + 1500;
	const owner = player.name1 || player.name;
	const rect = rectOf(player);
	const side = rect && rect.x > window.innerWidth * 0.55 ? "right" : "left";
	const portrait = setCharacterImage(h("div.plus-banner-img"), owner);
	const series = seriesOf(owner);
	const node = h(`div.plus-banner.${side}`, { dataset: { group: player.group || "" } }, [h("div.plus-banner-ink"), portrait, h("div.plus-banner-text", null, [h("div.plus-banner-skill", { text: skillName(skill) }), h("div.plus-banner-who", { text: `${get.translation(owner)}${series ? ` · ${series}` : ""}` })])]);
	document.documentElement.appendChild(node);
	setTimeout(() => node.remove(), 2200);
}

function onSkill(player, name, targets) {
	const skill = Array.isArray(name) ? name[0] : name;
	if (typeof skill !== "string") return;
	const L = level();
	if (!L || isFxSuppressed()) return;
	if (skill.startsWith("mzy_chengpo")) {
		const list = (Array.isArray(targets) ? targets : isPlayer(targets) ? [targets] : []).filter(isPlayer);
		const self = rectOf(player);
		if (self) runeRing(self, { radius: Math.max(self.w, self.h) * 0.8, text: "惩魄领域", duration: 1300 });
		list.forEach((target, i) => {
			const rect = rectOf(target);
			if (rect) setTimeout(() => runeRing(rect, { text: "冥魄", duration: 1500 }), 150 + i * 120);
		});
		playSound("thunder");
	}
	if (bannerAllowed(player, skill)) showBanner(player, skill);
}

/* ---------------- 无懈 / 铁索 ---------------- */
function onUseCard(player, event) {
	const L = level();
	if (!L || !event?.card || isFxSuppressed()) return;
	const name = get.name(event.card, player);
	if (name === "wuxie") {
		const arena = rectOf(ui.arena);
		if (arena) bagua(arena.x, arena.y - arena.h * 0.08, Math.min(arena.w, arena.h) * 0.2, L);
		playSound("chime");
	} else if (name === "jiu" && L >= 2) {
		const rect = rectOf(player);
		if (rect) flames(rect, 1);
	}
}

function onLink(player) {
	if (!level() || !_status.gameStarted || isFxSuppressed()) return;
	const rect = rectOf(player);
	if (rect) chainLock(rect);
	playSound("chain");
}

/* ---------------- 安装 ---------------- */
function wrap(proto, method, after) {
	const original = proto[method];
	if (typeof original !== "function" || original._plusWrapped) return;
	const wrapped = function (...args) {
		const result = original.apply(this, args);
		safe(() => after.call(this, result, ...args));
		return result;
	};
	wrapped._plusWrapped = true;
	wrapped._plusOriginal = original;
	proto[method] = wrapped;
}

let installed = false;
export function setupFx() {
	if (installed) return;
	installed = true;
	document.documentElement.dataset.plusFx = Object.keys(LEVELS).find(k => LEVELS[k] === level()) || "mid";
	const proto = lib.element.Player.prototype;
	wrap(proto, "$damage", function (_r, source) {
		onDamage(this, source);
	});
	wrap(proto, "$damagepop", function (_r, num, nature) {
		onDamagePop(this, num, nature);
	});
	wrap(proto, "$die", function (_r, source) {
		onKill(source, this);
	});
	wrap(proto, "addLink", function () {
		onLink(this);
	});
	wrap(proto, "logSkill", function (_r, name, targets) {
		onSkill(this, name, targets);
	});
	wrap(proto, "useCard", function (event) {
		onUseCard(this, event);
	});
	onControlsSync(clearTitles);
	watchThrownCards();
}

/* ---------------- 出牌抛物线 ---------------- */
const ARC_SKIP = ".drawingcard, .gainingcard, .start, .judgestart, .cardflip";
const ARC_FRAMES = [{ translate: "0 0" }, { translate: "0 -34px", offset: 0.45 }, { translate: "0 3px", offset: 0.8 }, { translate: "0 0" }];

/**
 * 十周年UI用 transform 把牌平移到牌桌中央；这里只在牌刚落到牌桌时叠加一段独立的 translate 纵向弧线，
 * 两者在合成层上相加，形成“抛出—落桌”的轨迹。用 Web Animations 一次性播放，不读布局、不跟随类名变化重播。
 */
function watchThrownCards() {
	if (!ui.arena || typeof MutationObserver !== "function") return;
	new MutationObserver(records => {
		const L = level();
		if (L < 1) return;
		for (const record of records) {
			for (const node of record.addedNodes) {
				if (node.nodeType !== 1 || !node.classList.contains("thrown") || !node.classList.contains("card")) continue;
				if (node.matches(ARC_SKIP) || typeof node.animate !== "function") continue;
				node.animate(ARC_FRAMES, { duration: L >= 2 ? 480 : 340, easing: "cubic-bezier(0.3, 0.7, 0.4, 1)" });
			}
		}
	}).observe(ui.arena, { childList: true });
}
