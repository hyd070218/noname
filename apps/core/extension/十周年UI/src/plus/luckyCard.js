/**
 * @fileoverview 手气卡：开局问要不要整手换牌时，写清楚还能换几次
 * @description 十周年UI 的提示固定写“免费 3 次、剩余 9 万多张手气卡”，和实际能换的次数对不上；换法本身不动。
 */
import { lib, get, ui } from "noname";

const TIMES = { once: 1, twice: 2 };

export function setupLuckyCard() {
	const kit = lib._luckyCard;
	if (!kit?.getPromptText || kit._plus) return;
	kit._plus = true;
	const { FREE_CHANGES: free, setupConfirmButton } = kit;
	kit.getPromptText = left => {
		const times = TIMES[get.config("change_card")];
		return times ? `起手牌不好？可以整手换掉重摸，还能换 ${Math.max(1, times - (free - left))} 次` : "起手牌不好？可以整手换掉重摸";
	};
	kit.setupConfirmButton = function () {
		setupConfirmButton.call(this);
		const cancel = ui.confirm?.node?.cancel;
		if (cancel) cancel.textContent = "不换";
	};
}
