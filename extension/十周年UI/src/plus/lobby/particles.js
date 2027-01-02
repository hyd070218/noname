/**
 * @fileoverview 大厅背景微粒：暗金星火上升 + 花瓣飘落 + 月华金尘
 * @description
 * 单个 Canvas 2D 图层，粒子贴图预先离屏绘制一次，每帧只做 drawImage（无滤镜、无布局读取）。
 * 金尘是极小的四芒星点，集中在看板舞台与月光一侧缓慢浮游、明灭闪烁，给舞台加一层空气感。
 * 页面不可见或大厅关闭时自动停帧；设备像素比封顶 1.5，保证低端机也稳 60fps。
 */
import { fxRandom } from "../dom.js";

const EMBER_COUNT = 40;
const PETAL_COUNT = 16;
const DUST_COUNT = 34;

function makeEmberSprite() {
	const size = 32;
	const c = document.createElement("canvas");
	c.width = c.height = size;
	const g = c.getContext("2d");
	const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
	grad.addColorStop(0, "rgba(255,240,190,1)");
	grad.addColorStop(0.25, "rgba(255,196,90,0.85)");
	grad.addColorStop(0.6, "rgba(214,120,30,0.25)");
	grad.addColorStop(1, "rgba(214,120,30,0)");
	g.fillStyle = grad;
	g.fillRect(0, 0, size, size);
	return c;
}

/** 金尘：柔光圆点 + 细十字芒，像月光里浮动的金箔碎屑 */
function makeDustSprite() {
	const size = 24;
	const c = document.createElement("canvas");
	c.width = c.height = size;
	const g = c.getContext("2d");
	const mid = size / 2;
	const glow = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
	glow.addColorStop(0, "rgba(255,248,220,1)");
	glow.addColorStop(0.18, "rgba(255,226,150,0.9)");
	glow.addColorStop(0.45, "rgba(240,190,90,0.18)");
	glow.addColorStop(1, "rgba(240,190,90,0)");
	g.fillStyle = glow;
	g.fillRect(0, 0, size, size);
	g.strokeStyle = "rgba(255,240,200,0.55)";
	g.lineWidth = 1;
	g.beginPath();
	g.moveTo(mid, 1);
	g.lineTo(mid, size - 1);
	g.moveTo(1, mid);
	g.lineTo(size - 1, mid);
	g.stroke();
	return c;
}

function makePetalSprite(hue) {
	const c = document.createElement("canvas");
	c.width = 28;
	c.height = 20;
	const g = c.getContext("2d");
	const grad = g.createLinearGradient(0, 0, 28, 20);
	grad.addColorStop(0, `hsla(${hue},80%,92%,0.95)`);
	grad.addColorStop(1, `hsla(${hue},70%,72%,0.85)`);
	g.fillStyle = grad;
	g.beginPath();
	g.moveTo(2, 10);
	g.bezierCurveTo(6, 0, 20, 0, 26, 8);
	g.bezierCurveTo(22, 12, 24, 16, 26, 12);
	g.bezierCurveTo(20, 20, 6, 20, 2, 10);
	g.fill();
	return c;
}

const rand = (a, b) => a + fxRandom() * (b - a);

/**
 * 在容器中启动微粒层
 * @param {HTMLElement} container
 * @returns {{ start(): void, stop(): void, destroy(): void }}
 */
export function createParticles(container) {
	const canvas = document.createElement("canvas");
	canvas.className = "plus-lobby-particles";
	container.appendChild(canvas);
	const ctx = canvas.getContext("2d");
	const ember = makeEmberSprite();
	const dust = makeDustSprite();
	const petals = [makePetalSprite(345), makePetalSprite(352), makePetalSprite(10)];

	let width = 0;
	let height = 0;
	let raf = 0;
	let last = 0;
	let running = false;
	const items = [];

	const resize = () => {
		const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
		width = container.clientWidth || window.innerWidth;
		height = container.clientHeight || window.innerHeight;
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(height * dpr);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	};

	const spawnEmber = initial => ({
		kind: 0,
		x: rand(0, width),
		y: initial ? rand(0, height) : height + rand(0, 40),
		vx: rand(-8, 8),
		vy: rand(-38, -16),
		size: rand(5, 13),
		life: rand(0, Math.PI * 2),
		flicker: rand(2, 5),
	});
	const spawnPetal = initial => ({
		kind: 1,
		x: rand(-40, width),
		y: initial ? rand(0, height) : rand(-60, -20),
		vx: rand(14, 34),
		vy: rand(20, 42),
		rot: rand(0, Math.PI * 2),
		vr: rand(-1.2, 1.2),
		sway: rand(0, Math.PI * 2),
		size: rand(0.55, 1.05),
		sprite: petals[Math.floor(fxRandom() * petals.length)],
	});

	// 金尘偏向画面中右（看板舞台与月亮一侧），缓慢漂浮，生命周期内淡入淡出
	const spawnDust = initial => ({
		kind: 2,
		x: width * (0.3 + 0.65 * fxRandom()),
		y: height * (0.08 + 0.72 * fxRandom()),
		vx: rand(-6, 6),
		vy: rand(-10, -3),
		size: rand(3, 7.5),
		age: initial ? rand(0, 1) : 0,
		span: rand(5, 9),
		twinkle: rand(0, Math.PI * 2),
	});

	const seed = () => {
		items.length = 0;
		for (let i = 0; i < EMBER_COUNT; i++) items.push(spawnEmber(true));
		for (let i = 0; i < PETAL_COUNT; i++) items.push(spawnPetal(true));
		for (let i = 0; i < DUST_COUNT; i++) items.push(spawnDust(true));
	};

	const frame = now => {
		if (!running) return;
		raf = requestAnimationFrame(frame);
		const dt = Math.min(0.05, (now - (last || now)) / 1000);
		last = now;
		ctx.clearRect(0, 0, width, height);
		ctx.globalCompositeOperation = "lighter";
		for (let i = 0; i < items.length; i++) {
			const p = items[i];
			if (p.kind === 0) {
				p.life += dt * p.flicker;
				p.x += (p.vx + Math.sin(p.life) * 6) * dt;
				p.y += p.vy * dt;
				if (p.y < -20) items[i] = spawnEmber(false);
				ctx.globalAlpha = 0.45 + 0.4 * Math.sin(p.life) ** 2;
				ctx.drawImage(ember, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
			} else if (p.kind === 2) {
				p.age += dt / p.span;
				if (p.age >= 1) {
					items[i] = spawnDust(false);
					continue;
				}
				p.twinkle += dt * 3.2;
				p.x += p.vx * dt;
				p.y += p.vy * dt;
				// 生命周期两端淡入淡出 × 闪烁
				const fade = Math.sin(Math.PI * p.age);
				ctx.globalAlpha = fade * (0.35 + 0.65 * Math.abs(Math.sin(p.twinkle)));
				const s = p.size * (0.8 + 0.25 * Math.sin(p.twinkle * 0.7));
				ctx.drawImage(dust, p.x - s, p.y - s, s * 2, s * 2);
			}
		}
		ctx.globalCompositeOperation = "source-over";
		for (let i = 0; i < items.length; i++) {
			const p = items[i];
			if (p.kind !== 1) continue;
			p.sway += dt * 1.6;
			p.rot += p.vr * dt;
			p.x += (p.vx + Math.sin(p.sway) * 18) * dt;
			p.y += p.vy * dt;
			if (p.y > height + 30 || p.x > width + 40) items[i] = spawnPetal(false);
			ctx.globalAlpha = 0.75;
			ctx.save();
			ctx.translate(p.x, p.y);
			ctx.rotate(p.rot);
			ctx.scale(p.size, p.size * (0.55 + 0.45 * Math.abs(Math.cos(p.sway))));
			ctx.drawImage(p.sprite, -14, -10);
			ctx.restore();
		}
		ctx.globalAlpha = 1;
	};

	const onVisibility = () => (document.hidden ? api.stop() : api.start());
	window.addEventListener("resize", resize);
	document.addEventListener("visibilitychange", onVisibility);

	const api = {
		start() {
			if (running) return;
			running = true;
			last = 0;
			resize();
			if (!items.length) seed();
			raf = requestAnimationFrame(frame);
		},
		stop() {
			running = false;
			cancelAnimationFrame(raf);
		},
		destroy() {
			api.stop();
			window.removeEventListener("resize", resize);
			document.removeEventListener("visibilitychange", onVisibility);
			canvas.remove();
		},
	};
	return api;
}
