/**
 * @fileoverview 大厅全屏面板外壳（武将图鉴 / 战绩与战功 / 体验设置共用）
 */
import { h } from "../dom.js";
import { playSound } from "../audio.js";

/**
 * @param {{ layer: HTMLElement, onClose?: Function }} ctx
 * @param {string} title
 * @param {string} kind - 面板类型，作为 class 后缀
 * @param {HTMLElement[]} [headerExtras] - 标题栏右侧的额外控件
 */
export function createPanel(ctx, title, kind, headerExtras = []) {
	const body = h("div.plus-panel-body");
	let closed = false;
	const api = {
		root: null,
		body,
		close() {
			if (closed) return;
			closed = true;
			root.classList.remove("shown");
			setTimeout(() => root.remove(), 320);
			ctx.onClose?.();
		},
	};
	const root = h(`div.plus-panel.plus-panel-${kind}`, null, [
		h("div.plus-panel-head", null, [
			h("div.plus-panel-title", null, [h("span.plus-panel-dragon.left"), h("b", { text: title }), h("span.plus-panel-dragon.right")]),
			h("div.plus-panel-extras", null, headerExtras),
			h("button.plus-panel-close", {
				title: "返回大厅",
				text: "✕",
				onclick: () => {
					playSound("tick");
					api.close();
				},
			}),
		]),
		body,
	]);
	api.root = root;
	ctx.layer.appendChild(root);
	requestAnimationFrame(() => root.classList.add("shown"));
	return api;
}
