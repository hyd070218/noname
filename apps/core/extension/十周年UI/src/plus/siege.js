/**
 * @fileoverview 一打七：自己一个人对七名敌将，用来试武将到底有多强
 * @description
 * 底子是本体的八人身份局，只换掉选将那一段：自己当主公，另外七人全是反贼，身份一开始就全部亮明，
 * 电脑从第一回合起就一起打你。其余规则照八人军争：你先行动、体力上限加一，谁击倒反贼谁摸三张牌。
 * 七名对手由系统从将池里抽，或者自己一个个指定（大厅里选），上次指定的七人会记着。
 * 本体的身份局怎么开由配置 PLUS_KEYS.siege 决定，进经典场时关掉（lobby/host.js）。
 */
import { lib, game, ui, get, _status } from "noname";
import { h, setCharacterImage } from "./dom.js";
import { PLUS_KEYS } from "./keys.js";
import { askHero, fixDeathStamp } from "./duel.js";
import { createPickShell, pickTeam } from "./picker.js";
import { characterInfo } from "./roster.js";
import { playSound } from "./audio.js";

/** 对手几名 */
export const SIEGE_FOES = 7;
/** 开场图停留多久 */
const INTRO_MS = 2600;
const TEAM_KEY = "dui-plus-siege-team";

/** 对手怎么来：random 系统抽，pick 自己指定 */
export const SIEGE_KINDS = [
	["random", "随机七将", "系统从将池里抽七名"],
	["pick", "指定七将", "七名对手由你来点"],
];
export const siegeKind = () => (lib.config[PLUS_KEYS.siegeFoe] === "pick" ? "pick" : "random");
export const saveSiegeKind = kind => game.saveConfig(PLUS_KEYS.siegeFoe, kind);

/** 身份局下次按不按一打七开 */
export const siegeOn = () => !!lib.config[PLUS_KEYS.siege];

/** 经典场几个人。一打七开着时占了身份局的人数，经典场的记在标记里 */
export const identityNumber = () => String(lib.config[PLUS_KEYS.siege] || lib.config.mode_config?.identity?.player_number || 8);
export function saveIdentityNumber(number) {
	if (siegeOn()) game.saveConfig(PLUS_KEYS.siege, number);
	else game.saveConfig("player_number", number, "identity");
}

/** 正在打的这一局：{ mine, team }，开局时用的武将（有的武将中途会换人）；不是一打七就是 null */
let roster = null;
export const isSiege = () => !!roster;
export const siegeRoster = () => roster;
export const siegeFoes = () => [...game.players, ...game.dead].filter(player => player !== game.me);

/** 记下（或取消，传空）下一局的七名对手，用一次就清掉 */
export function planTeam(ids) {
	try {
		if (ids?.length) sessionStorage.setItem(TEAM_KEY, ids.join(","));
		else sessionStorage.removeItem(TEAM_KEY);
	} catch {
		/* 存不了就照常再选一次 */
	}
}

const usable = (ids, mine) => [...new Set(ids)].filter(id => lib.character[id] && id !== mine).slice(0, SIEGE_FOES);

function takeTeam(mine) {
	let ids = [];
	try {
		ids = (sessionStorage.getItem(TEAM_KEY) || "").split(",");
	} catch {
		return null;
	}
	planTeam(null);
	ids = usable(ids, mine);
	return ids.length === SIEGE_FOES ? ids : null;
}

/** 从将池里抽人补满七名 */
const fillTeam = (pool, mine, chosen = []) => [...chosen, ...pool.filter(id => id !== mine && !chosen.includes(id)).randomGets(SIEGE_FOES - chosen.length)];

/** 指定七名对手；按了返回是 null */
async function askTeam(pool, mine) {
	const last = lib.config[PLUS_KEYS.siegeTeam];
	const team = await pickTeam({
		title: "指定七名对手",
		confirm: "开战",
		heading: "七名对手",
		need: SIEGE_FOES,
		chosen: usable(Array.isArray(last) ? last : [], mine),
		exclude: id => id === mine,
		fill: chosen => fillTeam(pool, mine, chosen),
	});
	if (team) game.saveConfig(PLUS_KEYS.siegeTeam, team);
	return team;
}

/** 神将、双势力武将开局要定势力：自己选，电脑随机（与本体身份局一致） */
async function settleGroup(player, ask) {
	const kind = get.selectGroup(player.name1, true);
	if (kind === "default") return;
	const groups = get.selectGroup(player.name1);
	let group = groups.randomGet();
	if (ask && groups.length > 1) {
		const { links } = await player
			.chooseButton(["请选择你的势力", [groups.map(item => ["", "", `group_${item}`]), "vcard"]], true)
			.set("direct", true)
			.forResult();
		group = links?.[0]?.[2].slice(6) ?? group;
	}
	player._groupChosen = kind;
	player.group = group;
	player.node.name.dataset.nature = get.groupnature(group);
	player.update();
}

/** 开场：左边是你，右边七名对手一条条落下来；点一下就跳过 */
function showIntro(me, foes) {
	return new Promise(resolve => {
		const nameOf = id => characterInfo(id)?.name ?? get.translation(id);
		const groupOf = id => characterInfo(id)?.group ?? "";
		let timer = 0;
		const done = () => {
			clearTimeout(timer);
			if (layer.classList.contains("leaving")) return;
			layer.classList.add("leaving");
			setTimeout(() => layer.remove(), 260);
			resolve();
		};
		const mine = h("div.plus-duel-side.left", { dataset: { group: groupOf(me) } }, [setCharacterImage(h("div.plus-duel-img"), me), h("div.plus-duel-name", null, [h("b", { text: nameOf(me) }), h("small", { text: "你 · 先手" })])]);
		const team = h(
			"div.plus-siege-team",
			null,
			foes.map((id, i) => h("div.plus-siege-foe", { dataset: { group: groupOf(id) }, style: { "--i": i } }, [setCharacterImage(h("div.plus-duel-img"), id), h("b", { text: nameOf(id) })]))
		);
		const layer = h("div.plus-duel-intro.plus-siege-intro", { onclick: done }, [team, mine, h("div.plus-duel-mark", { text: "一打七" })]);
		document.body.appendChild(layer);
		playSound("stamp", { delay: 0.7 });
		timer = setTimeout(done, INTRO_MS);
	});
}

async function chooseAll() {
	roster = { mine: "", team: [] };
	ui.arena.classList.add("choose-character");
	lib.init.onfree();
	const me = game.me;
	for (const player of game.players) {
		player.identity = player === me ? "zhu" : "fan";
		player.identityShown = true;
		player.setIdentity();
		player.node.identity.classList.remove("guessing");
	}
	game.zhu = me;
	me.isZhu = true;

	const pool = Object.keys(lib.character).filter(id => !lib.filter.characterDisabled(id));
	let mine;
	let team;
	do {
		mine = await askHero("选择你的武将", pool, createPickShell());
		team = takeTeam(mine) ?? (siegeKind() === "pick" ? await askTeam(pool, mine) : fillTeam(pool, mine));
		// 挑对手时按了返回：回来重选自己的武将
	} while (!team);
	roster = { mine, team };
	_status.characterlist = pool.filter(id => id !== mine && !team.includes(id));

	me.init(mine);
	await settleGroup(me, true);
	// 本体身份局的规矩：五人以上时主公多一点体力上限
	if (!me.isInitFilter("noZhuHp")) {
		me.hp++;
		me.maxHp++;
		me.update();
	}
	const seats = [...team].randomSort();
	for (const player of game.players) {
		if (player === me) continue;
		player.init(seats.shift());
		await settleGroup(player, false);
	}
	setTimeout(() => ui.arena.classList.remove("choose-character"), 500);
	await showIntro(
		mine,
		siegeFoes().map(player => player.name1)
	);
}

export function setupSiege() {
	const original = game.chooseCharacter;
	if (get.mode() !== "identity" || typeof original !== "function" || original._plusSiege) return;
	const wrapped = function (...args) {
		if (_status.connectMode || !siegeOn() || _status.mode !== "normal" || _status.brawl || game.players.length !== SIEGE_FOES + 1) return original.apply(this, args);
		const next = game.createEvent("chooseCharacter");
		next.setContent(chooseAll);
		return next;
	};
	wrapped._plusSiege = true;
	game.chooseCharacter = wrapped;
	fixDeathStamp(isSiege);
}
