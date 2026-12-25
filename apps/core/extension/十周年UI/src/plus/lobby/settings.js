/**
 * @fileoverview 设置：大厅和牌桌共用的唯一一个设置窗口
 * @description
 * 只留正常打牌会去动的十来项，分三页，每页一屏看完：
 *   1) 声音画面：音乐、音效、武将语音、打击特效、界面大小、全屏；
 *   2) 桌面外观：牌桌背景、牌面、卡背，全部看图直接点；
 *   3) 对局操作：出牌节奏、自动确认、双击出牌、自动整理、左右手、精选将池、自由选将。
 * 模块总开关、手牌细项、帧率这类只用来排查问题的项，留在本体菜单的「扩展 → 十周年UI → 十周年体验增强」里；
 * 本体菜单不再摆在外面，连点五下左下角「十周年定制版」才打开。
 * 每一项都直接写本体或扩展自己的配置键（game.saveConfig），改完即时生效并自动保存。
 * × / 点遮罩 / Esc 关闭；局内打开时 game.pause2() 暂停牌局，关闭时恢复。
 */
import { lib, game, ui, get, _status } from "noname";
import { h, toast, confirmBox } from "../dom.js";
import { PLUS_KEYS } from "../keys.js";
import { FX_LEVELS, fxLevel, getToggle, setToggle, setFxLevel } from "../toggles.js";
import { applyPresets } from "../presets.js";
import { GOLD_BACK, cardBackStyle, noteCardBack } from "../cardFace.js";
import { playSound } from "../audio.js";
import { onRightLayoutClick } from "../../config/handlers/appearance-handlers.js";
import { onCardPrettifyClick } from "../../config/handlers/card-handlers.js";
import { getAllCardSkinPresets } from "../../config/utils.js";

const POOL_EXT = "十周年神仙精选";
const POOL_KEY = `extension_${POOL_EXT}_pool`;

/** 出牌节奏：本体有六档，这里合成四档；存档里是别的档时亮最接近的那个 */
const SPEEDS = [
	["slow", "慢", ["vslow"]],
	["mid", "标准", []],
	["fast", "快", ["vfast"]],
	["vvfast", "极速", []],
];
const ZOOMS = [80, 90, 100, 110, 120];
const FREE_CHOOSE_MODES = ["identity", "doudizhu", "versus"];
/** 适合当牌桌的背景（本体其余的是动漫图和商标图，压不住牌） */
const BACKGROUNDS = ["ol_bg", "shengshi_bg", "taoyuan_bg", "zhulin_bg", "xinsha_bg", "huangtian_bg", "zhanhuo_bg", "zhanyun_bg"];
/** 牌面样式：十周年UI 自带的几套，换成看得懂的短名字 */
const CARD_FACES = { online: "水墨", decade: "经典", caise: "彩墨", gold: "金边" };
/** 本体自带的卡背 */
const CARD_BACKS = {
	liusha: "流沙",
	official: "原版",
	feicheng: "废城",
	ol: "手杀",
};
/** 连点几下「十周年定制版」打开本体菜单 */
const NATIVE_TAPS = 5;

let active = null;

/* ---------------- 小控件 ---------------- */

function sw(on, onChange) {
	const node = h(`button.plus-sys-switch${on ? ".on" : ""}`, {
		type: "button",
		role: "switch",
		"aria-checked": on ? "true" : "false",
		onclick: () => {
			const next = !node.classList.contains("on");
			node.classList.toggle("on", next);
			node.setAttribute("aria-checked", next ? "true" : "false");
			playSound("tick");
			onChange(next);
		},
	});
	return node;
}

function seg(options, value, onChange) {
	const wrap = h("div.plus-sys-seg", { role: "radiogroup" });
	for (const [key, label] of options) {
		wrap.appendChild(
			h(`button${String(key) === String(value) ? ".on" : ""}`, {
				type: "button",
				role: "radio",
				text: label,
				onclick: e => {
					if (e.currentTarget.classList.contains("on")) return;
					for (const b of wrap.children) b.classList.toggle("on", b === e.currentTarget);
					playSound("tab");
					onChange(key);
				},
			})
		);
	}
	return wrap;
}

/** 0~8 档音量滑块，拖到最左就是关；拖动时实时生效，松手后保存 */
function slider(value, { onInput, onCommit }) {
	const input = h("input.plus-sys-range", {
		type: "range",
		min: "0",
		max: "8",
		step: "1",
		value: String(value),
	});
	const num = h("span.plus-sys-range-num");
	const paint = () => {
		input.style.setProperty("--fill", `${(Number(input.value) / 8) * 100}%`);
		num.textContent = Number(input.value) ? input.value : "关";
	};
	input.addEventListener("input", () => {
		paint();
		onInput?.(Number(input.value));
	});
	input.addEventListener("change", () => onCommit(Number(input.value)));
	paint();
	return h("div.plus-sys-slider", null, [input, num]);
}

/** 一行设置：左边名字（必要时一句小字），右边控件 */
const row = (name, control, hint) => h("div.plus-sys-row", null, [h("div.plus-sys-label", null, [h("b", { text: name }), hint ? h("small", { text: hint }) : null]), h("div.plus-sys-ctrl", null, [control])]);

const block = (name, node) => h("section.plus-sys-block", null, [h("h3", { text: name }), node]);

/* ---------------- 声音画面 ---------------- */

const musicOn = () => lib.config.background_music !== "music_off";

function setMusic(on) {
	if (on === musicOn()) return;
	if (on) {
		const last = lib.config[PLUS_KEYS.lastMusic];
		game.saveConfig("background_music", last && last !== "music_off" ? last : "music_default");
	} else {
		if (lib.config.background_music) game.saveConfig(PLUS_KEYS.lastMusic, lib.config.background_music);
		game.saveConfig("background_music", "music_off");
	}
	game.playBackgroundMusic?.();
}

function commitMusic(value) {
	if (value) game.saveConfig("volumn_background", value);
	setMusic(value > 0);
	if (ui.backgroundMusic) ui.backgroundMusic.volume = value / 8;
}

function commitAudio(value) {
	game.saveConfig("background_audio", value > 0);
	if (!value) return;
	game.saveConfig("volumn_audio", value);
	// 界面点击音以前能单独关；现在跟着这一条走
	if (!getToggle("sound")) setToggle("sound", true);
	playSound("tick");
}

const volume = (on, key) => (on ? Number(lib.config[key] ?? 8) : 0);

function applyZoom(percent) {
	const value = Number(percent);
	if (!Number.isFinite(value)) return;
	game.documentZoom = ((game.deviceZoom || 1) * value) / 100;
	ui.updatez?.();
	if (Array.isArray(lib.onresize)) lib.onresize.forEach(fn => typeof fn === "function" && fn());
	game.saveConfig("ui_zoom", `${value}%`);
}

function setFullscreen(on) {
	const refuse = () => toast("浏览器拒绝了全屏请求", { type: "warn" });
	if (on && !document.fullscreenElement) {
		if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(refuse);
		else refuse();
	} else if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}

function pageMedia() {
	return [
		row(
			"音乐",
			slider(volume(musicOn(), "volumn_background"), {
				onInput: v => ui.backgroundMusic && (ui.backgroundMusic.volume = v / 8),
				onCommit: commitMusic,
			})
		),
		row(
			"音效",
			slider(volume(lib.config.background_audio !== false, "volumn_audio"), {
				onCommit: commitAudio,
			})
		),
		row(
			"武将语音",
			sw(lib.config.background_speak !== false, on => game.saveConfig("background_speak", on))
		),
		row(
			"打击特效",
			seg(Object.entries(FX_LEVELS), fxLevel(), level => setFxLevel(level))
		),
		row(
			"界面大小",
			seg(
				ZOOMS.map(z => [z, `${z}%`]),
				Number.parseInt(lib.config.ui_zoom, 10) || 100,
				applyZoom
			)
		),
		row("全屏", sw(!!document.fullscreenElement, setFullscreen)),
	];
}

/* ---------------- 桌面外观 ---------------- */

/** 一张缩略图：点它就只亮它自己，再交给 onPick */
function thumb(strip, label, on, url, onPick) {
	const img = h("span.plus-sys-bg-img");
	const node = h(`button.plus-sys-bg${on ? ".on" : ""}${url ? "" : ".is-default"}`, { type: "button", title: label }, [img, h("span.plus-sys-bg-name", { text: label })]);
	if (url) img.style.backgroundImage = `url("${lib.assetURL}${url}")`;
	node.addEventListener("click", () => {
		if (node.classList.contains("on")) return;
		for (const b of strip.children) b.classList.toggle("on", b === node);
		playSound("tab");
		onPick();
	});
	strip.appendChild(node);
}

function backgroundPicker() {
	const items = lib.configMenu?.appearence?.config?.image_background?.item || {};
	const current = lib.config.image_background || "default";
	const keys = BACKGROUNDS.filter(key => key in items);
	// 在本体菜单里选了别的（或自己加的图），也列出来，免得哪张都不亮
	if (current in items && !keys.includes(current)) keys.splice(-1, 1, current);
	const grid = h("div.plus-sys-tables");
	for (const key of keys) {
		const label = String(get.plainText?.(String(items[key])) ?? items[key]);
		thumb(grid, label, key === current, /^(default|custom_|cdv_)/.test(key) ? "" : `image/background/${key}.jpg`, () => {
			game.saveConfig("image_background", key);
			game.saveConfig("image_background_random", false);
			lib.init.background?.();
			game.updateBackground?.();
		});
	}
	return grid;
}

/** 牌面：各拿自己的【杀】当样张；点选后手里、桌上的牌立刻换上 */
function cardFacePicker() {
	const strip = h("div.plus-sys-cards");
	const current = lib.config.extension_十周年UI_cardPrettify || "off";
	for (const { key, dir, label, extension } of getAllCardSkinPresets()) {
		// 不在名单里的（搞笑牌面、玩家自己放的）只有正在用时才列出来
		if (!CARD_FACES[key] && key !== current) continue;
		thumb(strip, CARD_FACES[key] || label, key === current, `extension/十周年UI/image/card-skins/${dir}/sha.${extension}`, () => onCardPrettifyClick(key));
	}
	return strip;
}

/** 卡背：「鎏金」是定制层自绘的，对应本体的「默认」；其余是本体自带的 */
function cardBackPicker() {
	const strip = h("div.plus-sys-cards");
	const option = lib.configMenu?.appearence?.config?.cardback_style;
	const gold = getToggle("theme");
	const current = cardBackStyle();
	for (const [key, label] of Object.entries({
		default: gold ? "鎏金" : "默认",
		...CARD_BACKS,
	}))
		thumb(strip, label, key === current, key === "default" ? gold && GOLD_BACK : `theme/style/cardback/image/${key}.png`, () => {
			option?.onclick?.(key);
			noteCardBack();
		});
	return strip;
}

const pageLook = () => [block("牌桌", backgroundPicker()), h("div.plus-sys-pair", null, [block("牌面", cardFacePicker()), block("卡背", cardBackPicker())])];

/* ---------------- 对局操作 ---------------- */

const poolInstalled = () => (lib.config.extensions || []).includes(POOL_EXT) && lib.config[`extension_${POOL_EXT}_enable`] !== false;
const freeChooseOn = () => FREE_CHOOSE_MODES.some(mode => (lib.config.mode_config?.[mode]?.free_choose ?? true) !== false);

function pagePlay(ctx) {
	const speed = lib.config.game_speed || "mid";
	const inRound = ctx.context !== "lobby" && _status.gameStarted && !_status.over;
	return [
		row(
			"出牌节奏",
			seg(
				SPEEDS.map(([key, label]) => [key, label]),
				SPEEDS.find(([key, , near]) => key === speed || near.includes(speed))?.[0] ?? "mid",
				v => game.saveConfig("game_speed", v)
			)
		),
		row(
			"自动确认",
			sw(lib.config.auto_confirm !== false, on => game.saveConfig("auto_confirm", on)),
			"只有一个目标可选时，点了目标就直接打出"
		),
		row(
			"双击出牌",
			sw(getToggle("dblPlay"), on => setToggle("dblPlay", on))
		),
		row(
			"摸牌后自动整理手牌",
			sw(getToggle("autoSort"), on => setToggle("autoSort", on))
		),
		row(
			"技能键位置",
			seg(
				[
					["off", "左边"],
					["on", "右边"],
				],
				lib.config.extension_十周年UI_rightLayout === "off" ? "off" : "on",
				async value => {
					const ok = await confirmBox(`把技能键换到<b>${value === "on" ? "右边" : "左边"}</b>要重新载入牌桌${inRound ? "，<br><small>本局进度不会保存</small>" : "。"}`, { ok: "立即切换" });
					if (ok) onRightLayoutClick(value);
					else active?.render("play");
				}
			)
		),
		poolInstalled()
			? row(
					"只出精选武将",
					sw(lib.config[POOL_KEY] !== false, on => (game.saveConfig(POOL_KEY, on), ctx.onChanged?.())),
					"武庙、冥、谋、威、乐与神将，下一局生效"
				)
			: null,
		row(
			"自由选将",
			sw(freeChooseOn(), on => FREE_CHOOSE_MODES.forEach(mode => game.saveConfig("free_choose", on, mode))),
			"选将时可以从全部武将里挑，下一局生效"
		),
	];
}

/** 窗口里摆出来的每一项都回到默认（左右手要重新载入牌桌，不动它） */
function restoreDefaults() {
	applyPresets({ force: true });
	lib.configMenu?.appearence?.config?.cardback_style?.onclick?.("default");
	noteCardBack();
	setMusic(true);
	for (const [key, value] of Object.entries({ volumn_background: 8, volumn_audio: 8, background_audio: true, background_speak: true, game_speed: "mid", auto_confirm: true })) game.saveConfig(key, value);
	if (ui.backgroundMusic) ui.backgroundMusic.volume = 1;
	if (Number.parseInt(lib.config.ui_zoom, 10) !== 100) applyZoom(100);
	if (poolInstalled()) game.saveConfig(POOL_KEY, true);
	for (const mode of FREE_CHOOSE_MODES) game.saveConfig("free_choose", true, mode);
}

/* ---------------- 外壳 ---------------- */

const TABS = [
	["media", "声音画面", pageMedia],
	["look", "桌面外观", pageLook],
	["play", "对局操作", pagePlay],
];
let lastTab = "media";

/**
 * 打开设置
 * @param {{ context?: "lobby"|"game", openNative?: Function, onClose?: Function, onChanged?: Function }} [ctx]
 */
export function openSettings(ctx = {}) {
	if (active) return active;
	const inGame = ctx.context !== "lobby";
	const pausedHere = inGame && !_status.paused2;
	if (pausedHere) game.pause2();
	playSound("open");

	const page = h("div.plus-sys-page");
	const tabs = h("nav.plus-sys-tabs", { role: "tablist" });
	const layer = h("div.plus-sys-layer", {
		dataset: { context: inGame ? "game" : "lobby" },
	});
	const close = () => {
		if (!active) return;
		active = null;
		window.removeEventListener("keydown", onKey, true);
		layer.classList.remove("shown");
		setTimeout(() => layer.remove(), 180);
		if (pausedHere && _status.paused2) game.resume2();
		ctx.onClose?.();
	};
	const dismiss = () => {
		playSound("close");
		close();
	};
	const onKey = e => {
		// 确认框在上面时先关确认框
		if (e.key !== "Escape" || document.querySelector(".plus-confirm-mask")) return;
		e.stopPropagation();
		e.preventDefault();
		dismiss();
	};
	const render = id => {
		lastTab = id;
		for (const btn of tabs.children) {
			const on = btn.dataset.tab === id;
			btn.classList.toggle("on", on);
			btn.setAttribute("aria-selected", on ? "true" : "false");
		}
		page.dataset.tab = id;
		page.replaceChildren(...TABS.find(([key]) => key === id)[2](ctx).filter(Boolean));
		page.scrollTop = 0;
	};
	for (const [id, name] of TABS) {
		tabs.appendChild(
			h("button.plus-sys-tab", {
				type: "button",
				role: "tab",
				dataset: { tab: id },
				text: name,
				onclick: () => {
					if (lastTab === id) return;
					playSound("tab");
					render(id);
				},
			})
		);
	}

	const restore = async () => {
		playSound("tick");
		if (!(await confirmBox("把所有设置<b>恢复成默认</b>？<br><small>战绩、欢乐豆和收藏的武将不受影响</small>", { ok: "恢复默认" }))) return;
		restoreDefaults();
		playSound("confirm");
		toast("已恢复默认设置", { type: "gold" });
		ctx.onChanged?.();
		active?.render(lastTab);
	};
	let taps = 0;
	const tapBrand = () => {
		if (++taps < NATIVE_TAPS) return;
		close();
		if (ctx.openNative) ctx.openNative();
		else ui.click?.configMenu?.();
	};

	const openLog = e => {
		e.stopPropagation();
		playSound("tick");
		close();
		setTimeout(() => {
			if (!ui.pause) return;
			const wasHidden = ui.pause.classList.contains("hidden");
			if (wasHidden) ui.pause.classList.remove("hidden");
			ui.click?.pause?.();
			if (wasHidden) ui.pause.classList.add("hidden");
		}, 0);
	};
	const footActions = [
		inGame
			? h("button.plus-sys-reset", {
					type: "button",
					title: "查看本局出牌历史记录",
					text: "对局记录",
					onclick: openLog,
				})
			: null,
		h("button.plus-sys-reset", {
			type: "button",
			text: "恢复默认设置",
			onclick: restore,
		}),
	].filter(Boolean);

	const panel = h("div.plus-sys", { role: "dialog", "aria-modal": "true", "aria-label": "设置" }, [
		h("div.plus-sys-head", null, [
			h("div.plus-sys-title", null, [h("span", { text: "设置" })]),
			h("button.plus-sys-x", {
				type: "button",
				title: "关闭（Esc）",
				"aria-label": "关闭设置",
				text: "×",
				onclick: dismiss,
			}),
		]),
		tabs,
		page,
		h("div.plus-sys-foot", null, [h("span", { text: "十周年定制版", onclick: tapBrand }), h("div.plus-sys-foot-actions", null, footActions)]),
	]);
	layer.appendChild(panel);
	layer.addEventListener("click", e => e.target === layer && dismiss());
	document.body.appendChild(layer);
	window.addEventListener("keydown", onKey, true);
	active = { layer, close, render };
	render(lastTab);
	requestAnimationFrame(() => layer.classList.add("shown"));
	return active;
}
