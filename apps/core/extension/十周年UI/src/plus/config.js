/**
 * @fileoverview 十周年体验增强 - 菜单配置项
 * @description 追加在十周年UI扩展菜单末尾的独立分组，配置键统一使用 plus 前缀，避免与上游新增配置撞名。
 */
import { game } from "noname";
import { createCollapseTitle, createCollapseEnd } from "../config/utils.js";
import { applyPresets } from "./presets.js";
import { setFpsMeterEnabled } from "./fpsMeter.js";
import { PLUS_KEYS } from "./keys.js";

export const plusConfigs = {
	plus_title: createCollapseTitle("plus_title", "十周年体验增强", "gold"),

	plusApplyPreset: {
		name: "<span style='text-decoration:underline'>一键恢复十周年官方体验预设</span>",
		intro: "重新应用：关闭幻影出牌拖尾（最大卡顿来源）、十周年对话框样式、菜单美化、十周年牌桌背景（xinsha_bg）。首次启用时已自动应用一次，之后改动的设置以你为准。",
		clear: true,
		onclick() {
			applyPresets({ force: true });
			alert("已恢复十周年官方体验预设。");
		},
	},

	plusPolish: {
		name: "十周年界面润色",
		intro: "把本体原生的顶栏按钮、对话框标题、选将框和结算表格调成十周年的暗金配色。纯样式覆盖，不影响结算；关闭后立即恢复原样。",
		init: true,
		onclick(bool) {
			game.saveConfig(PLUS_KEYS.polish, bool);
			document.body.classList.toggle("dui-plus", bool);
		},
	},

	plusFps: {
		name: "显示帧率",
		intro: "在牌桌顶部显示实时帧率和每秒卡顿帧数（单帧超过 50ms 记一次），方便判断动画是否流畅。关闭时不占用任何性能。",
		init: false,
		onclick(bool) {
			game.saveConfig(PLUS_KEYS.fps, bool);
			setFpsMeterEnabled(bool);
		},
	},

	plus_title_end: createCollapseEnd("plus_title"),
};
