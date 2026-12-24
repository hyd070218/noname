/**
 * @fileoverview 官方牌面补全与鎏金卡背
 * @description
 * - 十周年UI 自带的「online」水墨牌面与官方十周年牌桌一致，但只画了八十多张，其余牌会退回另一套本体牌面，混在一起很突兀。
 *   等它自己的牌面清单读完后，把「caise」登记成 online 的补充（上游 registerCardSkin 只填空位，不覆盖已有牌面）。
 * - 卡背：默认的浅色纸背换成与界面同一套的朱漆鎏金卡背（assets/cardback.webp，自绘、左右对称，翻牌时不会出现镜像字）。
 *   玩家在「选项 → 外观 → 卡背样式」里另选了原版、废城、手杀、自定时不改。
 * - 「桃园结义」打出时的骨骼特效：上游登记的文件名在仓库里不存在（控制台 404、牌面上什么也没有），指回自带的那一份。
 */
import { lib } from "noname";
import { cardEffectMap } from "../ui/card-utils.js";

const RETRY_MS = 400;
const RETRY_MAX = 50;
/** 视为“没有特意选过卡背”的取值：本体默认，以及 config.json 预置的流沙 */
const PLAIN_BACKS = ["default", "liusha"];
let installed = false;

const syncCardBack = () => document.body.classList.toggle("plus-cardback", PLAIN_BACKS.includes(lib.config.cardback_style || "default"));

function setupCardBack() {
	syncCardBack();
	const option = lib.configMenu?.appearence?.config?.cardback_style;
	const onclick = option?.onclick;
	if (typeof onclick !== "function") return;
	option.onclick = function (...args) {
		const result = onclick.apply(this, args);
		syncCardBack();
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
