/**
 * @fileoverview 大厅全屏面板外壳（武将图鉴 / 战绩与战功 / 体验设置共用）
 * @description 对照官方《三国杀十周年》面板顶栏：左上斜切暗棕「← 返回标题」大牌匾 + 右侧扩展控件 + 右上大热区稳态关闭键。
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
	const titleSpan = h("span.plus-panel-back-title", { text: title });

	const api = {
		root: null,
		body,
		setTitle(nextTitle) {
			titleSpan.textContent = nextTitle;
		},
		close() {
			if (closed) return;
			closed = true;
			// 关闭时立即移除，不做淡出：淡出过程中半透明的面板看起来像残影
			root.remove();
			ctx.onClose?.();
		},
	};

	const onBackClick = e => {
		e.stopPropagation();
		playSound("close");
		if (!api.back?.()) api.close();
	};

	const onCloseClick = e => {
		e.stopPropagation();
		playSound("close");
		api.close();
	};

	const isInGame = ctx.host?.context === "game";
	const root = h(`div.plus-panel.plus-panel-${kind}`, null, [
		h("div.plus-panel-head", null, [
			h(
				"button.plus-panel-back",
				{
					type: "button",
					title: isInGame ? "关闭并返回牌局" : "返回上一级 / 返回大厅",
					onclick: onBackClick,
				},
				[h("span.plus-panel-back-arrow", { text: "↩" }), titleSpan]
			),
			h("div.plus-panel-head-right", null, [
				headerExtras.length ? h("div.plus-panel-extras", null, headerExtras) : null,
				h("button.plus-panel-close", {
					type: "button",
					title: isInGame ? "关闭 (Esc)" : "关闭并返回大厅 (Esc)",
					text: "✕",
					onclick: onCloseClick,
				}),
			]),
		]),
		body,
	]);
	api.root = root;
	ctx.layer.appendChild(root);
	requestAnimationFrame(() => root.classList.add("shown"));
	return api;
}
