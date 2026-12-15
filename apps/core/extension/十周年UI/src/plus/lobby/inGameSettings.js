/**
 * @fileoverview 牌桌内打开「体验设置」面板（与大厅同一面板，挂在独立浮层上）
 */
import { h } from "../dom.js";
import { openSettings } from "./settings.js";

export function openSettingsLayer() {
	const layer = h("div.plus-panel-layer.plus-ingame-layer");
	document.body.appendChild(layer);
	openSettings({
		layer,
		host: { context: "game" },
		onClose: () => setTimeout(() => layer.remove(), 340),
	});
}
