/**
 * @fileoverview 十周年体验增强 - 菜单配置项
 * @description 追加在十周年UI扩展菜单末尾的独立分组，配置键统一使用 plus 前缀，避免与上游新增配置撞名。
 * 开关定义与大厅「体验设置」共用 toggles.js，两处改动实时同步。
 */
import { createCollapseTitle, createCollapseEnd } from "../config/utils.js";
import { applyPresets } from "./presets.js";
import { TOGGLES, FX_LEVELS, setToggle, setFxLevel } from "./toggles.js";
import { backToLobby } from "./lobby/host.js";

const toggleItems = Object.fromEntries(
	TOGGLES.map(t => [
		`plus${t.key[0].toUpperCase()}${t.key.slice(1)}`,
		{
			name: t.name,
			intro: t.intro,
			init: t.init,
			onclick(bool) {
				setToggle(t.key, bool);
			},
		},
	])
);

export const plusConfigs = {
	plus_title: createCollapseTitle("plus_title", "十周年体验增强", "gold"),

	plusApplyPreset: {
		name: "<span style='text-decoration:underline'>一键恢复十周年官方体验预设</span>",
		intro: "重新应用：关闭幻影出牌拖尾（最大卡顿来源）、十周年对话框样式、菜单美化、米黄云纹牌桌背景（本体自带 ol_bg）、启动页使用十周年大厅、各项体验增强全部开启。",
		clear: true,
		onclick() {
			applyPresets({ force: true });
			alert("已恢复十周年官方体验预设。");
		},
	},

	plusBackToLobby: {
		name: "<span style='text-decoration:underline'>返回十周年大厅</span>",
		intro: "离开当前对局，回到十周年主大厅。",
		clear: true,
		onclick() {
			if (confirm("确定离开当前对局，返回十周年大厅吗？")) backToLobby();
		},
	},

	...toggleItems,

	plusFx: {
		name: "打击特效强度",
		intro: "刀光、雷火、震屏、浮字、无懈八卦、铁索、技能横幅、连杀大字。全部用独立画布与 transform/opacity 合成层实现，不使用模糊滤镜。",
		init: "mid",
		item: FX_LEVELS,
		onclick(item) {
			setFxLevel(item);
		},
	},

	plus_title_end: createCollapseEnd("plus_title"),
};
