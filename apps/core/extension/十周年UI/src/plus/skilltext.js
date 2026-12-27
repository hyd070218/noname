/**
 * @fileoverview 十周年体验增强 - 技能卷轴文本
 * @description 技能描述关键词彩色高亮（锁定技/限定技/转换技/使命技/领域等）与技能台词读取、试听。
 */
import { lib, game, get } from "noname";
import { esc, plain } from "./dom.js";

/** 关键词 → 高亮样式 */
const KEYWORDS = [
	["锁定技", "lock"],
	["限定技", "limit"],
	["觉醒技", "awaken"],
	["转换技", "switch"],
	["使命技", "duty"],
	["主公技", "lord"],
	["持恒技", "keep"],
	["蓄力技", "charge"],
	["隐匿技", "hidden"],
	["势力技", "lord"],
	["宗族技", "lord"],
	["阵法技", "switch"],
	["昂扬技", "awaken"],
	["威主技", "lord"],
	["领域", "domain"],
	["阳：", "yang"],
	["阴：", "yin"],
	["出牌阶段限一次", "phase"],
	["每回合限一次", "phase"],
	["每轮限一次", "phase"],
];
const KEYWORD_RE = new RegExp(KEYWORDS.map(([word]) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
const KEYWORD_CLASS = Object.fromEntries(KEYWORDS);

/** 技能类型标签（来自技能定义；锁定技与领域按描述文字识别，与官方技能面板的彩色胶囊一致） */
export function skillTags(skill) {
	const info = lib.skill[skill] || {};
	const text = plain(lib.translate[`${skill}_info`] || "");
	const tags = [];
	if (/^\s*锁定技/.test(text)) tags.push(["锁定技", "lock"]);
	if (info.limited) tags.push(["限定技", "limit"]);
	if (info.juexingji) tags.push(["觉醒技", "awaken"]);
	if (info.zhuanhuanji) tags.push(["转换技", "switch"]);
	if (info.dutySkill) tags.push(["使命技", "duty"]);
	if (info.zhuSkill) tags.push(["主公技", "lord"]);
	const domain = text.match(/领域\s*(\d+)/);
	if (domain) tags.push([`领域${domain[1]}`, "domain"]);
	return tags;
}

function rawDescription(skill, playerName) {
	try {
		if (typeof get.skillInfoTranslation === "function") return get.skillInfoTranslation(skill, playerName ? { name: playerName } : undefined) || "";
	} catch {
		/* 部分动态描述依赖局内玩家对象，失败时退回静态描述 */
	}
	return lib.translate[`${skill}_info`] || "";
}

/**
 * 技能描述（HTML），对文本节点做关键词高亮，保留上游描述自带的格式
 * @param {string} skill
 * @param {string} [playerName]
 */
export const skillDescriptionHTML = (skill, playerName) => highlight(rawDescription(skill, playerName));

/** 给一段技能描述里的关键词上色 */
export function highlight(html) {
	const holder = document.createElement("div");
	holder.innerHTML = html;
	const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
	const targets = [];
	while (walker.nextNode()) {
		KEYWORD_RE.lastIndex = 0;
		if (KEYWORD_RE.test(walker.currentNode.nodeValue)) targets.push(walker.currentNode);
	}
	for (const node of targets) {
		const span = document.createElement("span");
		span.innerHTML = esc(node.nodeValue).replace(KEYWORD_RE, word => `<b class="plus-kw plus-kw-${KEYWORD_CLASS[word]}">${word}</b>`);
		node.replaceWith(...span.childNodes);
	}
	return holder.innerHTML;
}

/** 技能名 */
export const skillName = skill => plain(lib.translate[skill] || skill);

/**
 * 技能台词列表 [{ file, text }]
 * @param {string} skill
 * @param {string} playerName
 */
export function skillLines(skill, playerName) {
	try {
		return get.Audio.skill({ skill, player: playerName }).audioList.filter(item => item.file);
	} catch {
		return [];
	}
}

/** 阵亡台词 */
export function dieLines(playerName) {
	try {
		return get.Audio.die({ player: playerName }).audioList.filter(item => item.file);
	} catch {
		return [];
	}
}

/** 武将全部带文字的台词 [{ skill, file, text }] */
export function characterLines(playerName, skills) {
	const lines = [];
	for (const skill of skills) {
		for (const line of skillLines(skill, playerName)) {
			if (line.text) lines.push({ skill, ...line });
		}
	}
	return lines;
}

/**
 * 播放一条台词音频
 * @returns {HTMLAudioElement|undefined} 本体返回的 audio 元素（可监听 ended 做播放态动效）
 */
export function playLine(line) {
	if (!line?.file) return;
	try {
		return game.playAudio({ path: line.file, addVideo: false });
	} catch (e) {
		console.warn("[十周年UI·体验增强] 台词播放失败：", e);
	}
}
