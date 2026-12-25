/**
 * @fileoverview 十周年「系统设置中心」
 * @description
 * 接管主大厅底栏「系统设置」与局内顶栏「菜单 → 系统设置」，不再直接弹出本体杂乱的原生选项菜单。
 * 暗金木匾外框 + 暖宣纸云纹内页，左侧四个页签：
 *   1) 音画与外观：背景音乐/游戏音效开关与实时音量、武将配音、牌桌背景、牌面与卡背缩略图直选、全屏、界面缩放、打击特效、帧率；
 *   2) 操作与战斗：出牌节奏、自动确认、单选直接切牌、双击出牌、手牌自动整理、悬停查技能、左右手布局；
 *   3) 模式与将池：神仙精选将池及生效模式、身份局人数、斗地主玩法、自由选将；
 *   4) 数据与高级：界面增强模块开关、一键恢复官方预设、重置战绩与欢乐豆、打开引擎底层高级菜单。
 * 每一项都直接写本体或扩展自己的配置键（game.saveConfig），效果与在原生菜单里点选一致，改完即时生效并自动保存。
 * 支持右上角 ×、点遮罩、Esc 关闭；局内打开时 game.pause2() 暂停牌局，关闭时恢复。
 */
import { lib, game, ui, get, _status } from "noname";
import { h, toast, confirmBox } from "../dom.js";
import { PLUS_KEYS } from "../keys.js";
import { TOGGLES, FX_LEVELS, fxLevel, getToggle, setToggle, setFxLevel } from "../toggles.js";
import { applyPresets } from "../presets.js";
import { GOLD_BACK, cardBackStyle, noteCardBack } from "../cardFace.js";
import { resetProfile } from "../store.js";
import { playSound } from "../audio.js";
import { onRightLayoutClick } from "../../config/handlers/appearance-handlers.js";
import { onCardPrettifyClick } from "../../config/handlers/card-handlers.js";
import { getAllCardSkinPresets } from "../../config/utils.js";

const POOL_EXT = "十周年神仙精选";

/** 页签：图标为单色线描 SVG（currentColor），与大厅导航坞同一套笔触 */
const TABS = [
	{
		id: "av",
		name: "音画与外观",
		sub: "声音 · 画面 · 特效",
		icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>`,
	},
	{
		id: "play",
		name: "操作与战斗",
		sub: "节奏 · 选牌 · 布局",
		icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19 17.5 6.5M15 4.5l4.5 4.5M19 5l-2 2"/><path d="M19 19 6.5 6.5M9 4.5 4.5 9M5 5l2 2"/><path d="M8 16l-2.5 2.5M16 16l2.5 2.5"/></svg>`,
	},
	{
		id: "mode",
		name: "模式与将池",
		sub: "将池 · 人数 · 玩法",
		icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 19.5 7v5.2c0 4.1-3.2 7.4-7.5 8.3-4.3-.9-7.5-4.2-7.5-8.3V7z"/><path d="M9 12.2l2.2 2.2L15.4 10"/></svg>`,
	},
	{
		id: "data",
		name: "数据与高级",
		sub: "模块 · 预设 · 档案",
		icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6"/><path d="M5 12v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-6"/></svg>`,
	},
];

const SPEEDS = {
	vslow: "慢",
	slow: "较慢",
	mid: "中",
	fast: "较快",
	vfast: "快",
	vvfast: "很快",
};
const ZOOMS = [80, 90, 100, 110, 120];
const IDENTITY_NUMBERS = ["5", "6", "7", "8"];
const DDZ_MODES = { normal: "休闲", huanle: "欢乐", online: "智斗" };
const FREE_CHOOSE_MODES = ["identity", "doudizhu", "versus"];
/** 本体自带的卡背（自定图片要在高级菜单里加） */
const CARD_BACKS = { liusha: "流沙", official: "原版", feicheng: "废城", ol: "手杀" };

let active = null;

/* ---------------- 小控件 ---------------- */

function sw(on, onChange, label) {
	const node = h(`button.plus-sys-switch${on ? ".on" : ""}`, {
		type: "button",
		role: "switch",
		"aria-checked": on ? "true" : "false",
		"aria-label": label,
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

/** 0~8 档音量滑块：拖动时实时生效，松手后保存 */
function slider(value, { onInput, onCommit, disabled }) {
	const input = h("input.plus-sys-range", {
		type: "range",
		min: "0",
		max: "8",
		step: "1",
		value: String(value),
	});
	const num = h("span.plus-sys-range-num", { text: String(value) });
	const paint = () => {
		input.style.setProperty("--fill", `${(Number(input.value) / 8) * 100}%`);
		num.textContent = input.value;
	};
	input.addEventListener("input", () => {
		paint();
		onInput?.(Number(input.value));
	});
	input.addEventListener("change", () => onCommit?.(Number(input.value)));
	paint();
	const wrap = h("div.plus-sys-slider", null, [input, num]);
	wrap.classList.toggle("off", !!disabled);
	return wrap;
}

/**
 * 一行设置
 * @param {string} name
 * @param {string} [hint]
 * @param {HTMLElement|HTMLElement[]} control
 * @param {{ tag?: string, wide?: boolean }} [opts]
 */
function row(name, hint, control, opts = {}) {
	return h(`div.plus-sys-row${opts.wide ? ".wide" : ""}`, null, [h("div.plus-sys-label", null, [h("b", null, [name, opts.tag ? h("em.plus-sys-tag", { text: opts.tag }) : null]), hint ? h("small", { text: hint }) : null]), h("div.plus-sys-ctrl", null, Array.isArray(control) ? control : [control])]);
}

const group = (title, rows) => h("section.plus-sys-group", null, [h("h3", null, [h("span", { text: title })]), ...rows.filter(Boolean)]);

/* ---------------- 页面：音画与外观 ---------------- */

const musicOn = () => lib.config.background_music !== "music_off";

function setMusic(on) {
	if (on) {
		const last = lib.config[PLUS_KEYS.lastMusic];
		game.saveConfig("background_music", last && last !== "music_off" ? last : "music_default");
	} else {
		if (lib.config.background_music && lib.config.background_music !== "music_off") game.saveConfig(PLUS_KEYS.lastMusic, lib.config.background_music);
		game.saveConfig("background_music", "music_off");
	}
	game.playBackgroundMusic?.();
}

function applyZoom(percent) {
	const value = Number(percent);
	if (!Number.isFinite(value)) return;
	game.documentZoom = ((game.deviceZoom || 1) * value) / 100;
	ui.updatez?.();
	if (Array.isArray(lib.onresize)) lib.onresize.forEach(fn => typeof fn === "function" && fn());
	game.saveConfig("ui_zoom", `${value}%`);
}

const currentZoom = () => {
	const value = Number.parseInt(lib.config.ui_zoom, 10);
	return Number.isFinite(value) ? value : 100;
};

const isFullscreen = () => !!document.fullscreenElement;

function setFullscreen(on) {
	try {
		if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => toast("浏览器拒绝了全屏请求", { type: "warn" }));
		else if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
	} catch {
		toast("当前环境不支持全屏", { type: "warn" });
	}
}

/** 缩略图条里的一张：点它就只亮它自己，再交给 onPick */
function thumb(strip, label, on, onPick) {
	const node = h(`button.plus-sys-bg${on ? ".on" : ""}`, { type: "button", title: label }, [h("span.plus-sys-bg-img"), h("span.plus-sys-bg-name", { text: label })]);
	node.addEventListener("click", () => {
		if (node.classList.contains("on")) return;
		for (const b of strip.children) b.classList.toggle("on", b === node);
		playSound("tab");
		onPick();
	});
	strip.appendChild(node);
	return node;
}

const paintThumb = (node, url) => (node.querySelector(".plus-sys-bg-img").style.backgroundImage = `url("${lib.assetURL}${url}")`);

/** 牌桌背景缩略图：只在滚动到可见时才加载图片（本体背景图大的有十几 MB，不能一次全载） */
function backgroundPicker() {
	const items = lib.configMenu?.appearence?.config?.image_background?.item || {};
	const hidden = lib.config.hiddenBackgroundPack || [];
	const keys = Object.keys(items).filter(key => !hidden.includes(key) && !key.startsWith("custom_") && !key.startsWith("cdv_"));
	// 官方牌桌常用的放前面
	const PREFERRED = ["ol_bg", "xinsha_bg", "default", "shengshi_bg", "zhanyun_bg", "huangtian_bg"];
	keys.sort((a, b) => (PREFERRED.indexOf(a) + 1 || 99) - (PREFERRED.indexOf(b) + 1 || 99));
	const current = lib.config.image_background || "default";
	const strip = h("div.plus-sys-bgs");
	const paint = node => paintThumb(node, `image/background/${node.dataset.bg}.jpg`);
	const io =
		typeof IntersectionObserver === "function"
			? new IntersectionObserver(
					entries => {
						for (const entry of entries) {
							if (!entry.isIntersecting) continue;
							io.unobserve(entry.target);
							paint(entry.target);
						}
					},
					{ root: strip, rootMargin: "0px 120px" }
				)
			: null;
	for (const key of keys) {
		const label = get.plainText ? get.plainText(String(items[key])) : String(items[key]).replace(/<[^>]+>/g, "");
		const node = thumb(strip, label, key === current, () => {
			game.saveConfig("image_background", key);
			game.saveConfig("image_background_random", false);
			lib.init.background?.();
			game.updateBackground?.();
		});
		if (key === "default") {
			node.classList.add("is-default");
			continue;
		}
		node.dataset.bg = key;
		if (io) io.observe(node);
		else paint(node);
	}
	requestAnimationFrame(() => strip.querySelector(".on")?.scrollIntoView?.({ block: "nearest", inline: "center" }));
	return { strip, dispose: () => io?.disconnect() };
}

/** 牌面样式：十周年UI 自带的几套牌面，各拿自己的【杀】当样张；点选后手里、桌上的牌立刻换上 */
function cardFacePicker() {
	const strip = h("div.plus-sys-bgs.plus-sys-faces");
	const current = lib.config.extension_十周年UI_cardPrettify || "off";
	for (const { key, dir, label, extension } of getAllCardSkinPresets()) {
		const node = thumb(strip, key === "online" ? "水墨" : label, key === current, () => onCardPrettifyClick(key));
		paintThumb(node, `extension/十周年UI/image/card-skins/${dir}/sha.${extension}`);
	}
	thumb(strip, "本体牌面", current === "off", () => onCardPrettifyClick("off")).classList.add("is-default");
	return strip;
}

/** 卡背：「鎏金」是定制层自绘的，对应本体的「默认」；其余是本体自带的 */
function cardBackPicker() {
	const strip = h("div.plus-sys-bgs.plus-sys-faces");
	const option = lib.configMenu?.appearence?.config?.cardback_style;
	const gold = getToggle("theme");
	const current = cardBackStyle();
	for (const [key, label] of Object.entries({ default: gold ? "鎏金" : "默认", ...CARD_BACKS })) {
		const node = thumb(strip, label, key === current, () => {
			option?.onclick?.(key);
			noteCardBack();
		});
		if (key !== "default") paintThumb(node, `theme/style/cardback/image/${key}.png`);
		else if (gold) paintThumb(node, GOLD_BACK);
		else node.classList.add("is-default");
	}
	return strip;
}

function pageAV(state) {
	const musicSlider = slider(Number(lib.config.volumn_background ?? 8), {
		disabled: !musicOn(),
		onInput: v => {
			if (ui.backgroundMusic) ui.backgroundMusic.volume = v / 8;
		},
		onCommit: v => game.saveConfig("volumn_background", v),
	});
	const audioSlider = slider(Number(lib.config.volumn_audio ?? 8), {
		disabled: lib.config.background_audio === false,
		onCommit: v => {
			game.saveConfig("volumn_audio", v);
			playSound("tick");
		},
	});
	const picker = backgroundPicker();
	state.disposers.push(picker.dispose);
	return [
		group("声音", [
			row(
				"背景音乐",
				"大厅与牌桌的背景乐，拖动滑块实时试听音量",
				[
					sw(musicOn(), on => {
						setMusic(on);
						musicSlider.classList.toggle("off", !on);
					}),
					musicSlider,
				],
				{ wide: true }
			),
			row(
				"游戏音效",
				"出牌、受伤与按钮点击等音效（同步控制界面点击音）",
				[
					sw(lib.config.background_audio !== false, on => {
						game.saveConfig("background_audio", on);
						audioSlider.classList.toggle("off", !on);
					}),
					audioSlider,
				],
				{ wide: true }
			),
			row(
				"武将配音",
				"发动技能、阵亡时播放武将台词语音",
				sw(lib.config.background_speak !== false, on => game.saveConfig("background_speak", on))
			),
			row(
				"台词文字气泡",
				"在武将头像上同时显示台词文字（十周年UI「中二模式」）；关掉后只听语音、不挡头像",
				sw(lib.config["extension_十周年UI_skillDieAudio"] === true, on => game.saveConfig("extension_十周年UI_skillDieAudio", on))
			),
		]),
		group("画面", [
			row("牌桌背景", "点选即换；第一张「龙纹」就是官方米黄云纹石桌。左右滑动查看更多", picker.strip, {
				wide: true,
			}),
			row("牌面样式", "点选即换，手里和桌上的牌立刻换上；「水墨」与官方牌桌同款", cardFacePicker(), { wide: true }),
			row("卡背样式", "点选即换；想用自己的图片，在「打开引擎底层高级菜单 → 选项 → 外观」里添加", cardBackPicker(), { wide: true }),
			row(
				"全屏模式",
				"浏览器全屏显示（按 Esc 也可退出全屏）",
				sw(isFullscreen(), on => setFullscreen(on))
			),
			row(
				"界面缩放",
				"整体放大或缩小牌桌与界面",
				seg(
					ZOOMS.map(z => [z, `${z}%`]),
					currentZoom(),
					z => applyZoom(z)
				)
			),
			row(
				"打击特效",
				"刀光、雷火、震屏、技能横幅、连杀大字；低配设备选「简约」",
				seg(Object.entries(FX_LEVELS), fxLevel(), level => setFxLevel(level))
			),
			row(
				"显示帧率",
				"牌桌顶部显示实时帧率与卡顿次数",
				sw(getToggle("fps"), on => setToggle("fps", on))
			),
		]),
	];
}

/* ---------------- 页面：操作与战斗 ---------------- */

function pagePlay() {
	const layout = lib.config.extension_十周年UI_rightLayout === "off" ? "off" : "on";
	return [
		group("对局节奏", [
			row(
				"出牌节奏",
				"各操作之间的动画与等待时间",
				seg(Object.entries(SPEEDS), lib.config.game_speed || "mid", v => game.saveConfig("game_speed", v))
			),
			row(
				"自动确认",
				"选好牌与目标后自动出牌，无需再点「确定」",
				sw(lib.config.auto_confirm !== false, on => game.saveConfig("auto_confirm", on))
			),
		]),
		group("手牌", [
			row(
				"涟漪手牌",
				"指到哪张牌，两侧的牌像水波一样让开；点一下牌才提起选中，横着拖可以排顺序",
				sw(getToggle("hand"), on => setToggle("hand", on))
			),
			row(
				"悬停看大牌",
				"在一张手牌上稍停，牌的上方浮出放大的牌面与说明",
				sw(getToggle("cardPreview"), on => setToggle("cardPreview", on))
			),
			row(
				"手牌自动整理",
				"摸牌后按类别、花色、点数自动排好；自己拖过顺序后，摸到新牌之前不会打乱",
				sw(getToggle("autoSort"), on => setToggle("autoSort", on))
			),
			row(
				"响应时自动提牌",
				"别人对你出杀、问你要牌时，先替你提起一张能用的牌；默认只提你自己点的牌",
				sw(getToggle("autoLift"), on => setToggle("autoLift", on))
			),
		]),
		group("选牌与操作", [
			row(
				"直接换选，收回不连坐",
				"只能选一个时，直接点另一个就换过去，技能键也一样；选多项时，再点一下只收回那一项",
				sw(getToggle("switchPick"), on => setToggle("switchPick", on))
			),
			row(
				"双击出牌",
				"双击一张能直接使用的手牌立即打出；弹窗里双击一项等于选中并确定",
				sw(getToggle("dblPlay"), on => setToggle("dblPlay", on))
			),
			row(
				"快捷键与右键取消",
				"空格 / 回车确定，Esc 或右键空白处收回，数字键选第几张牌、第几项",
				sw(getToggle("shortcuts"), on => setToggle("shortcuts", on))
			),
			row(
				"悬停 0.5 秒查技能",
				"鼠标停在角色卡面里满 0.5 秒弹出技能，离开即收起",
				sw(getToggle("seatHover"), on => setToggle("seatHover", on))
			),
			row(
				"左右手布局",
				"技能区与手牌数放在右侧或左侧",
				seg(
					[
						["on", "右手"],
						["off", "左手"],
					],
					layout,
					async value => {
						const inGame = _status.gameStarted && !_status.over;
						const ok = await confirmBox(`切换为<b>${value === "on" ? "右手" : "左手"}布局</b>需要重新载入牌桌${inGame ? "，<br><small>本局进度不会保存</small>" : "。"}`, { ok: "立即切换" });
						if (ok) onRightLayoutClick(value);
						else active?.render("play");
					}
				),
				{ tag: "重新载入" }
			),
		]),
	];
}

/* ---------------- 页面：模式与将池 ---------------- */

const poolInstalled = () => (lib.config.extensions || []).includes(POOL_EXT) && lib.config[`extension_${POOL_EXT}_enable`] !== false;
const modeCfg = (mode, key, fallback) => lib.config.mode_config?.[mode]?.[key] ?? fallback;

function pageMode(ctx) {
	const changed = () => ctx.onChanged?.();
	const groups = [];
	if (poolInstalled()) {
		const key = name => `extension_${POOL_EXT}_${name}`;
		const subs = [
			["pool_doudizhu", "斗地主"],
			["pool_versus", "欢乐成双"],
			["pool_identity", "身份局"],
		].map(([name, label]) => h("label.plus-sys-check", null, [sw(lib.config[key(name)] !== false, on => (game.saveConfig(key(name), on), changed()), label), h("span", { text: label })]));
		const subWrap = h("div.plus-sys-checks", null, subs);
		subWrap.classList.toggle("off", lib.config[key("pool")] === false);
		groups.push(
			group("神仙精选将池", [
				row(
					"T0 神仙将池",
					"选将框只出武庙、冥、十周年谋、威、乐系列与标杆神将",
					sw(lib.config[key("pool")] !== false, on => {
						game.saveConfig(key("pool"), on);
						subWrap.classList.toggle("off", !on);
						changed();
					}),
					{ tag: "下局生效" }
				),
				row("生效模式", "分别控制三种模式是否只用精选将池", subWrap, {
					wide: true,
				}),
			])
		);
	}
	groups.push(
		group("模式设定", [
			row(
				"身份局人数",
				"经典身份局（军争）的座位数",
				seg(
					IDENTITY_NUMBERS.map(n => [n, `${get.cnNumber(Number(n))}人`]),
					String(modeCfg("identity", "player_number", "8")),
					v => (game.saveConfig("player_number", v, "identity"), changed())
				),
				{ tag: "下局生效" }
			),
			row(
				"斗地主玩法",
				"休闲随机地主；欢乐轮流叫抢；智斗按倍率叫分",
				seg(Object.entries(DDZ_MODES), modeCfg("doudizhu", "doudizhu_mode", "normal"), v => (game.saveConfig("doudizhu_mode", v, "doudizhu"), changed())),
				{ tag: "下局生效" }
			),
			row(
				"自由选将",
				"选将框里出现「自由选将」，可从全部武将中挑选（身份局、斗地主、欢乐成双同时生效）",
				sw(
					FREE_CHOOSE_MODES.some(mode => modeCfg(mode, "free_choose", true) !== false),
					on => (FREE_CHOOSE_MODES.forEach(mode => game.saveConfig("free_choose", on, mode)), changed())
				),
				{ tag: "下局生效" }
			),
		])
	);
	return groups;
}

/* ---------------- 页面：数据与高级 ---------------- */

const MODULE_KEYS = ["lobby", "hud", "choose", "theme", "results", "polish", "sound"];

function pageData(ctx) {
	const modules = TOGGLES.filter(t => MODULE_KEYS.includes(t.key)).map(t =>
		row(
			t.name,
			t.intro,
			sw(getToggle(t.key), on => setToggle(t.key, on))
		)
	);
	return [
		group("界面增强模块", modules),
		group("数据与预设", [
			row(
				"恢复十周年官方默认预设",
				"关闭幻影出牌拖尾、暗金对话框、米黄云纹牌桌、各项界面增强全部开启、特效「标准」",
				h("button.plus-sys-btn.gold", {
					type: "button",
					text: "一键恢复",
					onclick: () => {
						applyPresets({ force: true });
						playSound("confirm");
						toast("已恢复十周年官方默认预设", { type: "gold" });
						ctx.onChanged?.();
						active?.render("data");
					},
				})
			),
			row(
				"重置战绩与欢乐豆",
				"清空本地战绩、欢乐豆、段位与战功，不可撤销",
				h("button.plus-sys-btn.red", {
					type: "button",
					text: "重置档案",
					onclick: async () => {
						playSound("tick");
						if (!(await confirmBox("确定清空本地<b>战绩、欢乐豆、段位与战功</b>吗？<br><small>此操作不可撤销</small>", { ok: "确认重置" }))) return;
						resetProfile();
						toast("档案已重置", { type: "warn" });
						ctx.onChanged?.();
					},
				})
			),
		]),
	];
}

/* ---------------- 外壳 ---------------- */

/**
 * 打开系统设置中心
 * @param {{ context?: "lobby"|"game", tab?: string, openNative?: Function, onClose?: Function, onChanged?: Function }} [ctx]
 */
export function openSystemCenter(ctx = {}) {
	if (active) {
		if (ctx.tab) active.render(ctx.tab);
		return active;
	}
	const inGame = ctx.context !== "lobby";
	const pausedHere = inGame && !_status.paused2;
	if (pausedHere) game.pause2();
	playSound("open");

	const state = {
		tab: TABS.some(t => t.id === ctx.tab) ? ctx.tab : "av",
		disposers: [],
	};
	const page = h("div.plus-sys-page");
	const tabs = h("nav.plus-sys-tabs", { role: "tablist" });
	const layer = h("div.plus-sys-layer", {
		dataset: { context: inGame ? "game" : "lobby" },
	});
	const close = () => {
		if (!active) return;
		active = null;
		window.removeEventListener("keydown", onKey, true);
		state.disposers.splice(0).forEach(fn => fn?.());
		layer.classList.remove("shown");
		setTimeout(() => layer.remove(), 180);
		if (pausedHere && _status.paused2) game.resume2();
		ctx.onClose?.();
	};
	const onKey = e => {
		if (e.key !== "Escape") return;
		// 确认框在上面时先关确认框
		if (document.querySelector(".plus-confirm-mask")) return;
		e.stopPropagation();
		e.preventDefault();
		playSound("close");
		close();
	};

	const render = tabId => {
		if (tabId && TABS.some(t => t.id === tabId)) state.tab = tabId;
		state.disposers.splice(0).forEach(fn => fn?.());
		for (const btn of tabs.children) {
			const on = btn.dataset.tab === state.tab;
			btn.classList.toggle("on", on);
			btn.setAttribute("aria-selected", on ? "true" : "false");
		}
		let content;
		if (state.tab === "play") content = pagePlay();
		else if (state.tab === "mode") content = pageMode(ctx);
		else if (state.tab === "data") content = pageData(ctx);
		else content = pageAV(state);
		page.replaceChildren(...content);
		page.scrollTop = 0;
		page.dataset.tab = state.tab;
	};

	for (const tab of TABS) {
		tabs.appendChild(
			h(
				"button.plus-sys-tab",
				{
					type: "button",
					role: "tab",
					dataset: { tab: tab.id },
					onclick: () => {
						if (state.tab === tab.id) return;
						playSound("tab");
						render(tab.id);
					},
				},
				[h("span.plus-sys-tab-icon", { html: tab.icon }), h("span.plus-sys-tab-text", null, [h("b", { text: tab.name }), h("small", { text: tab.sub })])]
			)
		);
	}

	const nativeBtn = h("button.plus-sys-native", {
		type: "button",
		text: "打开引擎底层高级菜单",
		title: "本体原生选项菜单（扩展调试、更多细项）",
		onclick: () => {
			playSound("tick");
			close();
			if (typeof ctx.openNative === "function") ctx.openNative();
			else ui.click?.configMenu?.();
		},
	});

	const panel = h("div.plus-sys", { role: "dialog", "aria-modal": "true", "aria-label": "系统设置" }, [
		h("div.plus-sys-head", null, [
			h("div.plus-sys-title", null, [h("span", { text: "系统设置" })]),
			h("button.plus-sys-x", {
				type: "button",
				title: "关闭（Esc）",
				"aria-label": "关闭系统设置",
				text: "×",
				onclick: () => {
					playSound("close");
					close();
				},
			}),
		]),
		h("div.plus-sys-main", null, [h("div.plus-sys-side", null, [tabs, h("div.plus-sys-side-foot", null, [nativeBtn])]), page]),
		h("div.plus-sys-foot", {
			text: `设置即时生效并自动保存 · Esc 关闭${inGame ? " · 打开期间牌局已暂停" : ""}`,
		}),
	]);
	layer.appendChild(panel);
	layer.addEventListener("click", e => {
		if (e.target !== layer) return;
		playSound("close");
		close();
	});
	document.body.appendChild(layer);
	window.addEventListener("keydown", onKey, true);
	render(state.tab);
	requestAnimationFrame(() => layer.classList.add("shown"));

	active = { layer, close, render };
	return active;
}

export const systemCenterOpen = () => !!active;
