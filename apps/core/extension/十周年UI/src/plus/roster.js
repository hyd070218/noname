/**
 * @fileoverview 十周年体验增强 - 武将图鉴名单
 * @description
 * 图鉴按「系列」分组。其他扩展（如十周年神仙精选）可通过 window.decadePlus.registerRoster 登记名单；
 * 没有登记时按武将 ID 前缀自动归类，保证单独使用十周年UI时图鉴也有内容。
 */
import { lib, game, get } from "noname";
import { plain } from "./dom.js";

/** 图鉴标签（顺序即显示顺序） */
export const SERIES_TABS = ["武庙", "冥", "谋", "威", "乐", "神将"];

/** 外部名单的系列名 → 图鉴标签 */
const SERIES_ALIAS = {
	武庙: "武庙",
	冥: "冥",
	十周年谋: "谋",
	谋: "谋",
	威: "威",
	乐: "乐",
	标杆神将: "神将",
	神将: "神将",
};

const PREFIX_RULES = [
	[/^wu_/, "武庙"],
	[/^ming_/, "冥"],
	[/^dc_sb_|^yj_sb_/, "谋"],
	[/^v_/, "威"],
	[/^yue_/, "乐"],
	[/^(dc_)?shen_/, "神将"],
];

/** @type {Map<string, string[]>} */
const registered = new Map();
let source = "";

/**
 * 登记图鉴名单
 * @param {Object<string, string[]>} series - { 系列名: [武将ID...] }
 * @param {{ source?: string }} [options]
 */
export function registerRoster(series, options = {}) {
	if (!series || typeof series !== "object") return;
	for (const [name, list] of Object.entries(series)) {
		const tab = SERIES_ALIAS[name] || name;
		const merged = new Set([...(registered.get(tab) || []), ...(Array.isArray(list) ? list : [])]);
		registered.set(tab, [...merged]);
	}
	if (options.source) source = options.source;
	cached = null;
}

let cached = null;

/** 按前缀推断名单（未登记时使用） */
function inferRoster() {
	const map = new Map(SERIES_TABS.map(tab => [tab, []]));
	for (const id of Object.keys(lib.character || {})) {
		const info = lib.character[id];
		if (!info || info.isUnseen) continue;
		const rule = PREFIX_RULES.find(([re]) => re.test(id));
		if (rule) map.get(rule[1]).push(id);
	}
	return map;
}

/** 返回 { tab: [id...] }，只含本体实际存在的武将 */
export function getRoster() {
	if (cached) return cached;
	const map = registered.size ? registered : inferRoster();
	const result = {};
	for (const tab of [...SERIES_TABS, ...[...map.keys()].filter(t => !SERIES_TABS.includes(t))]) {
		const list = (map.get(tab) || []).filter(id => lib.character?.[id]);
		if (list.length) result[tab] = list;
	}
	cached = result;
	return result;
}

export const rosterSource = () => source || (registered.size ? "扩展登记" : "按武将前缀自动归类");

/** 武将所属图鉴系列 */
export function seriesOf(id) {
	for (const [tab, list] of Object.entries(getRoster())) {
		if (list.includes(id)) return tab;
	}
	const rule = PREFIX_RULES.find(([re]) => re.test(id));
	return rule ? rule[1] : "";
}

/** 稀有度（启动页阶段本体的稀有度表尚未载入，此时按普通处理） */
export function rarityOf(id) {
	if (!lib.rank?.rarity || typeof game.getRarity !== "function") return "common";
	try {
		return game.getRarity(id);
	} catch {
		return "common";
	}
}

/** 势力 → 十周年配色键 */
export const GROUP_KEYS = ["wei", "shu", "wu", "qun", "shen", "ming", "jin", "key", "western"];

/**
 * 汇总一个武将的展示信息
 * @param {string} id
 */
export function characterInfo(id) {
	if (!id || !lib.character?.[id]) return null;
	const info = get.character(id);
	if (!info) return null;
	const skills = (info.skills || []).filter(skill => lib.skill[skill] && lib.translate[skill] && !lib.skill[skill].nopop);
	const hp = info.hp ?? 4;
	const maxHp = info.maxHp ?? hp;
	return {
		id,
		name: plain(lib.translate[id] || id),
		group: info.group || "qun",
		groupName: plain(lib.translate[info.group] || ""),
		hp,
		maxHp,
		hujia: info.hujia || 0,
		sex: info.sex,
		skills,
		title: plain(lib.characterTitle?.[id] || ""),
		rarity: rarityOf(id),
		series: seriesOf(id),
	};
}

/** 所有图鉴武将（去重） */
export function allRosterIds() {
	return [...new Set(Object.values(getRoster()).flat())];
}

/** 大厅默认看板将：画面最锐利的十周年现代原画强将（武诸葛亮 > 武陆逊 > 神荀彧 > 冥赵云），玩家可在图鉴里改 */
export function defaultFeatured() {
	for (const id of ["wu_zhugeliang", "wu_luxun", "shen_xunyu", "ming_zhaoyun"]) {
		if (lib.character?.[id]) return id;
	}
	return allRosterIds()[0] || "shen_zhaoyun";
}
