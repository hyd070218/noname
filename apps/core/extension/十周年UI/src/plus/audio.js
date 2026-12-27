/**
 * @fileoverview 十周年体验增强 - 音效
 * @description
 * - 短音（按钮、选牌、发牌、弃牌、判定、战印……）是现成的小文件：十周年UI 自带的几个官方味音效，加上 sounds/ 里
 *   我们自己合成的一套木、玉、铜、鼓（由 sounds/render.mjs 生成，不含任何素材）。用 WebAudio 预解码后播放。
 * - 解码时顺手做两件事：掐掉开头的静音（有的文件空了 0.1 秒，听起来像按钮慢半拍），按听感把响度配平到各自的档位。
 * - 牌桌打击特效（刀光、雷火、金戈、锁链、战鼓等）为实时合成。
 * 音量跟随本体「游戏音效」开关与「音效音量」（lib.config.background_audio / volumn_audio），设置里的开关可单独关闭。
 * 什么时候该响哪一个：点按与选牌见 clicks.js，摸牌、弃牌、判定等牌桌动作见 fx/tableSounds.js。
 */
import { lib } from "noname";
import { PLUS_KEYS } from "./keys.js";
import { fxRandom } from "./dom.js";

const OWN = "src/plus/sounds/";

/**
 * 每个短音：file 扩展目录内的文件；db 响度档位（越接近 0 越响）；vary 每次随机变调的幅度，连着响也不机械；
 * rank 同一下点击里抢着响时谁优先；bed 归到“牌桌底噪”一组，发牌时不会糊成一片
 */
const SAMPLES = {
	/** 通用按钮 */
	tap: { file: `${OWN}tap.mp3`, db: -25, vary: 0.03, rank: 1 },
	/** 切换页签、分段选项 */
	tab: { file: `${OWN}tab.mp3`, db: -27, vary: 0.02, rank: 2 },
	/** 开关 */
	on: { file: `${OWN}on.mp3`, db: -25, rank: 2 },
	off: { file: `${OWN}off.mp3`, db: -25, rank: 2 },
	/** 打开 / 收起面板 */
	open: { file: `${OWN}open.mp3`, db: -24, rank: 3 },
	close: { file: `${OWN}close.mp3`, db: -26, rank: 3 },
	/** 确定 / 取消 / 结束回合 / 点了用不了的 */
	confirm: { file: "audio/BtnSure.mp3", db: -20, rank: 4 },
	cancel: { file: `${OWN}cancel.mp3`, db: -24, rank: 4 },
	endturn: { file: `${OWN}endturn.mp3`, db: -20, rank: 4 },
	deny: { file: `${OWN}deny.mp3`, db: -23, vary: 0.02, rank: 4 },
	/** 选中牌或武将 / 放回去 / 指定目标 */
	card: { file: "audio/card_click.mp3", db: -23, vary: 0.05, rank: 3 },
	drop: { file: `${OWN}drop.mp3`, db: -26, vary: 0.05, rank: 1 },
	aim: { file: `${OWN}aim.mp3`, db: -25, vary: 0.02, rank: 3 },
	/** 进入对局 / 叫分牌匾 */
	enter: { file: "audio/XianxianEnter.mp3", db: -18, rank: 5 },
	press: { file: "audio/Gamepress.mp3", db: -19, rank: 5 },
	/** 牌桌动作 */
	deal1: { file: `${OWN}deal1.mp3`, db: -27, vary: 0.08, bed: true },
	deal2: { file: `${OWN}deal2.mp3`, db: -27, vary: 0.08, bed: true },
	deal3: { file: `${OWN}deal3.mp3`, db: -27, vary: 0.08, bed: true },
	discard: { file: `${OWN}discard.mp3`, db: -24, vary: 0.05, bed: true },
	gain: { file: `${OWN}gain.mp3`, db: -24, vary: 0.05, bed: true },
	judge: { file: `${OWN}judge.mp3`, db: -21, bed: true },
	seal: { file: `${OWN}seal.mp3`, db: -21, bed: true },
	turn: { file: `${OWN}turn.mp3`, db: -31, vary: 0.02, bed: true },
	call: { file: `${OWN}call.mp3`, db: -26, bed: true },
	dying: { file: `${OWN}dying.mp3`, db: -19, bed: true },
	/** 结算 */
	stamp: { file: `${OWN}stamp.mp3`, db: -16, bed: true },
	coin: { file: `${OWN}coin.mp3`, db: -23, bed: true },
	star: { file: `${OWN}star.mp3`, db: -20, bed: true },
	fade: { file: `${OWN}fade.mp3`, db: -22, bed: true },
};

/** 旧名字与同义叫法 */
const ALIAS = { tick: "tap", swish: "open", drum: "press", drum2: "enter" };

/** 一下点击里只响一个界面音，后来的更要紧就换成它 */
const UI_WINDOW_MS = 45;
/** 同一个牌桌音至少隔这么久才再响 */
const BED_GAP_MS = 55;

let ctx = null;
let master = null;
/** 合成音单独一路，比短音压低一些 */
let synth = null;
let noiseBuffer = null;
/** 上一个界面音：什么时候响的、多要紧、怎么停掉 */
let lastUi = { at: -1000, rank: 0, stop: null };
/** @type {Map<string, number>} */
const lastBed = new Map();

function ensureContext() {
	if (ctx) return ctx;
	const AudioCtx = window.AudioContext || window.webkitAudioContext;
	if (!AudioCtx) return null;
	try {
		ctx = new AudioCtx();
	} catch {
		return null;
	}
	master = ctx.createGain();
	master.connect(ctx.destination);
	synth = ctx.createGain();
	synth.gain.value = 0.6;
	synth.connect(master);
	const length = ctx.sampleRate;
	noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
	const data = noiseBuffer.getChannelData(0);
	for (let i = 0; i < length; i++) data[i] = fxRandom() * 2 - 1;
	return ctx;
}

/** 音量：本体「游戏音效」关或「音效音量」为 0 时静音 */
function volume() {
	if (lib.config[PLUS_KEYS.sound] === false || lib.config.background_audio === false) return 0;
	const v = Number(lib.config.volumn_audio);
	return Number.isFinite(v) ? Math.max(0, Math.min(1, v / 8)) : 1;
}

function ready() {
	const vol = volume();
	if (!vol) return null;
	const c = ensureContext();
	if (!c) return null;
	if (c.state === "suspended") c.resume().catch(() => {});
	master.gain.value = vol;
	return c;
}

/* ---------------- 短音：预加载、掐静音、配平响度 ---------------- */
const baseUrl = () => window.decadeUIPath || `${lib.assetURL}extension/十周年UI/`;

/**
 * 从哪一刻开始放、放多大声
 * @typedef {{ buffer: AudioBuffer, offset: number, gain: number }} Take
 */

/** @type {Map<string, Take | Promise<Take | null> | null>} */
const takes = new Map();

/** 量一遍：声音从哪里开始；最响的 50 毫秒有多响（低频减权，小喇叭放不出来的不算数） */
function measure(buffer, db) {
	const data = buffer.getChannelData(0);
	const rate = buffer.sampleRate;
	let peak = 0;
	for (const v of data) peak = Math.max(peak, Math.abs(v));
	if (!peak) return { buffer, offset: 0, gain: 0 };
	let start = 0;
	while (start < data.length && Math.abs(data[start]) < peak * 0.012) start++;
	const span = Math.round(rate * 0.05);
	const keep = Math.exp((-2 * Math.PI * 260) / rate);
	let low = 0;
	let sum = 0;
	let best = 0;
	const power = new Float32Array(data.length);
	for (let i = start; i < data.length; i++) {
		low = data[i] + (low - data[i]) * keep;
		power[i] = (data[i] - low) ** 2;
		sum += power[i];
		if (i - start >= span) sum -= power[i - span];
		best = Math.max(best, sum);
	}
	const loud = Math.sqrt(best / span) || 1;
	return { buffer, offset: Math.max(0, start / rate - 0.002), gain: Math.min(10 ** (db / 20) / loud, 0.9 / peak) };
}

function loadSample(name) {
	const def = SAMPLES[name];
	if (takes.has(name)) return takes.get(name);
	const c = ensureContext();
	if (!c) return null;
	const pending = fetch(`${baseUrl()}${def.file}`)
		.then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
		.then(data => new Promise((resolve, reject) => c.decodeAudioData(data, resolve, reject)))
		.then(buffer => measure(buffer, def.db))
		.catch(() => null)
		.then(take => {
			takes.set(name, take);
			return take;
		});
	takes.set(name, pending);
	return pending;
}

/** 预加载全部短音（首次交互后调用，文件都很小，合计约 300KB） */
export function preloadSamples() {
	for (const name of Object.keys(SAMPLES)) loadSample(name);
}

/** 放一遍，返回“赶紧停掉”的函数 */
function playTake(c, take, def, { gain = 1, pan = 0, delay = 0, rate = 1 } = {}) {
	const src = c.createBufferSource();
	src.buffer = take.buffer;
	src.playbackRate.value = rate * (1 + (fxRandom() * 2 - 1) * (def.vary || 0));
	const level = c.createGain();
	level.gain.value = take.gain * gain;
	src.connect(level);
	if (pan && c.createStereoPanner) {
		const side = c.createStereoPanner();
		side.pan.value = Math.max(-0.7, Math.min(0.7, pan));
		level.connect(side).connect(master);
	} else level.connect(master);
	src.start(c.currentTime + delay, take.offset);
	return () => {
		level.gain.setTargetAtTime(0, c.currentTime, 0.006);
		src.stop(c.currentTime + 0.05);
	};
}

function playSample(name, options) {
	const def = SAMPLES[name];
	const now = performance.now();
	if (def.bed) {
		const at = now + (options?.delay || 0) * 1000;
		if (Math.abs(at - (lastBed.get(name) ?? -1000)) < BED_GAP_MS) return;
		lastBed.set(name, at);
	} else {
		if (now - lastUi.at < UI_WINDOW_MS && def.rank <= lastUi.rank) return;
	}
	const c = ready();
	// 还没有过点击时浏览器不让出声：牌桌音直接放过，免得攒到第一次点击时一起炸开
	if (!c || (def.bed && c.state !== "running")) return;
	const turn = { at: now, rank: def.rank, stop: null };
	if (!def.bed) {
		if (now - lastUi.at < UI_WINDOW_MS) lastUi.stop?.();
		lastUi = turn;
	}
	const take = takes.has(name) ? takes.get(name) : loadSample(name);
	if (!take) return;
	if (typeof take.then !== "function") {
		turn.stop = playTake(c, take, def, options);
		return;
	}
	// 第一次播放时还在解码：150ms 内解好就补上，否则放弃，避免“迟到”的点击音
	take.then(done => {
		if (done && performance.now() - now < 150 && (def.bed || lastUi === turn)) turn.stop = playTake(c, done, def, options);
	});
}

/** 刚才这一下点击有没有响过 */
export const soundedSince = time => lastUi.at >= time;

function env(c, gainNode, t, attack, peak, decay) {
	gainNode.gain.setValueAtTime(0.0001, t);
	gainNode.gain.exponentialRampToValueAtTime(peak, t + attack);
	gainNode.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function tone(c, { type = "sine", freq, endFreq, t, attack = 0.005, peak = 0.6, decay = 0.3, dest = synth }) {
	const osc = c.createOscillator();
	const g = c.createGain();
	osc.type = type;
	osc.frequency.setValueAtTime(freq, t);
	if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + attack + decay);
	env(c, g, t, attack, peak, decay);
	osc.connect(g).connect(dest);
	osc.start(t);
	osc.stop(t + attack + decay + 0.05);
}

function noise(c, { t, attack = 0.005, peak = 0.4, decay = 0.3, filter = "bandpass", freq = 1000, endFreq, q = 1, dest = synth }) {
	const src = c.createBufferSource();
	src.buffer = noiseBuffer;
	src.loop = true;
	const f = c.createBiquadFilter();
	f.type = filter;
	f.frequency.setValueAtTime(freq, t);
	if (endFreq) f.frequency.exponentialRampToValueAtTime(endFreq, t + attack + decay);
	f.Q.value = q;
	const g = c.createGain();
	env(c, g, t, attack, peak, decay);
	src.connect(f).connect(g).connect(dest);
	src.start(t, fxRandom() * 0.5);
	src.stop(t + attack + decay + 0.05);
}

const SOUNDS = {
	/** 战鼓：低频冲击 + 鼓皮噪声（连杀、胜负） */
	wardrum(c, t) {
		tone(c, { freq: 120, endFreq: 48, t, peak: 0.9, decay: 0.35 });
		noise(c, { t, peak: 0.35, decay: 0.12, filter: "lowpass", freq: 900 });
	},
	/** 双击战鼓 */
	wardrum2(c, t) {
		SOUNDS.wardrum(c, t);
		SOUNDS.wardrum(c, t + 0.16);
	},
	/** 金戈：多组非谐波分音的金属撞击 */
	clang(c, t) {
		for (const [freq, peak] of [
			[1180, 0.22],
			[1730, 0.16],
			[2470, 0.12],
			[3320, 0.08],
		]) {
			tone(c, { type: "triangle", freq, t, peak, decay: 0.45 });
		}
		noise(c, { t, peak: 0.3, decay: 0.08, filter: "highpass", freq: 3000 });
	},
	/** 刀光：快速扫频的风声 */
	slash(c, t) {
		noise(c, { t, attack: 0.02, peak: 0.5, decay: 0.18, filter: "bandpass", freq: 600, endFreq: 5200, q: 2.5 });
		tone(c, { type: "triangle", freq: 1900, endFreq: 900, t: t + 0.06, peak: 0.12, decay: 0.2 });
	},
	/** 烈焰：低频轰鸣 + 噼啪 */
	fire(c, t) {
		noise(c, { t, attack: 0.03, peak: 0.55, decay: 0.5, filter: "lowpass", freq: 1400, endFreq: 300 });
		for (let i = 0; i < 5; i++) noise(c, { t: t + 0.05 + fxRandom() * 0.35, peak: 0.25, decay: 0.03, filter: "highpass", freq: 2500 });
	},
	/** 雷鸣：高频炸裂 + 低频滚雷 */
	thunder(c, t) {
		noise(c, { t, peak: 0.6, decay: 0.08, filter: "highpass", freq: 1800 });
		noise(c, { t: t + 0.04, attack: 0.05, peak: 0.7, decay: 0.8, filter: "lowpass", freq: 500, endFreq: 80 });
	},
	/** 编钟：无懈、战功 */
	chime(c, t) {
		for (const [freq, delay] of [
			[880, 0],
			[1318.5, 0.09],
			[1760, 0.18],
		]) {
			tone(c, { freq, t: t + delay, peak: 0.25, decay: 0.9 });
			tone(c, { type: "triangle", freq: freq * 2.76, t: t + delay, peak: 0.05, decay: 0.4 });
		}
	},
	/** 锁链 */
	chain(c, t) {
		for (let i = 0; i < 4; i++) tone(c, { type: "square", freq: 2200 + fxRandom() * 900, t: t + i * 0.045, peak: 0.06, decay: 0.06 });
		noise(c, { t, peak: 0.2, decay: 0.2, filter: "bandpass", freq: 4000, q: 4 });
	},
	/** 重击（酒杀/多点伤害） */
	impact(c, t) {
		tone(c, { freq: 90, endFreq: 30, t, peak: 1, decay: 0.45 });
		noise(c, { t, peak: 0.5, decay: 0.2, filter: "lowpass", freq: 1200 });
	},
	/** 回血 */
	heal(c, t) {
		tone(c, { freq: 660, endFreq: 990, t, attack: 0.03, peak: 0.18, decay: 0.4 });
		tone(c, { freq: 990, endFreq: 1320, t: t + 0.08, attack: 0.03, peak: 0.12, decay: 0.4 });
	},
	/** 连招技一段充能：清脆上扬的剑鸣晶振 */
	comboCharge(c, t) {
		tone(c, { type: "sine", freq: 587.33, endFreq: 880, t, attack: 0.015, peak: 0.16, decay: 0.28 });
		tone(c, { type: "triangle", freq: 1174.66, endFreq: 1760, t: t + 0.04, attack: 0.012, peak: 0.09, decay: 0.34 });
		noise(c, { t, attack: 0.01, peak: 0.08, decay: 0.14, filter: "bandpass", freq: 2400, endFreq: 4800, q: 3 });
	},
	/** 连招技满能爆发：拔剑斩击 + 战鼓重响 + 鎏金和弦 */
	comboUnleash(c, t) {
		SOUNDS.wardrum(c, t);
		noise(c, { t, attack: 0.015, peak: 0.45, decay: 0.24, filter: "bandpass", freq: 900, endFreq: 6200, q: 2.2 });
		for (const [freq, delay, peak] of [
			[1046.5, 0.03, 0.2],
			[1318.5, 0.08, 0.16],
			[1567.98, 0.13, 0.14],
			[2093.0, 0.18, 0.11],
		]) {
			tone(c, { type: "triangle", freq, t: t + delay, attack: 0.01, peak, decay: 0.55 });
			tone(c, { type: "sine", freq: freq * 0.5, t: t + delay, attack: 0.015, peak: peak * 0.7, decay: 0.45 });
		}
	},
};

/**
 * 播放音效：短音走文件，牌桌特效音走合成
 * @param {string} name
 * @param {{ gain?: number, pan?: number, delay?: number, rate?: number }} [options] - 只对短音有效：音量倍数、左右、推迟几秒、音高
 */
export function playSound(name, options) {
	const key = ALIAS[name] || name;
	if (SAMPLES[key]) return playSample(key, options);
	const fn = SOUNDS[key];
	if (!fn) return;
	const c = ready();
	if (!c || c.state !== "running") return;
	try {
		fn(c, c.currentTime + 0.01);
	} catch (e) {
		console.warn("[十周年UI·体验增强] 音效播放失败：", e);
	}
}

/** 首次用户交互时解锁音频（浏览器自动播放策略） */
export function unlockAudioOnGesture() {
	const unlock = () => {
		const c = ensureContext();
		if (c?.state === "suspended" && volume()) c.resume().catch(() => {});
		preloadSamples();
		window.removeEventListener("pointerdown", unlock, true);
		window.removeEventListener("keydown", unlock, true);
	};
	window.addEventListener("pointerdown", unlock, true);
	window.addEventListener("keydown", unlock, true);
}

/** 音效开着没有：开着时十周年UI 原来那套“点哪都响同一声”的点击音由 clicks.js 收走 */
export const soundOn = () => lib.config[PLUS_KEYS.sound] !== false;
