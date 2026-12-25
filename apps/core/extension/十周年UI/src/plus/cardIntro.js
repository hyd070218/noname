/**
 * @fileoverview 读取一张牌 / 一个技能 / 一名武将的说明，供悬停大牌（hand/preview.js）与弹窗说明栏（infoBar.js）排版
 * @description 内容取自本体 get.nodeintro，扩展卡牌、临时标签、动态描述都在里面；这里只把它拆成标题、短句（类别等）和正文。
 */
import { get } from "noname";

/** 短于这个字数的居中小字算“短句”（基本牌、延时锦囊牌、来源……） */
const SHORT = 24;

/**
 * @param {HTMLElement} node - 牌、弹窗里的按钮
 * @returns {{ title: string, subs: string[], body: string[] } | null} body 是 HTML 片段
 */
export function readIntro(node) {
	let intro;
	try {
		intro = get.nodeintro(node, true);
	} catch {
		return null;
	}
	if (!intro?.content) return null;
	const nodes = [...intro.content.children];
	const title = nodes.find(n => n.classList.contains("caption"));
	const subs = [];
	const body = [];
	for (const item of nodes) {
		if (item === title || item.classList.contains("placeholder") || !item.textContent.trim()) continue;
		const text = item.matches(".text.center") ? item : item.querySelector(":scope > .text.center");
		if (text && text.textContent.length < SHORT) subs.push(text.textContent.trim());
		else body.push(item.innerHTML);
	}
	return { title: title?.textContent.replace(/\s+/g, " ").trim() ?? "", subs, body };
}
