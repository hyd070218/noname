/**
 * @fileoverview 武将检索：把全部武将整理成能快速筛选、搜索的条目（图鉴与自由选将共用）；筛选条件见 filters.js
 * @description
 * 搜索框一个就够，什么都能搜：武将名、拼音（zhouyu）、拼音首字母（zy）、称号、技能名、技能描述里的词；
 * 空格隔开几个词表示都要满足（“吴 摸牌”）。武将名对得上的排最前，其次技能名，描述里提到的排最后，并写明是哪个技能对上的。
 * 条目按需整理、整理一次就留着；技能文字、特点和定位只在用到时才读（大厅里会趁空闲先读好）。
 */
import { lib, get } from "noname";
import { plain } from "./dom.js";
import { HERO_ROLES } from "./heroRoles.js";
import { rarityOf, seriesOf } from "./roster.js";
import { rolesOf, traitsOf } from "./traits.js";

const RARITY_ORDER = { legend: 0, epic: 1, rare: 2, common: 3, junk: 4 };

/** @type {Map<string, object>} */
const entries = new Map();

/** 说明里提到的别的技能、卡牌写成 <noname-poptip poptip="id">，名字要另外查，直接去标签会丢 */
const POPTIP = /<noname-poptip\s+poptip\s*=\s*["']?([^\s"'>]+)["']?\s*>\s*<\/noname-poptip>/g;

function poptipName(id) {
	const name = lib.poptip?.getName?.(id) ?? get.translation(id);
	const type = lib.poptip?.getType?.(id);
	return type === "skill" ? `〖${name}〗` : type === "card" ? `【${name}】` : name;
}

/** 去掉标签得到纯文字；两千多名武将要逐段读，不走 DOM，快得多 */
function strip(text) {
	if (!/[<&]/.test(text)) return text;
	const bare = text
		.replace(POPTIP, (_, id) => poptipName(id))
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/?[a-z][^>]*>/gi, "");
	return bare.includes("&") ? plain(bare) : bare;
}

function pinyinOf(name) {
	try {
		const parts = get.pinyin(name.replace(/[^\u4e00-\u9fa5]/g, ""), false).map(item => String(item).toLowerCase());
		return {
			full: parts.join(""),
			initials: parts.map(item => item[0] ?? "").join(""),
		};
	} catch {
		return { full: "", initials: "" };
	}
}

/** 武将 → 所在武将包；一名武将在几个包里时算第一个 */
let packs = null;
function packOf(id) {
	if (!packs) {
		packs = new Map();
		for (const [pack, heroes] of Object.entries(lib.characterPack || {})) for (const hero of Object.keys(heroes)) if (!packs.has(hero)) packs.set(hero, pack);
	}
	return packs.get(id) ?? "";
}

/** 一个武将的条目；不存在的返回 null */
export function entryOf(id) {
	let entry = entries.get(id);
	if (entry) return entry;
	const info = lib.character?.[id];
	if (!info) return null;
	const name = strip(String(lib.translate[id] || id));
	entry = {
		id,
		name,
		group: info.group || "qun",
		rarity: rarityOf(id),
		series: seriesOf(id),
		title: strip(String(lib.characterTitle?.[id] || "")),
		hp: info.hp ?? 4,
		maxHp: info.maxHp ?? info.hp ?? 4,
		hujia: info.hujia || 0,
		sex: info.sex,
		pack: packOf(id),
		skills: null,
		pinyin: null,
		kinds: null,
		traits: null,
		roles: null,
	};
	entries.set(id, entry);
	return entry;
}

const skillsOf = id => (lib.character[id].skills || []).filter(skill => lib.translate[skill]);
const infoOf = skill => strip(String(lib.translate[`${skill}_info`] || ""));

function readText(entry) {
	if (entry.skills) return;
	entry.pinyin = pinyinOf(entry.name);
	entry.groupName = strip(String(lib.translate[entry.group] || ""));
	entry.skills = skillsOf(entry.id).map(skill => {
		const label = strip(String(lib.translate[skill]));
		return { name: label.toLowerCase(), label, text: infoOf(skill).toLowerCase() };
	});
}

/** 说明开头写明的技能种类：“主公技，锁定技，……”“连招技（……），……” */
function kindsOf(text) {
	const kinds = [];
	for (const part of text.split(/[，。、：]/)) {
		const kind = part.trim().match(/^([\u4e00-\u9fa5]{2}技)(?:（.*)?$/)?.[1];
		if (!kind) break;
		kinds.push(kind);
	}
	return kinds;
}

/** 武将的技能种类、特点（traits.js）和定位；将池里的武将定位以 heroRoles.js 写定的为准 */
export function profileOf(id) {
	const entry = entryOf(id);
	if (!entry || entry.traits) return entry;
	const texts = skillsOf(id).map(infoOf);
	entry.kinds = [...new Set(texts.flatMap(kindsOf))];
	entry.traits = traitsOf(texts);
	entry.roles = HERO_ROLES[id]?.split(" ") ?? rolesOf(entry.traits, texts, entry);
	return entry;
}

let warmed = false;
/** 趁空闲把条目分批读好，每批只占几毫秒 */
export function warmCatalog() {
	if (warmed) return;
	warmed = true;
	const ids = Object.keys(lib.character || {});
	const idle = window.requestIdleCallback ?? (fn => setTimeout(() => fn({ timeRemaining: () => 6 }), 30));
	const step = deadline => {
		while (ids.length && deadline.timeRemaining() > 3) profileOf(ids.pop());
		if (ids.length) idle(step);
	};
	idle(step);
}

const LATIN = /^[a-z]+$/;

/** 一个词对得上哪里：数越小越贴切，-1 表示对不上 */
function rank(entry, word) {
	const name = entry.name.toLowerCase();
	if (name === word) return { score: 0 };
	if (name.startsWith(word)) return { score: 1 };
	if (name.includes(word)) return { score: 2 };
	if (LATIN.test(word)) {
		const { full, initials } = entry.pinyin;
		if (initials === word || full === word) return { score: 1 };
		if (word.length > 1 && (full.startsWith(word) || initials.startsWith(word))) return { score: 3 };
		if (word.length > 1 && (initials.includes(word) || (word.length > 2 && full.includes(word)))) return { score: 4 };
	}
	if (entry.groupName === word || entry.series === word) return { score: 3 };
	if (entry.title.toLowerCase().includes(word)) return { score: 4, why: entry.title };
	const named = entry.skills.find(skill => skill.name.includes(word));
	if (named) return { score: 5, why: `【${named.label}】` };
	const told = word.length > 1 && entry.skills.find(skill => skill.text.includes(word));
	return told ? { score: 7, why: `【${told.label}】` } : null;
}

/** 搜索；ids 里保持原有先后，同样贴切的不打乱 */
export function searchIds(ids, query) {
	const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) return ids.map(id => ({ id }));
	const found = [];
	for (const id of ids) {
		const entry = entryOf(id);
		if (!entry) continue;
		readText(entry);
		let score = 0;
		let why = "";
		const hit = words.every(word => {
			const result = rank(entry, word);
			if (!result) return false;
			score += result.score;
			why ||= result.why || "";
			return true;
		});
		if (hit) found.push({ id, score, why });
	}
	return found.sort((a, b) => a.score - b.score);
}

/** 按品质从高到低，同品质保持原有先后 */
export const byRarity = ids => [...ids].sort((a, b) => (RARITY_ORDER[entryOf(a)?.rarity] ?? 9) - (RARITY_ORDER[entryOf(b)?.rarity] ?? 9));

/**
 * 能自由选的全部武将，取舍与本体 ui.create.characterDialog 一致
 * @param {(id: string) => boolean} [exclude] - 模式自己的限制，返回 true 表示不能选
 * @param {{ banned?: boolean }} [options] - banned：连玩家禁用的也列出来（图鉴里要能解禁）
 */
export function freeIds(exclude, { banned = false } = {}) {
	const mode = get.mode?.();
	return Object.keys(lib.character || {}).filter(id => {
		const info = lib.character[id];
		if (!info || !lib.translate[id]) return false;
		if (info.isMinskin || info.isUnseen || info.isHiddenInStoneMode) return false;
		if ((info.isBoss || info.isHiddenBoss) && (lib.config.mode === "boss" || !info.isBossAllowed)) return false;
		if (!banned && lib.config.banned?.includes(id)) return false;
		if (lib.characterFilter?.[id] && !lib.characterFilter[id](mode)) return false;
		return !exclude?.(id);
	});
}

/** 最近用过的武将（本体按模式分别记） */
export const recentIds = () => {
	const all = new Set(get.config?.("recentCharacter") || []);
	for (const mode of Object.values(lib.config.mode_config || {})) for (const id of mode?.recentCharacter || []) all.add(id);
	return [...all].filter(id => lib.character?.[id]);
};
