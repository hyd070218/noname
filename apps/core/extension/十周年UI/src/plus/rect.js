/**
 * @fileoverview 量尺寸的口径统一（给网页组件偏旧的手机）
 * @description
 * 整屏适配靠 body 的 zoom。Chromium 128（2024 年 8 月）起，getBoundingClientRect 报的是屏幕上看到的大小；
 * 更早的版本报的是缩放之前的大小，和触点坐标、innerWidth 对不上：选将右边的资料框会伸出屏幕，提示条、指向线会偏。
 * 安卓应用用的是手机自带的网页组件，不少手机停在旧版。这里实测一下，旧的就换算成新口径，新的什么也不做。
 */
const proto = Element.prototype;
const native = proto.getBoundingClientRect;

/** html 那一层不算：游戏不缩放它，而有的旧版安卓网页组件会在那里报出屏幕的像素倍率 */
function zoomOf(node) {
	let zoom = 1;
	for (let at = node; at && at !== document.documentElement; at = at.parentElement) zoom *= parseFloat(getComputedStyle(at).zoom) || 1;
	return zoom;
}

function isOldEngine() {
	const probe = document.createElement("div");
	probe.style.cssText = "position:fixed;width:10px;height:10px;zoom:2;visibility:hidden";
	document.documentElement.append(probe);
	const old = native.call(probe).width < 15;
	probe.remove();
	return old;
}

const old = isOldEngine();

if (old) {
	proto.getBoundingClientRect = function () {
		const rect = native.call(this);
		const zoom = zoomOf(this);
		return zoom === 1 ? rect : new DOMRect(rect.x * zoom, rect.y * zoom, rect.width * zoom, rect.height * zoom);
	};
}

/** 骨骼动画自己分了新旧两套算法，旧版那套要的正是原来的数 */
export function keepSpineRect() {
	const spine = window.decadeUI?.APNode?.prototype;
	const calc = spine?._calcReferBounds;
	if (!old || typeof calc !== "function" || spine._plusRect) return;
	spine._plusRect = true;
	spine._calcReferBounds = function (node) {
		return calc.call(this, { getBoundingClientRect: () => native.call(node) });
	};
}
