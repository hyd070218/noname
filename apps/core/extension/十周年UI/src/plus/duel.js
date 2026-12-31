/**
 * @fileoverview 单挑：一对一的选将流程与开场对阵
 * @description
 * 底子是本体的「点将单挑」（single 模式的 dianjiang），它的打法照用，只换掉选将那一段：
 * 本体先问先手后手，再把两千多名武将的窗口连着弹两次。这里改成和斗地主、排位赛一样——
 * 六名候选里挑一名，可以「更换」、可以「自由选将」；对手由系统从同一批武将里抽，或者自己指定（大厅里选）。
 * 先手后手也在大厅里选：随机、自己先手、自己后手；不管谁先手，先手第一回合都少摸一张，两边胜率才接近。
 * 打开双将、单人控制（只有本体的高级菜单能开）时仍走本体原来的流程。
 */
import { lib, game, ui, get, _status } from "noname";
import { h, setCharacterImage } from "./dom.js";
import { PLUS_KEYS, plusOn } from "./keys.js";
import { createPickShell } from "./picker.js";
import { characterInfo } from "./roster.js";
import { playSound } from "./audio.js";

/** 每次给几名候选 */
const CANDIDATES = 6;
/** 开场对阵图停留多久 */
const INTRO_MS = 1900;
const FOE_KEY = "dui-plus-duel-foe";

/** 对手怎么来：random 系统抽，pick 自己指定 */
export const FOE_KINDS = [
	["random", "随机对手", "系统抽一名武将应战"],
	["pick", "指定对手", "对手用谁由你来定"],
];
export const foeKind = () => (lib.config[PLUS_KEYS.duelFoe] === "pick" ? "pick" : "random");
export const saveFoeKind = kind => game.saveConfig(PLUS_KEYS.duelFoe, kind);

/** 谁先动手：random 随机，first 自己先手，second 自己后手 */
export const TURN_ORDERS = [
	["random", "先后随机", "谁先动手由系统抽"],
	["first", "我先手", "你先行动，第一回合少摸一张牌"],
	["second", "我后手", "对手先行动，对手第一回合少摸一张牌"],
];
export const turnOrder = () => {
	const kind = lib.config[PLUS_KEYS.duelOrder];
	return kind === "first" || kind === "second" ? kind : "random";
};
export const saveTurnOrder = kind => game.saveConfig(PLUS_KEYS.duelOrder, kind);

export const isDuel = () => get.mode() === "single" && _status.mode === "dianjiang";

/** 记下（或取消，传空）下一局对手用谁，用一次就清掉 */
export function planFoe(id) {
	try {
		if (id) sessionStorage.setItem(FOE_KEY, id);
		else sessionStorage.removeItem(FOE_KEY);
	} catch {
		/* 存不了就照常再选一次 */
	}
}

function takeFoe() {
	let id = "";
	try {
		id = sessionStorage.getItem(FOE_KEY) || "";
	} catch {
		return "";
	}
	planFoe("");
	return lib.character[id] ? id : "";
}

/** 候选窗下面的两个键：「更换」重抽一批，「自由选将」从全部武将里挑 */
function addKeys(list, shell) {
	ui.cheat = ui.create.control("更换", () => {
		const { dialog } = _status.event;
		if (!dialog || dialog === shell) return;
		const old = dialog.buttons[0]?.parentNode;
		if (!old) return;
		const box = ui.create.div(".buttons");
		dialog.buttons = ui.create.buttons(list.randomGets(CANDIDATES), "character", box);
		old.replaceWith(box);
		box.addTempClass("start");
		game.uncheck();
		game.check();
	});
	if (get.config("free_choose") === false) return;
	ui.cheat2 = ui.create.control("自由选将", function () {
		const { event } = _status;
		const inShell = event.dialog === shell;
		if (!inShell) this.backup = event.dialog;
		event.dialog.close();
		event.dialog = inShell ? this.backup : shell;
		// 浏览器的「返回」靠它找到这个键
		if (inShell) delete this.dialog;
		else this.dialog = shell;
		event.dialog.open();
		game.uncheck();
		game.check();
		ui.cheat?.classList.toggle("disabled", !inShell);
	});
}

function dropKeys() {
	for (const key of ["cheat", "cheat2"]) {
		ui[key]?.close();
		delete ui[key];
	}
}

/** 选一名武将：六名候选、更换、自由选将（一打七也用它） */
export async function askHero(title, list, shell) {
	const dialog = ui.create.dialog(title, [list.randomGets(CANDIDATES), "character"]);
	const choice = game.me.chooseButton({ dialog, forced: true, selectButton: 1 });
	addKeys(list, shell);
	const { links } = await choice.forResult();
	dropKeys();
	game.addRecentCharacter(links[0]);
	return links[0];
}

/** 开场：两名武将左右对冲进场，写清谁先手；点一下就跳过 */
function showIntro(me, foe) {
	return new Promise(resolve => {
		const side = (player, where) => {
			const info = characterInfo(player.name1);
			return h(`div.plus-duel-side.${where}`, { dataset: { group: info?.group ?? "" } }, [setCharacterImage(h("div.plus-duel-img"), player.name1), h("div.plus-duel-name", null, [h("b", { text: info?.name ?? get.translation(player.name1) }), h("small", { text: `${player === me ? "你" : "对手"} · ${get.translation(`${player.identity}2`)}` })])]);
		};
		let timer = 0;
		const done = () => {
			clearTimeout(timer);
			if (layer.classList.contains("leaving")) return;
			layer.classList.add("leaving");
			setTimeout(() => layer.remove(), 260);
			resolve();
		};
		const layer = h("div.plus-duel-intro", { onclick: done }, [side(me, "left"), side(foe, "right"), h("div.plus-duel-mark", { text: "单挑" })]);
		document.body.appendChild(layer);
		playSound("stamp", { delay: 0.3 });
		timer = setTimeout(done, INTRO_MS);
	});
}

async function chooseBoth() {
	ui.arena.classList.add("choose-character");
	lib.init.onfree();
	const me = game.me;
	const foe = me.next;
	const order = turnOrder();
	const meFirst = order === "random" ? Math.random() < 0.5 : order === "first";
	[me.identity, foe.identity] = meFirst ? ["zhu", "fan"] : ["fan", "zhu"];
	me.showIdentity();
	foe.showIdentity();

	const list = Object.keys(lib.character).filter(id => !lib.filter.characterDisabled(id));
	_status.characterlist = list;

	const mine = await askHero("选择你的武将", list, createPickShell());
	list.remove(mine);
	me.init(mine);

	const planned = takeFoe();
	let theirs = planned !== mine && planned;
	if (!theirs && foeKind() === "pick") {
		// 确定键上的字写在样式里，靠这个类名换成「就选这名」
		document.body.classList.add("plus-duel-foe");
		theirs = await askHero(
			"选择对手的武将",
			list,
			createPickShell(id => id === mine, { title: "指定对手", confirm: "就选这名" })
		);
		document.body.classList.remove("plus-duel-foe");
	}
	theirs ||= list.randomGet();
	list.remove(theirs);
	foe.init(theirs);

	// 先手第一回合少摸一张（本体欢乐成双也是这样）
	_status.first_less = true;
	_status.first_less_forced = true;
	setTimeout(() => ui.arena.classList.remove("choose-character"), 500);
	await showIntro(me, foe);
}

/**
 * 单挑、一打七借用了主公、反贼的身份，十周年UI 的阵亡印章会写成「反贼阵亡」。
 * 对手倒下换成「敌人阵亡」；自己倒下马上就是结算画面，不盖章
 * @param {() => boolean} borrowed - 这一局是不是借用的身份
 */
export function fixDeathStamp(borrowed) {
	const proto = lib.element.Player.prototype;
	const original = proto.$dieAfter;
	if (typeof original !== "function") return;
	proto.$dieAfter = function (...args) {
		const result = original.apply(this, args);
		const stamp = this.node.dieidentity;
		if (stamp && borrowed()) stamp.style.backgroundImage = this === game.me ? "none" : stamp.style.backgroundImage.replace(/_(zhu|fan)\.png/, "_enemy.png");
		return result;
	};
}

export function setupDuel() {
	const original = game.chooseCharacterDianjiang;
	if (get.mode() !== "single" || typeof original !== "function" || original._plusDuel) return;
	const wrapped = function (...args) {
		const plain = (get.config("double_character") ?? "single") === "single" && !get.config("single_control");
		if (_status.connectMode || !plain || !plusOn(lib, "choose")) return original.apply(this, args);
		const next = game.createEvent("chooseCharacter");
		next.setContent(chooseBoth);
		return next;
	};
	wrapped._plusDuel = true;
	game.chooseCharacterDianjiang = wrapped;
	fixDeathStamp(isDuel);
}
