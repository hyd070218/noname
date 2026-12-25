/**
 * @fileoverview 自己技能按钮按类型着装（第五期精修）
 * @description
 * 十周年UI 的技能键只有 .skillitem / .xiandingji / .zhuanhuanji / .locked / .usable / .select 这几种类名，
 * 觉醒技、使命技、转换技当前是阳是阴、限定技是否已用都看不出来。这里只给按钮补几个 data 属性，样式全在 plus-refine.css：
 * - data-plus-kind：active 主动技 / passive 被动技 / lock 锁定技 / limit 限定技 / awaken 觉醒·使命技 / switch 转换技；
 * - data-plus-yy：转换技当前状态 yang / yin（读十周年UI 自己的转换技标记，退回本体 storage）；
 * - data-plus-used：限定技、觉醒技已发动；
 * - data-plus-ready：已经提着牌或开着别的技能，点它也能直接换过去；data-plus-on：正在发动它（见 skillKeys.js）；
 * - data-plus-asked：正在问要不要发动它，点它等于点「发动」。
 * 时机：包装 ui.updateSkillControl（先调原方法再追加）+ 每次轮到自己操作、换了选择、操作完（controls.js 的 onControlsSync），
 * 只改有变化的属性，不读布局、不加常驻监听。
 *
 * 别人给的、模式自带的技能键另成一列，这里让它紧接在自己的技能列上面；【龙胆】这类同名的两个键只留用得上的那个。
 */
import { lib, game, ui, get } from "noname";
import { askedSkill } from "./ask.js";
import { onControlsSync } from "./controls.js";
import { activeSkill, readySkills, sameSkill, SKILL_KEYS } from "./skillKeys.js";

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
	stackGlobalSkills();
	const ready = readySkills();
	const active = activeSkill();
	const asked = askedSkill();
	const nodes = [...ui.arena.querySelectorAll(SKILL_KEYS)];
	for (const node of nodes) {
		const skill = node.dataset.id;
		const info = lib.skill[skill];
		if (!info) continue;
		const kind = kindOf(node, info, skill, player);
		setData(node, "plusKind", kind);
		setData(node, "plusYy", kind === "switch" ? (isYin(player, skill) ? "yin" : "yang") : null);
		setData(node, "plusUsed", (kind === "limit" || kind === "awaken") && player.awakenedSkills?.includes(skill) ? "1" : null);
		setData(node, "plusReady", skill !== active && ready.includes(skill) ? "1" : null);
		setData(node, "plusOn", skill === active ? "1" : null);
		setData(node, "plusAsked", sameSkill(skill, asked) ? "1" : null);
	}
	foldTwins(nodes);
}

/**
 * 【龙胆】这类拆成“杀当闪、闪当杀”两段的技能，十周年UI 每段各摆一个同名的键，分不清该点哪个。
 * 只留眼下用得上的那个；都用不上就留第一个
 */
function foldTwins(nodes) {
	const groups = new Map();
	for (const node of nodes) {
		const source = lib.skill[node.dataset.id]?.sourceSkill;
		const id = source ? `${source}/${node.textContent}` : node;
		groups.set(id, [...(groups.get(id) ?? []), node]);
	}
	for (const twins of groups.values()) {
		const live = twins.filter(node => node.matches(".usable, [data-plus-ready], [data-plus-on], [data-plus-asked]"));
		const shown = live.length ? live : twins.slice(0, 1);
		for (const node of twins) setData(node, "plusTwin", !shown.includes(node));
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

/* ---------------- 别人给的 / 模式自带的技能键 ---------------- */

const COLUMN_GAP = 4;
let watchedColumn = null;
/** 尺寸变化的通知来得正好：刚排完版，读高度不会再触发一次排版 */
const columnWatcher =
	typeof ResizeObserver === "function"
		? new ResizeObserver(() => {
				const height = watchedColumn?.offsetHeight || 0;
				ui.gskillControl?.style.setProperty("--plus-own-skills", `${height ? height + COLUMN_GAP : 0}px`);
			})
		: null;

/**
 * 这类技能单独放在一列（.gskill-control），位置原来写死在第四排：自己技能少时悬在半空，超过三排又压住自己的技能键。
 * 这里量出自己技能列的高度，让它紧接在上面（plus-official.css 7.3）。
 */
function stackGlobalSkills() {
	const own = ui.skillControl;
	if (!columnWatcher || !own || !ui.gskillControl || own === watchedColumn) return;
	watchedColumn = own;
	columnWatcher.disconnect();
	columnWatcher.observe(own);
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
		});
	}
	onControlsSync(dress);
	scheduleSkillDress();
}
