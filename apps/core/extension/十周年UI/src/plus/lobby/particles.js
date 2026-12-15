/**
 * @fileoverview 大厅背景微粒：暗金星火上升 + 花瓣飘落
 * @description
 * 单个 Canvas 2D 图层，粒子贴图预先离屏绘制一次，每帧只做 drawImage（无滤镜、无布局读取）。
 * 页面不可见或大厅关闭时自动停帧；设备像素比封顶 1.5，保证低端机也稳 60fps。
 */
import { fxRandom } from "../dom.js";

const EMBER_COUNT = 46;
const PETAL_COUNT = 18;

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

	const seed = () => {
		items.length = 0;
		for (let i = 0; i < EMBER_COUNT; i++) items.push(spawnEmber(true));
		for (let i = 0; i < PETAL_COUNT; i++) items.push(spawnPetal(true));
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
			if (p.kind !== 0) continue;
			p.life += dt * p.flicker;
			p.x += (p.vx + Math.sin(p.life) * 6) * dt;
			p.y += p.vy * dt;
			if (p.y < -20) items[i] = spawnEmber(false);
			ctx.globalAlpha = 0.45 + 0.4 * Math.sin(p.life) ** 2;
			ctx.drawImage(ember, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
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
