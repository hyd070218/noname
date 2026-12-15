/**
 * @fileoverview 势力徽记与品质徽章（武将图鉴、大厅看板将、龙纹选将共用）
 * @description
 * 势力徽记照官方十周年的样式：金色圆环 + 势力色底盘 + 书法势力字。
 * 书法字直接用十周年UI 自带的 image/styles/decade/name_<势力>.png（局内武将框用的同一套字），
 * 没有对应图片的势力（如十周年神仙精选的「冥」）改用开源毛笔字体写字，配色在 plus-codex.css 里。
 * 品质徽章用十周年UI 自带的 image/ui/rarity/rarity_<品质>.png（SSS / SS / S / A+ / A）。
 */
import { h } from "./dom.js";

/** 十周年UI 自带书法势力字图片的势力 */
const GLYPH_GROUPS = new Set(["wei", "shu", "wu", "qun", "shen", "jin", "key", "western", "daqin", "ye"]);

/** 品质 → 中文 */
export const RARITY_TEXT = { legend: "传说", epic: "史诗", rare: "稀有", common: "普通", junk: "平凡" };

/** 品质 → 评级字样（与 rarity_<品质>.png 图上的字一致，供无图时的文字提示） */
export const RARITY_GRADE = { legend: "SSS", epic: "SS", rare: "S", common: "A+", junk: "A" };

/**
 * 势力徽记
 * @param {string} group - 势力 ID，如 wei / shu / ming
 * @param {string} [groupName] - 势力中文名，没有图片时取首字书写
 * @param {{ size?: number, title?: boolean }} [options]
 */
export function factionEmblem(group, groupName = "", { size, title = true } = {}) {
	const key = group || "unknown";
	const glyph = GLYPH_GROUPS.has(key);
	const node = h("span.plus-emblem", {
		dataset: { group: key, glyph: glyph ? "img" : "text" },
		title: title && groupName ? `${groupName}势力` : undefined,
		style: size ? { "--es": `${size}px` } : undefined,
	});
	node.append(glyph ? h("i.plus-emblem-glyph") : h("b.plus-emblem-text", { text: (groupName || "?").slice(0, 1) }));
	return node;
}

/**
 * 品质徽章（官方“评价”里的 SS 字样）
 * @param {string} rarity
 * @param {{ size?: number }} [options]
 */
export function rarityBadge(rarity, { size } = {}) {
	const key = RARITY_TEXT[rarity] ? rarity : "common";
	return h("span.plus-rarity-badge", {
		dataset: { rarity: key },
		title: `${RARITY_TEXT[key]}（${RARITY_GRADE[key]}）`,
		style: size ? { "--rs": `${size}px` } : undefined,
	});
}
