/**
 * @fileoverview 十周年体验增强 - 轻量 DOM 工具
 * @description 只做元素创建与转义，不依赖上游 ui.create，保证大厅在启动页阶段（尚未建牌桌）也能用。
 */
import { lib } from "noname";
import { playSound } from "./audio.js";

/**
 * 创建元素
 * @param {string} tag - 形如 "div.a.b"
 * @param {Object} [props] - 属性；on* 绑定事件，dataset/style 支持对象
 * @param {Array|string|Node} [children]
 * @returns {HTMLElement}
 */
export function h(tag, props, children) {
	const [name, ...classes] = tag.split(".");
	const el = document.createElement(name || "div");
	if (classes.length) el.className = classes.join(" ");
	if (props) {
		for (const [key, value] of Object.entries(props)) {
			if (value === undefined || value === null || value === false) continue;
			if (key === "dataset") Object.assign(el.dataset, value);
			else if (key === "style" && typeof value === "object") {
				// CSS 变量（--xxx）只能用 setProperty 写入，Object.assign 会静默丢掉
				for (const [prop, val] of Object.entries(value)) {
					if (prop.startsWith("--")) el.style.setProperty(prop, val);
					else el.style[prop] = val;
				}
			} else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value);
			else if (key === "html") el.innerHTML = value;
			else if (key === "text") el.textContent = value;
			else if (key in el && key !== "list") el[key] = value;
			else el.setAttribute(key, value === true ? "" : value);
		}
	}
	append(el, children);
	return el;
}

/** 追加子节点，支持数组、字符串、空值 */
export function append(el, children) {
	if (children === undefined || children === null || children === false) return el;
	if (Array.isArray(children)) {
		for (const child of children) append(el, child);
	} else if (children instanceof Node) {
		el.appendChild(children);
	} else {
		el.appendChild(document.createTextNode(String(children)));
	}
	return el;
}

/** HTML 转义 */
export const esc = str => String(str ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

/** 去掉翻译里的 HTML 标签，得到纯文字 */
export const plain = str => {
	const div = document.createElement("div");
	div.innerHTML = String(str ?? "");
	return div.textContent || "";
};

/** 设置武将立绘背景（走本体 setBackground，自动处理皮肤、扩展武将、缺图回退） */
export function setCharacterImage(el, name) {
	const setBg = typeof el.setBackground === "function" ? el.setBackground : HTMLDivElement.prototype.setBackground;
	if (typeof setBg === "function") {
		setBg.call(el, name, "character");
	} else {
		el.style.backgroundImage = `url("${lib.assetURL}image/character/${name}.jpg")`;
	}
	el.classList.add("plus-portrait");
	return el;
}

/** 已经读进来过的图 */
const loaded = new Set();

/** 同上，但图还没读到时先空着，读好了再淡进来，不露出本体的黑色人影占位图 */
export function fadeCharacterImage(el, name) {
	setCharacterImage(el, name);
	const image = el.style.backgroundImage;
	const url = /^url\("?([^")]+)"?\)/.exec(image)?.[1];
	if (!url || loaded.has(url)) return el;
	const img = new Image();
	img.src = url;
	el.style.backgroundImage = "none";
	img.decode()
		.then(() => loaded.add(url))
		.catch(() => {})
		.then(() => {
			if (el.style.backgroundImage !== "none") return;
			el.style.backgroundImage = image;
			el.animate({ opacity: [0, 1] }, { duration: 240, easing: "ease-out" });
		});
	return el;
}

/** 数字千分位 */
export const fmt = num => Math.round(Number(num) || 0).toLocaleString("zh-CN");

/** 下一帧执行（用于触发 CSS 过渡） */
export const nextFrame = fn => requestAnimationFrame(() => requestAnimationFrame(fn));

/** 本地日期字符串 YYYY-MM-DD */
export const today = () => {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** 简单提示条（大厅与牌桌通用） */
export function toast(text, { type = "info", duration = 2200 } = {}) {
	let layer = document.querySelector(".plus-toast-layer");
	if (!layer) layer = document.body.appendChild(h("div.plus-toast-layer"));
	const node = h(`div.plus-toast.${type}`, { html: text });
	layer.appendChild(node);
	nextFrame(() => node.classList.add("show"));
	setTimeout(() => {
		node.classList.remove("show");
		setTimeout(() => node.remove(), 400);
	}, duration);
}

let activeConfirm = null;

/**
 * 十周年风格确认框（单实例防重、支持 Esc 与点暗底取消）
 * @param {string} text
 * @param {{ ok?: string, cancel?: string }} [labels]
 * @returns {Promise<boolean>}
 */
export function confirmBox(text, { ok = "确定", cancel = "取消" } = {}) {
	if (activeConfirm) return activeConfirm;
	const promise = new Promise(resolve => {
		let settled = false;
		const onKey = e => {
			if (e.key === "Escape") {
				e.stopPropagation();
				done(false);
			}
		};
		const done = value => {
			if (settled) return;
			settled = true;
			activeConfirm = null;
			window.removeEventListener("keydown", onKey, true);
			mask.classList.remove("show");
			setTimeout(() => mask.remove(), 250);
			resolve(value);
		};
		const press = (value, sound) => () => {
			playSound(sound);
			done(value);
		};
		const mask = h(
			"div.plus-confirm-mask",
			{
				onclick: e => {
					if (e.target === mask) done(false);
				},
			},
			[h("div.plus-confirm", null, [h("div.plus-confirm-text", { html: text }), h("div.plus-confirm-btns", null, [h("button.plus-btn", { type: "button", text: cancel, onclick: press(false, "cancel") }), h("button.plus-btn.gold", { type: "button", text: ok, onclick: press(true, "confirm") })])])]
		);
		window.addEventListener("keydown", onKey, true);
		document.body.appendChild(mask);
		nextFrame(() => mask.classList.add("show"));
	});
	activeConfirm = promise;
	return promise;
}

/**
 * 装饰用随机数（粒子、刀光火星、音效抖动等）。
 * 独立于 Math.random：本体洗牌、AI 等都用 Math.random，特效不去消耗它，开关特效不会改变牌局走向，录像与固定种子测试也更稳定。
 */
export const fxRandom = (() => {
	let state = (Date.now() ^ 0x9e3779b9) >>> 0 || 1;
	return () => {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return (state >>> 0) / 4294967296;
	};
})();

/** 本体个别文字在头尾多打了一个引号（【应时】的询问、【诱夷】的选项），成不了对的去掉 */
export function dropLoneQuote(str) {
	for (const mark of ['"', "'"]) {
		if (str.split(mark).length !== 2) continue;
		if (str.startsWith(mark)) return str.slice(1);
		if (str.endsWith(mark)) return str.slice(0, -1);
	}
	return str;
}
