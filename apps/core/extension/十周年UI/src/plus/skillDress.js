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
 *
 * 别人给的、模式自带的技能键另成一列，这里让它紧接在自己的技能列上面。
 *
 * 技能说明浮窗：十周年UI 把它居中放在所指按钮的正上方，会盖住上面几排技能键和自己的武将。
 * 这里换掉定位：放到整列技能键与手牌的上方，外侧与技能列对齐，任何一个技能键和血量都不会被挡。
 * 它原来只在按钮收到 mouseleave 时收起，按钮一重建（点了技能、用完消失）就会一直挂在牌桌上，这里补上收起的时机。
 */
import { lib, game, ui, get, _status } from "noname";
import { skillButtonTooltip } from "../ui/skillButtonTooltip.js";
import { STRIPS } from "./theme.js";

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
	stackGlobalSkills();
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

/** 说明浮窗的正文宽度，以及内边距与边框占的宽度（plus-tune.css 第 8 节） */
const TIP_WIDTH = 280;
const TIP_FRAME = 24;
const TIP_MIN = 210;

/** 说明浮窗放到技能列上方，与技能列外侧对齐；同高处有「确定 / 回合结束」时收窄避开，窄到放不下就抬到按钮和提示条上方 */
function placeTooltip(tooltip, button) {
	const zoom = game.documentZoom || 1;
	const arena = ui.arena.getBoundingClientRect();
	const rectsOf = selector => [...document.querySelectorAll(selector)].map(node => node.getBoundingClientRect()).filter(rect => rect.width > 0);
	const boxes = rectsOf(BUTTON_SELECTOR);
	if (!boxes.length) boxes.push(button.getBoundingClientRect());
	const left = Math.min(...boxes.map(rect => rect.left));
	const right = Math.max(...boxes.map(rect => rect.right));
	const hand = ui.handcards1?.getBoundingClientRect();
	let bottom = Math.min(...boxes.map(rect => rect.top), hand?.height ? hand.top : Infinity);
	// 左手布局时技能列在屏幕左侧，改为左对齐
	const onRight = left + right > arena.left * 2 + arena.width;
	const confirms = rectsOf("#dui-controls > .control > div").filter(rect => rect.top < bottom);
	let room = TIP_WIDTH;
	if (confirms.length) {
		const gap = onRight ? right - Math.max(...confirms.map(rect => rect.right)) : Math.min(...confirms.map(rect => rect.left)) - left;
		room = Math.min(room, gap / zoom - TIP_FRAME - 8);
		if (room < TIP_MIN) {
			room = TIP_WIDTH;
			const strips = rectsOf(STRIPS);
			bottom = Math.min(bottom, ...confirms.map(rect => rect.top), ...strips.map(rect => rect.top));
		}
	}
	tooltip.style.setProperty("--plus-tip-room", `${Math.floor(room)}px`);
	const width = tooltip.offsetWidth;
	const x = (onRight ? right - arena.left : left - arena.left) / zoom - (onRight ? width : 0);
	const y = (bottom - arena.top) / zoom - 10 - tooltip.offsetHeight;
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
	const watch = on => {
		if (watching === on) return;
		watching = on;
		const method = on ? "addEventListener" : "removeEventListener";
		window[method]("pointermove", onMove, true);
		window[method]("pointerdown", close, true);
	};
	skillButtonTooltip.show = function (button, skill, player) {
		// 正在发动的就是它：说明已经写在提示条和说明栏里
		if (_status.event?.skill === skill && _status.event.isMine?.()) return;
		show.call(this, button, skill, player);
		watch(true);
	};
	skillButtonTooltip.hide = function () {
		watch(false);
		hide.call(this);
	};
}

export function setupSkillDress() {
	if (installed || !ui.arena) return;
	installed = true;
	skillButtonTooltip.positionTooltip = placeTooltip;
	guardTooltip();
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
