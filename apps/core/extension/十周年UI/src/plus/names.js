/**
 * @fileoverview 全局去掉“新杀”字样
 * @description
 * 本体把十周年服的武将记作“新杀××”（名字、前缀、同名武将标记），背景列表和十周年UI 的更新说明里也有这个词。
 * 我们这套本来就是十周年，所以统一去掉：
 * - 武将名、缩写名：去掉开头的“新杀”（“新杀谋程普”→“谋程普”，“新杀袁术”→“袁术”）；
 * - 名字前缀：“新杀谋”→“谋”、“新杀SP”→“SP”、“新杀|谋”→“谋”，只剩“新杀”的前缀直接删掉（同时也就没有了“新”字角标）；
 * - 作为服务器或背景名称出现的“新杀”改叫“十周年”。
 * 只改运行时的翻译表和菜单数据，不动本体与十周年UI 的任何文件；名字和前缀一起改，本体按前缀拆名字（rawName 等）的逻辑保持一致。
 */
import { lib } from "noname";
import { UPDATE_HISTORY } from "../features/welcomeUpdateHistory.js";

const WORD = "新杀";
const SERVER_NAME = "十周年";
/** 作为名称出现的“新杀”（排除“重新杀”之类的正常用语） */
const WORD_RE = /(?<!重)新杀/g;

/** 名字前缀：按“|”拆开逐段去掉“新杀” */
const cleanPrefix = value =>
	value
		.split("|")
		.map(part => part.replace(/^新杀/, ""))
		.filter(Boolean)
		.join("|");

/** 名称类文字：“新杀”改叫“十周年” */
const renameServer = text => text.replace(WORD_RE, SERVER_NAME);

/**
 * 清理一遍。可以重复调用（后来登记的武将也能清到），没有“新杀”时什么也不做。
 * @returns {number} 改动的条目数
 */
export function scrubXinsha() {
	let changed = 0;
	const translate = lib.translate || {};
	for (const key of Object.keys(translate)) {
		const value = translate[key];
		if (typeof value !== "string" || !value.includes(WORD)) continue;
		if (key.endsWith("_prefix")) {
			const next = cleanPrefix(value);
			if (next) translate[key] = next;
			else delete translate[key];
		} else if (lib.character?.[key] || key.endsWith("_ab")) {
			translate[key] = value.replace(/^新杀/, "").replace(WORD_RE, "");
		} else {
			translate[key] = renameServer(value);
		}
		changed++;
	}

	const titles = lib.characterTitle || {};
	for (const [id, title] of Object.entries(titles)) {
		if (typeof title !== "string" || !title.includes(WORD)) continue;
		const next = title.replace(WORD_RE, "");
		// 本体给个别武将的“称号”就是“新杀××”，去掉后只剩名字，干脆不显示
		if (!next || next === translate[id]) delete titles[id];
		else titles[id] = next;
		changed++;
	}

	for (const [key, value] of Object.entries(lib.duplicatePrefix || {})) {
		if (typeof value === "string" && value.includes(WORD)) {
			lib.duplicatePrefix[key] = renameServer(value);
			changed++;
		}
	}

	// 外观设置里的背景名（xinsha_bg 叫“新杀”）
	const backgrounds = lib.configMenu?.appearence?.config?.image_background?.item;
	if (backgrounds) {
		for (const [key, value] of Object.entries(backgrounds)) {
			if (typeof value === "string" && value.includes(WORD)) {
				backgrounds[key] = renameServer(value);
				changed++;
			}
		}
	}
	return changed;
}

/** 十周年UI 作者公告里的历史更新说明 */
function scrubUpdateHistory() {
	for (const item of UPDATE_HISTORY) {
		for (const field of ["title", "md"]) {
			if (typeof item[field] === "string" && item[field].includes(WORD)) item[field] = renameServer(item[field]);
		}
	}
}

/**
 * 本体斗地主智斗模式的规则技（如 online_juzhong）只给“_juzhong”登记了中文名，
 * 出牌提示条会直接显示英文 ID。缺名时借用同名规则技的翻译（“聚众”），只补不改。
 */
export function fillRuleSkillNames() {
	const translate = lib.translate || {};
	let filled = 0;
	for (const id of Object.keys(lib.skill || {})) {
		if (!id.startsWith("online_") || translate[id]) continue;
		const base = id.slice("online_".length);
		const name = translate[`_${base}`] || translate[base];
		if (typeof name === "string" && name) {
			translate[id] = name;
			filled++;
		}
	}
	return filled;
}

export function setupNames() {
	scrubXinsha();
	scrubUpdateHistory();
	fillRuleSkillNames();
	// 模式或扩展在开局时才登记的武将与规则技：每局开始前再清一次（很快，没有“新杀”时只是遍历一遍翻译表）
	lib.onfree?.push?.(() => {
		scrubXinsha();
		fillRuleSkillNames();
	});
}
