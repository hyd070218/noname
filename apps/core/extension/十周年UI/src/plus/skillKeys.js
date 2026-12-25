/**
 * @fileoverview 技能键随时点得动，点不动时说明原因
 * @description
 * 十周年UI 的技能键只有“什么都没选”时才亮：提起一张牌、点开别的技能，其余技能键就全暗，要先退回来才能换；
 * 发动不了的点了也没有任何反应。这里补上：
 * - 提着牌、开着别的技能、正在挑某个技能的选项时，本来能发动的技能键照样亮着（data-plus-ready），点下去直接换过去，
 *   提着的牌用得上就接着提着；
 * - 正在发动的技能键从挑选项到用牌一直是选中的样子（data-plus-on），再点一次等于取消；
 * - 真的发动不了的，点了弹出它的说明，第一行写明原因（本回合已经用过、要等到出牌阶段、到时候会自动问你……）。
 *   手机上没有悬停，原来看不到自己技能的说明，也是点一下就出来。
 *
 * 技能说明浮窗：十周年UI 把它居中放在所指按钮的正上方，会盖住上面几排技能键和自己的武将。
 * 这里换掉定位：放到整列技能键与手牌的上方，外侧与技能列对齐，任何一个技能键和血量都不会被挡。
 * 它原来只在按钮收到 mouseleave 时收起，按钮一重建（点了技能、用完消失）就会一直挂在牌桌上，这里补上收起的时机。
 */
import { lib, game, ui, get, _status } from "noname";
import { skillButtonTooltip } from "../ui/skillButtonTooltip.js";
import { askedSkill, canConfirmAsk } from "./ask.js";
import { declineAsk } from "./controls.js";
import { isAsking } from "./guide.js";
import { plusOn } from "./keys.js";
import { pickCard, pressNode } from "./selection.js";
import { STRIPS } from "./theme.js";

/** 三列技能键：自己的（右手 / 左手布局）、别人给的 */
export const SKILL_KEYS = [".skill-control", ".skill-controlzuoshou", ".gskill-control"].map(box => `#arena > ${box} > .enable > div[data-id], #arena > ${box} > .trigger > div[data-id]`).join(", ");

let installed = false;

/* ---------------- 现在能点哪些 ---------------- */

/** 每次询问里什么都没选时能发动的技能。本体点开技能后会清掉自己那份，这里留着 */
const openings = new WeakMap();

/** 技能点开后先挑一项（本体 chooseButton），挑选项的那一步单独是一次询问 */
const isOptionAsk = event => event?.type === "chooseToUse_button";

/** 我点开了哪个技能：正在挑它的选项，或正在为它选牌、选目标 */
export function activeSkill() {
	const event = _status.event;
	if (!isAsking(event)) return null;
	return (isOptionAsk(event) ? event.getParent()?.buttoned : event.skill?.replace(/_backup$/, "")) ?? null;
}

/** 收回已选的牌、退出正在发动的技能以后，能发动哪些技能 */
export function readySkills() {
	const event = _status.event;
	if (!plusOn(lib, "switchPick") || !isAsking(event) || _status.auto || _status.noconfirm) return [];
	if (isOptionAsk(event)) return event.forced ? [] : (openings.get(event.getParent()) ?? []);
	if (event.skill && event.norestore) return [];
	return openings.get(event) ?? [];
}

/* ---------------- 换过去、退回来 ---------------- */

/** 正在挑选项时点了另一个技能：先退回上一步，等牌桌重新摆好再点开它 */
let waiting = null;

function openWaiting(event) {
	if (!waiting) return;
	const { skill, from } = waiting;
	waiting = null;
	if (event !== from || !openings.get(event)?.includes(skill)) return;
	setTimeout(() => {
		if (_status.event === event && isAsking(event) && !event.skill) ui.click.skill(skill);
	});
}

/** 同一个技能的两种写法（【龙胆】的 longdan_sha、询问时的 xxx_cost）算不算同一个 */
export const sameSkill = (a, b) => !!a && !!b && (a === b || (get.sourceSkillFor?.(a) || a) === (get.sourceSkillFor?.(b) || b));

/**
 * 点了某个技能（技能键、装备条共用）：
 * 正在问要不要发动它 → 发动；正在发动它 → 退回来；能发动 → 换过去，提着的牌用得上就接着提着
 * @returns {boolean} 有没有用上；false 表示眼下发动不了，由调用的一方说明原因
 */
export function pressSkill(skill) {
	const event = _status.event;
	if (sameSkill(skill, askedSkill(event))) {
		if (canConfirmAsk(event)) pressNode(ui.confirm.node.ok);
		return true;
	}
	if (skill === activeSkill() && plusOn(lib, "switchPick")) {
		if (isOptionAsk(event)) declineAsk(event);
		else if (!event.norestore) ui.click.cancel();
		return true;
	}
	if (!readySkills().includes(skill)) return false;
	if (isOptionAsk(event)) {
		waiting = { skill, from: event.getParent() };
		if (!declineAsk(event)) waiting = null;
		return true;
	}
	const lifted = [...ui.selected.cards];
	if (event.skill) ui.click.cancel();
	ui.click.skill(skill);
	// 提着的牌，换过去以后也用得上就接着提着：先选牌再点技能、先点技能再选牌都行
	for (const card of lifted) {
		if (card.classList.contains("selectable") && !card.classList.contains("selected")) pickCard(card);
	}
	return true;
}

function press(key) {
	if (!pressSkill(key.dataset.id)) explain(key);
}

function onPress(e) {
	if (e.type !== (lib.config.touchscreen ? "touchend" : "click") || ui.intro || _status.paused2) return;
	const key = e.target?.closest?.(SKILL_KEYS);
	// 亮着的由十周年UI 自己处理
	if (!key || key.classList.contains("usable")) return;
	// 告诉本体这一下已经有人管，别当成点了牌桌空白处把选好的牌收回去
	_status.clicked = true;
	setTimeout(() => press(key));
}

/* ---------------- 发动不了的原因 ---------------- */

const fitsNow = (enable, event) => (Array.isArray(enable) ? enable.some(item => fitsNow(item, event)) : typeof enable === "function" ? enable(event) : enable === "phaseUse" ? event.type === "phase" : enable === event.name);

export function whyNot(skill) {
	const player = game.me;
	const event = _status.event;
	const info = get.info(skill);
	if (!info) return "";
	if (player.awakenedSkills.includes(skill)) return info.juexingji ? "已经觉醒" : info.dutySkill ? "使命已经结束" : "每局只能发动一次，已经用过了";
	if (skill in player.disabledSkills || get.is.blocked(skill, player)) return "技能现在失效";
	if (!info.enable) return info.juexingji ? "觉醒技，满足条件时自动觉醒" : get.is.locked(skill, player) ? "锁定技，到时候自动生效" : "不用点，满足条件时会自动问你";
	if (!isAsking(event) || !fitsNow(info.enable, event)) return [info.enable].flat().includes("phaseUse") ? "要等到自己的出牌阶段" : "轮到你用牌时才能发动";
	const limit = typeof info.usable === "function" ? info.usable(skill, player) : info.usable;
	const used = get.skillCount(skill, player);
	if (used && used >= limit) return limit > 1 ? `本回合已经用过 ${used} 次` : "本回合已经用过了";
	if (info.round && info.round - (game.roundNumber - player.storage[`${skill}_roundcount`]) > 0) return "本轮已经用过了";
	return "现在还不满足发动条件";
}

/** 说明浮窗第一行写着的原因：属于哪个按钮、写什么 */
let reason = null;

function explain(key) {
	const { showDelay } = skillButtonTooltip;
	let text = "";
	try {
		text = whyNot(key.dataset.id);
	} catch (err) {
		console.warn("[十周年UI·体验增强] 技能发动条件读取失败：", err);
	}
	reason = { key, text };
	skillButtonTooltip.showDelay = 0;
	skillButtonTooltip.show(key, key.dataset.id, game.me);
	skillButtonTooltip.showDelay = showDelay;
}

/* ---------------- 技能说明浮窗 ---------------- */

/** 说明浮窗的正文宽度，以及内边距与边框占的宽度（plus-tune.css 第 8 节） */
const TIP_WIDTH = 280;
const TIP_FRAME = 24;
const TIP_MIN = 188;

/** 说明浮窗放到技能列上方，与技能列外侧对齐；旁边有「确定 / 回合结束」或提示条时收窄避开，窄到放不下就抬到它们上方 */
function placeTooltip(tooltip, button) {
	if (reason?.key === button && reason.text) {
		const line = document.createElement("div");
		line.className = "plus-why";
		line.textContent = reason.text;
		tooltip.querySelector("strong + br")?.replaceWith(line);
	}
	const zoom = game.documentZoom || 1;
	const arena = ui.arena.getBoundingClientRect();
	const rectsOf = selector => [...document.querySelectorAll(selector)].map(node => node.getBoundingClientRect()).filter(rect => rect.width > 0);
	const boxes = rectsOf(SKILL_KEYS);
	if (!boxes.length) boxes.push(button.getBoundingClientRect());
	const left = Math.min(...boxes.map(rect => rect.left));
	const right = Math.max(...boxes.map(rect => rect.right));
	const hand = ui.handcards1?.getBoundingClientRect();
	let bottom = Math.min(...boxes.map(rect => rect.top), hand?.height ? hand.top : Infinity);
	// 左手布局时技能列在屏幕左侧，改为左对齐
	const onRight = left + right > arena.left * 2 + arena.width;
	const above = rect => rect.top < bottom;
	const confirms = rectsOf("#dui-controls > .control > div").filter(above);
	const strips = rectsOf(`${STRIPS}, #arena > #jindutiaopl.plus-asked`).filter(above);

	let room = TIP_WIDTH;
	const beside = rects => {
		const gap = onRight ? right - Math.max(...rects.map(rect => rect.right)) : Math.min(...rects.map(rect => rect.left)) - left;
		room = Math.min(room, gap / zoom - TIP_FRAME - 8);
		if (room < TIP_MIN) {
			room = TIP_WIDTH;
			bottom = Math.min(...[...confirms, ...strips].map(rect => rect.top));
		}
	};
	const top = () => {
		tooltip.style.setProperty("--plus-tip-room", `${Math.floor(room)}px`);
		return (bottom - arena.top) / zoom - 10 - tooltip.offsetHeight;
	};
	if (confirms.length) beside(confirms);
	let y = top();
	const low = strips.filter(above);
	if (low.length && y < (Math.max(...low.map(rect => rect.bottom)) - arena.top) / zoom) {
		beside(low);
		y = top();
	}
	const width = tooltip.offsetWidth;
	const x = (onRight ? right - arena.left : left - arena.left) / zoom - (onRight ? width : 0);
	tooltip.style.left = `${Math.round(Math.max(8, Math.min(x, arena.width / zoom - width - 8)))}px`;
	tooltip.style.top = `${Math.round(Math.max(44, y))}px`;
	tooltip.style.opacity = "1";
}

/** 说明浮出期间盯着鼠标：离开所指的按钮就收；按下也收，接下来怎么做提示条会写明 */
function guardTooltip() {
	const { show, hide } = skillButtonTooltip;
	let watching = false;
	const close = () => skillButtonTooltip.hide();
	const onMove = e => {
		const button = skillButtonTooltip.currentButton;
		if (!button?.isConnected || !button.contains(e.target)) close();
	};
	const onDown = e => {
		// 按的就是它、又发动不了：说明留着，马上补上原因
		const key = skillButtonTooltip.currentButton;
		if (!key?.contains(e.target) || key.matches(".usable, [data-plus-ready]")) close();
	};
	const watch = on => {
		if (watching === on) return;
		watching = on;
		const method = on ? "addEventListener" : "removeEventListener";
		window[method]("pointermove", onMove, true);
		window[method]("pointerdown", onDown, true);
	};
	skillButtonTooltip.show = function (button, skill, player) {
		// 正在发动的就是它：说明已经写在提示条和说明栏里
		if (activeSkill() === skill) return;
		show.call(this, button, skill, player);
		watch(true);
	};
	skillButtonTooltip.hide = function () {
		watch(false);
		reason = null;
		hide.call(this);
	};
}

export function setupSkillKeys() {
	if (installed || !ui.arena) return;
	installed = true;
	skillButtonTooltip.positionTooltip = placeTooltip;
	guardTooltip();
	ui.arena.addEventListener("click", onPress, true);
	ui.arena.addEventListener("touchend", onPress, true);
	// 排在给技能键着装（skillDress.js）的前面：先记下能发动哪些，再上样子
	lib.hooks?.checkEnd?.push?.(function plusSkillKeys_checkEnd(event) {
		if (event._skillChoice && !event.skill) openings.set(event, event._skillChoice);
		openWaiting(event);
		// 触屏没有“移开”，轮到自己操作时把说明收起来
		if (lib.config.touchscreen && skillButtonTooltip.currentButton) skillButtonTooltip.hide();
	});
}
