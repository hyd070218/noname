/**
 * @fileoverview 点将出战：在图鉴里点「立即出战」、结算时点「同将再战」，进了牌局自动替玩家选定这名武将
 * @description 进牌局要刷新页面，选好的武将记在 sessionStorage 里，用一次就清掉；双将模式不代选。
 */
import { lib, game, _status } from "noname";
import { toast } from "./dom.js";
import { plusOn } from "./keys.js";
import { commitPick } from "./picker.js";
import { characterInfo } from "./roster.js";
import { selectRange } from "./selection.js";

const KEY = "dui-plus-sortie";
const WAIT_MS = 180000;

/** 记下（或取消，传空）下一局要用的武将 */
export function planSortie(id) {
	try {
		if (id) sessionStorage.setItem(KEY, id);
		else sessionStorage.removeItem(KEY);
	} catch {
		/* 存不了就照常自己选 */
	}
}

function takePlan() {
	let id = "";
	try {
		id = sessionStorage.getItem(KEY) || "";
	} catch {
		return "";
	}
	planSortie("");
	return lib.character?.[id] ? id : "";
}

/** 选将窗出来了：有点好的将就替玩家选定（斗地主先抢地主再选将，所以要等到真的能选为止） */
export function runSortie() {
	const id = plusOn(lib, "choose") ? takePlan() : "";
	if (!id) return;
	const until = performance.now() + WAIT_MS;
	const step = () => {
		if (game.me?.name1 || performance.now() > until) return;
		const event = _status.event;
		const dialog = event?.dialog;
		if (event?.name !== "chooseButton" || !dialog?.querySelector?.(".button.character") || !_status.imchoosing || !event.isMine?.() || _status.paused2) {
			setTimeout(step, 100);
			return;
		}
		if (selectRange(event.selectButton)[1] !== 1) return;
		if (commitPick(dialog, [id])) toast(`<b>${characterInfo(id)?.name ?? ""}</b> 出战`, { type: "gold" });
	};
	setTimeout(step, 260);
}
