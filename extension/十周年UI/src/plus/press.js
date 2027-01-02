/**
 * @fileoverview 按钮手感：按下去一沉，松手弹回来；灰着的按钮左右晃一下，表示按不动
 * @description
 * 大厅、设置、牌桌操作键、技能键都是同一种手感。只在按下与松手时各放一小段动画，用的是独立的 scale / translate 属性，
 * 不碰按钮自己的 transform 与过渡。手牌、武将牌有自己的动作，不在此列。
 */
const PRESSABLE = ["button", ".plus-card", ".menubutton", "#dui-controls .control > div", "#arena > .dialog .popup.text.plus-option", ":is(.skill-control, .skill-controlzuoshou, .gskill-control) .skillitem", "body > img[src*='uibutton/']"].join(", ");
/** 自己有整块动作、或沉下去会露出缝的 */
const STILL = ".plus-hero-stage, .plus-fav, .plus-sys-switch, .plus-num";

const DEAD = ".disabled:not(.plus-cancel-deselect), :disabled, .plus-off";

let held = null;

function release() {
	const node = held;
	held = null;
	if (!node?.isConnected) return;
	node.getAnimations()
		.find(anim => anim.id === "plus-press")
		?.cancel();
	node.animate({ scale: [0.94, 1.035, 1], offset: [0, 0.45, 1] }, { id: "plus-press", duration: 210, easing: "ease-out" });
}

function press(e) {
	if (e.button) return;
	release();
	const node = e.target?.closest?.(PRESSABLE);
	if (!node || node.matches(STILL)) return;
	if (node.matches(DEAD)) {
		node.animate({ translate: ["0 0", "-4px 0", "4px 0", "-2px 0", "0 0"] }, { duration: 200, easing: "ease-out" });
		return;
	}
	held = node;
	node.animate({ scale: [1, 0.94] }, { id: "plus-press", duration: 70, easing: "ease-out", fill: "forwards" });
}

export function setupPress() {
	window.addEventListener("pointerdown", press, true);
	window.addEventListener("pointerup", release, true);
	window.addEventListener("pointercancel", release, true);
	window.addEventListener("blur", release);
}
