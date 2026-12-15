/**
 * @fileoverview 龙纹选将弹窗 + 斗地主叫分倍率牌匾
 * @description
 * 不替换本体选将流程，只在「开局选将」对话框出现时给它挂上样式类，并在右侧加一张技能卷轴：
 * 悬停或点选武将即显示其技能（关键词彩色高亮）。按钮、换将、自由选将、确定等全部仍走本体逻辑。
 */
import { lib, game, ui, _status } from "noname";
import { h } from "./dom.js";
import { characterInfo, rarityOf } from "./roster.js";
import { skillScroll, hpGems } from "./scroll.js";
import { playSound } from "./audio.js";
import { plusOn } from "./keys.js";

const RARITY_TEXT = { legend: "传说", epic: "史诗", rare: "稀有", common: "普通", junk: "平凡" };
const BID_WORDS = ["不叫地主", "不叫", "一倍", "两倍", "二倍", "三倍", "叫地主", "抢地主", "不抢"];

let active = null;

const isChooseDialog = dialog => {
	if (!dialog?.classList?.contains("dialog") || _status.connectMode) return false;
	if (dialog.querySelectorAll(".button.character").length < 2) return false;
	return ui.arena.classList.contains("choose-character") || !game.me?.name1;
};

/** 按武将数量分档放大卡面：少则大卡，多则收小，保证一屏放得下不被裁切 */
function sizeTier(count) {
	if (count <= 5) return "l";
	if (count <= 8) return "m";
	return "s";
}

function tagButtons(dialog) {
	const tier = sizeTier(dialog.querySelectorAll(".button.character").length);
	if (dialog.dataset.plusSize !== tier) {
		dialog.dataset.plusSize = tier;
		requestAnimationFrame(() => ui.update?.());
	}
	for (const button of dialog.querySelectorAll(".button.character:not([data-plus-rarity])")) {
		const id = button.link;
		if (typeof id !== "string" || !lib.character[id]) continue;
		button.dataset.plusRarity = rarityOf(id);
		const group = lib.character[id].group;
		if (group) button.dataset.plusGroup = group;
	}
}

const PAIR_GAP = 16;

/**
 * 把选将窗和右侧技能卷轴当成一个整体，在牌桌区域内水平、垂直居中。
 * 选将窗仍由本体定位（水平居中），这里只给它一个 translate 偏移；卷轴紧贴选将窗右侧、与其顶端对齐、最高不超过选将窗。
 * 只在尺寸变化时读一次尺寸，不逐帧读取布局。
 */
function placePair(dialog, scroll) {
	if (!dialog.isConnected || !ui.arena) return;
	const zoom = game.documentZoom || 1;
	const arena = ui.arena.getBoundingClientRect();
	const dialogW = dialog.offsetWidth;
	const dialogH = dialog.offsetHeight;
	const scrollW = scroll.offsetWidth || 328;
	const shift = -Math.round((scrollW + PAIR_GAP) / 2);
	document.body.style.setProperty("--plus-choose-shift", `${shift}px`);
	// 屏幕坐标 → body 坐标（本体缩放界面时 body 带 transform: scale）
	const centerX = (arena.left + arena.width / 2) / zoom + shift;
	const centerY = (arena.top + arena.height / 2) / zoom - CHOOSE_LIFT;
	scroll.style.left = `${Math.round(centerX + dialogW / 2 + PAIR_GAP)}px`;
	scroll.style.right = "auto";
	scroll.style.top = `${Math.max(8, Math.round(centerY - dialogH / 2))}px`;
	scroll.style.maxHeight = `${Math.max(180, Math.round(dialogH))}px`;
}

/** 选将窗整体上移的距离，给底部「确定出战」一排按钮留位置（与 CSS 里的 --plus-choose-lift 一致） */
const CHOOSE_LIFT = 24;

function attach(dialog) {
	if (!plusOn(lib, "choose")) return;
	detach();
	dialog.classList.add("plus-choose-dialog");
	document.body.classList.add("plus-choosing");
	tagButtons(dialog);
	// 按钮尺寸变大后让本体重新计算对话框高度
	requestAnimationFrame(() => ui.update?.());

	const scroll = h("aside.plus-choose-scroll", null, [h("div.plus-choose-hint", { html: "悬停或点选武将<br>查看技能卷轴" })]);
	document.body.appendChild(scroll);
	requestAnimationFrame(() => scroll.classList.add("shown"));

	let shown = "";
	const show = id => {
		if (!id || id === shown || !lib.character[id]) return;
		shown = id;
		const info = characterInfo(id);
		if (!info) return;
		scroll.dataset.group = info.group;
		scroll.replaceChildren(h("div.plus-choose-head", null, [h("span.plus-detail-group", { text: info.groupName.slice(0, 1) || "?" }), h("b", { text: info.name }), h("span.plus-choose-rarity", { dataset: { rarity: info.rarity }, text: RARITY_TEXT[info.rarity] || "" })]), info.title ? h("div.plus-choose-title", { text: info.title }) : null, hpGems(info), skillScroll(info, { voice: true, compact: true }));
	};

	const onOver = e => {
		const button = e.target.closest?.(".button.character");
		if (button && dialog.contains(button)) show(button.link);
	};
	const onClick = e => {
		const button = e.target.closest?.(".button.character");
		if (button && dialog.contains(button)) {
			playSound("tick");
			show(button.link);
		}
	};
	dialog.addEventListener("pointerover", onOver);
	dialog.addEventListener("click", onClick, true);

	const observer = new MutationObserver(() => tagButtons(dialog));
	observer.observe(dialog, { childList: true, subtree: true });

	// 选将窗与技能卷轴作为一组在牌桌上居中：尺寸变化时（ResizeObserver，非逐帧）重新排一次
	const place = () => placePair(dialog, scroll);
	const resizer = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
	resizer?.observe(dialog);
	window.addEventListener("resize", place);
	requestAnimationFrame(place);

	active = {
		dialog,
		destroy() {
			observer.disconnect();
			resizer?.disconnect();
			window.removeEventListener("resize", place);
			document.body.style.removeProperty("--plus-choose-shift");
			dialog.removeEventListener("pointerover", onOver);
			dialog.removeEventListener("click", onClick, true);
			dialog.classList.remove("plus-choose-dialog");
			delete dialog.dataset.plusSize;
			scroll.classList.remove("shown");
			setTimeout(() => scroll.remove(), 300);
			document.body.classList.remove("plus-choosing");
		},
	};
}

function detach() {
	active?.destroy();
	active = null;
}

/** 斗地主叫分控件挂上牌匾样式 */
function wrapControl() {
	const original = ui.create.control;
	if (typeof original !== "function" || original._plusWrapped) return;
	const wrapped = function (...args) {
		const control = original.apply(this, args);
		try {
			const words = args.flat().filter(arg => typeof arg === "string");
			if (control?.classList && words.some(word => BID_WORDS.includes(word)) && plusOn(lib, "choose")) {
				control.classList.add("plus-bid");
				playSound("drum");
			}
		} catch {
			/* 样式增强失败不影响本体控件 */
		}
		return control;
	};
	wrapped._plusWrapped = true;
	ui.create.control = wrapped;
}

/** 「请选择你的势力」（神将/双势力开局选势力）：按钮全是 group_* 虚拟牌，套暗金居中样式 */
function isGroupDialog(dialog) {
	const cards = dialog.querySelectorAll(".buttons > .card.button");
	return cards.length > 1 && [...cards].every(card => card.dataset.cardName?.startsWith("group_"));
}

export function setupChoose() {
	document.body.classList.toggle("dui-plus-choose", plusOn(lib, "choose"));
	wrapControl();
	const observer = new MutationObserver(mutations => {
		for (const mutation of mutations) {
			for (const node of mutation.addedNodes) {
				if (node.nodeType !== 1 || !node.classList.contains("dialog")) continue;
				if (isChooseDialog(node)) attach(node);
				else if (isGroupDialog(node)) node.classList.add("plus-group-dialog");
			}
			if (active) {
				for (const node of mutation.removedNodes) {
					if (node === active.dialog) detach();
				}
			}
		}
	});
	observer.observe(ui.arena, { childList: true });
	const existing = [...ui.arena.querySelectorAll(":scope > .dialog")].find(isChooseDialog);
	if (existing) attach(existing);
}
