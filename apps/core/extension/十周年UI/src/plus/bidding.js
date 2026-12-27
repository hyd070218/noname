/**
 * 十周年体验增强 - 抢地主：官方版式
 *
 * 本体的叫分窗只有一句“是否叫地主？”。这里不改流程，只在叫分期间补上官方界面里有的东西：
 * 标题写“抢地主”，候选武将后面空着“地主专属”的位子，按钮上方写当前倍率、三个人各叫了多少、叫了有什么好处，
 * 右侧卷轴先介绍地主多出来的两个技能。叫分结束（定出地主或窗口关掉）自动收走。
 */
import { lib, game, ui, get, _status } from "noname";
import { h } from "./dom.js";

const ASKING = /^(是否[叫抢]地主|请等待其他玩家叫地主|你的选将框|本局城池)/;
const TIMES = { 一倍: 1, 两倍: 2, 二倍: 2, 三倍: 3, 叫地主: 1 };
const PASS = new Set(["不叫地主", "不叫", "不抢"]);

/** 各玩法里地主比农民多什么：extra = 多出来的候选武将 */
const PERKS = {
	online: { extra: 0, hint: "叫三倍直接成为地主，地主选两名武将出战" },
	huanle: { extra: 3, hint: "先叫先得，地主多三名候选武将，体力上限加 1" },
	binglin: { extra: 3, hint: "叫三倍直接成为地主，多三名候选武将并获得城池技" },
};

const captionOf = dialog => dialog.content?.firstChild || dialog.querySelector(".caption");

export function isBidding(dialog) {
	return get.mode?.() === "doudizhu" && PERKS[_status.mode] && !game.zhu && ASKING.test(captionOf(dialog)?.textContent.trim() || "");
}

const whoIs = player => (player === game.me ? "我" : player === game.me.next ? "下家" : "上家");

/** 地主多出来的技能：默认【飞扬】【跋扈】 */
function landlordSkills() {
	return ["feiyang", "bahu"].filter(id => lib.translate[`${id}_info`]).map(id => h("div.plus-bid-skill", null, [h("b", { text: lib.translate[id] }), h("span", { text: lib.translate[`${id}_info`].replace(/<[^>]*>/g, "") })]));
}

/**
 * @param {HTMLElement} dialog - 选将窗
 * @param {HTMLElement} scroll - 右侧技能卷轴
 * @returns {() => void} 收走的方法
 */
export function dressBidding(dialog, scroll) {
	const perk = PERKS[_status.mode];
	const seats = [game.me.previous, game.me, game.me.next].map(player => ({ player, node: h(`div.plus-bid-seat${player === game.me ? ".me" : ""}`, null, [h("i", { text: whoIs(player) }), h("b", { text: "待叫" })]), said: "" }));
	const rate = h("b", { text: "未叫" });
	const hint = h("div.plus-bid-hint", { text: perk.hint });
	const bar = h("div.plus-bid-bar", null, [
		h("div.plus-bid-rate", null, ["当前倍率：", rate]),
		h(
			"div.plus-bid-seats",
			null,
			seats.map(seat => seat.node)
		),
		hint,
	]);
	ui.arena.appendChild(bar);
	dialog.classList.add("plus-bidding");

	const row = dialog.querySelector(".button.character")?.parentNode;
	const slots = Array.from({ length: row ? perk.extra : 0 }, () => h("div.plus-bid-slot", null, [h("span", { text: "地主专属" })]));
	row?.append(...slots);

	const hintNode = scroll.querySelector(".plus-choose-hint");
	hintNode?.replaceChildren(h("div.plus-bid-perk", null, [h("strong", { text: "地主额外技能" }), ...landlordSkills(), h("em", { text: `${lib.config.touchscreen ? "点选" : "悬停"}武将查看技能` })]));

	const title = () => {
		const caption = captionOf(dialog);
		const text = caption?.textContent.trim() || "";
		if (/^(是否[叫抢]地主|请等待其他玩家叫地主|你的选将框)/.test(text)) caption.textContent = "抢地主";
	};
	title();
	const watcher = new MutationObserver(title);
	if (captionOf(dialog)) watcher.observe(captionOf(dialog), { childList: true });

	let last = null;
	const tick = () => {
		if (!dialog.isConnected || dialog.classList.contains("removing") || game.zhu) return stop();
		const event = _status.event;
		const now = event?.name === "chooseControl" ? event.player : null;
		// 轮到下一个人了：上一个人叫了什么（欢乐场不记在人身上，还能往下轮就是没叫）
		if (last && now && now !== last.player) last.said = last.player._control || "不叫";
		let best = 0;
		for (const seat of seats) {
			if (seat.player === now) last = seat;
			const said = seat.player._control || seat.said;
			best = Math.max(best, TIMES[said] || 0);
			const word = seat.player === now ? "思考中" : PASS.has(said) ? "不叫" : said || "待叫";
			const label = seat.node.lastChild;
			if (label.textContent !== word) label.textContent = word;
			seat.node.classList.toggle("now", seat.player === now);
			seat.node.classList.toggle("pass", seat.player !== now && PASS.has(said));
			seat.node.classList.toggle("bid", seat.player !== now && !!TIMES[said]);
		}
		const text = best ? `${best} 倍` : "未叫";
		if (rate.textContent !== text) rate.textContent = text;
	};
	const timer = setInterval(tick, 120);
	tick();

	function stop() {
		clearInterval(timer);
		watcher.disconnect();
		dialog.classList.remove("plus-bidding");
		slots.forEach(slot => slot.remove());
		if (hintNode?.isConnected) hintNode.innerHTML = `${lib.config.touchscreen ? "" : "悬停或"}点选武将<br>查看技能卷轴`;
		bar.classList.add("gone");
		setTimeout(() => bar.remove(), 240);
	}
	return stop;
}
