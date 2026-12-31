/**
 * @fileoverview 战绩与战功：各模式胜率、MVP、连杀、官阶进度、段位、战功徽章、常用武将、最近战报
 */
import { lib } from "noname";
import { h, fmt, plain, toast, confirmBox, fadeCharacterImage } from "../dom.js";
import { getProfile, getOfficialRank, getDuoRank, ACHIEVEMENTS, OFFICIAL_RANKS, resetProfile } from "../store.js";
import { playSound } from "../audio.js";
import { createPanel } from "./panel.js";

const MODE_NAMES = { doudizhu: "斗地主", versus: "欢乐成双", identity: "身份局", single: "单挑", siege: "一打七" };
const rate = (wins, games) => (games ? `${Math.round((wins / games) * 100)}%` : "—");

const heroName = id => plain(lib.translate[id] || id || "");
const heroImage = (tag, id) => (lib.character[id] ? fadeCharacterImage(h(tag), id) : h(tag));

/** 近期用得最多的几名武将：场次多的在前，一样多时胜率高的在前 */
function usualHeroes(history, count = 4) {
	const map = new Map();
	for (const { c, win } of history) {
		if (!lib.character[c]) continue;
		const one = map.get(c) || { id: c, games: 0, wins: 0 };
		one.games++;
		if (win === true) one.wins++;
		map.set(c, one);
	}
	return [...map.values()].sort((a, b) => b.games - a.games || b.wins - a.wins).slice(0, count);
}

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

	const outcome = win => (win === true ? ["win", "胜"] : win === false ? ["lose", "负"] : ["tie", "平"]);
	const historyRow = item => {
		const [kind, word] = outcome(item.win);
		const time = new Date(item.t).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
		return h(`div.plus-history-row.${kind}`, null, [h("span.res", { text: word }), heroImage("div.face", item.c), h("span.who", { text: heroName(item.c) }), h("span", { text: MODE_NAMES[item.mode] || item.mode }), h("span", { text: `击杀 ${item.k || 0}` }), h(item.mvp ? "span.mvp" : "span", { text: item.mvp ? "MVP" : "" }), h("small", { text: time })]);
	};
	const history = h("div.plus-rec-history", null, profile.history.length ? profile.history.slice(0, 12).map(historyRow) : [h("div.plus-empty", { text: "还没有战报，去大厅开一局吧" })]);

	const heroes = usualHeroes(profile.history);
	const usual = heroes.length
		? [
				h("h3.plus-sub", { text: `常用武将（近 ${profile.history.length} 局）` }),
				h(
					"div.plus-rec-heroes",
					null,
					heroes.map(one => h("div.plus-rec-hero", null, [heroImage("div.art", one.id), h("b", { text: heroName(one.id) }), h("small", { text: `${one.games} 局 · 胜率 ${rate(one.wins, one.games)}` })]))
				),
			]
		: [];

	// 一打七：哪名武将一个人最能打，胜率高的在前，一样时看一局最多击倒几名、打出多少伤害
	const trials = Object.entries(profile.siege || {})
		.filter(([id]) => lib.character[id])
		.sort(([, a], [, b]) => b.wins / b.games - a.wins / a.games || b.best - a.best || b.damage - a.damage)
		.slice(0, 8);
	const siege = trials.length
		? [
				h("h3.plus-sub", { text: "一打七强度榜" }),
				h(
					"div.plus-rec-siege",
					null,
					trials.map(([id, one], i) => h("div.plus-history-row", null, [h("span.res", { text: i + 1 }), heroImage("div.face", id), h("span.who", { text: heroName(id) }), h("span", { text: `${one.games} 局 ${one.wins} 胜` }), h("span.mvp", { text: `胜率 ${rate(one.wins, one.games)}` }), h("small", { text: `击倒 ${one.best}/7 · 伤害 ${one.damage}` })]))
				),
			]
		: [];

	const unlockedCount = ACHIEVEMENTS.filter(a => profile.achievements[a.id]).length;
	panel.body.append(h("div.plus-rec-col", null, [overview, h("h3.plus-sub", { text: "各模式战绩" }), modes, h("h3.plus-sub", { text: "最近战报" }), history]), h("div.plus-rec-col", null, [...siege, h("h3.plus-sub", { text: `战功徽章 ${unlockedCount}/${ACHIEVEMENTS.length}` }), badges, ...usual]));
	return panel;
}
