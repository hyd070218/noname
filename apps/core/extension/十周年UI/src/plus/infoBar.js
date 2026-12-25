/**
 * @fileoverview 弹窗说明栏：指着哪张牌，弹窗最下面就写哪张牌的说明
 * @description
 * 本体把说明弹在鼠标旁边，正好盖住同一个弹窗里的另外几张牌；说明框是通透的，字和牌面叠在一起，看不清也挡着选。
 * 这里在五谷、拆顺、观星、分牌、选技能这类弹窗底部留一栏：指着哪张写哪张，没指着时写刚选的那张，都没有就写一句操作提示。
 * 每张牌的说明事先都放在栏里、只露出一条，栏高自然按最长的一条留好，鼠标扫过几张牌时弹窗大小不变、牌不会跳。
 * 牌最多写三行、武将最多六行，写不下的末尾标“右键看全文”；弹窗实在放不下时先让说明栏少写几行，选项永远优先。
 * 说明取自本体 get.nodeintro；看不到牌面的暗牌没有说明，也不会漏出它是什么牌。
 */
import { lib, ui, _status } from "noname";
import { readIntro } from "./cardIntro.js";
import { h } from "./dom.js";

/** 牌再多就不逐张准备了，仍用本体的说明 */
const MAX_ITEMS = 40;
/** 鼠标从一张移到旁边一张要跨过缝隙，离开后稍等再换回来，免得字闪 */
const BACK_MS = 120;

let installed = false;
/** 按钮 → 它在说明栏里的那一条 */
const itemOf = new WeakMap();
/** 说明栏 → { idle, hover, on, entries, width }：操作提示、正指着的、正露着的那一条；每张牌与它的说明；上次核对时的栏宽 */
const states = new WeakMap();
/** 正指着其中某张牌的说明栏 */
let live = null;
let backTimer = 0;

const readable = node => (node.classList.contains("card") || node.classList.contains("character")) && !node.classList.contains("blank") && !node.classList.contains("infohidden");

/** 自己正在选的弹窗（亮一下牌就收的不算）；或者五谷这类摊在桌上轮流挑的（本体登记在 _status.dieClose） */
function wanted(dialog) {
	const event = _status.event;
	return (event?.dialog === dialog && event.name !== "showCards" && !!event.isMine?.()) || !!_status.dieClose?.includes(dialog);
}

/** 没指着、也没选中时写的一句话 */
function idleText(node) {
	const what = node.classList.contains("character") ? "武将，看技能" : node.owner && lib.skill[node.link] ? "技能，看说明" : "牌，看说明";
	return (lib.config.touchscreen ? "点一下" : "鼠标指着") + what;
}

function buildItem(node) {
	const intro = readIntro(node);
	if (!intro || (!intro.body.length && !intro.subs.length)) return null;
	const people = node.classList.contains("character");
	const item = h(`div.plus-info-item${people ? ".plus-info-long" : ""}`, null, [h("b", { text: intro.title }), !people && intro.subs.length ? h("i", { text: intro.subs.join(" ") }) : null, h("span", { html: intro.body.join(" ") })]);
	item.dataset.more = `${lib.config.touchscreen ? "长按" : "右键"}看全文`;
	return item;
}

function show(bar) {
	const state = states.get(bar);
	const picked = [...ui.selected.buttons].reverse().find(node => itemOf.get(node)?.parentNode === bar);
	const item = state.hover ?? itemOf.get(picked) ?? state.idle;
	if (state.on === item) return;
	state.on?.classList.remove("on");
	item.classList.add("on");
	state.on = item;
}

/**
 * 给弹窗加上说明栏；已经加过的只刷新“刚选的那张”
 * @param {HTMLElement} dialog
 * @param {string} [idle] - 没指着牌时写什么
 */
export function dressInfo(dialog, idle) {
	if (dialog._plusInfo) return show(dialog._plusInfo);
	if (dialog._plusInfoOff || !wanted(dialog)) return;
	const nodes = [...dialog.content.querySelectorAll(".buttons > .button, .item-container > .button")].filter(readable);
	if (!nodes.length || nodes.length > MAX_ITEMS) return;
	const items = nodes.map(buildItem);
	if (!items.some(Boolean)) return;
	const rest = h("div.plus-info-item.plus-info-idle", { text: idle ?? idleText(nodes[0]) });
	const bar = h("div.plus-info", null, [rest, ...items]);
	const entries = [];
	nodes.forEach((node, i) => {
		if (!items[i]) return;
		itemOf.set(node, items[i]);
		entries.push({ node, item: items[i], hoverfunc: node._hoverfunc });
		// 本体弹在鼠标旁边的那块不要了
		node._hoverfunc = null;
	});
	states.set(bar, { idle: rest, hover: null, on: null, entries, width: 0 });
	dialog._plusInfo = bar;
	(dialog.classList.contains("plus-zone-dialog") ? dialog.content : dialog).appendChild(bar);
	show(bar);
}

/**
 * 弹窗缩到最小还是放不下：选项要紧，说明栏让出几行；一行也留不下就撤掉，换回本体弹在鼠标旁边的说明
 * @param {HTMLElement} dialog
 * @param {number} over - 还差多少像素
 * @returns {boolean} 说明栏是不是撤掉了
 */
export function trimInfo(dialog, over) {
	const bar = dialog._plusInfo;
	const { entries } = states.get(bar);
	const line = parseFloat(getComputedStyle(entries[0].item).lineHeight);
	const lines = Math.floor((Math.max(...entries.map(({ item }) => item.clientHeight)) - over) / line);
	if (lines >= 1) {
		bar.style.setProperty("--plus-info-lines", String(lines));
		return false;
	}
	bar.remove();
	dialog._plusInfo = null;
	dialog._plusInfoOff = true;
	dialog.querySelector(".plus-hint-raw")?.classList.remove("plus-hint-raw");
	for (const { node, hoverfunc } of entries) {
		itemOf.delete(node);
		node._hoverfunc = hoverfunc;
		node._nointro = false;
	}
	return true;
}

/** 弹窗大小定下来以后：写不下的那几条标上“右键看全文”；写得下的，右键就不再弹一块重复的说明 */
export function settleInfo(dialog) {
	const bar = dialog._plusInfo;
	const state = bar && states.get(bar);
	if (!state || state.width === bar.offsetWidth) return;
	state.width = bar.offsetWidth;
	const cut = state.entries.map(({ item }) => item.scrollHeight > item.clientHeight + 2);
	state.entries.forEach(({ node, item }, i) => {
		item.classList.toggle("plus-more", cut[i]);
		node._nointro = !cut[i];
	});
}

function onOver(e) {
	let item = null;
	for (let node = e.target; node && node !== ui.arena; node = node.parentElement) {
		item = itemOf.get(node);
		if (item) break;
	}
	if (!item && !live) return;
	// 拖着牌经过别的牌，不换说明
	if (item?.closest(".plus-move-dragging")) return;
	clearTimeout(backTimer);
	if (item) {
		live = item.parentNode;
		states.get(live).hover = item;
		show(live);
		return;
	}
	const bar = live;
	backTimer = setTimeout(() => {
		live = null;
		states.get(bar).hover = null;
		show(bar);
	}, BACK_MS);
}

export function setupInfoBar() {
	if (installed) return;
	installed = true;
	window.addEventListener(lib.config.touchscreen ? "touchstart" : "mouseover", onOver, { capture: true, passive: true });
}
