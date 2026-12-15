/**
 * @fileoverview 局内十周年 HUD
 * @description
 * - 本体顶栏（#system）改为透明且不可点（保留布局，弹窗仍能以原按钮定位），功能全部收进右上角暗金折叠菜单；
 * - 右上角只留：记牌器浮标、托管小标、折叠菜单、返回大厅；牌堆剩余与轮次沿用十周年UI左上角牌匾；
 * - 座次卡：每名角色挂一个只做合成动画的装饰层（势力金属边、稀有度斜扫流光），由 CSS 控制。
 */
import { lib, game, ui, _status } from "noname";
import { h, confirmBox } from "./dom.js";
import { playSound } from "./audio.js";
import { backToLobby } from "./lobby/host.js";
import { PLUS_KEYS, plusOn } from "./keys.js";
import { rarityOf } from "./roster.js";

/** 本体顶栏按钮的友好名称 */
/** 本体顶栏按钮在折叠菜单里的叫法（贴近官方用词） */
const LABELS = { "♫": "背景音乐", 选项: "游戏设置", 暂停: "暂停对局", 牌堆: "查看牌堆" };
/** 右上角已有独立小标的按钮，菜单里不再重复 */
const SKIP = new Set(["托管", "记牌器"]);
/** 偏调试的本体功能，收在菜单底部的「更多工具」小字区 */
const TOOLS = new Set(["关闭其他扩展", "重来"]);

let hud = null;
let menu = null;
let autoObserver = null;
let nativeObserver = null;
let seatHookInstalled = false;
let seatScaleInstalled = false;

/** 十周年UI 皮肤自带的圆形「菜单」「?」按钮（直接挂在 body 下的 img），开启 HUD 时隐藏，功能并入折叠菜单 */
const NATIVE_BUTTONS = [
	{ key: "menu", match: /\/CD\/(new_)?button3\.png/ },
	{ key: "help", match: /\/CD\/(new_)?wenhao\.png/ },
];

function nativeButton(key) {
	const rule = NATIVE_BUTTONS.find(item => item.key === key);
	return [...document.querySelectorAll("body > img")].find(img => rule.match.test(img.src));
}

/** 给原版圆形按钮打标记；十周年皮肤的「菜单」是图片 + 紧随其后的透明点击层，一并标记 */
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

/** 触发原版圆形按钮（它们用 onclick 绑定；十周年皮肤绑在后面的透明层上） */
function pressNative(key) {
	const img = nativeButton(key);
	if (!img) return false;
	const next = img.nextElementSibling;
	const target = typeof img.onclick === "function" ? img : next?.classList.contains("plus-native-hidden") ? next : img;
	target.click();
	return true;
}

/** 触发本体顶栏按钮（兼容触屏模式的 touchend 监听） */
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
	setTimeout(() => node.remove(), 200);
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
	playSound("swish");
	const items = [];
	const tools = [];
	for (const node of systemButtons()) {
		const text = node.textContent.trim();
		if (SKIP.has(text)) continue;
		const isTool = TOOLS.has(text);
		(isTool ? tools : items).push(
			h(`button.plus-hud-item${isTool ? ".tool" : ""}${node.classList.contains("glow") ? ".on" : ""}`, {
				text: LABELS[text] || text,
				onclick: () => {
					closeMenu();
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
	const rect = anchor.getBoundingClientRect();
	menu.style.top = `${rect.bottom + 6}px`;
	menu.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
	requestAnimationFrame(() => menu?.classList.add("open"));
	document.addEventListener("pointerdown", outside, true);
}

function updateAutoState() {
	if (!hud) return;
	hud.querySelector(".plus-hud-auto")?.classList.toggle("on", !!_status.auto);
	const chip = hud.querySelector(".plus-hud-counter");
	// 本体在 arenaReady 里才显示记牌器按钮，比 HUD 晚一步，所以按配置判断而不是看按钮当前是否可见
	if (chip) chip.hidden = !ui.deckMonitor || !lib.config.show_deckMonitor || !!_status.connectMode;
}

function buildHud() {
	if (hud || !ui.arena) return;
	hud = h("div.plus-hud", null, [
		h("button.plus-hud-chip.plus-hud-counter", {
			title: "记牌器",
			html: "<i>记</i>记牌器",
			onclick: () => {
				const counter = ui.deckMonitor || [...document.querySelectorAll("#system > div > div")].find(node => node.textContent.trim() === "记牌器");
				if (counter) pressSystemButton(counter);
			},
		}),
		h("button.plus-hud-chip.plus-hud-auto", {
			title: "托管",
			html: "<i>托</i>托管",
			onclick: () => {
				playSound("tick");
				ui.click.auto?.();
				setTimeout(updateAutoState, 50);
			},
		}),
		h("button.plus-hud-chip.plus-hud-fold", {
			title: "更多功能",
			html: "<i>≡</i>菜单",
			onclick: e => openMenu(e.currentTarget),
		}),
		plusOn(lib, "lobby")
			? h("button.plus-hud-chip.plus-hud-lobby", {
					title: "返回十周年大厅",
					html: "<i>殿</i>返回大厅",
					onclick: async () => {
						playSound("tick");
						const inGame = _status.gameStarted && !_status.over;
						const ok = await confirmBox(inGame ? "确定离开本局，返回<b>十周年大厅</b>吗？<br><small>本局进度不会保存</small>" : "返回<b>十周年大厅</b>？");
						if (ok) backToLobby();
					},
				})
			: null,
	]);
	ui.window.appendChild(hud);
	watchNativeButtons();
	autoObserver = new MutationObserver(updateAutoState);
	autoObserver.observe(ui.arena, { attributes: true, attributeFilter: ["class"] });
	updateAutoState();
}

function destroyHud() {
	closeMenu();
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
	// 势力配色由 CSS 通过十周年UI自己的 .camp-wrap[data-camp] 兄弟选择器取得，换势力时自动跟随
	if (name) player.dataset.plusRarity = rarityOf(name);
	if (!player.querySelector(":scope > .plus-seat-fx")) player.appendChild(h("div.plus-seat-fx"));
}

function installSeatHook() {
	if (seatHookInstalled) return;
	seatHookInstalled = true;
	const proto = lib.element.Player.prototype;
	proto.inits = [...(proto.inits || []), decorateSeat];
	game.players?.forEach(decorateSeat);
}

/* ---------------- 座次自适应缩放 ---------------- */
/** 新版布局顶排相邻两座的中心距（占牌桌宽度的比例），见十周年UI decadeLayout.css */
const TOP_SPACING = { 5: 0.3, 6: 0.22, 7: 0.168, 8: 0.14 };
/** 顶排最左一座的中心位置（占牌桌宽度比例） */
const TOP_FIRST = { 5: 0.35, 6: 0.28, 7: 0.248, 8: 0.22 };
const SEAT_W = 130; // 座次卡实际宽度
const CAMP_OUT = 19; // 左侧竖排名字/势力条伸出卡外的宽度
const SEAT_GAP = 14; // 相邻两座之间至少留的空隙

/**
 * 按牌桌实际宽度算座次缩放：顶排相邻两座不重叠、最左一座不撞侧边座位。
 * 只在窗口尺寸或人数变化时读一次牌桌尺寸，不逐帧读取布局。
 */
function updateSeatScale() {
	const arena = ui.arena;
	if (!arena) return;
	const count = Number(arena.dataset.number);
	const spacing = TOP_SPACING[count];
	let scale = 1;
	if (spacing && arena.dataset.layout === "nova" && document.body.classList.contains("dui-plus-hud")) {
		const width = arena.offsetWidth;
		const byGap = (spacing * width) / (SEAT_W + CAMP_OUT + SEAT_GAP);
		// 侧边座位右缘 25 + 130s，顶排最左一座左缘 first·W − (65 + 19)s，两者至少隔 8px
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

/**
 * 开关局内 HUD
 * @param {boolean} enabled
 */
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
