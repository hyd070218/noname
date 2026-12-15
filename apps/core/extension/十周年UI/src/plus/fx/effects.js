/**
 * @fileoverview 打击特效绘制：刀光、烈焰、紫电、冰霜、无懈八卦、铁索、惩魄符文、护甲碎裂
 * @description 全部为 Canvas 2D 矢量/预渲染贴图绘制，不使用任何滤镜；光晕用预渲染径向渐变贴图 + lighter 混合。
 */
import { play, easeOut, rand } from "./stage.js";
import { fxRandom } from "../dom.js";

const spriteCache = new Map();

/** 预渲染径向光点贴图 */
function glowSprite(color, size = 64) {
	const key = `${color}|${size}`;
	if (spriteCache.has(key)) return spriteCache.get(key);
	const c = document.createElement("canvas");
	c.width = c.height = size;
	const g = c.getContext("2d");
	const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
	grad.addColorStop(0, "rgba(255,255,255,1)");
	grad.addColorStop(0.18, color);
	grad.addColorStop(1, "rgba(0,0,0,0)");
	g.fillStyle = grad;
	g.fillRect(0, 0, size, size);
	spriteCache.set(key, c);
	return c;
}

const PALETTE = {
	normal: { blade: "rgba(255,40,40,1)", edge: "rgba(255,210,190,1)", glow: "rgba(255,40,30,0.9)" },
	fire: { blade: "rgba(255,120,20,1)", edge: "rgba(255,240,160,1)", glow: "rgba(255,110,20,0.9)" },
	thunder: { blade: "rgba(170,110,255,1)", edge: "rgba(230,220,255,1)", glow: "rgba(150,90,255,0.9)" },
	ice: { blade: "rgba(90,210,255,1)", edge: "rgba(230,250,255,1)", glow: "rgba(80,200,255,0.9)" },
};

/**
 * 刀光（普杀猩红 / 火杀烈焰 / 雷杀紫电 / 冰杀寒霜）
 * @param {{x:number,y:number,w:number,h:number}} rect
 * @param {"normal"|"fire"|"thunder"|"ice"} kind
 * @param {number} level - 1 简约 2 标准 3 华丽
 */
export function slash(rect, kind = "normal", level = 2) {
	const pal = PALETTE[kind] || PALETTE.normal;
	const size = Math.max(rect.w, rect.h) * 1.15;
	const angle = rand(-0.9, -0.5);
	const sparks = Array.from({ length: level >= 3 ? 22 : level === 2 ? 14 : 6 }, () => ({
		a: angle + Math.PI / 2 + rand(-0.9, 0.9) + (fxRandom() < 0.5 ? Math.PI : 0),
		v: rand(140, 420),
		s: rand(6, 16),
	}));
	const sprite = glowSprite(pal.glow);
	play(620, (ctx, t) => {
		const reveal = easeOut(Math.min(1, t / 0.32));
		const alpha = t < 0.45 ? 1 : 1 - (t - 0.45) / 0.55;
		ctx.translate(rect.x, rect.y);
		ctx.rotate(angle);
		ctx.globalCompositeOperation = "lighter";
		// 月牙刀光：两条二次曲线围成的新月形，按进度展开
		const half = size / 2;
		const end = -half + size * reveal;
		ctx.globalAlpha = alpha;
		const grad = ctx.createLinearGradient(-half, 0, end, 0);
		grad.addColorStop(0, "rgba(0,0,0,0)");
		grad.addColorStop(0.6, pal.blade);
		grad.addColorStop(1, pal.edge);
		ctx.fillStyle = grad;
		ctx.beginPath();
		ctx.moveTo(-half, 0);
		ctx.quadraticCurveTo((end - half) / 2, -size * 0.2, end, 0);
		ctx.quadraticCurveTo((end - half) / 2, -size * 0.06, -half, 0);
		ctx.fill();
		ctx.strokeStyle = pal.edge;
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.moveTo(-half, 0);
		ctx.quadraticCurveTo((end - half) / 2, -size * 0.2, end, 0);
		ctx.stroke();
		// 落点光晕与火星
		const burst = Math.max(0, (t - 0.12) / 0.88);
		if (burst > 0) {
			ctx.globalAlpha = alpha * (1 - burst);
			const r = size * (0.25 + 0.5 * burst);
			ctx.drawImage(sprite, -r, -r, r * 2, r * 2);
			ctx.globalAlpha = alpha;
			for (const sp of sparks) {
				const d = sp.v * burst * 0.6;
				const sx = Math.cos(sp.a - angle) * d;
				const sy = Math.sin(sp.a - angle) * d;
				const s = sp.s * (1 - burst);
				ctx.drawImage(sprite, sx - s, sy - s, s * 2, s * 2);
			}
		}
	});
	if (kind === "fire" && level >= 2) flames(rect, level);
	if (kind === "thunder") lightning(rect, level);
	if (kind === "ice" && level >= 2) shards(rect, "rgba(160,230,255,0.95)", 10);
}

/** 烈焰升腾 */
export function flames(rect, level = 2) {
	const sprite = glowSprite("rgba(255,120,30,0.9)");
	const parts = Array.from({ length: level >= 3 ? 26 : 16 }, () => ({
		x: rand(-rect.w * 0.4, rect.w * 0.4),
		y: rand(rect.h * 0.1, rect.h * 0.45),
		v: rand(90, 200),
		s: rand(14, 30),
		d: rand(0, 0.35),
	}));
	play(900, (ctx, t) => {
		ctx.translate(rect.x, rect.y);
		ctx.globalCompositeOperation = "lighter";
		for (const p of parts) {
			const k = (t - p.d) / (1 - p.d);
			if (k <= 0) continue;
			ctx.globalAlpha = Math.max(0, 1 - k) * 0.9;
			const s = p.s * (1 - k * 0.6);
			ctx.drawImage(sprite, p.x + Math.sin(k * 9 + p.s) * 6 - s, p.y - p.v * k - s, s * 2, s * 2);
		}
	});
}

/** 紫电：从目标上方劈下的折线闪电，带闪烁 */
export function lightning(rect, level = 2) {
	const startY = Math.max(0, rect.y - rect.h * 2.2);
	const bolts = Array.from({ length: level >= 3 ? 2 : 1 }, () => {
		const pts = [[rect.x + rand(-40, 40), startY]];
		const steps = 10;
		for (let i = 1; i <= steps; i++) {
			const k = i / steps;
			pts.push([rect.x + rand(-26, 26) * (1 - k * 0.6), startY + (rect.y - startY) * k]);
		}
		return pts;
	});
	const sprite = glowSprite("rgba(160,100,255,0.9)", 96);
	play(520, (ctx, t) => {
		const flicker = t < 0.6 ? (fxRandom() < 0.75 ? 1 : 0.35) : 1 - (t - 0.6) / 0.4;
		ctx.globalCompositeOperation = "lighter";
		ctx.globalAlpha = flicker;
		for (const pts of bolts) {
			for (const [width, color] of [
				[9, "rgba(140,80,255,0.35)"],
				[3, "rgba(220,200,255,0.95)"],
			]) {
				ctx.lineWidth = width;
				ctx.strokeStyle = color;
				ctx.lineJoin = "miter";
				ctx.beginPath();
				pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
				ctx.stroke();
			}
		}
		const r = rect.w * (0.6 + t * 0.5);
		ctx.drawImage(sprite, rect.x - r, rect.y - r, r * 2, r * 2);
	});
}

/** 碎片飞散（护甲碎裂、冰霜） */
export function shards(rect, color = "rgba(225,235,245,0.95)", count = 14) {
	const parts = Array.from({ length: count }, () => ({
		a: rand(0, Math.PI * 2),
		v: rand(80, 220),
		r: rand(0, Math.PI),
		vr: rand(-8, 8),
		s: rand(5, 12),
	}));
	play(760, (ctx, t) => {
		const k = easeOut(t);
		ctx.translate(rect.x, rect.y);
		ctx.globalAlpha = 1 - t;
		ctx.fillStyle = color;
		ctx.strokeStyle = "rgba(255,255,255,0.9)";
		ctx.lineWidth = 1;
		for (const p of parts) {
			ctx.save();
			ctx.translate(Math.cos(p.a) * p.v * k, Math.sin(p.a) * p.v * k + 60 * t * t);
			ctx.rotate(p.r + p.vr * t);
			ctx.beginPath();
			ctx.moveTo(0, -p.s);
			ctx.lineTo(p.s * 0.6, p.s * 0.4);
			ctx.lineTo(-p.s * 0.5, p.s * 0.6);
			ctx.closePath();
			ctx.fill();
			ctx.stroke();
			ctx.restore();
		}
	});
}

/** 护甲碎裂：银色盾徽裂开 + 碎片 */
export function armorBreak(rect) {
	play(520, (ctx, t) => {
		ctx.translate(rect.x, rect.y - rect.h * 0.15);
		const s = 26 * (1 + t * 0.3);
		ctx.globalAlpha = 1 - t;
		ctx.fillStyle = "rgba(210,220,232,0.9)";
		ctx.strokeStyle = "rgba(255,255,255,1)";
		ctx.lineWidth = 2;
		const split = t * 14;
		for (const side of [-1, 1]) {
			ctx.save();
			ctx.translate(side * split, 0);
			ctx.rotate(side * t * 0.5);
			ctx.beginPath();
			ctx.moveTo(0, -s);
			ctx.lineTo(side * s * 0.85, -s * 0.6);
			ctx.lineTo(side * s * 0.7, s * 0.3);
			ctx.lineTo(0, s);
			ctx.closePath();
			ctx.fill();
			ctx.stroke();
			ctx.restore();
		}
	});
	shards(rect, "rgba(205,215,228,0.95)", 12);
}

const TRIGRAMS = [
	[1, 1, 1],
	[0, 1, 1],
	[1, 0, 1],
	[0, 0, 1],
	[1, 1, 0],
	[0, 1, 0],
	[1, 0, 0],
	[0, 0, 0],
];

/** 无懈可击：金色八卦结界 */
export function bagua(x, y, radius = 110, level = 2) {
	const sprite = glowSprite("rgba(255,200,80,0.85)", 128);
	play(level >= 3 ? 1400 : 1100, (ctx, t) => {
		const appear = easeOut(Math.min(1, t / 0.3));
		const alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
		const r = radius * (0.6 + 0.4 * appear);
		ctx.translate(x, y);
		ctx.globalAlpha = alpha * 0.8;
		ctx.globalCompositeOperation = "lighter";
		ctx.drawImage(sprite, -r * 1.6, -r * 1.6, r * 3.2, r * 3.2);
		ctx.globalCompositeOperation = "source-over";
		ctx.globalAlpha = alpha;
		// 外环
		ctx.rotate(t * 1.4);
		ctx.strokeStyle = "rgba(255,214,120,0.95)";
		ctx.lineWidth = 3;
		ctx.beginPath();
		ctx.arc(0, 0, r, 0, Math.PI * 2);
		ctx.stroke();
		ctx.lineWidth = 1.2;
		ctx.beginPath();
		ctx.arc(0, 0, r * 0.93, 0, Math.PI * 2);
		ctx.stroke();
		// 八卦爻
		ctx.fillStyle = "rgba(255,226,150,0.95)";
		for (let i = 0; i < 8; i++) {
			ctx.save();
			ctx.rotate((i * Math.PI) / 4);
			ctx.translate(0, -r * 0.74);
			TRIGRAMS[i].forEach((solid, row) => {
				const yy = row * 7 - 7;
				const w = r * 0.32;
				if (solid) ctx.fillRect(-w / 2, yy, w, 4);
				else {
					ctx.fillRect(-w / 2, yy, w * 0.4, 4);
					ctx.fillRect(w * 0.1, yy, w * 0.4, 4);
				}
			});
			ctx.restore();
		}
		// 太极
		ctx.rotate(-t * 3.2);
		const ir = r * 0.36;
		ctx.fillStyle = "rgba(255,236,190,0.95)";
		ctx.beginPath();
		ctx.arc(0, 0, ir, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "rgba(60,36,10,0.9)";
		ctx.beginPath();
		ctx.arc(0, 0, ir, -Math.PI / 2, Math.PI / 2);
		ctx.arc(0, ir / 2, ir / 2, Math.PI / 2, -Math.PI / 2, true);
		ctx.arc(0, -ir / 2, ir / 2, Math.PI / 2, -Math.PI / 2);
		ctx.fill();
		ctx.beginPath();
		ctx.arc(0, -ir / 2, ir / 7, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "rgba(255,236,190,0.95)";
		ctx.beginPath();
		ctx.arc(0, ir / 2, ir / 7, 0, Math.PI * 2);
		ctx.fill();
	});
}

/** 铁索连环：链环沿椭圆依次扣上 */
export function chainLock(rect) {
	const links = 16;
	play(900, (ctx, t) => {
		const show = Math.min(1, t / 0.5);
		const alpha = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
		ctx.translate(rect.x, rect.y);
		ctx.globalAlpha = alpha;
		ctx.lineWidth = 3;
		const rx = rect.w * 0.62;
		const ry = rect.h * 0.18;
		for (let i = 0; i < links * show; i++) {
			const a = (i / links) * Math.PI * 2 + t * 0.8;
			ctx.save();
			ctx.translate(Math.cos(a) * rx, Math.sin(a) * ry + rect.h * 0.18);
			ctx.rotate(a + Math.PI / 2);
			ctx.strokeStyle = i % 2 ? "rgba(200,205,215,0.95)" : "rgba(150,155,170,0.95)";
			ctx.beginPath();
			ctx.ellipse(0, 0, 7, 4, 0, 0, Math.PI * 2);
			ctx.stroke();
			ctx.restore();
		}
		if (t > 0.45 && t < 0.65) {
			ctx.globalCompositeOperation = "lighter";
			ctx.globalAlpha = 1 - Math.abs(t - 0.55) / 0.1;
			const s = rect.w * 0.9;
			ctx.drawImage(glowSprite("rgba(230,230,255,0.8)"), -s / 2, -s / 2 + rect.h * 0.18, s, s);
		}
	});
}

/** 符文光环（冥赵云【惩魄】领域）：幽冥暗紫，旋转脉冲 */
export function runeRing(rect, { radius, text = "冥魄域镇", duration = 1500 } = {}) {
	const r0 = radius || Math.max(rect.w, rect.h) * 0.62;
	const glyphs = text.split("");
	const sprite = glowSprite("rgba(150,70,255,0.8)", 96);
	play(duration, (ctx, t) => {
		const pulse = 1 + 0.06 * Math.sin(t * Math.PI * 6);
		const alpha = t < 0.15 ? t / 0.15 : t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1;
		const r = r0 * pulse;
		ctx.translate(rect.x, rect.y);
		ctx.globalAlpha = alpha * 0.7;
		ctx.globalCompositeOperation = "lighter";
		ctx.drawImage(sprite, -r * 1.3, -r * 1.3, r * 2.6, r * 2.6);
		ctx.globalCompositeOperation = "source-over";
		ctx.globalAlpha = alpha;
		ctx.rotate(t * 2);
		ctx.strokeStyle = "rgba(190,130,255,0.95)";
		ctx.lineWidth = 2;
		ctx.setLineDash([10, 6]);
		ctx.beginPath();
		ctx.arc(0, 0, r, 0, Math.PI * 2);
		ctx.stroke();
		ctx.setLineDash([]);
		ctx.beginPath();
		ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
		ctx.stroke();
		ctx.fillStyle = "rgba(235,215,255,1)";
		ctx.font = `bold ${Math.round(r * 0.2)}px PlusBrush, xingkai, "STKaiti", serif`;
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		const n = 8;
		for (let i = 0; i < n; i++) {
			ctx.save();
			ctx.rotate((i / n) * Math.PI * 2);
			ctx.translate(0, -r * 0.92);
			ctx.fillText(glyphs[i % glyphs.length], 0, 0);
			ctx.restore();
		}
	});
}

/** 金色冲击环（技能发动、连杀） */
export function goldRing(x, y, radius = 160) {
	play(700, (ctx, t) => {
		const k = easeOut(t);
		ctx.globalAlpha = 1 - t;
		ctx.strokeStyle = "rgba(255,214,120,0.95)";
		ctx.lineWidth = 6 * (1 - t) + 1;
		ctx.beginPath();
		ctx.arc(x, y, radius * (0.3 + k), 0, Math.PI * 2);
		ctx.stroke();
	});
}
