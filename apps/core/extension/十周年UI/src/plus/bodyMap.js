/**
 * @fileoverview 神黄忠【裂穹】选部位的弹窗：左边人形，右边逐行写明每个部位叫什么、有什么效果
 * @description
 * 本体把人形画在弹窗背景上，部位只是几个圆圈，名称和效果要点下去才看得到；定制的弹窗底板又正好把人形盖住了。
 * 这里把人形挪进左边的画框，右边从上到下列出各个部位，与圆圈用同样的序号对应，指着其中一个，另一个也亮起来。
 * 点哪一行就等于点哪个圆圈，选中、换选、「确定」都还是本体的逻辑；双击、数字键与别的弹窗一样可用。
 */
import { lib, ui } from "noname";
import { h } from "./dom.js";
import { plusOn } from "./keys.js";
import { pressNode } from "./selection.js";

/** 弹窗 → 每个部位的 [圆圈, 说明行] */
const maps = new WeakMap();

const toggle = (node, cls, on) => {
	if (node.classList.contains(cls) !== on) node.classList.toggle(cls, on);
};

/** 选中的是哪个部位，两边一起亮 */
function sync(pairs) {
	for (const [spot, row] of pairs) {
		const on = ui.selected.buttons.includes(spot);
		toggle(spot, "selected_cp", on);
		toggle(row, "selected", on);
	}
}

function build(dialog) {
	const spots = [...dialog.querySelectorAll(":scope > .position")].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top));
	const title = dialog.querySelector(":scope > .title");
	const pairs = spots.map((spot, i) => {
		const row = h("div.popup.text.plus-option.selectable", { dataset: { plusNo: String(i + 1) } }, [h("b", { text: spot.nodeTitle }), h("span", { html: spot.nodeContent })]);
		spot.dataset.plusNo = String(i + 1);
		// 说明已经写在旁边，本体弹在鼠标旁边的那块不要了
		spot._hoverfunc = null;
		return [spot, row];
	});
	const tap = lib.config.touchscreen ? "touchend" : "click";
	for (const [spot, row] of pairs) {
		row.addEventListener(tap, e => {
			e.stopPropagation();
			pressNode(spot);
		});
		// 排在本体自己的点击处理后面
		spot.addEventListener(tap, () => sync(pairs));
		for (const node of [spot, row]) {
			for (const [type, on] of Object.entries({ mouseenter: true, mouseleave: false })) {
				node.addEventListener(type, () => [spot, row].forEach(n => toggle(n, "plus-lit", on)));
			}
			node.addEventListener("dblclick", () => {
				const ok = ui.confirm?.node?.ok;
				if (plusOn(lib, "dblPlay") && ok && !ok.classList.contains("disabled")) ui.click.ok(ok);
			});
		}
	}
	const figure = h("div.plus-figure", { style: { backgroundImage: dialog.style.backgroundImage } }, spots);
	const list = h("div.plus-body-list");
	list.append(...pairs.map(pair => pair[1]));
	dialog.content.append(h("div.caption", { html: title.innerHTML }), h("div.plus-body-map", null, [figure, list]));
	title.remove();
	// 点弹窗空白处，本体会先熄掉圆圈；触屏上却并不收回选择，这里按实际选着的重新点亮
	dialog.addEventListener(tap, () => sync(pairs));
	maps.set(dialog, pairs);
}

/**
 * 是【裂穹】的弹窗就排成人形图；已经排过的只同步选中的部位
 * @returns {boolean} 是不是【裂穹】的弹窗
 */
export function dressBody(dialog) {
	if (!dialog.classList.contains("dclieqiong")) return false;
	const pairs = maps.get(dialog);
	if (pairs) sync(pairs);
	else build(dialog);
	return true;
}
