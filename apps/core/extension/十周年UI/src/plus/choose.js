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

	active = {
		dialog,
		destroy() {
			observer.disconnect();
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

export function setupChoose() {
	document.body.classList.toggle("dui-plus-choose", plusOn(lib, "choose"));
	wrapControl();
	const observer = new MutationObserver(mutations => {
		for (const mutation of mutations) {
			for (const node of mutation.addedNodes) {
				if (node.nodeType === 1 && node.classList.contains("dialog") && isChooseDialog(node)) attach(node);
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
