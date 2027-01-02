/**
 * @fileoverview 局内十周年官方风格 HUD 与古风暂停面板
 * @description
 * - 对照官方《三国杀十周年》牌桌：顶部通栏 34px 深褐鎏金状态条；
 * - 左侧显示当前模式与存活人数，右侧常驻「牌堆数 / 轮次」「记牌器」「暂停」「托管」「认输」「设置」「返回大厅」；
 * - 点击「暂停」暂停牌局并弹出暗金暂停面板（继续对局 / 对局记录 / 重新开局 / 本局认输 / 系统设置），支持 Esc 恢复；
 * - 点击「认输」经二次确认后直接调用 `game.over(false)` 进入结算大屏；
 * - 本体顶栏（#system）与原版圆形按钮均收纳隐藏，绝不遮挡牌桌座次。
 */
import { lib, game, ui, get, _status } from "noname";
import { h, confirmBox } from "./dom.js";
import { playSound } from "./audio.js";
import { backToLobby, playAgain } from "./lobby/host.js";
import { openSettings } from "./lobby/settings.js";
import { PLUS_KEYS, plusOn } from "./keys.js";
import { rarityOf } from "./roster.js";
import { isFast, toggleFast } from "./speed.js";
import { decorateSeat, setupSeat, updateSeatScale } from "./seat.js";
import { getRoom } from "./store.js";
import { isDuel } from "./duel.js";
import { rescue } from "./guard/index.js";
import { isSiege, siegeFoes, siegeOn, SIEGE_FOES } from "./siege.js";

let hud = null;
let pauseLayer = null;
let pausedByHud = false;
let autoObserver = null;
let nativeObserver = null;
let statusTimer = 0;
let seatHookInstalled = false;

/** 十周年UI 皮肤自带的圆形「菜单」「?」按钮（直接挂在 body 下的 img），开启 HUD 时隐藏 */
const NATIVE_BUTTONS = /\/CD\/(new_)?(button3|wenhao)\.png/;

function markNativeButtons() {
	for (const img of document.querySelectorAll("body > img:not(.plus-native-hidden)")) {
		if (!NATIVE_BUTTONS.test(img.src)) continue;
		img.classList.add("plus-native-hidden");
		const next = img.nextElementSibling;
		if (next?.tagName === "DIV" && !next.className && next.style.left === img.style.left && next.style.bottom === img.style.bottom) next.classList.add("plus-native-hidden");
	}
}

function watchNativeButtons() {
	markNativeButtons();
	if (nativeObserver) return;
	nativeObserver = new MutationObserver(markNativeButtons);
	nativeObserver.observe(document.body, { childList: true });
}

function pressSystemButton(node) {
	if (lib.config.touchscreen) node.dispatchEvent(new Event("touchend", { bubbles: true }));
	else node.click();
}

/** 打开本体出牌历史记录侧栏 */
export function openBattleLog() {
	if (!ui.pause) return;
	const wasHidden = ui.pause.classList.contains("hidden");
	if (wasHidden) ui.pause.classList.remove("hidden");
	ui.click?.pause?.();
	if (wasHidden) ui.pause.classList.add("hidden");
}

/** 二次确认后认输结束本局（进入结算大屏） */
export async function promptSurrender() {
	if (!_status.gameStarted || _status.over) return false;
	playSound("tick");
	const ok = await confirmBox("确定<b>认输</b>并提前结束本局吗？<br><small>将立即进入本局结算界面</small>", { ok: "确认认输" });
	if (!ok) return false;
	closePauseOverlay({ resume: true });
	if (_status.paused2) game.resume2();
	playSound("confirm");
	game.over(false);
	return true;
}

/** 二次确认后重新开局（保持当前模式平滑重开） */
export async function promptRestart() {
	playSound("tick");
	const inGame = _status.gameStarted && !_status.over;
	const ok = await confirmBox(inGame ? "确定放弃本局并<b>重新开局</b>吗？<br><small>将保持当前模式直接进入新一局</small>" : "确定<b>重新开局</b>？", { ok: "重新开局" });
	if (!ok) return false;
	closePauseOverlay({ resume: false });
	playSound("enter");
	playAgain();
	return true;
}

/* ---------------- 古风暂停面板 ---------------- */

function updatePauseButton() {
	const btn = hud?.querySelector(".plus-hud-pause");
	if (!btn) return;
	const paused = !!pauseLayer;
	btn.classList.toggle("on", paused);
	btn.textContent = paused ? "继续" : "暂停";
	btn.title = paused ? "继续当前对局（Esc）" : "暂停当前对局";
}

function onPauseKey(e) {
	if (e.key !== "Escape") return;
	if (document.querySelector(".plus-confirm-mask, .plus-sys-layer")) return;
	e.stopPropagation();
	e.preventDefault();
	playSound("close");
	closePauseOverlay({ resume: true });
}

export function closePauseOverlay({ resume = true } = {}) {
	if (!pauseLayer) return;
	const layer = pauseLayer;
	pauseLayer = null;
	window.removeEventListener("keydown", onPauseKey, true);
	layer.classList.remove("shown");
	setTimeout(() => layer.remove(), 180);
	if (resume && pausedByHud && _status.paused2) game.resume2();
	pausedByHud = false;
	updatePauseButton();
}

export const hudOn = () => document.body.classList.contains("dui-plus-hud");

export function openPauseOverlay() {
	if (pauseLayer) {
		playSound("close");
		closePauseOverlay({ resume: true });
		return;
	}
	if (_status.over) return;
	if (!_status.paused2) {
		game.pause2();
		pausedByHud = true;
	} else {
		pausedByHud = false;
	}
	playSound("open");

	const canSurrender = _status.gameStarted && !_status.over;
	const actions = [
		h("button.plus-pause-btn.primary", {
			type: "button",
			text: "继续对局",
			onclick: () => {
				playSound("confirm");
				closePauseOverlay({ resume: true });
			},
		}),
		h("button.plus-pause-btn", {
			type: "button",
			text: "对局记录",
			onclick: () => {
				playSound("tick");
				closePauseOverlay({ resume: true });
				setTimeout(openBattleLog, 0);
			},
		}),
		h("button.plus-pause-btn", {
			type: "button",
			text: "系统设置",
			onclick: () => {
				closePauseOverlay({ resume: true });
				openSettings();
			},
		}),
		_status.gameStarted
			? h("button.plus-pause-btn", {
					type: "button",
					text: "牌局不动了",
					title: "牌局停住时点这里，马上接着打",
					onclick: () => {
						playSound("confirm");
						closePauseOverlay({ resume: true });
						rescue();
					},
				})
			: null,
		h("button.plus-pause-btn", {
			type: "button",
			text: "重新开局",
			onclick: () => promptRestart(),
		}),
		canSurrender
			? h("button.plus-pause-btn.danger", {
					type: "button",
					text: "本局认输",
					onclick: () => promptSurrender(),
				})
			: null,
	].filter(Boolean);

	const card = h("div.plus-pause-card", { role: "dialog", "aria-modal": "true", "aria-label": "对局已暂停" }, [h("div.plus-pause-title", null, [h("span", { text: "对局已暂停" })]), h("div.plus-pause-sub", { text: modeTitle() }), h("div.plus-pause-actions", null, actions), h("div.plus-pause-hint", { text: lib.config.touchscreen ? "点一下空白处继续对局" : "按 Esc 或点击遮罩恢复对局" })]);

	pauseLayer = h("div.plus-pause-layer", null, [card]);
	pauseLayer.addEventListener("click", e => {
		if (e.target === pauseLayer) {
			playSound("close");
			closePauseOverlay({ resume: true });
		}
	});
	document.body.appendChild(pauseLayer);
	window.addEventListener("keydown", onPauseKey, true);
	requestAnimationFrame(() => pauseLayer?.classList.add("shown"));
	updatePauseButton();
}

const CN_COUNT = { 2: "两人", 3: "三人", 4: "四人", 5: "五人", 6: "六人", 7: "七人", 8: "八人", 9: "九人", 10: "十人" };

function modeTitle() {
	const mode = lib.config.mode;
	if (mode === "doudizhu") {
		const room = getRoom();
		return `斗地主 · ${room?.name || "经典场"}`;
	}
	if (mode === "versus") {
		const sub = _status.mode || lib.config.mode_config?.versus?.versus_mode;
		return sub === "two" ? "欢乐成双 · 2V2 排位" : "对决模式";
	}
	if (mode === "identity" && (isSiege() || (siegeOn() && !game.me?.name1))) {
		const down = siegeFoes().filter(player => player.isDead()).length;
		return `一打七 · 已击倒 ${down}/${SIEGE_FOES}`;
	}
	if (mode === "identity") {
		const total = (game.players?.length || 0) + (game.dead?.length || 0) || Number(lib.config.mode_config?.identity?.player_number) || 8;
		return `经典身份 · ${CN_COUNT[total] || `${total}人`}军争`;
	}
	if (mode === "single") return `单挑 · ${isDuel() ? "一对一" : get.translation(`${_status.mode}2`)}`;
	return lib.translate?.[`${mode}_mode`] || "经典模式";
}

/* ---------------- 自己阵亡以后 ---------------- */

let outBar = null;

/** 手牌那一排空出来，换成观战时用得上的三个键 */
function syncOutBar(on) {
	if (!on) {
		outBar?.remove();
		outBar = null;
		return;
	}
	// 本体自己摆的「重新开始」和「再来一局」是一回事
	if (ui.restart) ui.restart.style.display = "none";
	if (outBar?.isConnected) return;
	outBar = h("div.plus-out-bar", null, [
		h("button.plus-btn.plus-out-speed", {
			type: "button",
			text: "倍速观战",
			onclick: () => {
				playSound(toggleFast({ keep: false }) ? "on" : "off");
				updateAutoState();
			},
		}),
		h("button.plus-btn.gold", {
			type: "button",
			text: "再来一局",
			onclick: () => {
				playSound("enter");
				playAgain();
			},
		}),
		h("button.plus-btn", {
			type: "button",
			text: "返回大厅",
			onclick: () => {
				playSound("close");
				backToLobby();
			},
		}),
	]);
	outBar.querySelector(".plus-out-speed").classList.toggle("on", isFast());
	ui.arena.appendChild(outBar);
}

/** 每 0.9 秒来一次，字没变就不碰，免得白白触发排版 */
const putText = (el, text) => {
	if (el && el.textContent !== text) el.textContent = text;
};

function updateStatusBar() {
	if (!hud || document.hidden) return;
	if (document.querySelector(".plus-lobby-overlay:not(.closing)")) return;
	const modeEl = hud.querySelector(".plus-bar-mode");
	const countEl = hud.querySelector(".plus-bar-members");
	const deckEl = hud.querySelector(".plus-bar-deck");
	const lobbyBtn = hud.querySelector(".plus-hud-lobby");
	if (lobbyBtn) lobbyBtn.hidden = !plusOn(lib, "lobby");
	const alive = game.players?.length || 0;
	const total = alive + (game.dead?.length || 0);
	putText(modeEl, modeTitle());
	putText(countEl, total ? `存活 ${alive}/${total}` : "");
	const pile = ui.cardPile?.childElementCount ?? 0;
	const round = game.roundNumber || 1;
	putText(deckEl, `牌堆 ${pile}  ·  第${round}轮`);
	// 自己阵亡后只剩观战：技能键、装备槽、托管都用不上了（plus-guide.css 收起它们并写明观战）
	const out = !!game.me?.classList.contains("dead");
	ui.arena.classList.toggle("plus-me-out", out);
	syncOutBar(out && !_status.over);
	const autoBtn = hud.querySelector(".plus-hud-auto");
	const over = !!_status.over;
	if (autoBtn && autoBtn.hidden !== (out || over)) autoBtn.hidden = out || over;
	const speedBtn = hud.querySelector(".plus-hud-speed");
	if (speedBtn && speedBtn.hidden !== over) speedBtn.hidden = over;
	const canSurrender = !!(_status.gameStarted && !_status.over && !out);
	const surrBtn = hud.querySelector(".plus-hud-surrender");
	if (surrBtn && surrBtn.hidden !== !canSurrender) surrBtn.hidden = !canSurrender;
	const pauseBtn = hud.querySelector(".plus-hud-pause");
	if (pauseBtn && pauseBtn.hidden !== !!_status.over) pauseBtn.hidden = !!_status.over;
	if (_status.over && pauseLayer) closePauseOverlay({ resume: false });
}

export function syncHudControls() {
	updateAutoState();
}

function updateAutoState() {
	if (!hud) return;
	hud.querySelector(".plus-hud-auto")?.classList.toggle("on", !!_status.auto);
	hud.querySelector(".plus-hud-speed")?.classList.toggle("on", isFast());
	outBar?.querySelector(".plus-out-speed")?.classList.toggle("on", isFast());
	const chip = hud.querySelector(".plus-hud-counter");
	if (chip) chip.hidden = !ui.deckMonitor || !lib.config.show_deckMonitor || !!_status.connectMode;
	updatePauseButton();
	updateStatusBar();
}

function buildHud() {
	if (hud || !ui.arena) return;
	hud = h("div.plus-hud.plus-official-topbar", null, [
		h("div.plus-bar-left", null, [h("span.plus-bar-mode", { text: modeTitle() }), h("span.plus-bar-sep", { text: "|" }), h("span.plus-bar-members")]),
		h("div.plus-bar-right", null, [
			h("span.plus-bar-deck", { text: "牌堆 161  ·  第1轮" }),
			h("span.plus-bar-sep", { text: "|" }),
			h("button.plus-hud-chip.plus-hud-counter", {
				type: "button",
				title: "记牌器",
				text: "记牌器",
				onclick: () => {
					const counter = ui.deckMonitor || [...document.querySelectorAll("#system > div > div")].find(node => node.textContent.trim() === "记牌器");
					if (counter) pressSystemButton(counter);
				},
			}),
			h("button.plus-hud-chip.plus-hud-pause", {
				type: "button",
				title: "暂停当前对局",
				text: "暂停",
				onclick: () => openPauseOverlay(),
			}),
			h("button.plus-hud-chip.plus-hud-auto", {
				type: "button",
				title: "开启 / 取消托管",
				text: "托管",
				onclick: () => {
					playSound("tick");
					ui.click.auto?.();
					setTimeout(updateAutoState, 50);
				},
			}),
			h("button.plus-hud-chip.plus-hud-speed", {
				type: "button",
				title: "倍速：别人的回合一晃就过，再点恢复原来的节奏",
				text: "倍速",
				onclick: () => {
					playSound(toggleFast() ? "on" : "off");
					updateAutoState();
				},
			}),
			h("button.plus-hud-chip.plus-hud-surrender", {
				type: "button",
				hidden: !(_status.gameStarted && !_status.over),
				title: "认输并提前结束本局",
				text: "认输",
				onclick: () => promptSurrender(),
			}),
			h("button.plus-hud-chip.plus-hud-settings", {
				type: "button",
				title: "系统设置（打开时牌局暂停）",
				text: "设置",
				onclick: () => openSettings(),
			}),
			h("button.plus-hud-chip.plus-hud-lobby", {
				type: "button",
				hidden: !plusOn(lib, "lobby"),
				title: "返回十周年大厅",
				text: "返回大厅",
				onclick: async () => {
					playSound("tick");
					const inGame = _status.gameStarted && !_status.over;
					const ok = await confirmBox(inGame ? "确定离开本局，返回<b>十周年大厅</b>吗？<br><small>本局进度不会保存</small>" : "返回<b>十周年大厅</b>？");
					if (ok) {
						closePauseOverlay({ resume: false });
						backToLobby();
					}
				},
			}),
		]),
	]);
	ui.window.appendChild(hud);
	watchNativeButtons();
	autoObserver = new MutationObserver(updateAutoState);
	autoObserver.observe(ui.arena, { attributes: true, attributeFilter: ["class"] });
	clearInterval(statusTimer);
	statusTimer = setInterval(updateStatusBar, 900);
	updateAutoState();
}

function destroyHud() {
	closePauseOverlay({ resume: true });
	clearInterval(statusTimer);
	statusTimer = 0;
	autoObserver?.disconnect();
	autoObserver = null;
	nativeObserver?.disconnect();
	nativeObserver = null;
	hud?.remove();
	hud = null;
}

/** 座次卡装饰层与稀有度标记（势力条的环按稀有度分金、银、素三档） */
function dressSeat(player) {
	const name = player?.name1 || player?.name;
	decorateSeat(player, name ? rarityOf(name) : "");
}

function installSeatHook() {
	if (seatHookInstalled) return;
	seatHookInstalled = true;
	const proto = lib.element.Player.prototype;
	proto.inits = [...(proto.inits || []), dressSeat];
	game.players?.forEach(dressSeat);
}

export function setHudEnabled(enabled) {
	document.body.classList.toggle("dui-plus-hud", enabled);
	if (!ui.arena) return;
	if (enabled) buildHud();
	else destroyHud();
	updateSeatScale();
}

export function setupHud() {
	installSeatHook();
	setupSeat();
	setHudEnabled(lib.config[PLUS_KEYS.hud] !== false);
}
