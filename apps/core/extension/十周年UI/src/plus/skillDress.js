/**
 * @fileoverview 自己技能按钮按类型着装（第五期精修）
 * @description
 * 十周年UI 的技能键只有 .skillitem / .xiandingji / .zhuanhuanji / .locked / .usable / .select 这几种类名，
 * 觉醒技、使命技、转换技当前是阳是阴、限定技是否已用都看不出来。这里只给按钮补几个 data 属性，样式全在 plus-refine.css：
 * - data-plus-kind：active 主动技 / passive 被动技 / lock 锁定技 / limit 限定技 / awaken 觉醒·使命技 / switch 转换技；
 * - data-plus-yy：转换技当前状态 yang / yin（读十周年UI 自己的转换技标记，退回本体 storage）；
 * - data-plus-used：限定技、觉醒技已发动。
 * 时机：包装 ui.updateSkillControl（先调原方法再追加）+ lib.hooks.checkEnd（每次轮到自己操作时校正一次），
 * 只改有变化的属性，不读布局、不加常驻监听。
 */
import { lib, game, ui, get } from "noname";

const BUTTON_SELECTOR = [".skill-control", ".skill-controlzuoshou", ".gskill-control"].map(box => `#arena > ${box} > .enable > div[data-id], #arena > ${box} > .trigger > div[data-id]`).join(", ");

let installed = false;
let queued = false;

const setData = (node, key, value) => {
	if (value === undefined || value === null || value === false) {
		if (key in node.dataset) delete node.dataset[key];
	} else if (node.dataset[key] !== String(value)) {
		node.dataset[key] = String(value);
	}
};

/** 转换技当前是否为阴 */
function isYin(player, skill) {
	const mark = player?.node?.xSkillMarks?.querySelector?.(`.skillMarkItem.zhuanhuanji[data-id="${skill}"]`);
	if (mark) return mark.classList.contains("yin");
	return player?.storage?.[skill] === true;
}

function kindOf(node, info, skill, player) {
	if (info.limited) return "limit";
	if (info.juexingji || info.dutySkill) return "awaken";
	let isSwitch = !!info.zhuanhuanji || node.classList.contains("zhuanhuanji");
	try {
		isSwitch = isSwitch || !!get.is.zhuanhuanji?.(skill, player);
	} catch {
		/* 个别技能的判定依赖局内状态，失败按非转换技处理 */
	}
	if (isSwitch) return "switch";
	if (info.enable) return "active";
	if (node.classList.contains("locked")) return "lock";
	return "passive";
}

function dress() {
	queued = false;
	const player = game.me;
	if (!player || !ui.arena) return;
	for (const node of ui.arena.querySelectorAll(BUTTON_SELECTOR)) {
		const skill = node.dataset.id;
		const info = lib.skill[skill];
		if (!info) continue;
		const kind = kindOf(node, info, skill, player);
		setData(node, "plusKind", kind);
		setData(node, "plusYy", kind === "switch" ? (isYin(player, skill) ? "yin" : "yang") : null);
		setData(node, "plusUsed", (kind === "limit" || kind === "awaken") && player.awakenedSkills?.includes(skill) ? "1" : null);
	}
}

/** 合并同一轮同步操作里的多次请求，微任务里只着装一次 */
export function scheduleSkillDress() {
	if (queued) return;
	queued = true;
	queueMicrotask(dress);
}

function wrapUpdateSkillControl() {
	const original = ui.updateSkillControl;
	if (typeof original !== "function" || original._plusDress) return;
	const wrapped = function (...args) {
		const result = original.apply(this, args);
		scheduleSkillDress();
		return result;
	};
	wrapped._plusDress = true;
	ui.updateSkillControl = wrapped;
}

export function setupSkillDress() {
	if (installed || !ui.arena) return;
	installed = true;
	wrapUpdateSkillControl();
	const hooks = lib.hooks?.checkEnd;
	if (hooks && typeof hooks.push === "function") {
		hooks.push(function plusSkillDress_checkEnd() {
			// 十周年UI 切换技能皮肤时会重新赋值 ui.updateSkillControl，这里顺手补包一次
			wrapUpdateSkillControl();
			scheduleSkillDress();
		});
	}
	scheduleSkillDress();
}
