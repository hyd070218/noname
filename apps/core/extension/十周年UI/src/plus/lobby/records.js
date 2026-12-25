/**
 * @fileoverview 战绩与战功：各模式胜率、MVP、连杀、官阶进度、段位、战功徽章、最近战报
 */
import { lib } from "noname";
import { h, fmt, plain, toast, confirmBox } from "../dom.js";
import { getProfile, getOfficialRank, getDuoRank, ACHIEVEMENTS, OFFICIAL_RANKS, resetProfile } from "../store.js";
import { playSound } from "../audio.js";
import { createPanel } from "./panel.js";

const MODE_NAMES = { doudizhu: "斗地主", versus: "欢乐成双", identity: "身份局" };
const rate = (wins, games) => (games ? `${Math.round((wins / games) * 100)}%` : "—");

export function openRecords(ctx) {
	const wipe = h("button.plus-rec-wipe", {
		type: "button",
		text: "清空战绩",
		onclick: async () => {
			playSound("tick");
			if (!(await confirmBox("清空<b>战绩、欢乐豆、段位与战功</b>？<br><small>清空后找不回来</small>", { ok: "确认清空" }))) return;
			resetProfile();
			toast("战绩已清空", { type: "warn" });
			panel.close();
			ctx.refresh?.();
		},
	});
	const panel = createPanel(ctx, "战绩与战功", "records", [wipe]);
	const profile = getProfile();
	const rank = getOfficialRank(profile);
	const duo = getDuoRank(profile.stars);

	const stat = (label, value, sub) => h("div.plus-stat", null, [h("b", { text: value }), h("span", { text: label }), sub ? h("small", { text: sub }) : null]);

	const progress = rank.next ? Math.min(1, (profile.wins - rank.wins) / (rank.next.wins - rank.wins)) : 1;
	const overview = h("div.plus-rec-overview", null, [
		h("div.plus-rec-rank", { style: { "--rank-color": rank.color } }, [
			h("div.plus-rec-seal", { text: rank.name }),
			h("div.plus-rec-progress", null, [h("i", { style: { transform: `scaleX(${progress})` } })]),
			h("small", { text: rank.next ? `再胜 ${rank.next.wins - profile.wins} 场晋升「${rank.next.name}」` : "已至最高官阶" }),
			h(
				"div.plus-rec-ladder",
				null,
				OFFICIAL_RANKS.map((r, i) => h(`span${i <= rank.index ? ".on" : ""}`, { text: r.name }))
			),
		]),
		h("div.plus-rec-stats", null, [stat("总场次", fmt(profile.games)), stat("总胜率", rate(profile.wins, profile.games), `${fmt(profile.wins)} 胜`), stat("MVP", fmt(profile.mvp)), stat("单局最多击杀", fmt(profile.bestKills)), stat("最高连胜", fmt(profile.bestWinStreak), `当前 ${profile.winStreak}`), stat("欢乐豆", fmt(profile.beans)), stat("欢乐成双", `${duo.name}`, duo.unlimited ? `★ ×${duo.stars}` : `${duo.stars}/${duo.max} 星`), stat("累计击杀", fmt(profile.totalKills))]),
	]);

	const modes = h("table.plus-rec-table", null, [
		h("tr", null, [h("th", { text: "模式" }), h("th", { text: "场次" }), h("th", { text: "胜场" }), h("th", { text: "胜率" })]),
		...Object.entries(MODE_NAMES).map(([key, name]) => {
			const m = profile.modes[key] || { games: 0, wins: 0 };
			return h("tr", null, [h("td", { text: name }), h("td", { text: fmt(m.games) }), h("td", { text: fmt(m.wins) }), h("td", { text: rate(m.wins, m.games) })]);
		}),
	]);

	const badges = h(
		"div.plus-badges",
		null,
		ACHIEVEMENTS.map(a => {
			const at = profile.achievements[a.id];
			return h(`div.plus-badge${at ? ".on" : ""}`, { title: at ? `${a.desc}（${new Date(at).toLocaleDateString("zh-CN")} 达成）` : a.desc }, [h("div.plus-badge-medal", { text: a.name.slice(0, 1) }), h("b", { text: a.name }), h("small", { text: a.desc })]);
		})
	);

	const history = h("div.plus-rec-history", null, profile.history.length ? profile.history.slice(0, 12).map(item => h(`div.plus-history-row.${item.win === true ? "win" : item.win === false ? "lose" : "tie"}`, null, [h("span.res", { text: item.win === true ? "胜" : item.win === false ? "负" : "平" }), h("span", { text: MODE_NAMES[item.mode] || item.mode }), h("span", { text: plain(lib.translate[item.c] || item.c || "") }), h("span", { text: `击杀 ${item.k || 0}` }), item.mvp ? h("span.mvp", { text: "MVP" }) : h("span"), h("small", { text: new Date(item.t).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) })])) : [h("div.plus-empty", { text: "还没有战报，去大厅开一局吧" })]);

	const unlockedCount = ACHIEVEMENTS.filter(a => profile.achievements[a.id]).length;
	panel.body.append(h("div.plus-rec-col", null, [overview, h("h3.plus-sub", { text: "各模式战绩" }), modes, h("h3.plus-sub", { text: "最近战报" }), history]), h("div.plus-rec-col", null, [h("h3.plus-sub", { text: `战功徽章 ${unlockedCount}/${ACHIEVEMENTS.length}` }), badges]));
	return panel;
}
