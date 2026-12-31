/**
 * @fileoverview 武将筛选条件：有哪些条件、每名武将符不符合、每个选项底下还剩几名（界面在 filterPanel.js）
 * @description
 * - 同一栏选几个是“有一个就行”（体力 3 或 4），不同栏之间是“都要满足”；
 *   只有「技能特点」同一栏也要同时具备：选了“摸牌”再选“拆牌”，就是找既能摸又能拆的；
 * - 每个选项后面的数字，是在别的条件不变时点它会剩几名，随选随变。
 */
import { lib } from "noname";
import { byRarity, entryOf, profileOf } from "./catalog.js";
import { plain } from "./dom.js";
import { RARITY_GRADE } from "./emblem.js";
import { ROLES, TRAITS } from "./traits.js";

/** 体力按上限分档 */
const HP_STEPS = [
	{ key: "2", text: "2 点以下", fits: n => n <= 2 },
	{ key: "3", text: "3 点", fits: n => n === 3 },
	{ key: "4", text: "4 点", fits: n => n === 4 },
	{ key: "5", text: "5 点", fits: n => n === 5 },
	{ key: "6", text: "6 点以上", fits: n => n >= 6 },
];
const RARITIES = Object.entries(RARITY_GRADE).map(([key, text]) => ({ key, text }));
const SEXES = [
	{ key: "male", text: "男" },
	{ key: "female", text: "女" },
];
const KINDS = ["锁定技", "限定技", "觉醒技", "转换技", "使命技", "连招技", "蓄力技", "主公技", "宗族技", "势力技", "隐匿技"];
const OTHERS = [
	{ key: "hurt", text: "不满血登场", tip: "开局体力低于上限", fits: entry => entry.hp < entry.maxHp },
	{ key: "armor", text: "自带护甲", tip: "开局就有护甲", fits: entry => entry.hujia > 0 },
	{ key: "banned", text: "我禁用的", tip: "自己禁用过的武将", fits: entry => !!lib.config.banned?.includes(entry.id) },
];

/** 能选的武将所在的武将包，按本体载入的先后排 */
function packOptions(ids) {
	const used = new Set(ids.map(id => entryOf(id)?.pack));
	return Object.keys(lib.characterPack || {})
		.filter(key => used.has(key))
		.map(key => ({ key, text: plain(lib.translate[`${key}_character_config`] || "") }))
		.filter(({ text }) => text);
}

/**
 * 全部条件。keys：这名武将占哪几个选项；every：选了几个就要几个都占；
 * deep：要读技能说明才知道（profileOf）；options 里的 sub 是栏内小标题
 */
const GROUPS = [
	{ key: "role", name: "定位", deep: true, options: ROLES.map(({ key, tip }) => ({ key, text: key, tip })), keys: entry => entry.roles },
	{ key: "hp", name: "体力", options: HP_STEPS, keys: entry => HP_STEPS.filter(({ fits }) => fits(entry.maxHp)).map(({ key }) => key) },
	{ key: "trait", name: "技能特点", every: true, deep: true, options: TRAITS.map(({ key, group, tip }) => ({ key, text: key, sub: group, tip })), keys: entry => entry.traits },
	{ key: "kind", name: "技能种类", deep: true, options: KINDS.map(key => ({ key, text: key })), keys: entry => entry.kinds },
	{ key: "rarity", name: "品质", options: RARITIES, keys: entry => [entry.rarity] },
	{ key: "sex", name: "性别", options: SEXES, keys: entry => (entry.sex === "double" ? ["male", "female"] : [entry.sex]) },
	{ key: "pack", name: "武将包", options: packOptions, keys: entry => [entry.pack] },
	{ key: "other", name: "其他", every: true, options: OTHERS, keys: entry => OTHERS.filter(({ fits }) => fits(entry)).map(({ key }) => key) },
];

/** 排序；第一个是默认的先后（将池在前，其余按品质） */
export const SORTS = [
	{ key: "", text: "默认" },
	{ key: "hpDown", text: "体力从高到低", order: ids => sortBy(ids, (a, b) => b.maxHp - a.maxHp || b.hp - a.hp) },
	{ key: "hpUp", text: "体力从低到高", order: ids => sortBy(ids, (a, b) => a.maxHp - b.maxHp || a.hp - b.hp) },
	{ key: "rarity", text: "品质从高到低", order: byRarity },
	{ key: "name", text: "名字拼音", order: ids => sortBy(ids, (a, b) => a.name.localeCompare(b.name, "zh-Hans-CN")) },
];

/** 体力写着 ∞ 的两个相减会得出 NaN，当作一样 */
const sortBy = (ids, compare) => [...ids].sort((a, b) => compare(entryOf(a), entryOf(b)) || 0);

/** @param {string[]} universe - 能选的全部武将 */
export function createFilters(universe) {
	const groups = GROUPS.map(group => ({ ...group, options: typeof group.options === "function" ? group.options(universe) : group.options, picked: new Set() }));
	const find = key => groups.find(group => group.key === key);
	let sort = "";

	const fits = (group, keys) => (group.every ? [...group.picked].every(key => keys.includes(key)) : !group.picked.size || keys.some(key => group.picked.has(key)));

	return {
		groups,
		has: (group, key) => find(group).picked.has(key),
		toggle(group, key) {
			const { picked } = find(group);
			if (!picked.delete(key)) picked.add(key);
		},
		clear() {
			for (const { picked } of groups) picked.clear();
			sort = "";
		},
		/** 选着的条件，skip 里的栏不算 */
		active: (skip = []) => groups.filter(({ key }) => !skip.includes(key)).flatMap(({ key: group, options, picked }) => options.filter(({ key }) => picked.has(key)).map(option => ({ group, ...option }))),

		get sort() {
			return sort;
		},
		setSort(key) {
			sort = key;
		},
		order: ids => SORTS.find(({ key }) => key === sort)?.order?.(ids) ?? ids,

		/** 留下符合全部条件的 */
		apply(ids) {
			const used = groups.filter(({ picked }) => picked.size);
			if (!used.length) return ids;
			// 先看不用读技能的条件，剩下的才去读
			used.sort((a, b) => !!a.deep - !!b.deep);
			return ids.filter(id => used.every(group => fits(group, group.keys((group.deep ? profileOf : entryOf)(id)))));
		},

		/** 每个选项点下去会剩几名：{ 栏: { 选项: 数 } } */
		counts(ids) {
			const result = Object.fromEntries(groups.map(({ key }) => [key, {}]));
			for (const id of ids) {
				const entry = profileOf(id);
				const all = groups.map(group => group.keys(entry));
				const failed = groups.filter((group, i) => !fits(group, all[i]));
				if (failed.length > 1) continue;
				for (const [i, group] of groups.entries()) {
					// 只差这一栏不符合的，也算在这一栏别的选项里；要同时具备的栏不行
					if (failed.length && (failed[0] !== group || group.every)) continue;
					for (const key of all[i]) result[group.key][key] = (result[group.key][key] || 0) + 1;
				}
			}
			return result;
		},
	};
}
