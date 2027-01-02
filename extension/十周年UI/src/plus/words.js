/**
 * @fileoverview 把本体的事件、武将、牌、技能写成能直接给玩家看的字（操作引导、询问说明共用）
 */
import { lib, game, get } from "noname";
import { dropLoneQuote } from "./dom.js";

/** 去掉标签与多余空白，得到能直接显示的一行字 */
export const plain = html => {
	if (typeof html !== "string" || !html) return "";
	const text = get.plainText?.(html) ?? html.replace(/<[^>]*>/g, "");
	return dropLoneQuote(text.replace(/[＃#]/g, "").replace(/\s+/g, " ").trim());
};

export const nameOf = player => {
	if (player === game.me) return "你";
	return plain(get.slimNameHorizontal?.(player.name) || get.translation(player)) || "对方";
};

export const namesOf = players => {
	const names = players.map(player => (player === game.me ? "自己" : nameOf(player)));
	return names.length > 3 ? `${names.slice(0, 2).join("、")}等 ${names.length} 名角色` : names.join("、");
};

/** 牌名，不带花色点数；属性杀写成“火杀” */
export const cardName = card => plain(get.translation(typeof card === "string" ? card : { name: card.name, nature: card.nature }));

export const skillName = skill => {
	const clean = String(skill).replace(/_(backup|cost)$/, "");
	const source = get.sourceSkillFor?.(clean) || clean;
	const id = [skill, clean, source].find(key => typeof lib.translate[key] === "string" && lib.translate[key]);
	return plain(id ? lib.translate[id] : get.translation(source));
};
