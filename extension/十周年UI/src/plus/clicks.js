/**
 * @fileoverview 点按发声：点到什么响什么，同一下只响一声
 * @description
 * 十周年UI 原来按“按在哪种元素上”发声：确定、取消、结束回合、灰着的按钮都是同一声，点不能用的牌和点能用的牌也一样响，
 * 而放回手牌、指定目标又没有声音。这里换成按结果发声：
 * - 操作键：松手那一刻按它是什么来响（确定 / 取消 / 结束回合 / 灰的一声闷响）；
 * - 选牌、选将、选人：看本体这一轮检查完以后，已选的多了还是少了；没选上的由 feedback.js 说明原因并闷响；
 * - 大厅、设置里的按钮各自报名字，忘了报的统一补一声轻叩。
 * 设置里关掉定制音效时，十周年UI 原来的点击音照旧。
 */
import { lib, game, ui, _status } from "noname";
import { playSound, preloadSamples, soundedSince, soundOn, unlockAudioOnGesture } from "./audio.js";
import { setupPress } from "./press.js";

/** 选择有变化时，多近的一次操作才算是玩家自己点出来的 */
const HAND_MS = 420;
/** 按下操作键以后，本体会把选着的都清掉，那不是玩家在放回去 */
const SETTLE_MS = 350;
/** 本体菜单和各种自绘面板里能点的东西 */
const TAPPABLE = "button, a, label, summary, [role=button], .menubutton, .menu > .config, .plus-sys-bg, #window > .menu-container .menu-tab > div, #system > div > div";

let installed = false;
/** 最近一次按键或点按的时刻 */
let touchedAt = -1e4;
let settledAt = -1e4;
/** 上一次检查时选着什么 */
let last = { event: null, cards: [], buttons: [], targets: [] };

const now = () => performance.now();

/* ---------------- 操作键 ---------------- */

/** 牌桌底部的操作键该响哪一声 */
function keySound(node) {
	if (node.classList.contains("disabled") && !node.classList.contains("plus-cancel-deselect")) return "deny";
	const { ok, cancel } = ui.confirm?.node ?? {};
	if (node.classList.contains("plus-hint-key")) return "tab";
	if (/结束/.test(node.textContent)) return "endturn";
	if (node === cancel || /^cancel2?$/.test(String(node.link)) || node.textContent.trim() === "取消") return "cancel";
	if (node === ok) return "confirm";
	return node.closest(".plus-bid") ? "press" : "confirm";
}

/** 按下操作键（鼠标、触屏、键盘都走这里） */
export function soundKey(node) {
	if (!node) return;
	settledAt = now();
	playSound(keySound(node));
}

let pressed = null;
const keyAt = target => target?.closest?.("#dui-controls .control > div, #arena > .dialog .control > div") ?? null;

function onDown(e) {
	touchedAt = now();
	pressed = e.button ? null : keyAt(e.target);
}

function onUp(e) {
	touchedAt = now();
	const key = pressed;
	pressed = null;
	if (key && keyAt(e.target) === key) soundKey(key);
}

/* ---------------- 选牌、选人 ---------------- */

const fresh = (list, before) => list.some(node => !before.includes(node));

function onChecked() {
	const event = _status.event;
	const next = { event, cards: [...ui.selected.cards], buttons: [...ui.selected.buttons], targets: [...ui.selected.targets] };
	const before = last;
	last = next;
	if (before.event !== event || !event?.isMine?.() || _status.auto) return;
	const time = now();
	if (time - touchedAt > HAND_MS || time - settledAt < SETTLE_MS) return;
	if (fresh(next.cards, before.cards) || fresh(next.buttons, before.buttons)) playSound("card");
	else if (fresh(next.targets, before.targets)) playSound("aim");
	else if (next.cards.length < before.cards.length || next.buttons.length < before.buttons.length || next.targets.length < before.targets.length) playSound("drop");
}

/* ---------------- 其余按钮：没报名字的补一声 ---------------- */

function onClick(e) {
	if (!e.isTrusted) return;
	const node = e.target?.closest?.(TAPPABLE);
	if (!node || node.closest("#arena .control")) return;
	const since = now() - 30;
	const dead = node.disabled || node.classList.contains("disabled");
	setTimeout(() => !soundedSince(since) && playSound(dead ? "deny" : "tap"));
}

/* ---------------- 安装 ---------------- */

/** 十周年UI 原来的点击音：定制音效关着才让它响 */
function gateOldClicks() {
	const old = game._decadeUI_uiClickAudioHandler;
	if (typeof old !== "function" || old._plusGated) return;
	const gated = e => {
		if (!soundOn()) old(e);
	};
	gated._plusGated = true;
	document.body.removeEventListener("pointerdown", old, { capture: true });
	document.body.addEventListener("pointerdown", gated, { capture: true, passive: true });
	game._decadeUI_uiClickAudioHandler = gated;
}

/** 大厅比牌桌先出来，这部分在扩展载入时就装上 */
export function setupClicks() {
	if (installed) return;
	installed = true;
	unlockAudioOnGesture();
	setupPress();
	window.addEventListener("pointerdown", onDown, true);
	window.addEventListener("pointerup", onUp, true);
	window.addEventListener("click", onClick, true);
	window.addEventListener("keydown", () => (touchedAt = now()), true);
}

/** 牌桌建好以后：接管十周年UI 的点击音，盯住选了什么 */
export function setupTableClicks() {
	gateOldClicks();
	(window.requestIdleCallback ?? setTimeout)(preloadSamples);
	// 一次点按里本体可能先 uncheck 再 check，等这一轮都做完再看结果
	let queued = false;
	const later = () => {
		if (queued) return;
		queued = true;
		queueMicrotask(() => {
			queued = false;
			onChecked();
		});
	};
	lib.hooks?.checkEnd?.push(function plusClicks_checkEnd() {
		later();
	});
	lib.hooks?.uncheckEnd?.push(function plusClicks_uncheckEnd() {
		later();
	});
}
