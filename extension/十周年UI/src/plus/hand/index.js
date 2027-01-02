/**
 * @fileoverview 手牌手感模块入口：布局与涟漪（hand）、拖拽（drag、aim）、悬停看大牌（preview）
 */
import { lib, ui, get } from "noname";
import { noteAutoTarget } from "../interact.js";
import { plusOn } from "../keys.js";
import { setupHand } from "./hand.js";
import { setupHandDrag } from "./drag.js";
import { setupHandPreview } from "./preview.js";

/**
 * 只有点击才提牌：十周年UI「自动选择」（src/features/autoSelect.js）在要你响应、拼点、交出一张牌时，
 * 会替你把最左边那张能用的牌提起来。这里在玩家还没点牌时拦下这一步；点了牌以后它照常运行，
 * 只剩一个合法目标时仍会自动选好目标。想要原来的行为可打开「响应时自动提牌」。
 */
function keepCardsDown() {
	const hooks = lib.hooks?.checkEnd;
	const at = hooks?.indexOf("_decadeUI_autoSelect") ?? -1;
	const autoSelect = hooks?.[at + 1];
	if (at < 0 || typeof autoSelect !== "function") return;
	hooks[at + 1] = function plusHand_autoSelect(event, config) {
		const waiting = event.filterCard && !ui.selected.cards.length && get.select(event.selectCard)?.[0] > 0;
		if (waiting && plusOn(lib, "hand") && !plusOn(lib, "autoLift", false)) return;
		const before = ui.selected.targets.length;
		autoSelect(event, config);
		if (ui.selected.targets.length > before) noteAutoTarget(event);
	};
}

export function setupHandFeel() {
	setupHand();
	setupHandDrag();
	setupHandPreview();
	keepCardsDown();
}

export { setHandEnabled } from "./hand.js";
