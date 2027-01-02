/**
 * @fileoverview 十周年体验增强 - 帧率显示
 * @description 关闭时不注册任何 requestAnimationFrame，零开销；开启后每秒刷新一次文字，避免自身造成重排。
 */

/** 单帧超过该时长（毫秒）记为一次卡顿 */
const JANK_THRESHOLD = 50;

let node = null;
let rafId = 0;

const stop = () => {
	if (rafId) cancelAnimationFrame(rafId);
	rafId = 0;
	node?.remove();
	node = null;
};

const begin = () => {
	if (rafId) return;
	node = document.createElement("div");
	node.className = "dui-plus-fps";
	node.textContent = "-- FPS";
	document.body.appendChild(node);

	let frames = 0;
	let janks = 0;
	let windowStart = performance.now();
	let prev = windowStart;

	const tick = now => {
		// 切到后台再回来时浏览器会暂停 rAF，这段空白不算卡顿
		if (now - prev > 1000) {
			frames = 0;
			janks = 0;
			windowStart = now;
		}
		frames++;
		if (now - prev > JANK_THRESHOLD && now - prev <= 1000) janks++;
		prev = now;

		const elapsed = now - windowStart;
		if (elapsed >= 1000) {
			const fps = Math.round((frames * 1000) / elapsed);
			node.textContent = `${fps} FPS · 卡顿 ${janks}`;
			node.dataset.level = fps >= 50 && janks === 0 ? "good" : fps >= 30 ? "fair" : "poor";
			frames = 0;
			janks = 0;
			windowStart = now;
		}
		rafId = requestAnimationFrame(tick);
	};
	rafId = requestAnimationFrame(tick);
};

/**
 * 开关帧率显示
 * @param {boolean} enabled
 */
export function setFpsMeterEnabled(enabled) {
	if (enabled) begin();
	else stop();
}
