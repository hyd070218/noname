/**
 * iPhone / iPad 的声音（由 build.mjs 写进 index.html，其他设备直接跳过）。
 *
 * 苹果规定：没有被手指点过的 <audio> 不许出声。游戏里每句武将语音、每个出牌音都是临时新建的 <audio>，
 * 又多半是电脑玩家触发的，照原样会几乎全程静音。这里让它们改走 WebAudio：第一次点屏幕时解锁一次，之后随时能响。
 * 背景音乐很长，整首解码太占内存，仍用原来的播放器，只在点屏幕时替它按一次“播放”。
 */
(() => {
	"use strict";
	const apple = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
	if (!apple && localStorage.getItem("web-sound") !== "apple") return;
	const Context = window.AudioContext || window.webkitAudioContext;
	if (!Context) return;

	const media = HTMLMediaElement.prototype;
	const audio = HTMLAudioElement.prototype;
	const native = {
		play: media.play,
		pause: media.pause,
		...Object.fromEntries(["src", "currentTime", "duration", "paused", "ended", "volume", "muted", "readyState"].map(name => [name, Object.getOwnPropertyDescriptor(media, name)])),
	};
	const isMusic = url => /\/audio\/background\//.test(url) || !/^https?:/.test(url);

	/** @type {AudioContext | null} */
	let context = null;
	const ready = () => {
		context ??= new Context();
		if (context.state !== "running") context.resume().catch(() => {});
		return context;
	};

	/** 最近用过的声音留着，连着出牌不用反复解码 */
	const clips = new Map();
	const CLIP_LIMIT = 32;
	function clip(url) {
		let task = clips.get(url);
		if (task) clips.delete(url);
		else {
			task = fetch(url)
				.then(response => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`HTTP ${response.status}`))))
				.then(data => (context ??= new Context()).decodeAudioData(data));
			task.catch(() => clips.delete(url));
		}
		clips.set(url, task);
		if (clips.size > CLIP_LIMIT) clips.delete(clips.keys().next().value);
		return task;
	}

	/** 改走 WebAudio 的 <audio> 各自的状态 */
	const states = new WeakMap();
	const emit = (element, ...types) => types.forEach(type => element.dispatchEvent(new Event(type)));

	function stop(state) {
		clearTimeout(state.timer);
		if (!state.source) return;
		state.source.onended = null;
		try {
			state.source.stop();
		} catch {
			/* 还没开始放 */
		}
		state.source = null;
	}

	function finish(element, state) {
		stop(state);
		state.offset = 0;
		if (element.loop) return start(element, state);
		state.playing = false;
		state.ended = true;
		emit(element, "pause", "ended");
	}

	function start(element, state) {
		const length = state.buffer.duration;
		state.playing = true;
		state.ended = false;
		state.startedAt = performance.now() / 1000 - state.offset;
		if (ready().state === "running") {
			const gain = context.createGain();
			gain.gain.value = state.muted ? 0 : state.volume;
			gain.connect(context.destination);
			const source = context.createBufferSource();
			source.buffer = state.buffer;
			source.connect(gain);
			source.start(0, state.offset);
			Object.assign(state, { source, gain });
		}
		// 还没解锁时放不出声，也按时长走完，等着“放完”的流程不会卡住
		state.timer = setTimeout(() => finish(element, state), Math.max(0, length - state.offset) * 1000 + 30);
	}

	function load(element, url) {
		const old = states.get(element);
		if (old) stop(old);
		const state = { url, buffer: null, source: null, gain: null, volume: old?.volume ?? native.volume.get.call(element), muted: false, offset: 0, playing: false, ended: false, wanted: false, waiting: [] };
		states.set(element, state);
		clip(url).then(
			buffer => {
				if (states.get(element) !== state) return;
				state.buffer = buffer;
				emit(element, "loadedmetadata", "loadeddata", "canplay", "canplaythrough");
				if ((element.autoplay || state.wanted) && !state.playing) element.play();
				state.waiting.forEach(done => done());
			},
			() => {
				if (states.get(element) !== state) return;
				state.waiting.forEach(done => done());
				emit(element, "error");
			}
		);
	}

	const position = state => (state.playing ? Math.min(performance.now() / 1000 - state.startedAt, state.buffer.duration) : state.offset);

	const define = (name, get, set) =>
		Object.defineProperty(audio, name, {
			configurable: true,
			enumerable: true,
			get() {
				const state = states.get(this);
				return state ? get(state, this) : native[name].get.call(this);
			},
			set:
				set &&
				function (value) {
					const state = states.get(this);
					if (state) set(state, value, this);
					else native[name].set.call(this, value);
				},
		});

	define("duration", state => state.buffer?.duration ?? NaN);
	define("paused", state => !state.playing);
	define("ended", state => state.ended);
	define("readyState", state => (state.buffer ? 4 : 0));
	define("currentTime", position, (state, value, element) => {
		const playing = state.playing;
		stop(state);
		state.offset = Math.max(0, Number(value) || 0);
		if (playing) start(element, state);
	});
	define(
		"volume",
		state => state.volume,
		(state, value) => {
			state.volume = value;
			if (state.gain) state.gain.gain.value = state.muted ? 0 : value;
		}
	);
	define(
		"muted",
		state => state.muted,
		(state, value) => {
			state.muted = Boolean(value);
			if (state.gain) state.gain.gain.value = state.muted ? 0 : state.volume;
		}
	);
	Object.defineProperty(audio, "src", {
		configurable: true,
		enumerable: true,
		get() {
			return states.get(this)?.url ?? native.src.get.call(this);
		},
		set(value) {
			const url = value ? new URL(value, document.baseURI).href : "";
			if (url && !isMusic(url)) return load(this, url);
			const state = states.get(this);
			if (state) stop(state);
			states.delete(this);
			native.src.set.call(this, value);
		},
	});
	audio.play = function () {
		const state = states.get(this);
		if (!state) return native.play.call(this);
		state.wanted = true;
		if (!state.buffer) return new Promise(done => state.waiting.push(done));
		if (!state.playing) {
			start(this, state);
			emit(this, "play", "playing");
		}
		return Promise.resolve();
	};
	audio.pause = function () {
		const state = states.get(this);
		if (!state) return native.pause.call(this);
		state.wanted = false;
		if (!state.playing) return;
		state.offset = position(state);
		state.playing = false;
		stop(state);
		emit(this, "pause");
	};
	// new Audio(网址) 在浏览器内部直接设置地址，不经过上面的 src，所以换成等价的写法
	window.Audio = function Audio(url) {
		const element = document.createElement("audio");
		element.preload = "auto";
		if (url !== undefined) element.src = url;
		return element;
	};
	window.Audio.prototype = audio;

	/** 点屏幕时解锁：声音通道和还没响起来的背景音乐 */
	const unlock = () => {
		ready();
		for (const element of document.querySelectorAll("audio")) {
			if (!states.has(element) && element.autoplay && native.src.get.call(element) && native.paused.get.call(element) && !element.dataset.webHeld) native.play.call(element).catch(() => {});
		}
	};
	for (const type of ["touchend", "click"]) window.addEventListener(type, unlock, { capture: true, passive: true });
})();
