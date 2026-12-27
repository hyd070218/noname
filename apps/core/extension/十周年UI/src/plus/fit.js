/**
 * @fileoverview 整屏等比适配
 * @description
 * 官方客户端是一张固定比例的画布：窗口多大，武将牌、手牌、按钮就跟着放多大，武将牌始终约占窗口高度的四分之一。
 * 本体和十周年UI 用的是固定像素，1080P 全屏时武将牌只剩六分之一高，桌面又空又小。
 * 这里把窗口换算成「设备缩放」（本体的 game.deviceZoom，十周年UI 用 body 的 zoom 落实，文字和图片照样清晰）：
 * - 比 1280×720 大：等比放大到铺满；
 * - 1280×720 到 980×500 之间：保持原大小，由座次自适应收一点间距；
 * - 比 980×500 还小（手机横屏）：等比缩小，摆法和大屏一致。
 * 设置里的「界面缩放」在这个基础上再乘，存的仍是本体的 ui_zoom。
 */
import { lib, game, ui } from "noname";

/** 设计稿尺寸：各处样式都按它调过 */
const DESIGN = { w: 1280, h: 720 };
/** 牌桌能完整摆下的最小尺寸（与本体给手机横屏定的一致，再小就按比例缩） */
const LEAST = { w: 980, h: 500 };
const MAX_FIT = 4;

const round = value => Math.round(value * 1000) / 1000;

const windowSize = () => ({ w: document.documentElement.clientWidth || window.innerWidth, h: document.documentElement.clientHeight || window.innerHeight });

/** 当前窗口该放大多少 */
export function fitScale() {
	const { w, h } = windowSize();
	if (!w || !h) return 1;
	const grow = Math.min(w / DESIGN.w, h / DESIGN.h);
	if (grow >= 1) return Math.min(MAX_FIT, round(grow));
	return round(Math.min(1, w / LEAST.w, h / LEAST.h));
}

/** 玩家自己又放大时，也不能把牌桌挤到摆不下 */
function clampZoom(zoom) {
	const { w, h } = windowSize();
	return round(Math.min(zoom, Math.max(fitScale(), Math.min(w / LEAST.w, h / LEAST.h))));
}

const userZoom = () => {
	const value = Number.parseInt(lib.config.ui_zoom, 10);
	return value >= 50 && value <= 300 ? value / 100 : 1;
};

/** 立即按窗口大小重排一次 */
export function applyFit() {
	ui.updated?.();
	const zoom = clampZoom((game.deviceZoom || 1) * userZoom());
	// 特效、大字挂在 html 下，不受 body 的缩放影响：样式里按这个数一起放大
	document.documentElement.style.setProperty("--plus-zoom", String(zoom));
	if (game.documentZoom === zoom && document.body.style.zoom === String(zoom)) return;
	game.documentZoom = zoom;
	ui.updatez?.();
	window.decadeUI?.layout?.resize?.();
}

let installed = false;

/** 扩展导入时调用：本体每次量窗口（ui.updated）都改用等比适配 */
export function installFit() {
	if (installed || typeof ui.updated !== "function") return;
	installed = true;
	ui.updated = () => {
		game.deviceZoom = fitScale();
	};
	// 本体要等窗口停下半秒才重排；这里当帧跟上，拖窗口时不会先错位再跳回来
	let raf = 0;
	window.addEventListener("resize", () => {
		if (raf || !ui.arena) return;
		raf = requestAnimationFrame(() => {
			raf = 0;
			applyFit();
		});
	});
}
