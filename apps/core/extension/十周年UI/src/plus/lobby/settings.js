/**
 * @fileoverview 大厅「体验设置」面板：功能开关、特效强度、一键恢复官方预设、重置档案
 */
import { lib } from "noname";
import { h, toast } from "../dom.js";
import { TOGGLES, FX_LEVELS, fxLevel, getToggle, setToggle, setFxLevel } from "../toggles.js";
import { applyPresets } from "../presets.js";
import { resetProfile } from "../store.js";
import { playSound } from "../audio.js";
import { createPanel } from "./panel.js";

export function openSettings(ctx) {
	const panel = createPanel(ctx, "体验设置", "settings");

	const render = () => {
		const level = fxLevel();
		const rows = TOGGLES.map(t => {
			const on = getToggle(t.key);
			return h("div.plus-set-row", null, [
				h("div.plus-set-text", null, [h("b", { text: t.name }), h("small", { text: t.intro })]),
				h(`button.plus-switch${on ? ".on" : ""}`, {
					title: on ? "点击关闭" : "点击开启",
					onclick: () => {
						setToggle(t.key, !on);
						playSound("tick");
						render();
						ctx.refresh?.();
					},
				}),
			]);
		});
		const fxRow = h("div.plus-set-row", null, [
			h("div.plus-set-text", null, [h("b", { text: "打击特效强度" }), h("small", { text: "刀光、雷火、震屏、浮字、技能横幅、连杀大字。全部用 Canvas 与 transform/opacity 合成层实现，不做模糊滤镜，「华丽」档同样稳 60fps；低端设备可选「简约」。" })]),
			h(
				"div.plus-seg",
				null,
				Object.entries(FX_LEVELS).map(([value, label]) =>
					h(`button${value === level ? ".on" : ""}`, {
						text: label,
						onclick: () => {
							setFxLevel(value);
							playSound(value === "off" ? "tick" : "slash");
							render();
						},
					})
				)
			),
		]);
		const actions = h("div.plus-set-actions", null, [
			h("button.plus-btn.gold", {
				text: "一键恢复十周年官方预设",
				onclick: () => {
					applyPresets({ force: true });
					playSound("chime");
					toast("已恢复十周年官方体验预设", { type: "gold" });
					render();
					ctx.refresh?.();
				},
			}),
			h("button.plus-btn.red", {
				text: "重置战绩与欢乐豆",
				onclick: () => {
					if (!confirm("确定清空本地战绩、欢乐豆、段位与战功吗？此操作不可撤销。")) return;
					resetProfile();
					toast("档案已重置", { type: "warn" });
					ctx.refresh?.();
				},
			}),
		]);
		panel.body.replaceChildren(h("div.plus-set-list", null, [...rows, fxRow]), actions, h("div.plus-set-foot", { text: `所有设置同样可在「选项 → 扩展 → 十周年UI → 十周年体验增强」中修改 · 当前布局：${lib.config.layout}` }));
	};
	render();
	return panel;
}
