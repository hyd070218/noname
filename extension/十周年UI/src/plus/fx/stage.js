/**
 * @fileoverview 打击特效舞台：独立 Canvas 2D 图层
 * @description
 * - 一块全屏画布挂在 <html> 下（不受 body 缩放影响），pointer-events: none；
 * - 只有特效播放时才跑 requestAnimationFrame，播完立即停帧并清空，空闲零开销；
 * - 位置只在特效生成那一刻读取一次（getBoundingClientRect），绝不逐帧读取布局。
 */
import { fxRandom } from "../dom.js";

let canvas = null;
let ctx = null;
let width = 0;
let height = 0;
let dpr = 1;
let raf = 0;
let last = 0;
/** @type {Array<{ start: number, duration: number, draw: Function }>} */
const effects = [];

function ensureCanvas() {
	if (canvas) return;
	canvas = document.createElement("canvas");
	canvas.className = "plus-fx-canvas";
	document.documentElement.appendChild(canvas);
	ctx = canvas.getContext("2d");
	resize();
	window.addEventListener("resize", resize);
}

function resize() {
	if (!canvas) return;
	dpr = Math.min(window.devicePixelRatio || 1, 1.5);
	width = window.innerWidth;
	height = window.innerHeight;
	canvas.width = Math.round(width * dpr);
	canvas.height = Math.round(height * dpr);
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function frame(now) {
	ctx.clearRect(0, 0, width, height);
	const dt = Math.min(0.05, (now - (last || now)) / 1000);
	last = now;
	for (let i = effects.length - 1; i >= 0; i--) {
		const fx = effects[i];
		const t = (now - fx.start) / fx.duration;
		if (t >= 1) {
			effects.splice(i, 1);
			continue;
		}
		ctx.save();
		try {
			fx.draw(ctx, Math.max(0, t), dt, now);
		} catch (e) {
			effects.splice(i, 1);
			console.warn("[十周年UI·体验增强] 特效绘制失败：", e);
		}
		ctx.restore();
	}
	if (effects.length) {
		raf = requestAnimationFrame(frame);
	} else {
		raf = 0;
		last = 0;
		ctx.clearRect(0, 0, width, height);
	}
}

/**
 * 播放一个画布特效
 * @param {number} duration - 毫秒
 * @param {(ctx: CanvasRenderingContext2D, t: number, dt: number, now: number) => void} draw - t 为 0~1 进度
 * @param {number} [delay]
 */
export function play(duration, draw, delay = 0) {
	ensureCanvas();
	const add = () => {
		if (effects.length > 40) effects.shift();
		effects.push({ start: performance.now(), duration, draw });
		if (!raf) raf = requestAnimationFrame(frame);
	};
	if (delay > 0) setTimeout(add, delay);
	else add();
}

/** 读取元素中心与尺寸（仅在特效生成时调用一次） */
export function rectOf(el) {
	if (!el?.getBoundingClientRect) return null;
	const r = el.getBoundingClientRect();
	if (!r.width && !r.height) return null;
	return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, left: r.left, top: r.top };
}

export const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });

export const easeOut = t => 1 - (1 - t) ** 3;
export const easeIn = t => t * t * t;
export const rand = (a, b) => a + fxRandom() * (b - a);
