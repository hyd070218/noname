/**
 * @fileoverview 十周年系统设置中心：大厅与牌桌共用的完整、规整、无杂乱设置窗口
 * @description
 * 分四页（每页以暗金分组条清晰归类，不弹无名杀原生繁琐底层菜单）：
 *   1) 声音画面：音乐音量/曲目、音效音量/交互音、武将语音、台词气泡、打击特效、界面缩放、全屏、显示帧率；
 *   2) 桌面外观：牌桌背景样张、牌面样式、卡背样式、显示记牌器、技能键左右手、悬停查技；
 *   3) 对局操作：出牌节奏、自动确认、不无懈自己、无闪自动取消、涟漪手牌/悬停看大牌/自动整理/自动提牌/直接换选/双击出牌/快捷键；
 *   4) 模式与数据：精选将池总开关与三模式独立开关、身份人数/双将模式/自由选位、斗地主玩法、自由选将、外观模块开关、本局快捷操作与档案重置。
 * 每一项都直接写本体或扩展自己的配置键（game.saveConfig），改完即时生效并自动保存。
 * × / 点遮罩 / Esc 关闭；局内打开时 game.pause2() 暂停牌局，关闭时恢复。
 */
import { lib, game, ui, get, _status } from "noname";
import { h, toast, confirmBox } from "../dom.js";
import { PLUS_KEYS } from "../keys.js";
import { TOGGLES, FX_LEVELS, fxLevel, getToggle, setToggle, setFxLevel } from "../toggles.js";
import { applyPresets } from "../presets.js";
import { GOLD_BACK, cardBackStyle, noteCardBack } from "../cardFace.js";
import { playSound } from "../audio.js";
import { resetProfile } from "../store.js";
import { openBattleLog, promptRestart, promptSurrender, syncHudControls } from "../hud.js";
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
const IDENTITY_NUMBERS = ["5", "8"];
const DDZ_MODES = [
	["normal", "休闲"],
	["huanle", "欢乐"],
	["online", "智斗"],
];
/** 适合当牌桌的背景 */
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
/** 外观模块开关清单 */
const MODULE_KEYS = ["lobby", "hud", "choose", "theme", "results", "polish"];
/** 极客应急后门：连点五下左下角「十周年定制版」才打开本体菜单 */
const NATIVE_TAPS = 5;

let active = null;

/* ---------------- 小控件 ---------------- */

function sw(on, onChange, label) {
	const node = h(`button.plus-sys-switch${on ? ".on" : ""}`, {
		type: "button",
		role: "switch",
		"aria-checked": on ? "true" : "false",
		"aria-label": label || undefined,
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

/** 一行设置：左边名字（可选副标题与角标），右边控件 */
const row = (name, control, hint, { tag, wide } = {}) =>
	h(`div.plus-sys-row${wide ? ".wide" : ""}`, null, [
		h("div.plus-sys-label", null, [
			h("b", null, [name, tag ? h("i.plus-sys-tag", { text: tag }) : null]),
			hint ? h("small", { text: hint }) : null,
		]),
		h("div.plus-sys-ctrl", null, [control]),
	]);

const group = (title, items) => {
	const valid = items.filter(Boolean);
	if (!valid.length) return null;
	return h("section.plus-sys-group", null, [h("h3.plus-sys-gtitle", null, [h("span", { text: title })]), ...valid]);
};

const block = (name, node) => h("section.plus-sys-block", null, [h("h3", { text: name }), node]);

/* ---------------- 1. 声音画面 ---------------- */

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
	if (!getToggle("sound")) setToggle("sound", true);
	playSound("tick");
}

const volume = (on, key) => (on ? Number(lib.config[key] ?? 8) : 0);

function musicTrackPicker() {
	const items = lib.configMenu?.appearence?.config?.background_music?.item || {};
	const allowed = new Set(["music_default", "music_random", ...(lib.config.all?.background_music || [])]);
	const options = Object.entries(items)
		.filter(([k]) => k !== "music_off" && k !== "music_custom" && (allowed.size <= 2 || allowed.has(k)))
		.slice(0, 7)
		.map(([k, v]) => [k, String(get.plainText?.(String(v)) ?? v)]);
	if (options.length < 2) return null;
	const current = musicOn() ? lib.config.background_music || "music_default" : lib.config[PLUS_KEYS.lastMusic] || "music_default";
	return seg(options, options.some(([k]) => k === current) ? current : options[0][0], key => {
		game.saveConfig(PLUS_KEYS.lastMusic, key);
		game.saveConfig("background_music", key);
		if (!Number(lib.config.volumn_background)) game.saveConfig("volumn_background", 6);
		game.playBackgroundMusic?.();
	});
}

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
	const tracks = musicTrackPicker();
	return [
		group("声音与配音", [
			row(
				"背景音乐",
				slider(volume(musicOn(), "volumn_background"), {
					onInput: v => ui.backgroundMusic && (ui.backgroundMusic.volume = v / 8),
					onCommit: commitMusic,
				}),
				"拖到最左自动静音，拖动时实时试听"
			),
			tracks ? row("背景乐曲", tracks, "切换大厅与对局背景音乐", { wide: true }) : null,
			row(
				"游戏音效",
				slider(volume(lib.config.background_audio !== false, "volumn_audio"), {
					onCommit: commitAudio,
				}),
				"出牌、打击、连招充能与界面点击音量"
			),
			row(
				"界面与打击合成音效",
				sw(getToggle("sound"), on => setToggle("sound", on)),
				"十周年界面点击、刀光雷火、战鼓与连招剑鸣"
			),
			row(
				"武将语音",
				sw(lib.config.background_speak !== false, on => game.saveConfig("background_speak", on)),
				"武将发动技能与阵亡时的中文配音"
			),
			row(
				"台词文字气泡",
				sw(lib.config["extension_十周年UI_skillDieAudio"] === true, on => game.saveConfig("extension_十周年UI_skillDieAudio", on)),
				"开启后头像上浮现台词文字；关闭只听语音不遮脸"
			),
		]),
		group("画面与性能", [
			row(
				"打击与连招特效",
				seg(Object.entries(FX_LEVELS), fxLevel(), level => setFxLevel(level)),
				"刀光、雷火、连招技全屏皮肤特写、连杀大字"
			),
			row(
				"界面缩放",
				seg(
					ZOOMS.map(z => [z, `${z}%`]),
					Number.parseInt(lib.config.ui_zoom, 10) || 100,
					applyZoom
				),
				"整体放大或缩小牌桌与控件尺寸"
			),
			row("全屏显示", sw(!!document.fullscreenElement, setFullscreen), "按 Esc 也可随时退出全屏"),
			row(
				"显示实时帧率",
				sw(getToggle("fps"), on => setToggle("fps", on)),
				"牌桌顶部中央显示当前 FPS 与卡顿帧统计"
			),
		]),
	];
}

/* ---------------- 2. 桌面外观 ---------------- */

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

function pageLook(ctx) {
	const inRound = ctx.context !== "lobby" && _status.gameStarted && !_status.over;
	return [
		block("牌桌背景", backgroundPicker()),
		h("div.plus-sys-pair", null, [block("牌面样式", cardFacePicker()), block("卡背样式", cardBackPicker())]),
		group("牌桌布局与辅助显示", [
			row(
				"显示记牌器",
				sw(lib.config.show_deckMonitor !== false, on => {
					game.saveConfig("show_deckMonitor", on);
					if (ui.deckMonitor) ui.deckMonitor.style.display = on ? "" : "none";
					syncHudControls();
				}),
				"在局内顶栏显示「记牌器」按钮，随时查看牌堆与已出牌"
			),
			row(
				"技能键位置",
				seg(
					[
						["off", "左手"],
						["on", "右手"],
					],
					lib.config.extension_十周年UI_rightLayout === "off" ? "off" : "on",
					async value => {
						const ok = await confirmBox(`把技能键换到<b>${value === "on" ? "右手" : "左手"}</b>布局需要重新载入牌桌${inRound ? "，<br><small>本局进度不会保存</small>" : "。"}`, { ok: "立即切换" });
						if (ok) onRightLayoutClick(value);
						else active?.render("look");
					}
				),
				"控制自己武将卡与技能列位于右下角或左下角",
				{ tag: "需重载" }
			),
			row(
				"悬停 0.5 秒查武将技能",
				sw(getToggle("seatHover"), on => setToggle("seatHover", on)),
				"鼠标停在角色卡面内 0.5 秒弹出技能；右键始终可固定查看"
			),
		]),
	];
}

/* ---------------- 3. 对局操作 ---------------- */

function pagePlay() {
	const speed = lib.config.game_speed || "mid";
	return [
		group("出牌节奏与智能响应", [
			row(
				"出牌节奏",
				seg(
					SPEEDS.map(([key, label]) => [key, label]),
					SPEEDS.find(([key, , near]) => key === speed || near.includes(speed))?.[0] ?? "mid",
					v => game.saveConfig("game_speed", v)
				),
				"调整 AI 出牌与动画过渡速度"
			),
			row(
				"自动确认",
				sw(lib.config.auto_confirm !== false, on => game.saveConfig("auto_confirm", on)),
				"只有一个目标可选时，点选目标后直接打出"
			),
			row(
				"不无懈自己",
				sw(lib.config.wuxie_self !== false, on => game.saveConfig("wuxie_self", on)),
				"自己使用的单目标普通锦囊即将生效时不询问【无懈可击】"
			),
			row(
				"无闪自动取消",
				sw(lib.config.skip_shan === true, on => game.saveConfig("skip_shan", on)),
				"被【杀】且手牌无【闪】时自动跳过响应步骤"
			),
		]),
		group("手牌与选牌手感", [
			row(
				"涟漪手牌",
				sw(getToggle("hand"), on => setToggle("hand", on)),
				"悬停水波让位、弹簧点击提牌、横拖整理与拖牌指向出牌"
			),
			row(
				"悬停看大牌",
				sw(getToggle("cardPreview"), on => setToggle("cardPreview", on)),
				"鼠标稍停在手牌上浮出放大牌面与完整效果说明"
			),
			row(
				"摸牌后自动整理手牌",
				sw(getToggle("autoSort"), on => setToggle("autoSort", on)),
				"获得新牌后自动按类别、花色、点数排整齐"
			),
			row(
				"响应时自动提牌",
				sw(getToggle("autoLift"), on => setToggle("autoLift", on)),
				"被出杀或问牌时先自动提起一张可用手牌；默认关闭"
			),
			row(
				"直接换选，收回不连坐",
				sw(getToggle("switchPick"), on => setToggle("switchPick", on)),
				"单选直接点另一张牌/技能切换；多选再点只收回该项"
			),
			row(
				"双击出牌",
				sw(getToggle("dblPlay"), on => setToggle("dblPlay", on)),
				"双击可用手牌或弹窗选项直接打出/确认"
			),
			row(
				"快捷键与右键取消",
				sw(getToggle("shortcuts"), on => setToggle("shortcuts", on)),
				"空格/回车确定，Esc/右键空白取消，数字键 1~9、0 快捷选牌"
			),
		]),
	];
}

/* ---------------- 4. 模式与数据 ---------------- */

const poolInstalled = () => (lib.config.extensions || []).includes(POOL_EXT) && lib.config[`extension_${POOL_EXT}_enable`] !== false;
const modeCfg = (mode, key, fallback) => lib.config.mode_config?.[mode]?.[key] ?? fallback;
const freeChooseOn = () => FREE_CHOOSE_MODES.some(mode => modeCfg(mode, "free_choose", true) !== false);
const changeIdentityOn = () => modeCfg("identity", "change_identity", true) !== false;

function pageMode(ctx) {
	const inGame = ctx.context !== "lobby";
	const canSurrender = inGame && _status.gameStarted && !_status.over;
	const changed = () => ctx.onChanged?.();
	const groups = [];

	if (inGame) {
		const quickBtns = [
			h("button.plus-sys-btn", {
				type: "button",
				text: "对局记录",
				onclick: () => {
					playSound("tick");
					active?.close();
					setTimeout(openBattleLog, 0);
				},
			}),
			h("button.plus-sys-btn.gold", {
				type: "button",
				text: "重新开局",
				onclick: () => {
					active?.close();
					promptRestart();
				},
			}),
			canSurrender
				? h("button.plus-sys-btn.red", {
						type: "button",
						text: "本局认输",
						onclick: () => {
							active?.close();
							promptSurrender();
						},
					})
				: null,
		].filter(Boolean);
		groups.push(group("当前对局操作", [row("快捷控制", h("div.plus-sys-btnrow", null, quickBtns), "也可直接点击牌桌右上角「暂停」「认输」按钮", { wide: true })]));
	}

	if (poolInstalled()) {
		const key = name => `extension_${POOL_EXT}_${name}`;
		const subs = [
			["pool_doudizhu", "斗地主"],
			["pool_versus", "欢乐成双"],
			["pool_identity", "身份局"],
		].map(([name, label]) =>
			h("label.plus-sys-check", null, [
				sw(lib.config[key(name)] !== false, on => {
					game.saveConfig(key(name), on);
					changed();
				}, label),
				h("span", { text: label }),
			])
		);
		const subWrap = h("div.plus-sys-checks", null, subs);
		subWrap.classList.toggle("off", lib.config[key("pool")] === false);
		groups.push(
			group("神仙精选将池", [
				row(
					"只出精选强将（T0 将池）",
					sw(lib.config[key("pool")] !== false, on => {
						game.saveConfig(key("pool"), on);
						subWrap.classList.toggle("off", !on);
						changed();
					}),
					"只出武庙、冥、谋、威、乐与标杆神将",
					{ tag: "下局生效" }
				),
				row("分模式开关", subWrap, "单独控制三个模式是否启用精选将池", { wide: true }),
			])
		);
	}

	groups.push(
		group("模式与选将规则", [
			row(
				"身份局人数",
				seg(
					IDENTITY_NUMBERS.map(n => [n, `${get.cnNumber(Number(n))}人军争`]),
					String(modeCfg("identity", "player_number", "8")),
					v => {
						game.saveConfig("player_number", v, "identity");
						changed();
					}
				),
				"切换经典身份局座位数",
				{ tag: "下局生效" }
			),
			row(
				"身份局双将模式",
				sw(modeCfg("identity", "double_character", false) === true, on => {
					game.saveConfig("double_character", on, "identity");
					changed();
				}),
				"身份局开启主将 + 副将组合玩法",
				{ tag: "下局生效" }
			),
			row(
				"斗地主玩法",
				seg(DDZ_MODES, modeCfg("doudizhu", "doudizhu_mode", "normal"), v => {
					game.saveConfig("doudizhu_mode", v, "doudizhu");
					changed();
				}),
				"休闲随机地主；欢乐轮流抢地主；智斗按倍率叫分",
				{ tag: "下局生效" }
			),
			row(
				"自由选将",
				sw(freeChooseOn(), on => {
					FREE_CHOOSE_MODES.forEach(mode => game.saveConfig("free_choose", on, mode));
					changed();
				}),
				"选将框保留「自由选将」，可从全部武将中任选",
				{ tag: "下局生效" }
			),
			row(
				"自由选择身份与座位",
				sw(changeIdentityOn(), on => {
					game.saveConfig("change_identity", on, "identity");
					game.saveConfig("change_identity", on, "versus");
					changed();
				}),
				"选将时允许自选身份与座次号",
				{ tag: "下局生效" }
			),
		])
	);

	// 紧凑两列界面模块开关
	const modGrid = h(
		"div.plus-sys-modgrid",
		null,
		TOGGLES.filter(t => MODULE_KEYS.includes(t.key)).map(t =>
			h("label.plus-sys-moditem", { title: t.intro }, [
				h("span", { text: t.name }),
				sw(getToggle(t.key), on => setToggle(t.key, on), t.name),
			])
		)
	);
	groups.push(group("十周年界面增强模块", [modGrid]));

	groups.push(
		group("预设与本地档案", [
			row(
				"恢复十周年默认预设",
				h("button.plus-sys-btn.gold", {
					type: "button",
					text: "一键恢复",
					onclick: async () => {
						playSound("tick");
						if (!(await confirmBox("把所有设置<b>恢复成官方推荐默认</b>？<br><small>战绩、欢乐豆和收藏的武将不受影响</small>", { ok: "恢复默认" }))) return;
						restoreDefaults();
						playSound("confirm");
						toast("已恢复十周年默认设置", { type: "gold" });
						changed();
						active?.render(lastTab);
					},
				}),
				"重置音画、操作与特效为官方推荐配置"
			),
			row(
				"清空战绩与欢乐豆",
				h("button.plus-sys-btn.red", {
					type: "button",
					text: "重置档案",
					onclick: async () => {
						playSound("tick");
						if (!(await confirmBox("确定清空本地<b>战绩、欢乐豆、段位与战功</b>吗？<br><small>此操作不可撤销</small>", { ok: "确认重置" }))) return;
						resetProfile();
						playSound("confirm");
						toast("本地战绩档案已重置", { type: "warn" });
						changed();
					},
				}),
				"清空官阶、欢乐豆、排位星级与战功记录（不可撤销）"
			),
		])
	);

	return groups;
}

/** 窗口里摆出来的常用项全部回到官方推荐默认（左右手要重新载入牌桌，不动它） */
function restoreDefaults() {
	applyPresets({ force: true });
	lib.configMenu?.appearence?.config?.cardback_style?.onclick?.("default");
	noteCardBack();
	setMusic(true);
	for (const [key, value] of Object.entries({
		volumn_background: 8,
		volumn_audio: 8,
		background_audio: true,
		background_speak: true,
		game_speed: "mid",
		auto_confirm: true,
		wuxie_self: true,
		skip_shan: false,
		show_deckMonitor: true,
	})) {
		game.saveConfig(key, value);
	}
	if (ui.backgroundMusic) ui.backgroundMusic.volume = 1;
	if (Number.parseInt(lib.config.ui_zoom, 10) !== 100) applyZoom(100);
	if (poolInstalled()) {
		game.saveConfig(POOL_KEY, true);
		for (const k of ["pool_doudizhu", "pool_versus", "pool_identity"]) game.saveConfig(`extension_${POOL_EXT}_${k}`, true);
	}
	for (const mode of FREE_CHOOSE_MODES) game.saveConfig("free_choose", true, mode);
	game.saveConfig("change_identity", true, "identity");
	game.saveConfig("change_identity", true, "versus");
	syncHudControls();
}

/* ---------------- 外壳 ---------------- */

const TABS = [
	["media", "声音画面", pageMedia],
	["look", "桌面外观", pageLook],
	["play", "对局操作", pagePlay],
	["mode", "模式与数据", pageMode],
];
let lastTab = "media";

/**
 * 打开设置
 * @param {{ context?: "lobby"|"game", tab?: string, openNative?: Function, onClose?: Function, onChanged?: Function }} [ctx]
 */
export function openSettings(ctx = {}) {
	if (active) {
		if (ctx.tab && TABS.some(([id]) => id === ctx.tab)) active.render(ctx.tab);
		return active;
	}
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

	let taps = 0;
	const tapBrand = () => {
		if (++taps < NATIVE_TAPS) return;
		close();
		if (ctx.openNative) ctx.openNative();
		else ui.click?.configMenu?.();
	};

	const footHint = inGame ? "设置即时生效 · 打开期间牌局已暂停" : "设置即时生效并自动保存 · Esc 关闭";

	const panel = h("div.plus-sys", { role: "dialog", "aria-modal": "true", "aria-label": "系统设置" }, [
		h("div.plus-sys-head", null, [
			h("div.plus-sys-title", null, [h("span", { text: "系统设置" })]),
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
		h("div.plus-sys-foot", null, [h("span.plus-sys-brand", { text: "十周年定制版", onclick: tapBrand }), h("span.plus-sys-foothint", { text: footHint })]),
	]);
	layer.appendChild(panel);
	layer.addEventListener("click", e => e.target === layer && dismiss());
	document.body.appendChild(layer);
	window.addEventListener("keydown", onKey, true);
	active = { layer, close, render };
	render(ctx.tab && TABS.some(([id]) => id === ctx.tab) ? ctx.tab : lastTab);
	requestAnimationFrame(() => layer.classList.add("shown"));
	return active;
}
