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
const LABELS = { "♫": "背景音乐" };

let hud = null;
let menu = null;
let autoObserver = null;
let seatHookInstalled = false;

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
	const items = systemButtons().map(node => {
		const text = node.textContent.trim();
		return h(`button.plus-hud-item${node.classList.contains("glow") ? ".on" : ""}`, {
			text: LABELS[text] || text,
			onclick: () => {
				closeMenu();
				pressSystemButton(node);
			},
		});
	});
	menu = h("div.plus-hud-menu", null, [
		...items,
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
	if (chip) chip.hidden = !systemButtons().some(node => node.textContent.trim() === "记牌器");
}

function buildHud() {
	if (hud || !ui.arena) return;
	hud = h("div.plus-hud", null, [
		h("button.plus-hud-chip.plus-hud-counter", {
			title: "记牌器",
			html: "<i>记</i>记牌器",
			onclick: () => {
				const counter = [...document.querySelectorAll("#system > div > div")].find(node => node.textContent.trim() === "记牌器");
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
	autoObserver = new MutationObserver(updateAutoState);
	autoObserver.observe(ui.arena, { attributes: true, attributeFilter: ["class"] });
	updateAutoState();
}

function destroyHud() {
	closeMenu();
	autoObserver?.disconnect();
	autoObserver = null;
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

/**
 * 开关局内 HUD
 * @param {boolean} enabled
 */
export function setHudEnabled(enabled) {
	document.body.classList.toggle("dui-plus-hud", enabled);
	if (!ui.arena) return;
	if (enabled) buildHud();
	else destroyHud();
}

export function setupHud() {
	installSeatHook();
	setHudEnabled(lib.config[PLUS_KEYS.hud] !== false);
}
