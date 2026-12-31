/**
 * @fileoverview 战绩结算大屏 + 本地战绩记录
 * @description
 * 通过本体 lib.onover 在对局结束时：
 * 1. 记录战绩、MVP、击杀、欢乐豆（斗地主）与段位星（欢乐成双），检查战功；
 * 2. 在本体结算框之上展示「大获全胜 / 败走麦城」战印、全场数据与 MVP、奖励动画。
 * 本体自己的结算框一直收着；点「看看牌桌」收起大屏，看最后的局面。
 */
import { lib, game, ui, get, _status } from "noname";
import { h, setCharacterImage, fmt, nextFrame } from "./dom.js";
import { getProfile, recordGame, getRoom, getDuoRank, STARS_PER_TIER } from "./store.js";
import { playSound } from "./audio.js";
import { backToLobby, playAgain } from "./lobby/host.js";
import { plusOn } from "./keys.js";
import { planSortie } from "./sortie.js";
import { getKillCount } from "./fx/hooks.js";
import { hidePreview } from "./hand/preview.js";
import { foeKind, isDuel, planFoe } from "./duel.js";
import { isSiege, planTeam, siegeFoes, siegeRoster, SIEGE_FOES } from "./siege.js";

const MODE_NAMES = { doudizhu: "斗地主", versus: "欢乐成双", identity: "身份局", guozhan: "国战", single: "单挑", siege: "一打七", brawl: "乱斗", boss: "挑战" };

/** 一打七借用了身份局，战绩分开记 */
const modeKey = () => (isSiege() ? "siege" : get.mode());

const BID_TEXT = { 一倍: 1, 两倍: 2, 二倍: 2, 三倍: 3 };

/** 战印右下角的朱红小印 */
const STAMP = { win: "胜", lose: "败", tie: "和" };

function sumStat(player, key) {
	return (player.stat || []).reduce((total, stat) => {
		if (key === "card") return total + Object.values(stat.card || {}).reduce((a, b) => a + (Number(b) || 0), 0);
		return total + (Number(stat[key]) || 0);
	}, 0);
}

/** 谁赢了：用本体给联机结算准备的判定；没有这个判定、或与本局结果对不上时，一律不分胜负 */
function markWinners(rows, resultbool) {
	let known = false;
	try {
		for (const row of rows) row.won = game.checkOnlineResult?.(row.player) === true;
		known = rows.some(row => row.player === game.me && row.won === (resultbool === true)) && rows.some(row => row.won);
	} catch {
		known = false;
	}
	if (!known) for (const row of rows) row.won = false;
}

function playerRows(resultbool) {
	const players = [...game.players, ...game.dead].filter(p => p?.name);
	const rows = players.map(player => {
		const damage = sumStat(player, "damage");
		const damaged = sumStat(player, "damaged");
		const kill = Math.max(sumStat(player, "kill"), getKillCount(player));
		const cards = sumStat(player, "card");
		const score = damage * 3 + kill * 5 + cards * 0.5 + (player.isAlive?.() ? 2 : 0) - damaged;
		return { player, damage, damaged, kill, cards, score, name: player.name1 || player.name };
	});
	markWinners(rows, resultbool);
	rows.sort((a, b) => b.won - a.won || b.score - a.score);
	// 胜方排在前面，表现最好的那位就是 MVP；平局时全场一起比
	if (rows.length) rows[0].mvp = true;
	return rows;
}

const identityName = player => {
	if (isSiege()) return player === game.me ? "你" : "敌将";
	const id = player.identity;
	if (id && id !== "unknown") {
		const text = get.translation(`${id}2`) || get.translation(id);
		if (text && text !== id && text !== `${id}2`) return text;
	}
	// 对抗模式（欢乐成双等）没有身份，按阵营显示
	if (typeof player.side === "boolean" && game.me && typeof game.me.side === "boolean") {
		if (player === game.me) return "本方";
		return player.side === game.me.side ? "队友" : "对手";
	}
	return "";
};

/** 斗地主倍率：叫分 × 地主翻倍 */
function doudizhuMultiplier() {
	const zhu = game.zhu;
	const bid = Number(game.bonusNum) || BID_TEXT[zhu?._control] || 1;
	return { bid, landlord: game.me === zhu };
}

function record(resultbool, rows) {
	const mode = modeKey();
	const me = game.me;
	const mine = rows.find(row => row.player === me);
	const base = {
		mode,
		win: resultbool,
		character: siegeRoster()?.mine || me?.name1 || me?.name,
		identity: me?.identity,
		kills: mine?.kill || 0,
		mvp: !!mine?.mvp,
	};
	const extra = {};
	if (mode === "doudizhu") {
		const room = getRoom();
		const { bid, landlord } = doudizhuMultiplier();
		const total = bid * (landlord ? 2 : 1);
		const amount = room.base * total;
		extra.beans = { room, bid, landlord, total, amount };
		if (resultbool === true) base.beanDelta = amount;
		else if (resultbool === false) base.beanDelta = -amount;
	} else if (mode === "versus" && (_status.mode || get.config("versus_mode")) === "two") {
		base.starDelta = resultbool === true ? 1 : resultbool === false ? -1 : 0;
		base.duo = true;
		extra.duo = true;
	} else if (mode === "siege") {
		base.downed = siegeFoes().filter(player => player.isDead()).length;
		base.damage = mine?.damage || 0;
		extra.siege = { downed: base.downed, damage: base.damage, rounds: game.roundNumber };
	}
	return { ...recordGame(base), ...extra, base };
}

function countUp(node, from, to, duration = 1200) {
	const start = performance.now();
	const step = now => {
		const t = Math.min(1, (now - start) / duration);
		const eased = 1 - (1 - t) ** 3;
		node.textContent = fmt(from + (to - from) * eased);
		if (t < 1) requestAnimationFrame(step);
	};
	requestAnimationFrame(step);
}

function rewardBlock(result) {
	if (result.beans) {
		const { room, bid, landlord, total } = result.beans;
		const delta = result.after.beans - result.before.beans;
		const num = h("b.plus-res-beans-num", { text: fmt(result.before.beans) });
		const block = h(`div.plus-res-reward.beans${delta >= 0 ? ".up" : ".down"}`, null, [h("div.plus-res-reward-title", { text: `${room.name} · 底分 ${fmt(room.base)}` }), h("div.plus-res-mult", null, [h("span", { text: `叫分 ×${bid}` }), landlord ? h("span", { text: "地主 ×2" }) : null, h("b.plus-res-total", { text: `×${total}` })]), h("div.plus-res-beans", null, [h("span.plus-bean-icon", { text: "豆" }), num, h("span.plus-res-delta", { text: `${delta >= 0 ? "+" : ""}${fmt(delta)}` })])]);
		setTimeout(() => countUp(num, result.before.beans, result.after.beans), 900);
		return block;
	}
	if (result.duo) {
		const before = getDuoRank(result.before.stars);
		const after = getDuoRank(result.after.stars);
		const delta = result.after.stars - result.before.stars;
		const promotedTier = after.tierIndex > before.tierIndex;
		const demotedTier = after.tierIndex < before.tierIndex;
		const starSlots = after.unlimited ? Math.max(STARS_PER_TIER, after.stars) : STARS_PER_TIER;
		const stars = h(
			"div.plus-duo-stars.big",
			null,
			Array.from({ length: Math.min(starSlots, 8) }, (_, i) => h(`i${i < before.stars ? ".on" : ""}`, { text: "★" }))
		);
		setTimeout(() => {
			if (after.unlimited) {
				stars.replaceChildren(h("i.on.flip", { text: "★" }), h("span.plus-duo-starnum", { text: `×${after.stars}` }));
			} else {
				stars.replaceChildren(
					...Array.from({ length: STARS_PER_TIER }, (_, i) => {
						const lit = promotedTier && after.stars === 0 ? true : i < after.stars;
						const flip = promotedTier || (delta > 0 && i === after.stars - 1) || (delta < 0 && i === after.stars);
						return h(`i${lit ? ".on" : ""}${flip ? ".flip" : ""}`, { text: "★" });
					})
				);
			}
		}, 1000);
		const deltaLabel = promotedTier ? `晋级「${after.name}」！` : demotedTier ? `降级「${after.name}」` : delta > 0 ? "升星 +1" : delta < 0 ? "掉星 −1" : "星数不变";
		return h(`div.plus-res-reward.duo${delta >= 0 ? ".up" : ".down"}`, { style: { "--tier-color": after.color } }, [h("div.plus-res-reward-title", { text: "欢乐成双 · 排位" }), h("div.plus-duo-big", null, [h("span.plus-duo-gem"), h("b", { text: after.name })]), stars, h("div.plus-res-delta", { text: deltaLabel })]);
	}
	if (result.siege) {
		// 这名武将一打七的总成绩，换着武将打就能比出谁强
		const { character } = result.base;
		const { games, wins, best } = getProfile().siege[character];
		return h(`div.plus-res-reward.siege${result.base.win ? ".up" : ".down"}`, null, [h("div.plus-res-reward-title", { text: `${get.translation(character)} · 一打七` }), h("div.plus-siege-score", null, [h("b", { text: result.siege.downed }), h("span", { text: `/ ${SIEGE_FOES}` })]), h("div.plus-siege-word", { text: `本局击倒 · 打出 ${result.siege.damage} 点伤害` }), h("div.plus-res-delta", { text: games > 1 ? `打过 ${games} 局，赢 ${wins} 局，最多击倒 ${best} 名` : "第一次用这名武将一打七" })]);
	}
	const promoted = result.after.rank.index > result.before.rank.index;
	return h("div.plus-res-reward.rank", { style: { "--rank-color": result.after.rank.color } }, [h("div.plus-res-reward-title", { text: "官阶" }), h("div.plus-rec-seal", { text: result.after.rank.name }), h("div.plus-res-delta", { text: promoted ? `晋升「${result.after.rank.name}」！` : result.after.rank.next ? `距「${result.after.rank.next.name}」还差 ${result.after.rank.next.wins - result.after.wins} 胜` : "已至最高官阶" })]);
}

/** 大屏出现前，本体的战报表格和「重新开始 / 确定 / 取消」会先闪一下：对局一结束就收起 */
const coverTable = on => document.body.classList.toggle("plus-over", on);

function showScreen(resultbool, rows, result) {
	const state = resultbool === true ? "win" : resultbool === false ? "lose" : "tie";
	const seal = { win: "大获全胜", lose: "败走麦城", tie: "握手言和" }[state];
	const mode = modeKey();
	const me = game.me;
	// 单挑时对手是自己指定的，再来一局也还打他；一打七不管七人怎么来的，都能原班再打一局
	const sameFoe = isDuel() && foeKind() === "pick" && rows.find(row => row.player !== me)?.name;
	const sameTeam = siegeRoster()?.team;

	// 行数多时（八人局）自动收紧行高，整张战绩表在 1280×720 下不出滚动、不被裁切
	const density = rows.length > 6 ? ".dense" : rows.length > 4 ? ".mid" : "";
	const table = h(`div.plus-res-table${density}`, { style: { "--rows": rows.length } }, [
		h(
			"div.plus-res-row.head",
			null,
			["武将", "身份", "伤害", "承伤", "击杀", "出牌", ""].map(text => h("span", { text }))
		),
		...rows.map((row, i) => h(`div.plus-res-row${row.player === me ? ".me" : ""}${row.mvp ? ".mvp" : ""}`, { style: { "--i": i } }, [h("span.plus-res-who", null, [setCharacterImage(h("div.plus-res-avatar"), row.name), h("b", { text: get.translation(row.name) })]), h("span.plus-res-id", { text: identityName(row.player) }), h(`span.plus-res-num${row.damage ? ".hot" : ""}`, { text: row.damage }), h("span.plus-res-num", { text: row.damaged }), h(`span.plus-res-num${row.kill ? ".hot" : ""}`, { text: row.kill }), h("span.plus-res-num", { text: row.cards }), h("span", null, row.mvp ? h("em.plus-mvp", null, [h("i", { text: "MVP" })]) : null)])),
		rows.length ? null : h("div.plus-res-empty", { text: "本局尚未分出座次，暂无武将战报" }),
	]);

	const achievements = result.unlocked.length
		? h(
				"div.plus-res-achv",
				null,
				result.unlocked.map((a, i) => h("div.plus-badge.on.pop", { style: { animationDelay: `${1.4 + i * 0.25}s` } }, [h("div.plus-badge-medal", { text: a.name.slice(0, 1) }), h("b", { text: a.name }), h("small", { text: a.desc })]))
			)
		: null;

	const screen = h(`div.plus-result.${state}`, null, [
		h("div.plus-result-rays"),
		h("div.plus-result-main", null, [
			h("div.plus-result-seal", null, [h("i.plus-result-burst"), h("span", { text: seal }), h("b.plus-result-stamp", { text: STAMP[state] })]),
			h("div.plus-result-sub", { text: `${MODE_NAMES[mode] || get.translation(mode) || ""}${me ? ` · ${get.translation(siegeRoster()?.mine || me.name1 || me.name)}${identityName(me) ? `（${identityName(me)}）` : ""}` : ""}${result.siege ? ` · 第 ${result.siege.rounds} 轮分出胜负` : ""}` }),
			h("div.plus-result-body", null, [table, h("div.plus-result-side", null, [rewardBlock(result), achievements])]),
			h("div.plus-result-btns", null, [
				h("button.plus-btn.gold.big", {
					text: "再来一局",
					onclick: () => {
						playSound("enter");
						playAgain();
					},
				}),
				me?.name1
					? h("button.plus-btn.big", {
							text: sameFoe || sameTeam ? "原班再战" : "同将再战",
							title: sameFoe || sameTeam ? "双方武将都不换，再打一局" : `还用${get.translation(me.name1)}再打一局`,
							onclick: () => {
								playSound("enter");
								planSortie(siegeRoster()?.mine || me.name1);
								if (sameFoe) planFoe(sameFoe);
								if (sameTeam) planTeam(sameTeam);
								playAgain();
							},
						})
					: null,
				plusOn(lib, "lobby") ? h("button.plus-btn.big", { text: "返回大厅", onclick: () => backToLobby() }) : null,
				h("button.plus-btn.ghost", {
					text: "看看牌桌",
					onclick: () => {
						screen.classList.add("hidden-away");
						reopen.hidden = false;
					},
				}),
			]),
		]),
	]);
	const reopen = h("button.plus-result-reopen", {
		hidden: true,
		text: "结算大屏",
		onclick: () => {
			screen.classList.remove("hidden-away");
			reopen.hidden = true;
		},
	});
	document.body.append(screen, reopen);
	nextFrame(() => screen.classList.add("shown"));
	soundResult(state, result);
}

/** 声音跟着画面走：战印砸下、小印补上、豆子入账、星星亮起（胜负的号角本体自己会放） */
function soundResult(state, result) {
	playSound("stamp", { delay: 0.42, gain: state === "lose" ? 0.7 : 1 });
	playSound("seal", { delay: 1.24 });
	if (result.beans) {
		const delta = result.after.beans - result.before.beans;
		if (delta) playSound(delta > 0 ? "coin" : "fade", { delay: 1.5 });
	} else if (result.duo) {
		const delta = result.after.stars - result.before.stars;
		if (delta) playSound(delta > 0 ? "star" : "fade", { delay: 1.1 });
	} else if (result.after.rank.index > result.before.rank.index) playSound("star", { delay: 1.4 });
	if (result.unlocked.length) playSound("star", { delay: 2.3, rate: 1.12 });
}

function onOver(resultbool) {
	if (_status.connectMode || _status.video || !game.me) return;
	let rows;
	let result;
	try {
		rows = playerRows(resultbool);
		result = record(resultbool, rows);
	} catch (e) {
		console.error("[十周年UI·体验增强] 战绩记录失败：", e);
		return;
	}
	if (!plusOn(lib, "results")) return;
	coverTable(true);
	hidePreview();
	setTimeout(() => {
		try {
			showScreen(resultbool, rows, result);
		} catch (e) {
			coverTable(false);
			console.error("[十周年UI·体验增强] 结算大屏显示失败：", e);
		}
	}, 700);
}

export function setupResults() {
	if (!Array.isArray(lib.onover) || lib.onover.includes(onOver)) return;
	lib.onover.push(onOver);
}

export { MODE_NAMES };
