/**
 * @fileoverview 定制层自制音效的“乐谱”：全部由这份脚本从零合成，不含任何采样素材，可随意修改、再分发
 * @description
 * 用法：node src/plus/sounds/render.mjs [名字 ...]（需要本机有 ffmpeg）。不写名字就全部重做，成品是同目录下的 mp3。
 *
 * 做法：木、玉、铜、皮鼓用“模态合成”（一次敲击 = 一组各自衰减的正弦），牌面摩擦用带颗粒的滤波噪声，古筝用拨弦模型
 * （Karplus-Strong），最后都过同一间小屋子的混响，听起来像一套东西。响度在播放时统一配平，这里只管音色。
 */
import { spawnSync } from "node:child_process";
import { writeFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";

const SR = 44100;
const HERE = path.dirname(fileURLToPath(import.meta.url));

/** 固定种子的随机数：同一份脚本每次出来的声音一模一样 */
let seed = 7;
const rand = () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** 双声道缓冲 */
const canvas = seconds => ({ L: new Float64Array(Math.ceil(seconds * SR)), R: new Float64Array(Math.ceil(seconds * SR)) });
const put = (out, i, value, pan = 0) => {
	if (i < 0 || i >= out.L.length) return;
	out.L[i] += value * Math.SQRT1_2 * (pan > 0 ? 1 - pan : 1) * 1.2;
	out.R[i] += value * Math.SQRT1_2 * (pan < 0 ? 1 + pan : 1) * 1.2;
};

/* ---------------- 发声体 ---------------- */

/** 各种材质的分音：[相对频率, 响度, 衰减秒数] */
const BODY = {
	wood: [
		[1, 1, 0.055],
		[2.72, 0.45, 0.03],
		[5.1, 0.22, 0.016],
		[7.9, 0.1, 0.01],
	],
	jade: [
		[1, 1, 0.22],
		[2.42, 0.5, 0.13],
		[4.16, 0.28, 0.08],
		[5.9, 0.12, 0.05],
	],
	bronze: [
		[0.5, 0.4, 1.3],
		[1, 1, 1],
		[1.19, 0.45, 0.75],
		[1.5, 0.3, 0.6],
		[2, 0.5, 0.5],
		[2.52, 0.28, 0.36],
		[3.02, 0.22, 0.28],
		[4.1, 0.14, 0.18],
		[5.4, 0.08, 0.12],
	],
	steel: [
		[1, 0.8, 0.42],
		[1.47, 0.6, 0.35],
		[2.09, 0.7, 0.3],
		[2.56, 0.45, 0.24],
		[3.39, 0.4, 0.2],
		[4.71, 0.25, 0.14],
	],
};

/** 敲一下：body 材质，f 基频，ring 余音长短倍数，soft 敲击软硬（秒） */
function strike(out, { t = 0, body, f, amp = 1, ring = 1, soft = 0.0008, pan = 0, bend = 0 }) {
	for (const [ratio, level, decay] of BODY[body]) {
		const freq = f * ratio * (1 + (rand() - 0.5) * 0.006);
		if (freq > 17000) continue;
		const tau = (decay * ring) / 4;
		const phase = rand() * 0.6;
		const start = Math.round(t * SR);
		const length = Math.round(tau * 7.5 * SR);
		let angle = phase;
		for (let i = 0; i < length; i++) {
			const s = i / SR;
			angle += (2 * Math.PI * freq * (1 + bend * Math.exp(-s / 0.012))) / SR;
			put(out, start + i, Math.sin(angle) * level * amp * 0.4 * Math.exp(-s / tau) * (1 - Math.exp(-s / soft)), pan);
		}
	}
}

/** 皮鼓：频率往下掉的正弦 + 鼓皮的一声“噗” */
function drum(out, { t = 0, from = 150, to = 62, amp = 1, decay = 0.3, skin = 0.35 }) {
	const start = Math.round(t * SR);
	let angle = 0;
	for (let i = 0; i < decay * 6 * SR; i++) {
		const s = i / SR;
		angle += (2 * Math.PI * (to + (from - to) * Math.exp(-s / 0.028))) / SR;
		const env = Math.exp(-s / (decay / 2.2)) * (1 - Math.exp(-s / 0.0012));
		// 上面几个分音让小喇叭（笔记本、手机）也听得见这一下，不只剩低频闷响
		const over = 0.5 * Math.sin(angle * 1.59) * Math.exp(-s / 0.07) + 0.42 * Math.sin(angle * 2.3) * Math.exp(-s / 0.045) + 0.3 * Math.sin(angle * 4.1) * Math.exp(-s / 0.022);
		put(out, start + i, Math.tanh((Math.sin(angle) + over) * 1.5) * 0.72 * amp * env);
	}
	brush(out, { t, attack: 0.001, decay: 0.05, low: 260, high: 2600, amp: skin * amp * 1.5 });
}

/** 一段滤波噪声；grain > 0 时加上颗粒感（纸、牌面摩擦），low/high 可写成 [起, 止] 做扫频 */
function brush(out, { t = 0, attack = 0.004, hold = 0, decay = 0.08, low = 800, high = 6000, amp = 0.5, grain = 0, pan = 0, panTo = pan }) {
	const start = Math.round(t * SR);
	const total = attack + hold + decay * 1.6;
	const n = Math.round(total * SR);
	const at = (v, k) => (Array.isArray(v) ? v[0] * (v[1] / v[0]) ** k : v);
	let lp1 = 0;
	let lp2 = 0;
	let hp1 = 0;
	let hp2 = 0;
	let g = 1;
	let goal = 1;
	for (let i = 0; i < n; i++) {
		const s = i / SR;
		const k = i / n;
		if (grain && i % 90 === 0) goal = 1 - grain + grain * 2 * rand() ** 2;
		g += (goal - g) * 0.03;
		const a = 1 - Math.exp((-2 * Math.PI * at(high, k)) / SR);
		const b = 1 - Math.exp((-2 * Math.PI * at(low, k)) / SR);
		const x = rand() * 2 - 1;
		lp1 += a * (x - lp1);
		lp2 += a * (lp1 - lp2);
		hp1 += b * (lp2 - hp1);
		hp2 += b * (lp2 - hp1 - hp2);
		const env = s < attack ? Math.sin(((s / attack) * Math.PI) / 2) ** 2 : s < attack + hold ? 1 : Math.exp((-(s - attack - hold) / decay) * 4.2);
		put(out, start + i, (lp2 - hp1 - hp2) * env * g * amp * 1.8, pan + (panTo - pan) * k);
	}
}

/** 古筝拨弦 */
function pluck(out, { t = 0, f, amp = 0.5, damp = 0.996, bright = 0.55, length = 1.4, pan = 0, slide = 0 }) {
	const period = SR / f;
	const size = Math.ceil(period) + 2;
	const line = new Float64Array(size);
	let prev = 0;
	// 拨片离琴码近，低频少一些
	for (let i = 0; i < size; i++) {
		const x = rand() * 2 - 1;
		prev += bright * (x - prev);
		line[i] = prev;
	}
	// 去掉直流，否则它在环里一直不散，变成听不见却占满音量的底噪
	const mean = line.reduce((sum, v) => sum + v, 0) / size;
	for (let i = 0; i < size; i++) line[i] -= mean;
	const start = Math.round(t * SR);
	let pos = 0;
	let last = 0;
	for (let i = 0; i < length * SR; i++) {
		const s = i / SR;
		const wanted = (period - 0.5) * (1 + slide * Math.exp(-s / 0.05));
		const read = (pos - wanted + size * 4) % size;
		const i0 = Math.floor(read);
		const frac = read - i0;
		const y = line[i0] * (1 - frac) + line[(i0 + 1) % size] * frac;
		const fed = damp * (0.5 * y + 0.5 * last);
		last = y;
		line[pos] = i < size ? line[pos] : fed;
		pos = (pos + 1) % size;
		const fade = Math.min(1, (length - s) / 0.15);
		put(out, start + i, y * amp * fade, pan);
	}
}

/** 小屋子混响：四条互不整除的反馈延迟 */
function room(out, { wet = 0.14, time = 0.45, dark = 3800 }) {
	const delays = [1117, 1361, 1559, 1823];
	const a = 1 - Math.exp((-2 * Math.PI * dark) / SR);
	for (const [side, shift] of [
		["L", 0],
		["R", 23],
	]) {
		const dry = out[side];
		const sum = new Float64Array(dry.length);
		for (const base of delays) {
			const d = base + shift;
			const line = new Float64Array(d);
			const fb = 10 ** ((-3 * d) / SR / time);
			let lp = 0;
			for (let i = 0, p = 0; i < dry.length; i++, p = (p + 1) % d) {
				const y = line[p];
				lp += a * (y - lp);
				line[p] = dry[i] + lp * fb;
				sum[i] += y;
			}
		}
		for (let i = 0; i < dry.length; i++) dry[i] += (sum[i] * wet) / 2;
	}
	return out;
}

/* ---------------- 乐谱 ---------------- */
const NOTE = { d4: 293.7, g4: 392, a4: 440, d5: 587.3, g5: 784, a5: 880, d6: 1174.7 };

/** 一张牌贴着桌面滑过去，停下时轻轻一磕 */
function slide(out, { t = 0, length = 0.07, amp = 0.5, high = 7200, tap = 0.35, pan = 0 }) {
	brush(out, { t, attack: length * 0.45, decay: length, low: [1500, 2300], high: [high * 0.6, high], amp, grain: 0.75, pan });
	const end = t + length * 0.95;
	brush(out, { t: end, attack: 0.0008, decay: 0.012, low: 900, high: 5200, amp: tap, pan });
	strike(out, { t: end, body: "wood", f: 235, amp: tap * 0.5, ring: 0.7, pan });
}

const SCORE = {
	/** 通用按钮：指节轻叩木牌 */
	tap: () => {
		const o = canvas(0.32);
		strike(o, { body: "wood", f: 590, amp: 0.8, bend: 0.05 });
		strike(o, { body: "wood", f: 212, amp: 0.55, ring: 1.2 });
		brush(o, { attack: 0.0006, decay: 0.008, low: 1800, high: 7000, amp: 0.22 });
		return room(o, { wet: 0.1, time: 0.25 });
	},
	/** 换页签：两片玉一碰 */
	tab: () => {
		const o = canvas(0.5);
		strike(o, { body: "jade", f: 1046, amp: 0.45, ring: 0.7 });
		strike(o, { t: 0.028, body: "jade", f: 1568, amp: 0.4, ring: 0.8, pan: 0.15 });
		strike(o, { body: "wood", f: 420, amp: 0.4 });
		return room(o, { wet: 0.14, time: 0.35 });
	},
	/** 开关拨到开 / 关 */
	on: () => {
		const o = canvas(0.45);
		strike(o, { body: "wood", f: 380, amp: 0.6 });
		strike(o, { t: 0.055, body: "jade", f: 1175, amp: 0.5, ring: 0.8 });
		return room(o, { wet: 0.12, time: 0.3 });
	},
	off: () => {
		const o = canvas(0.4);
		strike(o, { body: "jade", f: 880, amp: 0.35, ring: 0.4 });
		strike(o, { t: 0.055, body: "wood", f: 290, amp: 0.8, ring: 1.3 });
		return room(o, { wet: 0.1, time: 0.28 });
	},
	/** 展开卷轴 */
	open: () => {
		const o = canvas(0.75);
		brush(o, { attack: 0.09, hold: 0.03, decay: 0.2, low: [500, 1500], high: [2200, 6800], amp: 0.5, grain: 0.55, pan: -0.35, panTo: 0.35 });
		strike(o, { t: 0.2, body: "wood", f: 246, amp: 0.7, ring: 1.6 });
		strike(o, { t: 0.205, body: "jade", f: 1175, amp: 0.16, ring: 1.1 });
		return room(o, { wet: 0.16, time: 0.5 });
	},
	/** 收起卷轴 */
	close: () => {
		const o = canvas(0.55);
		brush(o, { attack: 0.05, decay: 0.15, low: [1400, 500], high: [6200, 1900], amp: 0.5, grain: 0.55, pan: 0.3, panTo: -0.3 });
		strike(o, { t: 0.13, body: "wood", f: 196, amp: 0.8, ring: 1.3 });
		return room(o, { wet: 0.12, time: 0.35 });
	},
	/** 取消：低一截的双叩 */
	cancel: () => {
		const o = canvas(0.42);
		strike(o, { body: "wood", f: 392, amp: 0.7 });
		strike(o, { t: 0.07, body: "wood", f: 262, amp: 0.9, ring: 1.3 });
		return room(o, { wet: 0.1, time: 0.28 });
	},
	/** 回合结束：一声小鼓收住，尾巴上一点铜音 */
	endturn: () => {
		const o = canvas(1);
		drum(o, { from: 210, to: 104, amp: 0.75, decay: 0.2, skin: 0.4 });
		strike(o, { t: 0.012, body: "wood", f: 330, amp: 0.45 });
		strike(o, { t: 0.05, body: "bronze", f: 392, amp: 0.16, ring: 0.7 });
		return room(o, { wet: 0.16, time: 0.5 });
	},
	/** 点了用不了的：闷住的一声“笃” */
	deny: () => {
		const o = canvas(0.3);
		strike(o, { body: "wood", f: 165, amp: 1, ring: 1.1, soft: 0.003 });
		strike(o, { t: 0.062, body: "wood", f: 147, amp: 0.7, ring: 0.9, soft: 0.003 });
		brush(o, { attack: 0.002, decay: 0.02, low: 120, high: 700, amp: 0.3 });
		return room(o, { wet: 0.05, time: 0.2, dark: 1500 });
	},
	/** 把选了的牌放回去 */
	drop: () => {
		const o = canvas(0.25);
		brush(o, { attack: 0.012, decay: 0.035, low: [2600, 1500], high: [6500, 4200], amp: 0.4, grain: 0.6 });
		strike(o, { t: 0.034, body: "wood", f: 270, amp: 0.35, ring: 0.7 });
		return room(o, { wet: 0.06, time: 0.2 });
	},
	/** 指定目标：刀尖一点 */
	aim: () => {
		const o = canvas(0.7);
		strike(o, { body: "steel", f: 1396, amp: 0.4, ring: 0.8 });
		strike(o, { body: "wood", f: 262, amp: 0.6 });
		brush(o, { attack: 0.001, decay: 0.03, low: 3000, high: 11000, amp: 0.2 });
		return room(o, { wet: 0.16, time: 0.45 });
	},
	/** 发牌、摸牌：同一动作的三种手感，轮着用 */
	deal1: () => {
		const o = canvas(0.32);
		slide(o, { length: 0.062, amp: 0.55, pan: -0.1 });
		return room(o, { wet: 0.08, time: 0.22 });
	},
	deal2: () => {
		const o = canvas(0.32);
		slide(o, { length: 0.074, amp: 0.5, high: 6400, tap: 0.42 });
		return room(o, { wet: 0.08, time: 0.22 });
	},
	deal3: () => {
		const o = canvas(0.32);
		slide(o, { length: 0.054, amp: 0.6, high: 8000, tap: 0.28, pan: 0.1 });
		return room(o, { wet: 0.08, time: 0.22 });
	},
	/** 弃牌：甩出去，落在桌上 */
	discard: () => {
		const o = canvas(0.5);
		brush(o, { attack: 0.05, decay: 0.07, low: [700, 1800], high: [3000, 7000], amp: 0.45, grain: 0.4, pan: -0.2, panTo: 0.1 });
		brush(o, { t: 0.105, attack: 0.0008, decay: 0.02, low: 500, high: 4800, amp: 0.6 });
		strike(o, { t: 0.105, body: "wood", f: 180, amp: 0.8 });
		return room(o, { wet: 0.1, time: 0.3 });
	},
	/** 从别人那里得牌：一把抽过来 */
	gain: () => {
		const o = canvas(0.45);
		brush(o, { attack: 0.07, decay: 0.06, low: [900, 2600], high: [3600, 9000], amp: 0.55, grain: 0.65, pan: 0.3, panTo: -0.1 });
		strike(o, { t: 0.115, body: "wood", f: 310, amp: 0.4 });
		return room(o, { wet: 0.1, time: 0.3 });
	},
	/** 翻开判定牌：掀起、拍下、一声玉磬 */
	judge: () => {
		const o = canvas(1.1);
		brush(o, { attack: 0.035, decay: 0.06, low: [1200, 2600], high: [4200, 8200], amp: 0.45, grain: 0.5 });
		brush(o, { t: 0.12, attack: 0.0008, decay: 0.022, low: 400, high: 5200, amp: 0.6 });
		strike(o, { t: 0.12, body: "wood", f: 205, amp: 0.85 });
		strike(o, { t: 0.13, body: "jade", f: 740, amp: 0.34, ring: 2.2 });
		return room(o, { wet: 0.2, time: 0.6 });
	},
	/** 判定牌贴到判定区：符纸一按，低沉一声 */
	seal: () => {
		const o = canvas(1.1);
		brush(o, { attack: 0.02, decay: 0.05, low: 1500, high: 6000, amp: 0.4, grain: 0.6 });
		drum(o, { t: 0.05, from: 160, to: 78, amp: 0.7, decay: 0.26, skin: 0.3 });
		strike(o, { t: 0.055, body: "bronze", f: 233, amp: 0.24, ring: 0.7 });
		return room(o, { wet: 0.2, time: 0.6, dark: 2400 });
	},
	/** 别人的回合开始：远处一声梆子 */
	turn: () => {
		const o = canvas(0.5);
		strike(o, { body: "wood", f: 523, amp: 0.7, ring: 1.5, pan: 0.1 });
		strike(o, { t: 0.001, body: "wood", f: 349, amp: 0.4, ring: 1.4 });
		return room(o, { wet: 0.26, time: 0.5, dark: 2600 });
	},
	/** 有人濒死：沉钟，两下心跳 */
	dying: () => {
		const o = canvas(2);
		drum(o, { from: 92, to: 50, amp: 0.9, decay: 0.22, skin: 0.16 });
		drum(o, { t: 0.24, from: 80, to: 46, amp: 0.65, decay: 0.22, skin: 0.1 });
		strike(o, { t: 0.02, body: "bronze", f: 147, amp: 0.4, ring: 1.3, soft: 0.004 });
		return room(o, { wet: 0.22, time: 0.9, dark: 1800 });
	},
	/** 战印落下 */
	stamp: () => {
		const o = canvas(1.6);
		drum(o, { from: 190, to: 55, amp: 1, decay: 0.42, skin: 0.6 });
		strike(o, { body: "wood", f: 118, amp: 0.7, ring: 2 });
		strike(o, { t: 0.02, body: "bronze", f: 294, amp: 0.2, ring: 1.1 });
		brush(o, { t: 0.01, attack: 0.002, decay: 0.09, low: 300, high: 3200, amp: 0.35 });
		return room(o, { wet: 0.24, time: 0.8 });
	},
	/** 欢乐豆入账：一小把落进匣子 */
	coin: () => {
		const o = canvas(1.1);
		for (let i = 0; i < 9; i++) {
			const t = 0.42 * (i / 9) ** 1.25 + rand() * 0.016;
			strike(o, { t, body: "steel", f: 2050 + rand() * 1300, amp: 0.2 + rand() * 0.12, ring: 0.38, pan: rand() * 0.6 - 0.3 });
			strike(o, { t, body: "wood", f: 480 + rand() * 160, amp: 0.13, ring: 0.6 });
		}
		return room(o, { wet: 0.16, time: 0.4 });
	},
	/** 升星、收藏、得战功：古筝上行 */
	star: () => {
		const o = canvas(2);
		[NOTE.d5, NOTE.g5, NOTE.a5, NOTE.d6].forEach((f, i) => pluck(o, { t: i * 0.075, f, amp: 0.42 + i * 0.05, length: 1.4 - i * 0.1, pan: -0.24 + i * 0.16 }));
		strike(o, { t: 0.23, body: "jade", f: NOTE.d6 * 2, amp: 0.2, ring: 2.4 });
		return room(o, { wet: 0.24, time: 0.9 });
	},
	/** 掉星、失手：古筝下行 */
	fade: () => {
		const o = canvas(2);
		[NOTE.a4, NOTE.g4, NOTE.d4].forEach((f, i) => pluck(o, { t: i * 0.13, f, amp: 0.5, damp: 0.994, bright: 0.32, length: 1.3, pan: 0.16 - i * 0.16 }));
		return room(o, { wet: 0.22, time: 0.8, dark: 2600 });
	},
	/** 局内提示（该你响应了）：玉磬两声 */
	call: () => {
		const o = canvas(1.1);
		strike(o, { body: "jade", f: NOTE.a5, amp: 0.45, ring: 1.8, pan: -0.1 });
		strike(o, { t: 0.11, body: "jade", f: NOTE.d6, amp: 0.5, ring: 2.2, pan: 0.1 });
		strike(o, { body: "wood", f: 440, amp: 0.25 });
		return room(o, { wet: 0.22, time: 0.6 });
	},
};

/* ---------------- 出文件 ---------------- */
function save(name, out) {
	const { L, R } = out;
	let peak = 0;
	for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
	// 尾巴低于 -60dB 的部分不要，再淡出 8ms，免得末尾“啪”一声
	let end = L.length;
	while (end > 0 && Math.abs(L[end - 1]) < peak * 0.001 && Math.abs(R[end - 1]) < peak * 0.001) end--;
	const data = Buffer.alloc(end * 4);
	const fade = Math.round(0.008 * SR);
	for (let i = 0; i < end; i++) {
		const k = (0.84 / peak) * Math.min(1, (end - i) / fade);
		data.writeInt16LE(Math.round(L[i] * k * 32767), i * 4);
		data.writeInt16LE(Math.round(R[i] * k * 32767), i * 4 + 2);
	}
	const raw = path.join(tmpdir(), `plus-sound-${process.pid}.raw`);
	writeFileSync(raw, data);
	const target = path.join(HERE, `${name}.mp3`);
	const done = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", String(SR), "-ac", "2", "-i", raw, "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", "112k", "-joint_stereo", "1", target], { stdio: "inherit" });
	unlinkSync(raw);
	if (done.status !== 0) throw new Error(`ffmpeg 编码 ${name} 失败`);
	return `${name} ${(end / SR).toFixed(2)}s`;
}

const wanted = process.argv.slice(2);
for (const name of wanted.length ? wanted : Object.keys(SCORE)) {
	if (!SCORE[name]) throw new Error(`没有叫 ${name} 的音效`);
	seed = [...name].reduce((sum, ch) => sum * 31 + ch.charCodeAt(0), 7) | 0;
	console.log(save(name, SCORE[name]()));
}
