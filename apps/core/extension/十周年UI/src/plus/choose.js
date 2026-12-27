/**
 * @fileoverview 龙纹选将弹窗 + 斗地主叫分倍率牌匾
 * @description
 * 不替换本体选将流程，只在「开局选将」对话框出现时给它挂上样式类，并在右侧加一张技能卷轴：
 * 悬停或点选武将即显示其技能（关键词彩色高亮）。按钮、换将、自由选将、确定等全部仍走本体逻辑。
 */
import { lib, game, ui, _status } from "noname";
import { h } from "./dom.js";
import { fillPrefixedName } from "./names.js";
import { characterInfo, rarityOf } from "./roster.js";
import { skillScroll, hpGems } from "./scroll.js";
import { playSound } from "./audio.js";
import { runSortie } from "./sortie.js";
import { plusOn } from "./keys.js";
import { factionEmblem, rarityBadge } from "./emblem.js";
import { dressBidding, isBidding } from "./bidding.js";
import { favoriteStar, isFavorite, onFavoriteChange } from "./favorites.js";
const BID_WORDS = ["不叫地主", "不叫", "一倍", "两倍", "二倍", "三倍", "叫地主", "抢地主", "不抢"];
/** 叫分牌匾分档（0 = 放弃，3 = 最高倍率） */
const BID_LEVEL = { 不叫地主: "0", 不叫: "0", 不抢: "0", 一倍: "1", 叫地主: "1", 两倍: "2", 二倍: "2", 抢地主: "2", 三倍: "3" };

let active = null;

const isChooseDialog = dialog => {
	if (!dialog?.classList?.contains("dialog") || _status.connectMode) return false;
	if (dialog.querySelectorAll(".button.character").length < 2) return false;
	return ui.arena.classList.contains("choose-character") || !game.me?.name1;
};

/** 按武将数量分档放大卡面：少则大卡，6将及以内保证单排横排不挤掉「选择身份」，多则收小 */
function sizeTier(count) {
	if (count <= 4) return "l";
	if (count <= 6) return "m";
	return "s";
}

function tagButtons(dialog) {
	const count = dialog.querySelectorAll(".button.character").length;
	const tier = sizeTier(count);
	// 七、八名候选仍排一行：样式按人数把卡面收窄
	if (dialog.dataset.plusCount !== String(count)) dialog.dataset.plusCount = count;
	// 斗地主智斗等「选将框与底牌」：同一窗里还有一整手牌，单独加宽并缩小牌面，避免多行手牌被裁切
	const cardCount = dialog.querySelectorAll(".buttons > .card.button").length;
	const hasCards = cardCount > 0;
	const cardTier = cardCount > 12 ? "many" : hasCards ? "few" : "";
	if (dialog.dataset.plusSize !== tier || (dialog.dataset.plusCards || "") !== cardTier) {
		dialog.dataset.plusSize = tier;
		if (cardTier) dialog.dataset.plusCards = cardTier;
		else delete dialog.dataset.plusCards;
		requestAnimationFrame(() => ui.update?.());
	}
	for (const button of dialog.querySelectorAll(".button.character:not([data-plus-rarity])")) {
		const id = button.link;
		if (typeof id !== "string" || !lib.character[id]) continue;
		button.dataset.plusRarity = rarityOf(id);
		const group = lib.character[id].group;
		if (group) button.dataset.plusGroup = group;
		if (isFavorite(id)) button.dataset.plusFav = "1";
		const nameEl = button.node?.name || button.querySelector(":scope > .name");
		if (nameEl) fillPrefixedName(nameEl, id);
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
	const arenaW = arena.width / zoom;
	const arenaH = arena.height / zoom;
	// 非全宽选将窗按实际内容自适应撑高（上限留足顶栏与底部「确定出战」按钮区），彻底避免「选择身份 / 选择座位」被裁切
	const contentEl = dialog.content || dialog.querySelector(".content");
	if (!dialog.classList.contains("fullwidth") && !dialog.classList.contains("fullheight") && contentEl) {
		const contentH = contentEl.scrollHeight || contentEl.offsetHeight || 0;
		const maxH = Math.max(220, Math.floor(arenaH - 104));
		if (contentH > 0) {
			const fitH = Math.min(Math.ceil(contentH + 22), maxH);
			if (fitH >= 160 && Math.abs(dialog.offsetHeight - fitH) > 4) {
				dialog.style.height = `${fitH}px`;
			}
		}
	}
	const dialogW = dialog.offsetWidth;
	const dialogH = dialog.offsetHeight;
	const scrollW = scroll.offsetWidth || 308;
	const margin = 12;
	// 居中偏移量必须按可用宽度夹紧，避免自由选将（.fullwidth）左右溢出屏外
	const idealShift = -Math.round((scrollW + PAIR_GAP) / 2);
	const maxLeftShift = -Math.max(0, Math.floor((arenaW - dialogW) / 2) - margin);
	const shift = Math.max(maxLeftShift, idealShift);
	document.body.style.setProperty("--plus-choose-shift", `${shift}px`);
	// 屏幕坐标 → body 坐标（本体缩放界面时 body 带 transform: scale）
	const centerX = (arena.left + arena.width / 2) / zoom + shift;
	const lift = Number.parseFloat(getComputedStyle(dialog).getPropertyValue("--plus-choose-lift"));
	const centerY = (arena.top + arena.height / 2) / zoom - (lift >= 0 ? lift : CHOOSE_LIFT);
	const maxLeft = Math.max(margin, Math.round(arena.right / zoom - scrollW - margin));
	const desiredLeft = Math.round(centerX + dialogW / 2 + PAIR_GAP);
	scroll.style.left = `${Math.min(maxLeft, Math.max(margin, desiredLeft))}px`;
	scroll.style.right = "auto";
	const top = Math.max(46, Math.round(centerY - dialogH / 2));
	scroll.style.top = `${top}px`;
	scroll.style.maxHeight = `${Math.max(180, Math.min(Math.round(dialogH), Math.round(arenaH - 104)))}px`;
}

/** 选将窗整体上移的距离，给底部「确定出战」一排按钮留位置（CSS 里的 --plus-choose-lift，抢地主在矮屏上会抬得更高；这里是读不到时的默认值） */
const CHOOSE_LIFT = 34;

function attach(dialog) {
	if (!plusOn(lib, "choose")) return;
	detach();
	dialog.classList.add("plus-choose-dialog");
	document.body.classList.add("plus-choosing");
	tagButtons(dialog);
	// 按钮尺寸变大后让本体重新计算对话框高度
	requestAnimationFrame(() => ui.update?.());

	const scroll = h("aside.plus-choose-scroll", null, [h("div.plus-choose-hint", { html: `${lib.config.touchscreen ? "" : "悬停或"}点选武将<br>查看技能卷轴` })]);
	document.body.appendChild(scroll);
	requestAnimationFrame(() => scroll.classList.add("shown"));

	runSortie();
	const stopBidding = isBidding(dialog) ? dressBidding(dialog, scroll) : null;

	let shown = "";
	const show = id => {
		if (!id || id === shown || !lib.character[id]) return;
		shown = id;
		const info = characterInfo(id);
		if (!info) return;
		scroll.dataset.group = info.group;
		scroll.replaceChildren(...[h("div.plus-choose-head", null, [factionEmblem(info.group, info.groupName, { size: 34 }), h("b", { text: info.name }), rarityBadge(info.rarity, { size: 40 })]), info.title ? h("div.plus-choose-title", { text: info.title }) : null, hpGems(info), favoriteStar(id, { label: true }), skillScroll(info, { voice: true, compact: true })].filter(Boolean));
	};

	const onOver = e => {
		const button = e.target.closest?.(".button.character");
		if (button && dialog.contains(button)) show(button.link);
	};
	const onClick = e => {
		const button = e.target.closest?.(".button.character");
		if (button && dialog.contains(button)) show(button.link);
	};
	dialog.addEventListener("pointerover", onOver);
	dialog.addEventListener("click", onClick, true);
	// 右侧卷轴不空着：先把第一名候选展开（抢地主时先介绍地主技能）
	if (!stopBidding) show(dialog.querySelector(".button.character")?.link);

	const stopFavorite = onFavoriteChange((id, on) => {
		for (const button of dialog.querySelectorAll(".button.character")) {
			if (button.link !== id) continue;
			if (on) button.dataset.plusFav = "1";
			else delete button.dataset.plusFav;
		}
	});

	let placeRaf = 0;
	const schedulePlace = () => {
		if (placeRaf) return;
		placeRaf = requestAnimationFrame(() => {
			placeRaf = 0;
			placePair(dialog, scroll);
		});
	};

	const observer = new MutationObserver(() => {
		tagButtons(dialog);
		schedulePlace();
	});
	observer.observe(dialog, { childList: true, subtree: true });

	// 选将窗与技能卷轴作为一组在牌桌上居中：尺寸变化时（ResizeObserver，非逐帧）重新排一次
	const place = () => placePair(dialog, scroll);
	const resizer = typeof ResizeObserver === "function" ? new ResizeObserver(schedulePlace) : null;
	resizer?.observe(dialog);
	if (dialog.content) resizer?.observe(dialog.content);
	window.addEventListener("resize", schedulePlace);
	schedulePlace();

	active = {
		dialog,
		destroy() {
			if (placeRaf) cancelAnimationFrame(placeRaf);
			stopFavorite();
			stopBidding?.();
			observer.disconnect();
			resizer?.disconnect();
			window.removeEventListener("resize", schedulePlace);
			document.body.style.removeProperty("--plus-choose-shift");
			dialog.removeEventListener("pointerover", onOver);
			dialog.removeEventListener("click", onClick, true);
			dialog.classList.remove("plus-choose-dialog");
			delete dialog.dataset.plusSize;
			delete dialog.dataset.plusCards;
			delete dialog.dataset.plusCount;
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
				// 每块牌匾记下自己的叫法，样式按倍率分档：不叫=古铜，一倍/叫地主=鎏金，两倍/抢地主=赤金，三倍=朱漆金边
				for (const item of control.children) {
					const word = item.textContent.trim();
					if (BID_WORDS.includes(word)) item.dataset.plusBid = BID_LEVEL[word] || "1";
				}
				playSound("press");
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
