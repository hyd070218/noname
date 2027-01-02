/**
 * @fileoverview 十周年体验增强 - 本地玩家档案
 * @description
 * 欢乐豆、官阶、欢乐成双段位、各模式战绩、MVP、连杀、战功、大厅看板将都存在一个配置键里，
 * 通过本体 game.saveConfig 持久化（与其他设置同一套存储，导出/导入配置时一起带走）。
 */
import { lib, game } from "noname";
import { PLUS_KEYS } from "./keys.js";
import { today } from "./dom.js";

export const START_BEANS = 50000;
export const RELIEF_LINE = 1000;
export const RELIEF_BEANS = 5000;

/** 官阶：按累计胜场晋升 */
export const OFFICIAL_RANKS = [
	{ wins: 0, name: "大将军", color: "#d9a441" },
	{ wins: 10, name: "大司马", color: "#e0b85a" },
	{ wins: 30, name: "太尉", color: "#f0c96b" },
	{ wins: 60, name: "丞相", color: "#ffd77a" },
	{ wins: 120, name: "相国", color: "#ffe39a" },
	{ wins: 250, name: "太师", color: "#fff0c0" },
];

/** 欢乐成双段位：每段 5 星，最高段不封顶 */
export const DUO_TIERS = [
	{ name: "青铜", color: "#b07a4a" },
	{ name: "白银", color: "#c9d3dc" },
	{ name: "黄金", color: "#f2c14e" },
	{ name: "铂金", color: "#7fe0d0" },
	{ name: "钻石", color: "#8fb8ff" },
	{ name: "星耀", color: "#d39bff" },
	{ name: "无双", color: "#ff6a4d" },
];
export const STARS_PER_TIER = 5;

/** 斗地主欢乐豆场次 */
export const BEAN_ROOMS = [
	{ id: "novice", name: "新手场", base: 100, min: 0 },
	{ id: "elite", name: "精英场", base: 1000, min: 10000 },
	{ id: "master", name: "大师场", base: 5000, min: 100000 },
];

/** 战功（成就） */
export const ACHIEVEMENTS = [
	{ id: "first_win", name: "一战成名", desc: "取得第一场胜利" },
	{ id: "ming_zhaoyun", name: "龙威照忘川", desc: "使用冥赵云赢下一局" },
	{ id: "wu_zhugeliang", name: "卧龙出山", desc: "使用武诸葛亮赢下一局" },
	{ id: "win_streak5", name: "天下无敌", desc: "达成 5 连胜" },
	{ id: "kills3", name: "万夫莫敌", desc: "单局击杀 3 名角色" },
	{ id: "kills5", name: "横扫千军", desc: "单局击杀 5 名角色" },
	{ id: "mvp5", name: "运筹帷幄", desc: "累计获得 5 次 MVP" },
	{ id: "landlord", name: "坐镇中原", desc: "斗地主以地主身份获胜" },
	{ id: "duo_win", name: "双剑合璧", desc: "欢乐成双获胜" },
	{ id: "loyal", name: "忠肝义胆", desc: "身份局以忠臣身份获胜" },
	{ id: "rich", name: "富甲一方", desc: "欢乐豆达到 100,000" },
	{ id: "veteran", name: "身经百战", desc: "累计完成 100 局" },
];

const DEFAULT_PROFILE = () => ({
	v: 1,
	beans: START_BEANS,
	lastRelief: "",
	games: 0,
	wins: 0,
	winStreak: 0,
	bestWinStreak: 0,
	mvp: 0,
	totalKills: 0,
	bestKills: 0,
	stars: 0,
	featured: "",
	room: "novice",
	modes: {},
	/** 一打七：每名武将打过几局、赢几局、一局最多击倒几名、最多打出多少伤害 */
	siege: {},
	achievements: {},
	history: [],
});

let cache = null;

/** 读取档案（返回同一份对象，修改后调用 saveProfile） */
export function getProfile() {
	if (cache) return cache;
	const stored = lib.config[PLUS_KEYS.profile];
	const base = DEFAULT_PROFILE();
	if (stored && typeof stored === "object") {
		cache = { ...base, ...JSON.parse(JSON.stringify(stored)) };
		cache.modes ||= {};
		cache.achievements ||= {};
		cache.history ||= [];
	} else {
		cache = base;
	}
	return cache;
}

/** 清空战绩（看板武将留着）。原地改：大厅一直拿着同一个对象 */
export function resetProfile() {
	const { featured } = getProfile();
	for (const key of Object.keys(cache)) delete cache[key];
	Object.assign(cache, DEFAULT_PROFILE(), { featured });
	saveProfile();
	return cache;
}

export function saveProfile() {
	if (!cache) return;
	game.saveConfig(PLUS_KEYS.profile, JSON.parse(JSON.stringify(cache)));
}

/** 当前官阶及下一级 */
export function getOfficialRank(profile = getProfile()) {
	let index = 0;
	OFFICIAL_RANKS.forEach((rank, i) => {
		if (profile.wins >= rank.wins) index = i;
	});
	return { ...OFFICIAL_RANKS[index], index, next: OFFICIAL_RANKS[index + 1] || null };
}

/** 欢乐成双段位 */
export function getDuoRank(stars = getProfile().stars) {
	const safeStars = Math.max(0, Number(stars) || 0);
	const tierIndex = Math.min(Math.floor(safeStars / STARS_PER_TIER), DUO_TIERS.length - 1);
	const unlimited = tierIndex === DUO_TIERS.length - 1;
	const inTier = unlimited ? safeStars - tierIndex * STARS_PER_TIER : safeStars % STARS_PER_TIER;
	return { ...DUO_TIERS[tierIndex], tierIndex, stars: inTier, max: STARS_PER_TIER, unlimited };
}

/** 今日是否还能领取救济豆 */
export function canClaimRelief(profile = getProfile()) {
	return profile.beans < RELIEF_LINE && profile.lastRelief !== today();
}

export function claimRelief() {
	const profile = getProfile();
	if (!canClaimRelief(profile)) return 0;
	profile.beans += RELIEF_BEANS;
	profile.lastRelief = today();
	saveProfile();
	return RELIEF_BEANS;
}

export function getRoom(id = getProfile().room) {
	return BEAN_ROOMS.find(room => room.id === id) || BEAN_ROOMS[0];
}

/** 解锁战功，返回是否为新解锁 */
export function unlock(id) {
	const profile = getProfile();
	if (profile.achievements[id]) return false;
	profile.achievements[id] = Date.now();
	return true;
}

/**
 * 记录一局结果，返回本局结算明细（供结算大屏展示）
 * @param {Object} record
 * @param {string} record.mode - doudizhu / versus / identity / 其他
 * @param {boolean|undefined} record.win - true 胜 false 负 undefined 平
 * @param {string} record.character - 本局主将
 * @param {string} [record.identity]
 * @param {number} record.kills
 * @param {boolean} record.mvp
 * @param {number} [record.beanDelta]
 * @param {number} [record.starDelta]
 * @param {number} [record.downed] - 一打七击倒了几名对手
 * @param {number} [record.damage] - 一打七打出多少伤害
 */
export function recordGame(record) {
	const profile = getProfile();
	const before = { beans: profile.beans, stars: profile.stars, wins: profile.wins, rank: getOfficialRank(profile) };
	const modeStat = (profile.modes[record.mode] ||= { games: 0, wins: 0 });
	profile.games++;
	modeStat.games++;
	if (record.win === true) {
		profile.wins++;
		modeStat.wins++;
		profile.winStreak++;
		profile.bestWinStreak = Math.max(profile.bestWinStreak, profile.winStreak);
	} else if (record.win === false) {
		profile.winStreak = 0;
	}
	if (record.mvp) profile.mvp++;
	profile.totalKills += record.kills || 0;
	profile.bestKills = Math.max(profile.bestKills, record.kills || 0);
	if (record.mode === "siege") {
		const one = ((profile.siege ||= {})[record.character] ||= { games: 0, wins: 0, best: 0, damage: 0 });
		one.games++;
		if (record.win === true) one.wins++;
		one.best = Math.max(one.best, record.downed || 0);
		one.damage = Math.max(one.damage, record.damage || 0);
	}
	if (record.beanDelta) profile.beans = Math.max(0, profile.beans + record.beanDelta);
	if (record.starDelta) profile.stars = Math.max(0, profile.stars + record.starDelta);

	const unlocked = [];
	const tryUnlock = (cond, id) => cond && unlock(id) && unlocked.push(id);
	const win = record.win === true;
	tryUnlock(win, "first_win");
	tryUnlock(win && record.character === "ming_zhaoyun", "ming_zhaoyun");
	tryUnlock(win && record.character === "wu_zhugeliang", "wu_zhugeliang");
	tryUnlock(profile.winStreak >= 5, "win_streak5");
	tryUnlock(record.kills >= 3, "kills3");
	tryUnlock(record.kills >= 5, "kills5");
	tryUnlock(profile.mvp >= 5, "mvp5");
	tryUnlock(win && record.mode === "doudizhu" && record.identity === "zhu", "landlord");
	tryUnlock(win && record.mode === "versus" && record.duo === true, "duo_win");
	tryUnlock(win && record.mode === "identity" && record.identity === "zhong", "loyal");
	tryUnlock(profile.beans >= 100000, "rich");
	tryUnlock(profile.games >= 100, "veteran");

	profile.history.unshift({ t: Date.now(), mode: record.mode, win: record.win, c: record.character, k: record.kills, mvp: !!record.mvp });
	profile.history.length = Math.min(profile.history.length, 30);
	saveProfile();

	return {
		before,
		after: { beans: profile.beans, stars: profile.stars, wins: profile.wins, rank: getOfficialRank(profile) },
		unlocked: unlocked.map(id => ACHIEVEMENTS.find(a => a.id === id)),
	};
}
