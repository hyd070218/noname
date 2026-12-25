/**
 * @fileoverview 十周年体验增强 - 音效
 * @description
 * - 界面交互音（按钮点击、切换页签、打开/返回、确认、选牌、进入对局、叫分）直接播放十周年UI 扩展目录里自带的
 *   十周年游戏音效文件（audio/*.mp3 与 ui/assets/lbtn/CD/*.mp3），用 WebAudio 预解码后播放，延迟低、可叠放；
 *   45ms 全局节流，避免一次点击同时触发两个音；每个音效单独配平音量，整体温润不刺耳。
 * - 牌桌打击特效（刀光、雷火、金戈、锁链、战鼓等）仍为实时合成，不额外引入素材。
 * 音量严格跟随本体「游戏音效」开关与「音效音量」（lib.config.background_audio / volumn_audio），
 * 体验设置里的「定制层音效」开关可单独关闭。
 */
import { lib } from "noname";
import { PLUS_KEYS } from "./keys.js";
import { fxRandom } from "./dom.js";

/** 界面交互音：name → 扩展目录内的十周年音效文件与配平音量 */
const SAMPLES = {
	/** 通用按钮点击 */
	tick: { file: "ui/assets/lbtn/CD/click.mp3", gain: 0.5 },
	/** 切换页签、分段选项 */
	tab: { file: "audio/SkillBtn.mp3", gain: 0.8 },
	/** 打开面板 / 展开菜单 */
	open: { file: "ui/assets/lbtn/CD/button.mp3", gain: 0.42 },
	/** 返回 / 关闭 */
	close: { file: "ui/assets/lbtn/CD/back.mp3", gain: 0.5 },
	/** 确认、选定选项 */
	confirm: { file: "audio/BtnSure.mp3", gain: 0.85 },
	/** 选牌、选将 */
	card: { file: "audio/card_click.mp3", gain: 0.95 },
	/** 进入对局 */
	enter: { file: "audio/XianxianEnter.mp3", gain: 0.8 },
	/** 叫分、重要按键 */
	press: { file: "audio/Gamepress.mp3", gain: 0.3 },
};

/** 老名字（第三~五期的合成音）对应到新的实录音效 */
const ALIAS = { swish: "open", drum: "press", drum2: "enter" };

/** 全局节流：45ms 内只响一个界面音 */
const UI_THROTTLE_MS = 45;
let lastUiAt = 0;

let ctx = null;
let master = null;
let noiseBuffer = null;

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
	master.gain.value = vol * 0.6;
	return c;
}

/* ---------------- 实录音效：预加载 + 解码缓存 ---------------- */
const baseUrl = () => window.decadeUIPath || `${lib.assetURL}extension/十周年UI/`;
/** @type {Map<string, AudioBuffer | Promise<AudioBuffer | null> | null>} */
const buffers = new Map();

function loadSample(name) {
	const def = SAMPLES[name];
	if (!def) return null;
	if (buffers.has(name)) return buffers.get(name);
	const c = ensureContext();
	if (!c) return null;
	const pending = fetch(`${baseUrl()}${def.file}`)
		.then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
		.then(data => new Promise((resolve, reject) => c.decodeAudioData(data, resolve, reject)))
		.then(buffer => {
			buffers.set(name, buffer);
			return buffer;
		})
		.catch(() => {
			buffers.set(name, null);
			return null;
		});
	buffers.set(name, pending);
	return pending;
}

/** 预加载全部界面音（首次交互后调用，文件都很小，合计约 100KB） */
export function preloadSamples() {
	for (const name of Object.keys(SAMPLES)) loadSample(name);
}

function playBuffer(c, buffer, gain) {
	const src = c.createBufferSource();
	src.buffer = buffer;
	const g = c.createGain();
	g.gain.value = gain;
	src.connect(g).connect(master);
	src.start();
}

/**
 * 播放实录界面音；返回是否已处理（不论是否真的发声）
 * @param {string} name
 */
function playSample(name) {
	const def = SAMPLES[name];
	if (!def) return false;
	const now = performance.now();
	if (now - lastUiAt < UI_THROTTLE_MS) return true;
	const c = ready();
	if (!c) return true;
	lastUiAt = now;
	const cached = buffers.has(name) ? buffers.get(name) : loadSample(name);
	if (cached && typeof cached.then !== "function") {
		playBuffer(c, cached, def.gain);
	} else if (cached) {
		// 第一次播放时还在解码：解码好后若仍在 150ms 内就补播，否则放弃，避免“迟到”的点击音
		cached.then(buffer => {
			if (buffer && performance.now() - now < 150) playBuffer(c, buffer, def.gain);
		});
	}
	return true;
}

function env(c, gainNode, t, attack, peak, decay) {
	gainNode.gain.setValueAtTime(0.0001, t);
	gainNode.gain.exponentialRampToValueAtTime(peak, t + attack);
	gainNode.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function tone(c, { type = "sine", freq, endFreq, t, attack = 0.005, peak = 0.6, decay = 0.3, dest = master }) {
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

function noise(c, { t, attack = 0.005, peak = 0.4, decay = 0.3, filter = "bandpass", freq = 1000, endFreq, q = 1, dest = master }) {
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
	/** 胜利号角 */
	victory(c, t) {
		SOUNDS.wardrum2(c, t);
		[523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => tone(c, { type: "sawtooth", freq, t: t + 0.3 + i * 0.12, attack: 0.02, peak: 0.08, decay: 0.6 }));
	},
	/** 失败低鸣 */
	defeat(c, t) {
		tone(c, { type: "sawtooth", freq: 220, endFreq: 110, t, attack: 0.05, peak: 0.1, decay: 1.2 });
		SOUNDS.wardrum(c, t + 0.1);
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
 * 播放音效：界面交互音走实录文件，牌桌特效音走合成
 * @param {string} name
 */
export function playSound(name) {
	const key = ALIAS[name] || name;
	if (playSample(key)) return;
	const fn = SOUNDS[key];
	if (!fn) return;
	const c = ready();
	if (!c) return;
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
	};
	window.addEventListener("pointerdown", unlock, true);
}

/**
 * 十周年UI 自己的「更多音效」开着时，它已经给牌桌按钮、卡牌、选将按钮配了点击音，定制层就不要再响一次
 */
export const decadeClickSoundOn = () => lib.config["extension_十周年UI_bettersound"] !== false;
