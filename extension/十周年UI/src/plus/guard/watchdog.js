/**
 * @fileoverview 牌局护航 - 看门狗
 * @description
 * 每秒看一眼牌局有没有往前走。没动静时先分清是在等玩家，还是真的停住了；真停住了就接上，从轻到重：
 * - 暂停没有还回去：弹窗早就关了，牌局还当自己是暂停的（这时点「回合结束」、开托管都没有用）→ 继续；
 * - 动画等一个永远不来的结束信号 → 不等了；
 * - 轮到玩家，牌桌上却没有任何能点的东西 → 重新问一次，还不行就由系统代打这一步；
 * - 开着托管却停在询问上 → 交给电脑作答；
 * - 技能自己在等一个永远等不到的东西 → 那件事到此为止，牌局往下走；
 * - 整条结算链断了 → 从下一名角色的回合接着打。
 * 页面在后台、大厅或设置开着、玩家自己按了暂停时都不算停住。
 */
import { lib, game, ui, get, _status } from "noname";
import { toast } from "../dom.js";
import { ASKS, abandon, closeAsk, onStep, record, seatAfter } from "./faults.js";
import { countTurn } from "./pace.js";

const TICK_MS = 1000;
/** 各种停法要连着几秒没动静才出手 */
const PATIENCE = { cover: 3, ask: 4, auto: 4, anim: 8, delay: 15, lost: 8 };
/** 连着接了这么多次还是不动，就换更重的办法 */
const TRIES = { abandon: 2, restart: 4, giveUp: 7 };

let beats = 0;
/** 同一件事里走了几步。只说明没停住，不说明接上了，所以不清 tries */
let moves = 0;
let seenBeats = 0;
let still = 0;
let tries = 0;
/** 替玩家打完这一步就把托管关掉 */
let handBack = false;

const shown = node => !!node?.isConnected && !node.closest(".hidden, .closing, .removing") && node.offsetHeight > 0;
const anyShown = selector => [...document.querySelectorAll(selector)].some(shown);

/* ---------------- 在等谁 ---------------- */

/** 会让牌局暂停的界面：盖住整个牌桌的层，或者几个自己带暂停的小弹窗 */
const COVERS = ".poplayer, .popup-container, .popupContainer, .menu-container, .pausedbg, .dialog.popped, .identity-mark-box, .plus-hero-layer, .plus-sys-layer, .plus-pause-layer, .plus-confirm-mask, .plus-lobby-overlay:not(.closing), .plus-result, .decade-welcome-overlay";
/** 牌桌四角和中上各探一点：探到的不是牌桌上的东西，就是有界面盖着 */
const PROBES = [
	[0.04, 0.5],
	[0.96, 0.5],
	[0.5, 0.06],
	[0.35, 0.45],
	[0.65, 0.45],
];

function isCovered() {
	if (ui.intro || ui.arena.classList.contains("paused") || ui.arena.classList.contains("menupaused") || anyShown(COVERS)) return true;
	const foreign = PROBES.filter(([x, y]) => {
		const node = document.elementFromPoint(innerWidth * x, innerHeight * y);
		return node && node !== document.body && node !== document.documentElement && !ui.window.contains(node) && !node.closest(".background, .plus-hud");
	});
	return foreign.length >= PROBES.length - 1;
}

/** 玩家眼前有没有能点的东西 */
function canAnswer(event) {
	const keys = [...(ui.confirm?.children ?? [])];
	if (shown(ui.confirm) && keys.some(key => key.offsetHeight > 0 && !key.classList.contains("disabled") && !key.classList.contains("plus-cancel-void"))) return true;
	if (anyShown("#window .selectable, #window .selected, #dui-controls .control:not(.lbtn-confirm) > div, #window .control:not(.lbtn-confirm) > div, .dialog:not(.popped) :is(.pointerdiv, .button, .plus-option, input, select, button)")) return true;
	// 本体标准询问的弹窗如果只剩一句话，玩家确实没得点；别的技能自己画的界面说不准，有弹窗就当能点
	return !ASKS.has(event.name) && (anyShown("#window .dialog:not(.popped)") || ui.arena.classList.contains("choose-to-move"));
}

/* ---------------- 怎么接上 ---------------- */

const resumeTable = () => {
	_status.imchoosing = false;
	game.resume();
};

/** 交给电脑作答（开着托管） */
function answerByAuto(event) {
	if (typeof event.switchToAuto === "function") {
		event.switchToAuto();
	} else {
		closeAsk(event);
		event.redo();
		if (event.skill && !event.norestore) event.restore();
	}
	resumeTable();
}

function askAgain(event) {
	closeAsk(event);
	event.redo();
	if (event.skill && !event.norestore) event.restore();
	resumeTable();
}

/** 系统代打这一步，打完把托管关掉 */
function playForMe() {
	handBack = true;
	ui.click.auto("forced");
}

/** 结算链断了：老的全部作废，从下一名角色的回合重新转起来 */
function restartLoop() {
	const manager = _status.eventManager;
	const from = _status.currentPhase ?? game.me;
	for (const event of manager.eventStack) {
		event.finish();
		event._triggered = 5;
		event.next.length = 0;
		event.after.length = 0;
	}
	manager.eventStack.length = 0;
	manager.tempEvent = undefined;
	resumeTable();
	const root = game.createEvent("game", false);
	root.setContent(async () => {
		await game.phaseLoop(seatAfter(from));
	});
	game.loop(root);
}

function fix(what, act) {
	tries++;
	still = 0;
	const event = _status.event;
	record(what, `第 ${tries} 次`, event);
	console.warn(`[牌局护航] ${what}，正在接上`);
	if (tries === 1) toast("牌局刚才停住了，已自动接上", { duration: 2600 });
	try {
		if (tries === TRIES.giveUp) toast("这一局接不上了。点右上角「暂停」，再点「重新开局」", { type: "warn", duration: 6000 });
		else if (tries > TRIES.restart) restartLoop();
		else if (tries > TRIES.abandon) abandon(event) || restartLoop();
		else act(event);
	} catch (error) {
		record("接上时又报错", error, event);
	}
}

/* ---------------- 每秒看一眼 ---------------- */

const isWatching = () => _status.gameStarted && !_status.over && !_status.connectMode && !_status.video && !document.hidden && !window.inSplash;

function look() {
	if (!isWatching() || beats !== seenBeats) {
		if (beats !== seenBeats) tries = 0;
		seenBeats = beats;
		still = 0;
		return;
	}
	still++;
	const event = _status.event;
	if (!event || tries > TRIES.giveUp) return;
	if (_status.paused2) {
		if (still >= PATIENCE.cover && isCovered()) still = 0;
		else if (still >= PATIENCE.cover) fix("暂停没有还回去", () => game.resume2());
		return;
	}
	if (_status.paused) {
		const asking = _status.imchoosing || typeof event.switchToAuto === "function";
		if (!asking) {
			if (still >= PATIENCE.anim) fix("动画没有收尾", resumeTable);
		} else if (_status.auto) {
			if (still >= PATIENCE.auto) fix("托管时停在询问上", answerByAuto);
		} else if (still >= PATIENCE.ask) {
			if (canAnswer(event)) still = 0;
			else if (tries === 0 && ASKS.has(event.name)) fix("轮到玩家却没有能点的东西", askAgain);
			else fix("重新问过还是没有能点的", playForMe);
		}
		return;
	}
	if (_status.pauseManager.delay.isStarted) {
		if (still >= PATIENCE.delay) fix("停顿没有结束", () => _status.pauseManager.delay.resolve());
		return;
	}
	// 技能自己画了界面等玩家点，又没按本体的规矩打招呼：看得见就当在等玩家
	if (!_status.auto && still >= PATIENCE.lost && anyShown("#window .dialog:not(.popped)") && canAnswer(event)) still = 0;
	else if (still >= PATIENCE.lost) fix("结算停在半路", stuck => abandon(stuck) || restartLoop());
}

/** 暂停面板里的「牌局不动了」：不等看门狗，马上接上 */
export function rescue() {
	const event = _status.event;
	if (!isWatching() || !event) return;
	record("玩家按了「牌局不动了」", "", event);
	const before = beats + moves;
	const isStuck = () => beats + moves === before && !_status.over;
	setTimeout(() => {
		if (!isStuck()) return;
		if (_status.paused2 && !isCovered()) game.resume2();
		if (_status.paused && _status.imchoosing && !_status.auto) playForMe();
		else if (_status.paused && _status.auto && _status.imchoosing) answerByAuto(event);
		else if (_status.paused) resumeTable();
		setTimeout(() => isStuck() && (abandon(_status.event) || restartLoop()), 1500);
	}, 700);
}

export function setupWatchdog() {
	lib.announce.subscribe("Noname.Game.Event.Changed", args => {
		beats++;
		const event = Array.isArray(args) ? args[0] : args;
		if (event) countTurn(event);
		if (handBack) {
			handBack = false;
			setTimeout(() => _status.auto && !_status.over && ui.click.auto(), 400);
		}
	});
	onStep(() => {
		moves++;
		still = 0;
	});
	setInterval(look, TICK_MS);
}
