/**
 * @fileoverview 技能卷轴（武将图鉴与龙纹选将共用）
 */
import { lib } from "noname";
import { h } from "./dom.js";
import { skillDescriptionHTML, skillName, skillTags, skillLines, dieLines, playLine } from "./skilltext.js";
import { playSound } from "./audio.js";

/** 体力勾玉 */
export function hpGems(info) {
	const finiteMax = Number.isFinite(info.maxHp);
	const finiteHp = Number.isFinite(info.hp);
	const hpText = `${finiteHp ? info.hp : "∞"}/${finiteMax ? info.maxHp : "∞"}`;
	const gems = [];
	if (finiteMax) {
		const total = Math.min(Math.max(0, info.maxHp), 8);
		const cur = finiteHp ? info.hp : total;
		for (let i = 0; i < total; i++) gems.push(h(`i.plus-gem${i < cur ? "" : ".empty"}`));
	} else {
		gems.push(h("i.plus-gem"));
	}
	const node = h("div.plus-hp", { title: `体力 ${hpText}` }, gems);
	if (!finiteMax || info.maxHp > 8) node.append(h("span.plus-hp-more", { text: hpText }));
	if (info.hujia) node.append(h("span.plus-armor", { text: info.hujia, title: `护甲 ${info.hujia}` }));
	return node;
}

let playingNode = null;
let playingTimer = 0;

/**
 * 播放态动效：给按钮（或台词条）加 .playing，音频播完 / 出错 / 超时后撤掉；同一时间只亮一个
 * @param {HTMLElement} node
 * @param {HTMLAudioElement} [audio]
 */
export function markPlaying(node, audio) {
	if (playingNode && playingNode !== node) playingNode.classList.remove("playing");
	clearTimeout(playingTimer);
	playingNode = node;
	node.classList.remove("playing");
	void node.offsetWidth;
	node.classList.add("playing");
	const stop = () => {
		if (playingNode !== node) return;
		node.classList.remove("playing");
		playingNode = null;
		clearTimeout(playingTimer);
	};
	if (audio && typeof audio.addEventListener === "function") {
		audio.addEventListener("ended", stop, { once: true });
		audio.addEventListener("error", stop, { once: true });
	}
	// 没拿到 audio（重复播放被本体拦下、文件缺失）时也不会一直亮着
	playingTimer = setTimeout(stop, audio ? 9000 : 1600);
}

/**
 * 台词试听按钮（官方式小喇叭；同一技能有多句台词时右下角标序号）
 * @param {{ text?: string }} line
 * @param {number} index - 0 表示不标序号
 * @param {() => HTMLElement} [getItem] - 所在技能条，用于显示台词文字
 */
export function voiceButton(line, index, getItem) {
	return h("button.plus-voice", {
		title: line.text || (index ? `台词${index}` : "台词"),
		dataset: index ? { n: index } : undefined,
		onclick: e => {
			e.stopPropagation();
			const button = e.currentTarget;
			markPlaying(button, playLine(line));
			playSound("tick");
			const quote = getItem?.()?.querySelector(".plus-skill-quote");
			if (quote && line.text) {
				quote.textContent = `“${line.text}”`;
				quote.classList.add("show");
			}
		},
	});
}

/**
 * 技能卷轴
 * @param {ReturnType<import("./roster.js").characterInfo>} info
 * @param {{ voice?: boolean, compact?: boolean }} [options]
 */
export function skillScroll(info, { voice = true, compact = false } = {}) {
	const list = h(`div.plus-scroll${compact ? ".compact" : ""}`);
	if (!info.skills.length) {
		list.append(h("div.plus-scroll-empty", { text: "该武将没有技能" }));
		return list;
	}
	for (const skill of info.skills) {
		const lines = voice ? skillLines(skill, info.id) : [];
		const head = h("div.plus-skill-head", null, [
			h("span.plus-skill-name", { text: skillName(skill) }),
			...skillTags(skill).map(([text, cls]) => h(`span.plus-skill-tag.plus-kw-${cls}`, { text })),
			lines.length
				? h(
						"span.plus-voices",
						null,
						lines.map((line, i) => voiceButton(line, lines.length > 1 ? i + 1 : 0, () => item))
					)
				: null,
		]);
		const item = h("div.plus-skill", null, [head, h("div.plus-skill-desc", { html: skillDescriptionHTML(skill, info.id) }), voice ? h("div.plus-skill-quote") : null]);
		list.append(item);
	}
	if (voice) {
		const die = dieLines(info.id).filter(line => line.text);
		if (die.length) {
			const line = die[0];
			list.append(h("div.plus-skill.die", null, [h("div.plus-skill-head", null, [h("span.plus-skill-name", { text: "阵亡" }), h("span.plus-voices", null, [voiceButton(line, 0)])]), h("div.plus-skill-desc", { text: `“${line.text}”` })]));
		}
	}
	return list;
}

/** 当前武将是否被单将禁用（本体禁将表） */
export const isBanned = id => (lib.config.banned || []).includes(id);
