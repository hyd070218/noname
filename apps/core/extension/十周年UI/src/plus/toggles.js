/**
 * @fileoverview 体验增强各功能开关（扩展菜单与大厅「体验设置」共用同一份定义）
 */
import { lib, game } from "noname";
import { PLUS_KEYS } from "./keys.js";
import { setFpsMeterEnabled } from "./fpsMeter.js";
import { adoptLobbySplash } from "./lobby/host.js";
import { setHudEnabled } from "./hud.js";
import { setThemeEnabled } from "./theme.js";

export const FX_LEVELS = {
	off: "关闭",
	low: "简约",
	mid: "标准",
	high: "华丽",
};

export const fxLevel = () => {
	const value = lib.config[PLUS_KEYS.fx];
	return value in FX_LEVELS ? value : "mid";
};

/** 开关定义：key 对应 PLUS_KEYS */
export const TOGGLES = [
	{
		key: "lobby",
		name: "十周年主大厅",
		intro: "启动时进入十周年大厅（宫殿月夜、三大模式、武将图鉴、战绩战功）；牌桌右上角可「返回大厅」。关闭后恢复本体原来的开始界面。",
		init: true,
		apply: bool => adoptLobbySplash(bool),
	},
	{
		key: "hud",
		name: "局内十周年 HUD",
		intro: "隐藏本体顶栏，把选项/暂停/显示身份/关闭其他扩展等收进右上角暗金折叠菜单；精修座次卡势力框、当前行动角色流光框、手牌悬停弹起与合法牌高亮。",
		init: true,
		apply: bool => setHudEnabled(bool),
	},
	{
		key: "choose",
		name: "龙纹选将弹窗",
		intro: "选将时使用大竖卡、稀有度光带和技能卷轴（关键词彩色高亮）；斗地主叫分使用倍率牌匾。",
		init: true,
		apply: bool => document.body.classList.toggle("dui-plus-choose", bool),
	},
	{
		key: "theme",
		name: "官方牌桌风格",
		intro: "对照官方十周年牌桌：深色出牌提示条 + 紧贴其下的倒计时细条、浅棕六角确定/取消按钮、技能名毛笔字墨色横幅、托管时「取消托管」牌子不再被手牌挡住。牌桌背景首次会换成本体自带的米黄云纹桌（可在「系统设置 → 音画与外观 → 牌桌背景」里换）。",
		init: true,
		apply: bool => setThemeEnabled(bool),
	},
	{
		key: "results",
		name: "战绩结算大屏",
		intro: "对局结束时显示「大获全胜 / 败走麦城」战印、全场数据与 MVP、欢乐豆或段位变化；可随时点「查看原始战报」。",
		init: true,
	},
	{
		key: "sound",
		name: "定制层音效",
		intro: "大厅与设置面板的点击、翻页、确认、进入对局用十周年UI 自带的十周年音效文件；牌桌刀光、雷火、金戈等打击特效音实时合成。音量跟随本体「游戏音效」与「音效音量」。",
		init: true,
	},
	{
		key: "polish",
		name: "十周年界面润色",
		intro: "对话框标题、选将框和结算表格的暗金配色。纯样式覆盖，关闭后立即恢复原样。",
		init: true,
		apply: bool => document.body.classList.toggle("dui-plus", bool),
	},
	{
		key: "seatHover",
		name: "悬停 0.5 秒查看武将技能",
		intro: "鼠标停在牌桌某个角色的卡面图片里满 0.5 秒，弹出该武将的技能；鼠标一离开卡面立即收起。想细看长技能请右键单击武将固定查看。",
		init: true,
	},
	{
		key: "switchPick",
		name: "单选直接切牌 / 切目标",
		intro: "只能选一张牌或一个目标时（出牌、响应、单选弃牌、选将），直接点另一张牌或另一个角色即可换选，不用先取消。",
		init: true,
	},
	{
		key: "dblPlay",
		name: "双击出牌",
		intro: "双击一张能直接使用的手牌（不需要再选目标或目标已自动选好）立即出牌。",
		init: false,
	},
	{
		key: "autoSort",
		name: "手牌自动整理",
		intro: "摸牌、获得牌后自动按「整理」按钮的规则（类别、花色、点数）排好手牌；正在选牌时不打乱。",
		init: false,
	},
	{
		key: "fps",
		name: "显示帧率",
		intro: "在牌桌顶部显示实时帧率和每秒卡顿帧数（单帧超过 50ms 记一次）。关闭时不占用任何性能。",
		init: false,
		apply: bool => setFpsMeterEnabled(bool),
	},
];

export function getToggle(key) {
	const def = TOGGLES.find(t => t.key === key);
	const value = lib.config[PLUS_KEYS[key]];
	return value === undefined ? def?.init !== false : value !== false;
}

export function setToggle(key, bool) {
	game.saveConfig(PLUS_KEYS[key], bool);
	TOGGLES.find(t => t.key === key)?.apply?.(bool);
}

export function setFxLevel(level) {
	if (!(level in FX_LEVELS)) return;
	game.saveConfig(PLUS_KEYS.fx, level);
	document.documentElement.dataset.plusFx = level;
}
