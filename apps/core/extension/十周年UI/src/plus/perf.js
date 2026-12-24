/**
 * @fileoverview 十周年体验增强 - 帧率护航
 * @description
 * 八人局录性能轨迹后，按耗时从高到低逐条处理的“暗耗”。全部在运行时完成，不改本体与上游文件：
 * 1. 样式规则瘦身：本体 layout/default/menu.css 里给“外观 → 体力条样式”配色的 4 条
 *    `.hpbutton > div:nth-child(n) > div`。浏览器对 :nth-child 只维护一份全局失效集合，后面再跟一个纯标签 div，
 *    就等于“任何父节点增删子元素时，后面所有兄弟连同整棵子树都要重算样式”。牌桌上每张牌消失、每个音效播完
 *    移除 <audio>，都会让近千个元素重算一遍（一次 20～65 毫秒，正好是肉眼可见的一顿）。运行时删掉这 4 条，
 *    同样的配色由 plus-perf.css 用变量写回；
 * 2. 骨骼动画逐帧读 body 缩放：APNode.update 每帧每个动画都调用 getComputedStyle(document.body).zoom，
 *    迫使浏览器立刻结算整页样式。更新期间换成缓存值，缩放变了才重新读一次；
 * 3. 牌桌尺寸：本体 game.uncheck、lib.updateCanvas 每次都读 ui.arena 的 offsetWidth / offsetHeight，
 *    同样会强制排版。尺寸只在窗口、缩放、侧栏变化时才变，平时返回缓存。战棋模式牌桌可拖动缩放，不缓存；
 * 4. 粒子画布：回血、火焰伤害、雷电伤害时本体在 #canvas 上撒几十个光点。它每一帧都把整块画布重新申请一遍，
 *    还给每个光点各算一次阴影模糊，三个人同时回血能把一帧拖到 200～400 毫秒。光点本身很便宜：画布只在尺寸变了时重建，
 *    平时擦掉重画；阴影在“叠加发光”的混色下本来就看不出来，去掉。
 */
import { lib, game, ui } from "noname";

let installed = false;

/* ---------------- 1. 样式规则瘦身 ---------------- */

/** 按样式表文件名登记要处理的规则：drop 删除（由 plus-perf.css 接管），rewrite 改写选择器 */
const HEAVY_RULES = [
	{ sheet: "layout/default/menu.css", match: /\.hpbutton\s*>\s*div:nth-child\(\d\)\s*>\s*div$/ },
	{
		// 后半句让角色每次“可选 / 不可选”切换时，把自己身上的所有 div 都重算一遍；装备牌本身可点就够了
		sheet: "styles/equip.css",
		match: /^\.player:not\(\.selectable\)\s*>\s*\.equips\s*>\s*\.card\s*,/,
		rewrite: ".player:not(.selectable) > .equips > .card",
	},
];

function trimSheet(sheet) {
	const href = decodeURIComponent((sheet.href || "").split("?")[0]);
	const jobs = HEAVY_RULES.filter(job => href.endsWith(job.sheet));
	if (!jobs.length) return;
	let rules;
	try {
		rules = sheet.cssRules;
	} catch {
		// 直接双击 html 打开（file://）时浏览器不允许读样式表，保持原样即可
		return;
	}
	for (let i = rules.length - 1; i >= 0; i--) {
		const text = rules[i].selectorText;
		const job = text && jobs.find(item => item.match.test(text));
		if (!job) continue;
		if (job.rewrite) rules[i].selectorText = job.rewrite;
		else sheet.deleteRule(i);
	}
}

const trimRules = () => {
	for (const sheet of document.styleSheets) trimSheet(sheet);
};

/* ---------------- 2. 骨骼动画读缩放 ---------------- */

function cacheBodyZoom() {
	const proto = window.decadeUI?.APNode?.prototype;
	const update = proto?.update;
	if (typeof update !== "function" || proto._plusZoom) return;
	proto._plusZoom = true;
	const native = window.getComputedStyle;
	let key = null;
	let bodyStyle = null;
	const fromCache = (node, pseudo) => (node === document.body && !pseudo ? bodyStyle : native.call(window, node, pseudo));
	proto.update = function (e) {
		const inline = document.body.style.zoom;
		if (key !== inline) {
			key = inline;
			bodyStyle = { zoom: native.call(window, document.body).zoom };
		}
		const current = window.getComputedStyle;
		window.getComputedStyle = fromCache;
		try {
			return update.call(this, e);
		} finally {
			window.getComputedStyle = current;
		}
	};
}

/* ---------------- 3. 牌桌尺寸 ---------------- */

function cacheArenaSize() {
	const arena = ui.arena;
	if (!arena || game.chess || typeof ResizeObserver !== "function") return;
	const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")?.get;
	const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")?.get;
	if (!width || !height) return;
	let size = null;
	// 除了窗口大小，只有侧栏（#window 的 leftbar / rightbar）和界面缩放会改牌桌大小：记下当时的值，对不上就重量
	const stale = () => !size || size.frame !== ui.window.className || size.zoom !== document.body.style.zoom;
	const read = () => {
		if (stale()) {
			size = {
				frame: ui.window.className,
				zoom: document.body.style.zoom,
				width: width.call(arena),
				height: height.call(arena),
			};
			// 牌桌还没显示出来时量到 0，不缓存
			if (!size.width || !size.height) {
				const empty = size;
				size = null;
				return empty;
			}
		}
		return size;
	};
	const drop = () => {
		size = null;
	};
	Object.defineProperty(arena, "offsetWidth", { configurable: true, get: () => read().width });
	Object.defineProperty(arena, "offsetHeight", { configurable: true, get: () => read().height });
	new ResizeObserver(drop).observe(arena);
	window.addEventListener("resize", drop, true);
}

/* ---------------- 4. 粒子画布 ---------------- */

function cheapParticles() {
	const { canvas, ctx } = ui;
	if (!canvas || !ctx || typeof lib.updateCanvas !== "function" || lib.updateCanvas._plusCheap) return;
	const updateCanvas = time => {
		const list = lib.canvasUpdates;
		if (!list.length) {
			lib.status.canvas = false;
			return false;
		}
		const width = ui.arena.offsetWidth;
		const height = ui.arena.offsetHeight;
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
		} else {
			ctx.clearRect(0, 0, width, height);
		}
		ctx.strokeStyle = "white";
		ctx.lineWidth = 3;
		for (let i = 0; i < list.length; i++) {
			const update = list[i];
			update.starttime ||= time;
			ctx.save();
			const done = update(time - update.starttime, ctx) === false;
			ctx.restore();
			if (done) list.splice(i--, 1);
		}
	};
	updateCanvas._plusCheap = true;
	lib.updateCanvas = updateCanvas;
}

export function setupPerf() {
	if (installed) return;
	installed = true;
	trimRules();
	// 换主题 / 换布局会重新加载样式表
	new MutationObserver(records => {
		for (const record of records) {
			for (const node of record.addedNodes) {
				if (node.nodeName === "LINK") node.addEventListener("load", () => trimRules(), { once: true });
			}
		}
	}).observe(document.head, { childList: true });
	cacheBodyZoom();
	cacheArenaSize();
	cheapParticles();
}
