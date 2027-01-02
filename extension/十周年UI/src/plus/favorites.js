/**
 * @fileoverview 武将收藏：图鉴、自由选将、开局选将共用同一份名单
 * @description
 * 名单就存在本体自己的 lib.config.favouriteCharacter 里（本体右键菜单加的收藏也在这里），换界面、升级都不会丢。
 * 本体的收藏入口藏在武将资料的右键设置里，平时根本看不到；这里给出一个随处可点的星标。
 */
import { lib, game } from "noname";
import { playSound } from "./audio.js";
import { h } from "./dom.js";

const listeners = new Set();

export const favoriteIds = () => (Array.isArray(lib.config.favouriteCharacter) ? lib.config.favouriteCharacter : []);
export const isFavorite = id => favoriteIds().includes(id);

/** 名单变化时叫一声；返回取消函数 */
export function onFavoriteChange(fn) {
	listeners.add(fn);
	return () => listeners.delete(fn);
}

/** 收藏 / 取消收藏，返回现在是不是收藏着 */
export function toggleFavorite(id) {
	const on = !isFavorite(id);
	const list = favoriteIds().filter(item => item !== id);
	// 新收藏的排在最前面
	if (on) list.unshift(id);
	game.saveConfig("favouriteCharacter", list);
	playSound(on ? "star" : "drop", { gain: on ? 0.55 : 1 });
	for (const fn of listeners) fn(id, on);
	return on;
}

/**
 * 星标按钮。同一个武将在几个地方都有星标时，点一个，其它的一起变
 * @param {string} id
 * @param {{ label?: boolean }} [options] - label：带“收藏 / 已收藏”文字的长按钮
 */
export function favoriteStar(id, { label = false } = {}) {
	const node = h(`button.plus-fav${label ? ".wide" : ""}`, {
		type: "button",
		dataset: { fav: id },
		onclick: e => {
			e.stopPropagation();
			toggleFavorite(id);
		},
		ondblclick: e => e.stopPropagation(),
	});
	paint(node, isFavorite(id));
	return node;
}

function paint(node, on) {
	node.classList.toggle("on", on);
	node.title = on ? "取消收藏" : "收藏";
	node.setAttribute("aria-pressed", String(on));
	const star = on ? "★" : "☆";
	if (node.classList.contains("wide")) node.replaceChildren(h("i", { text: star }), on ? "已收藏" : "收藏");
	else node.textContent = star;
}

listeners.add((id, on) => {
	for (const node of document.querySelectorAll(".plus-fav")) if (node.dataset.fav === id) paint(node, on);
});
