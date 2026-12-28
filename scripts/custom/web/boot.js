/**
 * 网页版启动壳（由 build.mjs 原样写进 index.html）。
 *
 * 打开网址后按顺序做四件事：
 * 1. 装好 sw.js（负责从本机缓存取文件，断网也能开）；
 * 2. 对比版本号：和本机存的不一样就去下载有变化的文件，第一次打开下载整包；
 * 3. 补上游戏需要、而静态网页托管没有的“文件接口”（只读）；
 * 4. 载入游戏本体。
 * 任何一步出问题都尽量退回上一次能玩的版本，不把玩家挡在门外。
 */
(() => {
	"use strict";

	/** 由 build.mjs 填写：version 版本号、pack 整包字节数、parts 整包分成几段 */
	const RELEASE = __RELEASE__;
	const BASE = new URL("./", location.href.split(/[?#]/)[0]).href;
	const META_CACHE = "sgs-meta";
	const FILE_CACHE = "sgs-files";
	const MANIFEST_KEY = `${BASE}web/current.json`;
	const PAGE_KEY = `${BASE}web/page.html`;
	const CONFIG_PREFIX = "noname_0.9_";
	/** 缺的文件超过这么多就直接下整包，比一个个下快 */
	const PACK_THRESHOLD = 300;
	const PARALLEL = 12;
	/** 切到别的应用超过这么久，回来时看看有没有新版（比 sw.js 的 PAGE_FRESH_MS 长，回大厅时才会真去取新页面） */
	const AWAY_MS = 15 * 60 * 1000;
	/** 安卓应用外壳给网页的本领（scripts/custom/android/）；浏览器里没有 */
	const app = window.SgsApp;

	const TYPES = {
		js: "text/javascript",
		mjs: "text/javascript",
		css: "text/css",
		json: "application/json",
		html: "text/html",
		png: "image/png",
		jpg: "image/jpeg",
		jpeg: "image/jpeg",
		gif: "image/gif",
		webp: "image/webp",
		svg: "image/svg+xml",
		mp3: "audio/mpeg",
		ogg: "audio/ogg",
		wav: "audio/wav",
		webm: "video/webm",
		woff2: "font/woff2",
		ttf: "font/ttf",
	};
	const typeOf = path => TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] || "application/octet-stream";
	const urlOf = path => BASE + path.split("/").map(encodeURIComponent).join("/");
	/** 与 sw.js 里的同名函数保持一致：缓存按内容存，文件改名、挪位置都不用重新下载 */
	const keyOf = (path, hash) => `${BASE}web/file/${hash}.${path.slice(path.lastIndexOf(".") + 1)}`;

	/* ---------------- 开屏画面 ---------------- */

	const splash = document.getElementById("web-splash");
	const rotate = document.getElementById("web-rotate");
	// 挂到 html 下：本体会缩放 body，这两块面板不能跟着变形
	document.documentElement.append(splash, rotate);
	const statusText = splash.querySelector(".web-status");
	const bar = splash.querySelector(".web-bar i");
	const retry = splash.querySelector(".web-retry");
	let splashGone = false;

	function say(text, ratio) {
		statusText.textContent = text;
		splash.classList.toggle("is-working", ratio !== undefined);
		if (ratio !== undefined) bar.style.transform = `scaleX(${Math.max(0.02, Math.min(1, ratio))})`;
	}

	function dropSplash() {
		if (splashGone) return;
		splashGone = true;
		splash.classList.add("is-leaving");
		setTimeout(() => splash.remove(), 420);
	}

	/** 游戏自己的过场遮罩出来后接棒；它没出来（例如玩家关掉了大厅）就等牌桌或开始页 */
	function handOver() {
		const ready = () => document.querySelector(".plus-boot-cover, #splash, #arena");
		const watcher = new MutationObserver(() => ready() && done());
		const done = () => {
			watcher.disconnect();
			setTimeout(dropSplash, 300);
		};
		if (ready()) done();
		else watcher.observe(document.documentElement, { childList: true, subtree: true });
		setTimeout(done, 30000);
	}

	/* ---------------- 本机缓存与更新 ---------------- */

	const flatten = manifest => {
		const files = new Map();
		for (const [dir, entries] of Object.entries(manifest.dirs)) {
			for (const [name, value] of Object.entries(entries)) {
				const core = value.startsWith("*");
				files.set(dir ? `${dir}/${name}` : name, { hash: core ? value.slice(1) : value, core });
			}
		}
		return files;
	};

	async function savedManifest() {
		try {
			const response = await (await caches.open(META_CACHE)).match(MANIFEST_KEY);
			return response ? await response.json() : null;
		} catch {
			return null;
		}
	}

	const timeout = (promise, ms, message) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))]);

	/** 装好 sw.js 并等它接管当前页面；浏览器不支持或无痕模式下返回 false，游戏照样能玩，只是不缓存 */
	async function takeControl() {
		if (!("serviceWorker" in navigator) || !window.isSecureContext || !("caches" in window)) return false;
		try {
			const controlled = new Promise(resolve => {
				if (navigator.serviceWorker.controller) resolve();
				else navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true });
			});
			await navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE, updateViaCache: "none" });
			await timeout(controlled, 8000, "sw");
			return true;
		} catch (error) {
			// 断网时注册会失败，但之前装好的仍在工作
			console.warn("网页版缓存没有启用：", error);
			return Boolean(navigator.serviceWorker.controller);
		}
	}

	const askWorker = message =>
		timeout(
			new Promise(resolve => {
				const channel = new MessageChannel();
				channel.port1.onmessage = () => resolve();
				navigator.serviceWorker.controller.postMessage(message, [channel.port2]);
			}),
			4000,
			"worker"
		).catch(() => {});

	const store = (cache, path, hash, body) => cache.put(keyOf(path, hash), new Response(body, { headers: { "Content-Type": typeOf(path) } }));

	/** 一个个下载，用于日常更新 */
	async function fetchEach(cache, list, onProgress) {
		let done = 0;
		const queue = list.slice();
		const worker = async () => {
			for (let item = queue.shift(); item; item = queue.shift()) {
				const [path, { hash }] = item;
				let blob = null;
				for (let attempt = 0; !blob; attempt++) {
					try {
						const response = await fetch(`${urlOf(path)}?h=${hash}`, { cache: "no-store" });
						if (!response.ok) throw new Error(`${path}：HTTP ${response.status}`);
						blob = await response.blob();
					} catch (error) {
						if (attempt >= 2) throw error;
						await new Promise(resolve => setTimeout(resolve, 600 * (attempt + 1)));
					}
				}
				await store(cache, path, hash, blob);
				onProgress(++done / list.length);
			}
		};
		await Promise.all(Array.from({ length: PARALLEL }, worker));
	}

	/** 下载整包，边下边拆：开头 4 字节是目录长度，接着是目录（路径、哈希、大小），后面是各文件首尾相接 */
	async function fetchPack(cache, version, onProgress) {
		let received = 0;
		let part = 0;
		let current = null;
		const packed = new ReadableStream({
			async pull(controller) {
				for (;;) {
					if (!current) {
						if (part === RELEASE.parts) return controller.close();
						const response = await fetch(`${BASE}web/core.pack.${part++}?h=${version}`, { cache: "no-store" });
						if (!response.ok || !response.body) throw new Error(`整包：HTTP ${response.status}`);
						current = response.body.getReader();
					}
					const { value, done } = await current.read();
					if (!done) {
						received += value.byteLength;
						onProgress(received / RELEASE.pack);
						return controller.enqueue(value);
					}
					current = null;
				}
			},
		});
		const reader = packed.pipeThrough(new DecompressionStream("gzip")).getReader();
		let chunks = [];
		let buffered = 0;
		const take = async size => {
			while (buffered < size) {
				const { value, done } = await reader.read();
				if (done) throw new Error("整包不完整");
				chunks.push(value);
				buffered += value.byteLength;
			}
			const out = new Uint8Array(size);
			let offset = 0;
			while (offset < size) {
				const head = chunks[0];
				const part = head.subarray(0, size - offset);
				out.set(part, offset);
				offset += part.byteLength;
				if (part.byteLength === head.byteLength) chunks.shift();
				else chunks[0] = head.subarray(part.byteLength);
			}
			buffered -= size;
			return out;
		};
		const headerSize = new DataView((await take(4)).buffer).getUint32(0);
		const index = JSON.parse(new TextDecoder().decode(await take(headerSize)));
		let pending = [];
		for (const [path, hash, size] of index) {
			pending.push(store(cache, path, hash, await take(size)));
			if (pending.length >= 40) {
				await Promise.all(pending);
				pending = [];
			}
		}
		await Promise.all(pending);
	}

	/** 把本机更新到 RELEASE.version；第一次打开时就是完整下载 */
	async function update(previous) {
		const response = await timeout(fetch(`${BASE}web/files.json?h=${RELEASE.version}`, { cache: "no-store" }), 20000, "清单超时");
		if (!response.ok) throw new Error(`清单：HTTP ${response.status}`);
		const manifest = await response.json();
		if (manifest.version !== RELEASE.version) throw new Error("清单与页面版本不一致，稍后再试");

		const cache = await caches.open(FILE_CACHE);
		const have = new Set((await cache.keys()).map(request => request.url));
		const missing = [...flatten(manifest)].filter(([path, { hash, core }]) => core && !have.has(keyOf(path, hash)));
		const label = previous ? "发现新版本，正在更新" : "第一次打开，正在下载游戏";
		const report = ratio => say(`${label}　${Math.floor(Math.min(1, ratio) * 100)}%`, ratio);
		if (missing.length) {
			report(0);
			if (missing.length > PACK_THRESHOLD && "DecompressionStream" in window) await fetchPack(cache, RELEASE.version, report);
			else await fetchEach(cache, missing, report);
		}
		await (await caches.open(META_CACHE)).put(MANIFEST_KEY, new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/json" } }));
		await askWorker({ type: "manifest" });
		// 旧版本留下的文件等进了游戏再清，不占开屏时间
		if (previous) setTimeout(() => askWorker({ type: "clean" }), 30000);
		return manifest;
	}

	/** 第一次打开时页面是直接从网上来的，sw.js 还没机会留底；这里补存一份，下次断网也能打开 */
	async function keepPage() {
		const meta = await caches.open(META_CACHE);
		if (await meta.match(PAGE_KEY)) return;
		const response = await fetch(`${BASE}?h=${RELEASE.version}`, { cache: "no-store" });
		if (response.ok) await meta.put(PAGE_KEY, response);
	}

	/* ---------------- 只读文件接口 ---------------- */

	/** 本体在浏览器里靠开发服务器的这些地址读文件、列目录；静态托管没有，这里按文件清单回答 */
	function installFileApi(getManifest) {
		const nativeFetch = window.fetch.bind(window);
		const clean = path =>
			String(path ?? "")
				.replace(/\\/g, "/")
				.replace(/^(\.?\/)+/, "")
				.replace(/\/+$/, "")
				.replace(/^\.$/, "");
		let tree = null;
		const load = async () => (tree ??= flatten(await getManifest()));
		const kind = (files, path) => {
			if (files.has(path)) return "file";
			if (!path) return "directory";
			for (const name of files.keys()) if (name.startsWith(`${path}/`)) return "directory";
			return {};
		};
		const readOnly = async () => {
			throw new Error("网页版不能改动游戏文件");
		};
		const routes = {
			checkFile: async query => kind(await load(), clean(query.get("fileName"))),
			checkDir: async query => kind(await load(), clean(query.get("dir"))),
			getFileList: async query => {
				const dir = clean(query.get("dir"));
				const files = await load();
				if (kind(files, dir) !== "directory") throw new Error("ENOENT：路径不是文件夹");
				const prefix = dir ? `${dir}/` : "";
				const result = { folders: new Set(), files: [] };
				for (const path of files.keys()) {
					if (!path.startsWith(prefix)) continue;
					const [name, ...rest] = path.slice(prefix.length).split("/");
					if (/^[._]/.test(name)) continue;
					if (rest.length) result.folders.add(name);
					else result.files.push(name);
				}
				return { folders: [...result.folders], files: result.files };
			},
			readFile: async query => {
				const path = clean(query.get("fileName"));
				if (!(await load()).has(path)) throw new Error("ENOENT：文件不存在");
				const response = await nativeFetch(urlOf(path));
				if (!response.ok) throw new Error(`读取失败：HTTP ${response.status}`);
				return [...new Uint8Array(await response.arrayBuffer())];
			},
			writeFile: readOnly,
			removeFile: readOnly,
			createDir: readOnly,
			removeDir: readOnly,
		};
		window.fetch = async (input, init) => {
			const url = new URL(typeof input === "string" ? input : (input?.url ?? input), document.baseURI);
			const route = url.origin === location.origin && url.pathname.lastIndexOf("/") === 0 ? routes[url.pathname.slice(1)] : undefined;
			if (!route) return nativeFetch(input, init);
			const body = await route(url.searchParams).then(
				data => ({ success: true, code: 200, data }),
				error => ({ success: false, code: 400, errorMsg: String(error?.message ?? error) })
			);
			return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
		};
	}

	/* ---------------- 载入游戏 ---------------- */

	/**
	 * 本体会新建一个空白 iframe，在里面再载入一遍沙盒脚本（noname/util/sandbox/）。空白 iframe 不归 sw.js 管，
	 * 取文件直接走网络，断网时只能碰运气看浏览器 10 分钟的临时缓存还在不在，不在就整个游戏打不开。
	 * 这里由页面自己从本机缓存取好，连同它引用的文件一起换成内存地址；build.mjs 把那一处改成来问这个函数。
	 */
	window.webRealmScript = async url => {
		const ready = new Map();
		const load = from => {
			if (!ready.has(from)) ready.set(from, read(from));
			return ready.get(from);
		};
		const read = async from => {
			const response = await fetch(from);
			if (!response.ok) throw new Error(`${from}：HTTP ${response.status}`);
			let code = await response.text();
			for (const [statement, head, name] of [...code.matchAll(/^((?:import|export)\b[^;"']*)"(\.[^"]+)"/gm)]) {
				code = code.replace(statement, `${head}"${await load(new URL(name, from).href)}"`);
			}
			return URL.createObjectURL(new Blob([`${code}\n//# sourceURL=${from}`], { type: "text/javascript" }));
		};
		return load(url).catch(error => {
			console.warn("沙盒脚本改从网络载入：", error);
			return url;
		});
	};

	async function launch() {
		say("宫门开启中……");
		const engine = await (await fetch(`${BASE}web/engine.json`)).json();
		// 手机上解析脚本慢，本体默认 10 秒没载入完就问“是否重置游戏”，放宽到两分钟
		if (!localStorage.getItem(`${CONFIG_PREFIX}loadtime`)) localStorage.setItem(`${CONFIG_PREFIX}loadtime`, "120000");
		const map = document.createElement("script");
		map.type = "importmap";
		map.textContent = JSON.stringify(engine.importmap);
		document.head.append(map);
		for (const href of engine.styles) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
		for (const src of engine.modules) {
			const script = Object.assign(document.createElement("script"), { type: "module", src, async: false });
			script.addEventListener("error", () => fail(new Error(`${src} 载入失败`)));
			document.head.append(script);
		}
		handOver();
	}

	function fail(error) {
		console.error(error);
		if (splashGone) return;
		say("没有下载完整，请检查网络后重试");
		retry.hidden = false;
	}

	/* ---------------- 手机与平板 ---------------- */

	const touch = matchMedia("(pointer: coarse)").matches;
	const standalone = matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || navigator.standalone === true;
	const apple = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

	/** 牌桌是横着摆的：手机、平板竖着拿时请玩家横过来 */
	function askLandscape() {
		if (!touch) return;
		const portrait = matchMedia("(orientation: portrait)");
		const refresh = () => {
			// 弹出键盘会把可用高度压矮或抬高，按屏幕本身的方向判断
			rotate.hidden = !portrait.matches || rotate.dataset.skip === "1";
		};
		rotate.querySelector("button").addEventListener("click", () => {
			rotate.dataset.skip = "1";
			refresh();
		});
		portrait.addEventListener("change", refresh);
		refresh();
	}

	/** 双指放大、双击放大会把牌桌推歪；长按会弹出系统的“拷贝 / 存储图像”，和长按看牌冲突 */
	function tameGestures() {
		if (!touch) return;
		for (const type of ["gesturestart", "gesturechange"]) document.addEventListener(type, event => event.preventDefault(), { passive: false });
		document.addEventListener("contextmenu", event => {
			if (!/^(input|textarea)$/i.test(event.target?.tagName ?? "")) event.preventDefault();
		});
	}

	/** 切到别的应用或锁屏时停下背景音乐，回来接着放 */
	function hushInBackground() {
		if (!touch) return;
		document.addEventListener("visibilitychange", () => {
			for (const audio of document.querySelectorAll("audio[autoplay]")) {
				if (document.hidden && !audio.paused) {
					audio.pause();
					audio.dataset.webHeld = "1";
				} else if (!document.hidden && audio.dataset.webHeld) {
					delete audio.dataset.webHeld;
					audio.play().catch(() => {});
				}
			}
		});
	}

	function hintInstall() {
		if (app || standalone || !touch) return;
		const hint = splash.querySelector(".web-hint");
		hint.textContent = apple ? "想全屏玩：点浏览器的「分享」按钮，选「添加到主屏幕」，以后从桌面图标打开" : "想全屏玩：点浏览器右上角菜单，选「添加到主屏幕」或「安装应用」，以后从桌面图标打开";
		hint.hidden = false;
	}

	/** 应用一直留在后台时不会重新打开页面，也就不会检查更新：隔久了切回来补查一次。停在大厅就当场换新，正在打牌就等回大厅（那时本来就要刷新页面） */
	function refreshOnReturn() {
		let leftAt = 0;
		document.addEventListener("visibilitychange", async () => {
			if (document.hidden) {
				leftAt = Date.now();
				return;
			}
			if (!leftAt || Date.now() - leftAt < AWAY_MS || !navigator.serviceWorker?.controller) return;
			leftAt = 0;
			try {
				const response = await fetch(`${BASE}?h=${Date.now()}`, { cache: "no-store" });
				const page = response.ok ? await response.text() : "";
				const latest = /const RELEASE = \{"version":"([\w-]+)"/.exec(page)?.[1];
				if (!latest || latest === RELEASE.version) return;
				await (await caches.open(META_CACHE)).put(PAGE_KEY, new Response(page, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
				if (!document.querySelector(".plus-lobby.shown")) return;
				// 本体在离开页面时会问“是否离开”，大厅里没有牌局可丢，不用问
				window.onbeforeunload = null;
				location.reload();
			} catch {
				// 没网就算了，下次再查
			}
		});
	}

	/** 导出存档、录像：本体用的是“下载链接”，安卓应用里没有下载这回事，改成交给系统另存 */
	function saveThroughApp() {
		if (typeof app?.save !== "function") return;
		const click = HTMLAnchorElement.prototype.click;
		HTMLAnchorElement.prototype.click = function () {
			if (!this.hasAttribute("download") || !/^(blob|data):/.test(this.href)) return click.call(this);
			fetch(this.href)
				.then(response => response.blob())
				.then(blob => {
					const reader = new FileReader();
					reader.onload = () => app.save(this.download || "noname", blob.type, reader.result.slice(reader.result.indexOf(",") + 1));
					reader.readAsDataURL(blob);
				})
				.catch(error => console.error("导出失败：", error));
		};
	}

	/* ---------------- 主流程 ---------------- */

	async function main() {
		retry.hidden = true;
		say("正在检查更新……");
		const controlled = await takeControl();
		let manifest = await savedManifest();
		if (controlled && manifest?.version !== RELEASE.version) {
			try {
				manifest = await update(manifest);
				navigator.storage?.persist?.().catch(() => {});
			} catch (error) {
				// 有旧版就先玩旧版，下次打开再更新
				if (!manifest) return fail(error);
				console.warn("这次没有更新成功，先用本机已有的版本：", error);
			}
		}
		if (controlled) keepPage().catch(() => {});
		installFileApi(async () => manifest ?? (await (await fetch(`${BASE}web/files.json`)).json()));
		try {
			await launch();
		} catch (error) {
			fail(error);
		}
	}

	retry.addEventListener("click", () => location.reload());
	askLandscape();
	tameGestures();
	hushInBackground();
	refreshOnReturn();
	saveThroughApp();
	hintInstall();
	main();
})();
