/**
 * @fileoverview 十周年体验增强 - WebAudio 合成音效
 * @description
 * 战鼓、金戈、风声、雷鸣、编钟全部用振荡器和噪声实时合成，不引入任何音频素材文件（无版权风险），
 * 延迟低（无需解码/网络请求）。音量跟随本体「音效音量」，可在体验设置里单独关闭。
 */
import { lib } from "noname";
import { PLUS_KEYS } from "./keys.js";
import { fxRandom } from "./dom.js";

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

function volume() {
	if (lib.config[PLUS_KEYS.sound] === false) return 0;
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
	/** 战鼓：低频冲击 + 鼓皮噪声 */
	drum(c, t) {
		tone(c, { freq: 120, endFreq: 48, t, peak: 0.9, decay: 0.35 });
		noise(c, { t, peak: 0.35, decay: 0.12, filter: "lowpass", freq: 900 });
	},
	/** 双击战鼓（模式卡、开战） */
	drum2(c, t) {
		SOUNDS.drum(c, t);
		SOUNDS.drum(c, t + 0.16);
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
	/** 界面点击 */
	tick(c, t) {
		tone(c, { type: "triangle", freq: 1400, endFreq: 700, t, peak: 0.12, decay: 0.06 });
	},
	/** 翻页、展开 */
	swish(c, t) {
		noise(c, { t, attack: 0.02, peak: 0.18, decay: 0.15, filter: "bandpass", freq: 900, endFreq: 2600, q: 1.5 });
	},
	/** 胜利号角 */
	victory(c, t) {
		SOUNDS.drum2(c, t);
		[523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => tone(c, { type: "sawtooth", freq, t: t + 0.3 + i * 0.12, attack: 0.02, peak: 0.08, decay: 0.6 }));
	},
	/** 失败低鸣 */
	defeat(c, t) {
		tone(c, { type: "sawtooth", freq: 220, endFreq: 110, t, attack: 0.05, peak: 0.1, decay: 1.2 });
		SOUNDS.drum(c, t + 0.1);
	},
};

/**
 * 播放合成音效
 * @param {keyof SOUNDS} name
 */
export function playSound(name) {
	const fn = SOUNDS[name];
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
		if (volume()) {
			const c = ensureContext();
			if (c?.state === "suspended") c.resume().catch(() => {});
		}
		window.removeEventListener("pointerdown", unlock, true);
	};
	window.addEventListener("pointerdown", unlock, true);
}
