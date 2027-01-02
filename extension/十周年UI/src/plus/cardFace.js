/**
 * @fileoverview 官方牌面补全与鎏金卡背
 * @description
 * - 十周年UI 自带的「online」水墨牌面与官方十周年牌桌一致，但只画了八十多张，其余牌会退回另一套本体牌面，混在一起很突兀。
 *   等它自己的牌面清单读完后，把「caise」登记成 online 的补充（上游 registerCardSkin 只填空位，不覆盖已有牌面）。
 * - 卡背：默认的浅色纸背换成与界面同一套的朱漆鎏金卡背（assets/cardback.webp，自绘、左右对称，翻牌时不会出现镜像字）。
 *   玩家在系统设置中心或「选项 → 外观 → 卡背样式」里亲手选了别的就按玩家的来，选回「默认」又是鎏金。
 * - 「桃园结义」打出时的骨骼特效：上游登记的文件名在仓库里不存在（控制台 404、牌面上什么也没有），指回自带的那一份。
 */
import { lib, game } from "noname";
import { cardEffectMap } from "../ui/card-utils.js";
import { PLUS_KEYS, plusOn } from "./keys.js";

const RETRY_MS = 400;
const RETRY_MAX = 50;
/** 鎏金卡背图，相对游戏根目录 */
export const GOLD_BACK = "extension/十周年UI/src/plus/assets/cardback.webp";
let installed = false;

/** 现在用的卡背；没特意选过的（本体默认，或者 config.json 预置的流沙）都算「默认」，也就是鎏金 */
export function cardBackStyle() {
	const style = lib.config.cardback_style || "default";
	return style === "liusha" && !lib.config[PLUS_KEYS.ownCardBack] ? "default" : style;
}

const syncCardBack = () => document.body.classList.toggle("plus-cardback", cardBackStyle() === "default");

/** 玩家亲手选了卡背：记一笔，好把他选的「流沙」和预置值分开 */
export function noteCardBack() {
	game.saveConfig(PLUS_KEYS.ownCardBack, lib.config.cardback_style === "liusha");
	syncCardBack();
}

function setupCardBack() {
	syncCardBack();
	const option = lib.configMenu?.appearence?.config?.cardback_style;
	if (typeof option?.onclick !== "function") return;
	const { onclick, visualMenu } = option;
	option.onclick = function (...args) {
		const result = onclick.apply(this, args);
		noteCardBack();
		return result;
	};
	// 本体菜单里「默认」那一格是空的，画上它现在的样子
	if (typeof visualMenu !== "function") return;
	option.visualMenu = function (node, link, ...rest) {
		const result = visualMenu.call(this, node, link, ...rest);
		if (link === "default" && plusOn(lib, "theme")) {
			node.className = "button character";
			node.style.backgroundImage = `url("${lib.assetURL}${GOLD_BACK}")`;
		}
		return result;
	};
}

export function setupCardFace() {
	if (installed) return;
	installed = true;
	setupCardBack();
	if (cardEffectMap.taoyuan?.key === "SF_kapai_eff_taoyuanjieyi") cardEffectMap.taoyuan.key = "effect_taoyuanjieyi";
	let tries = 0;
	const fill = () => {
		const statics = window.decadeUI?.statics;
		if (typeof statics?.registerCardSkin !== "function") return;
		if (!statics.cards?.READ_OK?.online) {
			if (++tries < RETRY_MAX) setTimeout(fill, RETRY_MS);
			return;
		}
		statics.registerCardSkin({ extensionName: window.decadeUI.extensionName || "十周年UI", skinKey: "online", folder: "caise", extension: "webp" });
	};
	fill();
}
