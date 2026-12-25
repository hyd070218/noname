/**
 * @fileoverview 悬停看大牌：鼠标在手牌上稍停，牌的上方浮出大图与说明
 * @description
 * 本体的卡牌说明直接盖在手牌上，字和牌面叠在一起看不清。这里换成一张暗金卡片：左边是放大的牌面，
 * 右边是牌名、花色点数、类别和说明；底色与其他说明框一样约五成通透，所以靠位置保证看得清——
 * 贴着手牌上沿出现，并避开中间的「确定 / 取消」按钮、提示文字与倒计时细条。
 * 触屏没有悬停：按住一张手牌出大图，松手收起；正选着的牌不受影响。
 * 说明内容仍取自本体 get.nodeintro，扩展卡牌、临时标签、动态描述都能正确显示。框本身不接收鼠标。
 */
import { lib, game, ui, get, _status } from "noname";
import { readIntro } from "../cardIntro.js";
import { h } from "../dom.js";
import { plusOn } from "../keys.js";
import { STRIPS } from "../theme.js";
import { handCards, handOn, holdOpen, onFocusChange, LIFT } from "./hand.js";

const OPEN_MS = 320;
/** 刚看完一张再移到旁边一张时，立即切换 */
const WARM_MS = 500;

let panel = null;
let timer = 0;
let closedAt = -Infinity;
let pressed = false;

const enabled = () => handOn() && plusOn(lib, "cardPreview");

/** 一张牌的大图与说明（手牌悬停、装备条悬停共用） */
export function cardInfo(card) {
	const intro = readIntro(card);
	if (!intro) return null;
	const { subs, body } = intro;
	const suit = get.suit(card);
	const number = get.number(card);
	const face = card.cloneNode(true);
	face.removeAttribute("style");
	if (card.style.backgroundImage) face.style.backgroundImage = card.style.backgroundImage;
	if (card.style.background) face.style.background = card.style.background;
	face.classList.remove("selected", "selectable", "plus-switchable", "plus-hand-focus", "un-selectable", "glow", "glow2");
	const name = get.translation(get.name(card)) || get.translation(card.name);
	const nature = get.nature(card);
	const natureText = nature ? get.translation(nature) : "";
	return h("div.plus-card-info", null, [h("div.plus-card-info-face", null, face), h("div.plus-card-info-main", null, [h("div.plus-card-info-name", null, [h("b", { text: `${natureText && !name.startsWith(natureText) ? natureText : ""}${name}` }), lib.suit.includes(suit) ? h(`span.plus-card-info-suit.${["heart", "diamond"].includes(suit) ? "red" : "black"}`, { text: `${get.translation(suit)} ${get.strNumber(number) || ""}` }) : null]), subs.length ? h("div.plus-card-info-sub", { text: subs.join("　") }) : null, h("div.plus-card-info-text", { html: body.join("<br>") || "暂无说明" })])]);
}

/** 不能压住的：按钮、出牌提示条、说明栏、倒计时细条 */
const OBSTACLES = `#dui-controls > .control > div, #dui-controls .lbtn-confirm > div, #arena > #jindutiaopl.plus-asked, ${STRIPS}`;
/** 提示条与说明栏两端是渐隐的空白，只算有字的部分 */
const STRIP_PAD = 34;

/**
 * 默认贴着手牌上沿、正对所指的牌；会压到按钮或提示文字时，先往近的一侧让（位置固定，扫过几张牌时大图不乱跳），
 * 提示文字太长、侧面放不下，就整个抬到它们上方。
 * @returns {boolean} 有没有放得下的地方；弹窗开着又避不开时，正在选的是弹窗里的东西，大图不出来添乱
 */
function place(card) {
	const zoom = game.documentZoom || 1;
	const r = card.getBoundingClientRect();
	const w = panel.offsetWidth;
	const hgt = panel.offsetHeight;
	const vw = document.body.offsetWidth || window.innerWidth / zoom;
	const center = (r.left + r.width / 2) / zoom;
	const lift = card.classList.contains("selected") ? 0 : LIFT;
	const clampX = x => Math.max(10, Math.min(vw - w - 10, x));
	let left = clampX(center - w / 2);
	let top = r.top / zoom - lift - 8 - hgt;
	const boxes = [];
	for (const node of document.querySelectorAll(OBSTACLES)) {
		if (!node.offsetHeight) continue;
		const b = node.getBoundingClientRect();
		const pad = node.matches(STRIPS) ? STRIP_PAD : 0;
		boxes.push({ left: b.left / zoom + pad, right: b.right / zoom - pad, top: b.top / zoom, bottom: b.bottom / zoom });
	}
	const near = boxes.filter(b => b.bottom > top && b.top < top + hgt);
	if (near.some(b => b.right > left && b.left < left + w)) {
		const from = Math.min(...near.map(b => b.left)) - 12;
		const to = Math.max(...near.map(b => b.right)) + 12;
		const side = center < (from + to) / 2 ? from - w : to;
		if (side === clampX(side)) left = side;
		else {
			for (const b of boxes.sort((x, y) => y.top - x.top)) {
				if (b.right > left && b.left < left + w && b.bottom > top && b.top < top + hgt) top = b.top - 10 - hgt;
			}
		}
	}
	top = Math.max(44, top);
	panel.style.left = `${Math.round(left)}px`;
	panel.style.top = `${Math.round(top)}px`;
	return ![...document.querySelectorAll("#arena > .dialog.plus-fit:not(.hidden):not(.removing), #arena > .dialog.plus-zone-dialog:not(.hidden):not(.removing)")].some(node => {
		const b = node.getBoundingClientRect();
		return b.right / zoom > left + 6 && b.left / zoom < left + w - 6 && b.bottom / zoom > top + 6 && b.top / zoom < top + hgt - 6;
	});
}

export function hidePreview() {
	clearTimeout(timer);
	timer = 0;
	if (!panel) return;
	const node = panel;
	panel = null;
	closedAt = performance.now();
	node.classList.remove("show");
	setTimeout(() => node.remove(), 140);
}

/** @returns {boolean} 大图有没有出来 */
function show(card) {
	timer = 0;
	if (!enabled() || _status.over || !card.isConnected || !handCards().includes(card) || _status.dragged || _status.mousedragging) return false;
	const next = cardInfo(card);
	if (!next) return false;
	const warm = !!panel;
	panel?.remove();
	panel = next;
	if (warm) panel.classList.add("show", "warm");
	document.body.appendChild(panel);
	if (!place(card)) {
		hidePreview();
		return false;
	}
	if (!warm) requestAnimationFrame(() => panel === next && next.classList.add("show"));
	return true;
}

/** 触屏长按手牌，本体在按住半秒时调用；大图出不来就照旧弹本体的说明 */
function onLongPress(e) {
	if (!show(this)) return ui.click.intro.call(this, e);
	holdOpen(this);
	// 松手不算点牌；有这个标记，本体就不会把已经选着的牌清掉（它随后自己删）
	_status.clicked = true;
	this._waitingfordrag = e;
}

export function setupHandPreview() {
	onFocusChange((card, moving) => {
		clearTimeout(timer);
		timer = 0;
		if (!enabled()) return;
		if (!card) {
			hidePreview();
			return;
		}
		if (lib.config.touchscreen) return;
		// 手牌自己有大图预览，本体那块盖住手牌的半透明说明不再弹
		card._nopup = true;
		if (pressed) return;
		// 打出一张、摸了新牌，是牌自己滑到鼠标底下的：大图不出来，免得挡住刚打出去的牌；鼠标动了再出
		if (!moving) {
			hidePreview();
			return;
		}
		const warm = panel || performance.now() - closedAt < WARM_MS;
		timer = setTimeout(() => pressed || show(card), warm ? 60 : OPEN_MS);
	});
	window.addEventListener(
		"pointerdown",
		e => {
			pressed = true;
			hidePreview();
			if (!lib.config.touchscreen) return;
			const card = e.target?.closest?.(".card");
			if (card?._longpresscallback && card.parentNode === ui.handcards1) card._longpresscallback = onLongPress;
		},
		true
	);
	window.addEventListener("pointerup", () => (pressed = false), true);
	window.addEventListener("pointercancel", () => (pressed = false), true);
	window.addEventListener("blur", () => {
		pressed = false;
		hidePreview();
	});
}
