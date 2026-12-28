/**
 * 网页版的本机缓存（Service Worker）。
 *
 * - 游戏文件按“内容哈希”存在本机：没变过的文件永远不用再下载，变过的自动换新；
 * - 清单（web/current.json）由 boot.js 在下载完整之后才写入，所以更新到一半断网也不会缺文件；
 * - 清单里没有的文件直接回答 404：本体会探测很多可有可无的图片，省得一趟趟问服务器；
 * - 苹果浏览器播放声音时按片段取文件，这里要按片段回答，否则没有声音。
 */
const BASE = new URL("./", self.location.href).href;
const META_CACHE = "sgs-meta";
const FILE_CACHE = "sgs-files";
const MANIFEST_KEY = `${BASE}web/current.json`;
const PAGE_KEY = `${BASE}web/page.html`;
/** 打开网页时最多等这么久去问有没有新版 */
const PAGE_WAIT_MS = 3000;
/** 牌局里换模式会刷新页面，刚问过就不用每次都问 */
const PAGE_FRESH_MS = 10 * 60 * 1000;

const keyOf = (path, hash) => `${BASE}web/file/${hash}.${path.slice(path.lastIndexOf(".") + 1)}`;

let manifest = null;
let pageCheckedAt = 0;

async function loadManifest() {
	const response = await (await caches.open(META_CACHE)).match(MANIFEST_KEY);
	if (!response) return null;
	const files = new Map();
	for (const [dir, entries] of Object.entries((await response.json()).dirs)) {
		for (const [name, value] of Object.entries(entries)) files.set(dir ? `${dir}/${name}` : name, value.replace("*", ""));
	}
	return files;
}

const getManifest = () => (manifest ??= loadManifest().then(files => files ?? ((manifest = null), null)));

/** 删掉旧版本留下、新版本用不到的文件 */
async function clean() {
	const files = await getManifest();
	if (!files) return;
	const keep = new Set([...files].map(([path, hash]) => keyOf(path, hash)));
	const cache = await caches.open(FILE_CACHE);
	for (const request of await cache.keys()) if (!keep.has(request.url)) await cache.delete(request);
}

async function partial(request, response) {
	const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
	if (!range || (!range[1] && !range[2])) return response;
	const blob = await response.blob();
	const start = range[1] ? Number(range[1]) : Math.max(0, blob.size - Number(range[2]));
	const end = range[1] && range[2] ? Math.min(Number(range[2]), blob.size - 1) : blob.size - 1;
	if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${blob.size}` } });
	return new Response(blob.slice(start, end + 1), {
		status: 206,
		headers: {
			"Content-Type": response.headers.get("Content-Type") ?? "application/octet-stream",
			"Content-Range": `bytes ${start}-${end}/${blob.size}`,
			"Content-Length": String(end - start + 1),
			"Accept-Ranges": "bytes",
		},
	});
}

async function asset(event, path) {
	const { request } = event;
	const files = await getManifest();
	if (!files) return fetch(request);
	const hash = files.get(path);
	if (!hash) return new Response("", { status: 404 });
	const cache = await caches.open(FILE_CACHE);
	const key = keyOf(path, hash);
	const hit = await cache.match(key);
	if (hit) return partial(request, hit);
	const response = await fetch(`${BASE}${path.split("/").map(encodeURIComponent).join("/")}?h=${hash}`, { cache: "no-store" });
	if (!response.ok) return response;
	// 换成不带网址的响应：脚本和样式表里的相对路径要按原来的网址算
	const headers = { "Content-Type": response.headers.get("Content-Type") ?? "application/octet-stream" };
	const blob = await response.blob();
	event.waitUntil(cache.put(key, new Response(blob, { headers })).catch(() => {}));
	return partial(request, new Response(blob, { headers }));
}

async function page(event) {
	const cache = await caches.open(META_CACHE);
	const saved = await cache.match(PAGE_KEY);
	if (saved && Date.now() - pageCheckedAt < PAGE_FRESH_MS) return saved;
	const fresh = fetch(BASE, { cache: "no-store" }).then(async response => {
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		pageCheckedAt = Date.now();
		await cache.put(PAGE_KEY, response.clone());
		return response;
	});
	if (!saved) return fresh;
	event.waitUntil(fresh.catch(() => {}));
	return Promise.race([fresh, new Promise(resolve => setTimeout(() => resolve(saved), PAGE_WAIT_MS))]).catch(() => saved);
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("message", event => {
	const reply = () => event.ports[0]?.postMessage("ok");
	if (event.data?.type === "manifest") {
		manifest = null;
		event.waitUntil(getManifest().then(reply, reply));
	} else if (event.data?.type === "clean") event.waitUntil(clean().then(reply, reply));
});

self.addEventListener("fetch", event => {
	const { request } = event;
	if (request.method !== "GET" || !request.url.startsWith(BASE)) return;
	const url = new URL(request.url);
	const path = decodeURIComponent(url.pathname).slice(decodeURIComponent(new URL(BASE).pathname).length);
	if (request.mode === "navigate") {
		if (path === "" || path === "index.html") event.respondWith(page(event));
		return;
	}
	// boot.js 下载更新时自己带着哈希，直接去服务器取
	if (url.searchParams.has("h") || path === "sw.js") return;
	if (path.startsWith("web/") && !["web/engine.json", "web/icon-192.png"].includes(path)) return;
	event.respondWith(asset(event, path));
});
