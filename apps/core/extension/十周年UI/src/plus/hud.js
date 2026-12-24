/**
 * @fileoverview 局内十周年官方风格 HUD
 * @description
 * - 对照官方《三国杀十周年》4K 实机牌桌：顶部采用通栏 32px 极细深褐状态条；
 * - 左侧显示当前模式与在场人数，右侧集成「帮助 ?」「牌堆数 / 轮次」「记牌器」「托管」「菜单」「返回大厅」；
 * - 本体顶栏（#system）与原版圆形按钮均收纳隐藏，绝不遮挡牌桌座次。
 */
import { lib, game, ui, _status } from "noname";
import { h, confirmBox } from "./dom.js";
import { playSound } from "./audio.js";
import { backToLobby } from "./lobby/host.js";
import { PLUS_KEYS, plusOn } from "./keys.js";
import { rarityOf } from "./roster.js";
import { getRoom } from "./store.js";

/** 本体顶栏按钮在折叠菜单里的叫法（贴近官方用词） */
const LABELS = { "♫": "背景音乐", 选项: "系统设置", 暂停: "暂停对局", 牌堆: "查看牌堆" };
/** 顶栏已有独立按钮的项，菜单里不再重复 */
const SKIP = new Set(["托管", "记牌器"]);
/** 偏调试的本体功能，收在菜单底部的「更多工具」小字区 */
const TOOLS = new Set(["关闭其他扩展", "重来"]);

let hud = null;
let menu = null;
let autoObserver = null;
let nativeObserver = null;
let statusTimer = 0;
let seatHookInstalled = false;
let seatScaleInstalled = false;

/** 十周年UI 皮肤自带的圆形「菜单」「?」按钮（直接挂在 body 下的 img），开启 HUD 时隐藏 */
const NATIVE_BUTTONS = [
	{ key: "menu", match: /\/CD\/(new_)?button3\.png/ },
	{ key: "help", match: /\/CD\/(new_)?wenhao\.png/ },
];

function nativeButton(key) {
	const rule = NATIVE_BUTTONS.find(item => item.key === key);
	return [...document.querySelectorAll("body > img")].find(img => rule.match.test(img.src));
}

function markNativeButtons() {
	for (const img of document.querySelectorAll("body > img:not(.plus-native-hidden)")) {
		const rule = NATIVE_BUTTONS.find(item => item.match.test(img.src));
		if (!rule) continue;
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

function pressNative(key) {
	const img = nativeButton(key);
	if (!img) return false;
	const next = img.nextElementSibling;
	const target = typeof img.onclick === "function" ? img : next?.classList.contains("plus-native-hidden") ? next : img;
	target.click();
	return true;
}

function pressSystemButton(node) {
	if (lib.config.touchscreen) node.dispatchEvent(new Event("touchend", { bubbles: true }));
	else node.click();
}

function systemButtons() {
	return [...document.querySelectorAll("#system > div > div")].filter(node => !node.classList.contains("hidden") && node.textContent.trim() && getComputedStyle(node).display !== "none");
}

function closeMenu() {
	if (!menu) return;
	menu.classList.remove("open");
	const node = menu;
	menu = null;
	setTimeout(() => node.remove(), 180);
	document.removeEventListener("pointerdown", outside, true);
}

function outside(e) {
	if (menu && !menu.contains(e.target) && !e.target.closest(".plus-hud-fold")) closeMenu();
}

function openMenu(anchor) {
	if (menu) {
		closeMenu();
		return;
	}
	playSound("open");
	const items = [];
	const tools = [];
	for (const node of systemButtons()) {
		const text = node.textContent.trim();
		if (SKIP.has(text)) continue;
		const isTool = TOOLS.has(text);
		// 本体「选项」改为打开十周年系统设置中心（中心里仍可进入引擎原生菜单）
		const isOptions = text === "选项";
		(isTool ? tools : items).push(
			h(`button.plus-hud-item${isTool ? ".tool" : ""}${node.classList.contains("glow") ? ".on" : ""}`, {
				text: LABELS[text] || text,
				onclick: async () => {
					closeMenu();
					if (isOptions) {
						const { openSystemCenter } = await import("./lobby/systemCenter.js");
						openSystemCenter({ context: "game", openNative: () => pressSystemButton(node) });
						return;
					}
					pressSystemButton(node);
				},
			})
		);
	}
	const extras = [];
	if (nativeButton("help") && ["identity", "doudizhu", "versus", "guozhan"].includes(lib.config.mode)) {
		extras.push(
			h("button.plus-hud-item", {
				text: "身份说明",
				onclick: () => {
					closeMenu();
					pressNative("help");
				},
			})
		);
	}
	if (nativeButton("menu")) {
		tools.push(
			h("button.plus-hud-item.tool", {
				text: "十周年UI 菜单",
				title: "原版圆形菜单：设置、离开、换背景、投降、托管",
				onclick: () => {
					closeMenu();
					pressNative("menu");
				},
			})
		);
	}
	menu = h("div.plus-hud-menu", null, [
		...items,
		...extras,
		...(tools.length ? [h("div.plus-hud-sep"), h("div.plus-hud-label", { text: "更多工具" }), ...tools] : []),
		h("div.plus-hud-sep"),
		h("button.plus-hud-item.gold", {
			text: "体验设置",
			onclick: async () => {
				closeMenu();
				const { openSettingsLayer } = await import("./lobby/inGameSettings.js");
				openSettingsLayer();
			},
		}),
	]);
	document.body.appendChild(menu);
	const zoom = game.documentZoom || 1;
	const rect = anchor.getBoundingClientRect();
	menu.style.top = `${Math.round(rect.bottom / zoom + 6)}px`;
	menu.style.right = `${Math.max(8, Math.round((window.innerWidth - rect.right) / zoom))}px`;
	requestAnimationFrame(() => menu?.classList.add("open"));
	document.addEventListener("pointerdown", outside, true);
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
	if (mode === "identity") {
		const total = (game.players?.length || 0) + (game.dead?.length || 0) || Number(lib.config.mode_config?.identity?.player_number) || 8;
		return `经典身份 · ${CN_COUNT[total] || `${total}人`}军争`;
	}
	return lib.translate?.[`${mode}_mode`] || "经典模式";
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
	const autoBtn = hud.querySelector(".plus-hud-auto");
	if (autoBtn && autoBtn.hidden !== out) autoBtn.hidden = out;
}

function updateAutoState() {
	if (!hud) return;
	hud.querySelector(".plus-hud-auto")?.classList.toggle("on", !!_status.auto);
	const chip = hud.querySelector(".plus-hud-counter");
	if (chip) chip.hidden = !ui.deckMonitor || !lib.config.show_deckMonitor || !!_status.connectMode;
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
			h("button.plus-hud-chip.plus-hud-fold", {
				type: "button",
				title: "游戏菜单与设置",
				text: "菜单 ▾",
				onclick: e => openMenu(e.currentTarget),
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
					if (ok) backToLobby();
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
	closeMenu();
	clearInterval(statusTimer);
	statusTimer = 0;
	autoObserver?.disconnect();
	autoObserver = null;
	nativeObserver?.disconnect();
	nativeObserver = null;
	hud?.remove();
	hud = null;
}

/** 座次卡装饰层（追加在最后，便于用兄弟选择器读取势力）与稀有度标记 */
function decorateSeat(player) {
	if (!player || !player.classList?.contains("player")) return;
	const name = player.name1 || player.name;
	if (name) player.dataset.plusRarity = rarityOf(name);
	if (!player.querySelector(":scope > .plus-seat-fx")) player.appendChild(h("div.plus-seat-fx"));
	// 选目标反馈层：可选目标四角金色括框、已选目标朱红准星（不裁切，可略超出卡面）
	if (!player.querySelector(":scope > .plus-seat-aim")) player.appendChild(h("div.plus-seat-aim"));
	// 别人出牌 / 弃牌阶段，计时细条下面的一行小字（plus-guide.css 按十周年UI 的 .playertip / .playertipQP 决定写什么）
	if (!player.querySelector(":scope > .plus-seat-state")) player.appendChild(h("div.plus-seat-state"));
}

function installSeatHook() {
	if (seatHookInstalled) return;
	seatHookInstalled = true;
	const proto = lib.element.Player.prototype;
	proto.inits = [...(proto.inits || []), decorateSeat];
	game.players?.forEach(decorateSeat);
}

/* ---------------- 座次自适应缩放 ---------------- */
const TOP_SPACING = { 5: 0.3, 6: 0.22, 7: 0.168, 8: 0.14 };
const TOP_FIRST = { 5: 0.35, 6: 0.28, 7: 0.248, 8: 0.22 };
const SEAT_W = 130;
const CAMP_OUT = 19;
const SEAT_GAP = 14;

function updateSeatScale() {
	const arena = ui.arena;
	if (!arena) return;
	const count = Number(arena.dataset.number);
	const spacing = TOP_SPACING[count];
	let scale = 1;
	if (spacing && arena.dataset.layout === "nova" && document.body.classList.contains("dui-plus-hud")) {
		const width = arena.offsetWidth;
		const byGap = (spacing * width) / (SEAT_W + CAMP_OUT + SEAT_GAP);
		const bySide = (TOP_FIRST[count] * width - 33) / (SEAT_W + SEAT_W / 2 + CAMP_OUT);
		scale = Math.max(0.7, Math.min(1, byGap, bySide));
	}
	scale = Math.round(scale * 100) / 100;
	if (arena.style.getPropertyValue("--plus-seat-scale") !== String(scale)) arena.style.setProperty("--plus-seat-scale", String(scale));
	arena.classList.toggle("plus-seat-scaled", scale < 1);
}

function installSeatScale() {
	if (seatScaleInstalled || !ui.arena) return;
	seatScaleInstalled = true;
	let timer = 0;
	const schedule = () => {
		clearTimeout(timer);
		timer = setTimeout(updateSeatScale, 120);
	};
	window.addEventListener("resize", schedule);
	lib.onresize?.push?.(schedule);
	new MutationObserver(schedule).observe(ui.arena, { attributes: true, attributeFilter: ["data-number", "data-layout"] });
	updateSeatScale();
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
	installSeatScale();
	setHudEnabled(lib.config[PLUS_KEYS.hud] !== false);
}
