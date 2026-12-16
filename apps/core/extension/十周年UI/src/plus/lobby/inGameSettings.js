/**
 * @fileoverview 牌桌内打开「体验设置」面板（与大厅同一面板，暂停牌局并支持 Esc 关闭）
 */
import { game, _status } from "noname";
import { h } from "../dom.js";
import { openSettings } from "./settings.js";

let activeLayer = null;

export function openSettingsLayer() {
	if (activeLayer) return;
	const pausedHere = !_status.paused2;
	if (pausedHere) game.pause2();
	const layer = h("div.plus-panel-layer.plus-ingame-layer");
	activeLayer = layer;
	document.body.appendChild(layer);
	let panel = null;
	const onKey = e => {
		if (e.key === "Escape") {
			e.stopPropagation();
			panel?.close?.();
		}
	};
	window.addEventListener("keydown", onKey, true);
	panel = openSettings({
		layer,
		host: { context: "game" },
		onClose: () => {
			window.removeEventListener("keydown", onKey, true);
			activeLayer = null;
			layer.remove();
			if (pausedHere && _status.paused2) game.resume2();
		},
	});
}
