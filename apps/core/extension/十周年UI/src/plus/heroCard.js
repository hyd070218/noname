/**
 * @fileoverview 牌桌武将资料卡：悬停看一眼、右键（触屏长按、鼠标双击）打开细看，都是这一张
 * @description
 * 原版有三套：悬停和右键弹十周年UI 的资料窗（大半是立绘，字透着后面的武将），双击又弹本体的资料页（禁用、简介、换肤）。
 * 这里合成一张，按打牌时要看的顺序写：离我多远、谁够得着谁、手牌上限 → 技能（失效的变灰，写明用过没有）→
 * 标记、装备、判定区、看得见的手牌。细看时另有立绘、收藏、台词试听、衍生技能，自己的还能开关「自动发动」。
 */
import { lib, game, ui, get, _status } from "noname";
import { skillButtonTooltip } from "../ui/skillButtonTooltip.js";
import { h, plain } from "./dom.js";
import { factionEmblem, rarityBadge } from "./emblem.js";
import { favoriteStar } from "./favorites.js";
import { rarityOf } from "./roster.js";
import { hpGems, voiceButton } from "./scroll.js";
import { highlight, skillLines, skillName, skillTags } from "./skilltext.js";

const tag = (text, cls = "") => h(`span.plus-hc-chip${cls}`, { text });

/** 距离、攻击范围、手牌上限，还有横置、翻面这些状态 */
function facts(player) {
	const me = game.me;
	const list = [];
	if (!player.isIn?.()) return [tag("已阵亡", ".bad")];
	try {
		if (player !== me && me?.isIn?.()) {
			list.push(tag(`距离 ${get.distance(me, player)}`));
			list.push(me.inRange(player) ? tag("我打得到", ".good") : tag("我够不着"));
			list.push(player.inRange(me) ? tag("打得到我", ".bad") : tag("够不着我"));
		}
		list.push(tag(`攻击范围 ${player.getAttackRange()}`));
		const limit = player.getHandcardLimit();
		list.push(tag(`手牌 ${player.countCards("h")}/${limit === Infinity ? "∞" : limit}`));
	} catch {
		/* 开局选将前后座位还没排好，算不出距离 */
	}
	if (player.isLinked?.()) list.push(tag("横置", ".bad"));
	if (player.isTurnedOver?.()) list.push(tag("翻面", ".bad"));
	return list;
}

/** 要写出来的技能：自己的隐藏技能也算 */
function skillsOf(player) {
	const list = player.getSkills(null, false, false).concat(player === game.me ? player.hiddenSkills : []);
	return [...new Set(list)].filter(skill => lib.skill[skill] && !lib.skill[skill].nopop && lib.translate[skill] && lib.translate[`${skill}_info`]);
}

function stateOf(skill, player) {
	const info = lib.skill[skill];
	if (player.awakenedSkills.includes(skill)) return info.juexingji ? "已觉醒" : info.dutySkill ? "使命结束" : "已发动";
	return player.getSkills().includes(skill) || player.hiddenSkills.includes(skill) ? "" : "失效";
}

const describe = (skill, player) => highlight(skillButtonTooltip.formatSkillDescription(skillButtonTooltip.getSkillDescription(skill, player)));

/** 自己的「可以自动发动」的技能：开着就不再每次都问 */
function autoSwitch(skill) {
	const info = lib.skill[skill];
	const names = [...(info.frequent ? [skill] : []), ...(info.subfrequent || []).map(sub => `${skill}_${sub}`)];
	if (!names.length) return null;
	const node = h(`button.plus-hc-auto${names.some(name => lib.config.autoskilllist.includes(name)) ? "" : ".on"}`, {
		type: "button",
		title: "亮着：满足条件时直接发动，不再询问",
		text: "自动发动",
		onclick: e => {
			node.link = skill;
			ui.click.autoskill2.call(node, e);
		},
	});
	return node;
}

function skillItem(skill, player, { pinned, derived }) {
	const state = derived ? "" : stateOf(skill, player);
	const info = lib.skill[skill];
	const extras = [];
	if (pinned) {
		const lines = skillLines(skill, player.name1 || player.name);
		if (lines.length)
			extras.push(
				h(
					"span.plus-voices",
					null,
					lines.slice(0, 4).map((line, i) => voiceButton(line, lines.length > 1 ? i + 1 : 0, () => item))
				)
			);
		if (player === game.me && !derived) {
			extras.push(autoSwitch(skill));
			if (info.clickable && _status.gameStarted && (!info.clickableFilter || info.clickableFilter(player))) {
				extras.push(
					h("button.plus-hc-use", {
						type: "button",
						text: "发动",
						onclick: () => {
							item.dispatchEvent(new CustomEvent("plus-card-close", { bubbles: true }));
							info.clickable(player);
						},
					})
				);
			}
		}
	}
	const item = h(`div.plus-hc-skill${state ? ".dim" : ""}${derived ? ".derived" : ""}`, null, [h("div.plus-hc-skill-head", null, [h("b", { text: skillName(skill) }), derived ? h("i.plus-hc-state", { text: "衍生" }) : null, state ? h("i.plus-hc-state", { text: state }) : null, ...(pinned ? skillTags(skill).map(([text, cls]) => h(`span.plus-skill-tag.plus-kw-${cls}`, { text })) : []), ...extras.filter(Boolean)]), h("div.plus-hc-text", { html: describe(skill, player) }), pinned ? h("div.plus-skill-quote") : null]);
	return item;
}

const cardTitle = card => {
	const suit = get.suit(card);
	const number = get.number(card);
	const face = lib.suit.includes(suit) ? `${get.translation(suit)}${get.strNumber(number) || ""} ` : "";
	return { red: suit === "heart" || suit === "diamond", face, name: plain(get.translation(card.name)) };
};

const cardChip = card => {
	const { red, face, name } = cardTitle(card);
	return h(`span.plus-hc-card${red ? ".red" : ""}`, null, [face ? h("i", { text: face }) : null, name]);
};

const area = (title, children) => (children.length ? h("div.plus-hc-area", null, [h("span.plus-hc-area-name", { text: title }), h("div.plus-hc-area-body", null, children)]) : null);

/** 看得见的手牌：明置的，或者自己有本事看到的 */
function visibleHand(player) {
	const me = game.me;
	if (player === me) return [];
	const all = player.isUnderControl?.() || (!game.observe && me?.hasSkillTag?.("viewHandcard", null, player, true));
	return all ? player.getCards("h") : player.getShownCards?.() || [];
}

function marksOf(player) {
	const list = [];
	for (const [key, node] of Object.entries(player.marks || {})) {
		const intro = lib.skill[key]?.intro;
		const name = plain((typeof intro?.name === "string" && intro.name) || lib.translate[key] || "");
		if (!name || !node?.isConnected) continue;
		const count = plain(node.markcount?.innerHTML || "").trim();
		list.push(h("span.plus-hc-card", null, [name, count ? h("i", { text: ` ${count}` }) : null]));
	}
	return list;
}

/**
 * @param {Player} player
 * @param {{ pinned?: boolean }} [options] - pinned：打开细看
 */
export function buildHeroCard(player, { pinned = false } = {}) {
	const id = player.name1 || player.name;
	const names = [id, player.name2].filter(Boolean).filter((name, i) => i === 0 || player === game.me || !player.isUnseen?.(1));
	const skills = skillsOf(player);
	const derived = pinned ? [...new Set(skills.flatMap(skill => lib.skill[skill].derivation || []))].filter(skill => !skills.includes(skill) && lib.translate[skill] && lib.translate[`${skill}_info`]) : [];
	const equips = player.getCards("e");
	const seat = player.getSeatNum?.();
	const body = h("div.plus-hc-body", null, [
		h("div.plus-hc-facts", null, facts(player)),
		skills.length ? h("div.plus-hc-skills", null, [...skills.map(skill => skillItem(skill, player, { pinned })), ...derived.map(skill => skillItem(skill, player, { pinned, derived: true }))]) : h("div.plus-hc-none", { text: "没有技能" }),
		area("标记", marksOf(player)),
		area("判定区", player.getCards("j").map(cardChip)),
		pinned && equips.length
			? h(
					"div.plus-hc-equips",
					null,
					equips.map(card => h("div.plus-hc-equip", null, [cardChip(card), h("span", { html: plain(lib.translate[`${card.name}_info`] || "") })]))
				)
			: area("装备", equips.map(cardChip)),
		area("看得见的手牌", visibleHand(player).map(cardChip)),
	]);
	const head = h("div.plus-hc-head", null, [factionEmblem(player.group, plain(lib.translate[player.group] || ""), { size: 32 }), h("b.plus-hc-name", { text: names.map(name => plain(get.translation(name))).join(" / ") }), rarityBadge(rarityOf(id), { size: 34 }), h("span.plus-hc-seat", { text: seat ? `${get.cnNumber(seat, true)}号位` : "" }), hpGems({ hp: Math.max(0, player.hp), maxHp: player.maxHp, hujia: player.hujia })]);
	const card = h(`div.plus-hero-card${pinned ? ".pinned" : ""}`, { dataset: { group: player.group || "qun" } }, [pinned ? h("div.plus-hc-side", null, [h("div.plus-hc-face"), lib.character[id] ? favoriteStar(id, { label: true }) : null, h("div.plus-hc-title", { text: plain(lib.characterTitle?.[id] || "") })]) : null, h("div.plus-hc-main", null, [head, body])]);
	if (pinned) card.querySelector(".plus-hc-face").style.backgroundImage = getComputedStyle(player.node.avatar).backgroundImage;
	return card;
}
