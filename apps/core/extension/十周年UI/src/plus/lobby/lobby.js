/**
 * @fileoverview 十周年官方主大厅（对照《三国杀：一将成名》现代实机主界面）
 * @description
 * - 顶部 46px 极细半透黑金状态条：方形官印头像、官阶、6 枚可点击系列勋章（武/冥/谋/威/乐/神，直达图鉴对应系列）、欢乐豆、段位、音效/设置；
 * - 中央全幅看板大将舞台（呼吸微动、势力光晕、左上竖排暗红烫金名匾、点击立绘播放台词水墨气泡）；
 * - 底部中央官方标志性「横向金丝模式切换带」：斗地主 | 欢乐成双(居中金匾) | 经典身份，上方浮现当前模式精简配置条；
 * - 底部通栏 50px 极简黑金导航坞：官阶战绩 | 武将图鉴 | 体验设置 | 系统设置。
 */
import { lib, game } from "noname";
import { h, setCharacterImage, fmt, toast, fxRandom } from "../dom.js";
import { getProfile, saveProfile, getOfficialRank, getDuoRank, canClaimRelief, claimRelief, BEAN_ROOMS, getRoom, RELIEF_LINE, RELIEF_BEANS } from "../store.js";
import { characterInfo, defaultFeatured } from "../roster.js";
import { characterLines, playLine } from "../skilltext.js";
import { factionEmblem, rarityBadge } from "../emblem.js";
import { playSound, unlockAudioOnGesture } from "../audio.js";
import { PLUS_KEYS } from "../keys.js";
import { createParticles } from "./particles.js";
import { enterMode } from "./host.js";
import { openCodex } from "./codex.js";
import { openRecords } from "./records.js";
import { openSettings } from "./settings.js";

/** 斗地主玩法：直接对应本体 doudizhu_mode */
const DDZ_STYLES = [
	["normal", "休闲", "随机地主，倍率按一倍计"],
	["huanle", "欢乐", "轮流抢地主"],
	["online", "智斗", "不叫 / 一倍 / 两倍 / 三倍 叫分"],
];

/** 身份局人数配置 */
const IDENTITY_SETUP = { 8: "1主 2忠 4反 1内", 5: "1主 1忠 2反 1内" };

/** 顶栏系列勋章（点击直达图鉴对应系列） */
const SERIES_MEDALS = [
	{ key: "武庙", glyph: "武", color: "#d68c32", title: "武庙系列" },
	{ key: "冥", glyph: "冥", color: "#a82438", title: "冥系列" },
	{ key: "谋", glyph: "谋", color: "#3d78cc", title: "十周年谋系列" },
	{ key: "威", glyph: "威", color: "#c94432", title: "威系列" },
	{ key: "乐", glyph: "乐", color: "#3aa16c", title: "乐系列" },
	{ key: "神将", glyph: "神", color: "#d4a63c", title: "神将系列" },
];

/** 底部官方导航坞精细 SVG 图标（对照一将成名实机） */
const NAV_ICONS = {
	records: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17h14M7 17l1-9 4 3 4-3 1 9M9 6l3-3 3 3"/></svg>`,
	codex: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.6-3 8.1-7 10-4-1.9-7-5.4-7-10V6l7-3z"/><path d="M9 11l3-2 3 2v3l-3 2-3-2v-3z"/></svg>`,
	settings: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2.2" fill="currentColor"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="15" cy="12" r="2.2" fill="currentColor"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="10" cy="17" r="2.2" fill="currentColor"/></svg>`,
	system: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
};

function renderDuoStars(duo) {
	if (duo.unlimited) {
		return h("span.plus-duo-stars", null, [h("i.on", { text: "★" }), h("em.plus-duo-starnum", { text: `×${duo.stars}` })]);
	}
	return h(
		"span.plus-duo-stars",
		null,
		Array.from({ length: duo.max }, (_, i) => h(`i${i < duo.stars ? ".on" : ""}`, { text: "★" }))
	);
}

/**
 * 挂载大厅
 * @param {HTMLElement} root
 * @param {{ context: "overlay", close: Function, openMenu?: Function }} host
 * @returns {{ destroy(): void }}
 */
export function mountLobby(root, host) {
	unlockAudioOnGesture();
	const profile = getProfile();
	const featuredId = () => (profile.featured && lib.character?.[profile.featured] ? profile.featured : defaultFeatured());

	const lobby = h("div.plus-lobby.plus-lobby-official", { dataset: { context: host.context } });
	const bg = h("div.plus-lobby-bg");
	bg.style.backgroundImage = `url("${lib.assetURL}image/background/xinsha_bg.jpg")`;
	lobby.append(bg, h("div.plus-lobby-moon"), h("div.plus-lobby-vignette"));
	root.appendChild(lobby);
	const particles = createParticles(lobby);

	const top = h("header.plus-lobby-top");
	const hero = h("section.plus-hero");
	const modeRibbonWrap = h("section.plus-mode-ribbon-wrap");
	const nav = h("nav.plus-lobby-nav");
	const panelLayer = h("div.plus-panel-layer");
	lobby.append(top, hero, modeRibbonWrap, nav, panelLayer);

	/* ---------------- 顶部极细官方状态栏 ---------------- */
	const renderTop = () => {
		const rank = getOfficialRank(profile);
		const duo = getDuoRank(profile.stars);
		const nickname = lib.config.connect_nickname || "无名玩家";
		const avatar = setCharacterImage(h("div.plus-avatar-img"), featuredId());
		const relief = canClaimRelief(profile)
			? h("button.plus-relief", {
					type: "button",
					text: "领救济",
					title: `欢乐豆低于 ${fmt(RELIEF_LINE)} 时每天可领 ${fmt(RELIEF_BEANS)}`,
					onclick: e => {
						e.stopPropagation();
						const got = claimRelief();
						if (got) {
							playSound("chime");
							toast(`领取每日救济豆 <b>+${fmt(got)}</b>`, { type: "gold" });
							renderTop();
						}
					},
				})
			: null;
		const soundOn = lib.config[PLUS_KEYS.sound] !== false;
		const medals = h(
			"div.plus-series-medals",
			null,
			SERIES_MEDALS.map(m =>
				h("button.plus-series-medal", {
					type: "button",
					style: { "--medal-c": m.color },
					title: `点击查看「${m.title}」`,
					text: m.glyph,
					onclick: () => openPanel("codex", { initialTab: m.key }),
				})
			)
		);
		top.replaceChildren(
			h("div.plus-profile", null, [
				h("div.plus-avatar", { onclick: () => openPanel("records"), title: "查看个人战绩与官阶" }, [avatar, h("div.plus-avatar-ring"), h("span.plus-avatar-lv", { text: `胜${profile.wins}` })]),
				h("div.plus-id", null, [
					h("div.plus-id-row", null, [
						h("div.plus-nick", { text: nickname }),
						h(
							"div.plus-official",
							{
								style: { "--rank-color": rank.color },
								title: rank.next ? `再胜 ${rank.next.wins - profile.wins} 场晋升「${rank.next.name}」` : "已至最高官阶",
							},
							[h("span.plus-official-seal", { text: "官" }), h("span", { text: rank.name })]
						),
					]),
					medals,
				]),
			]),
			h("div.plus-top-right", null, [
				h("div.plus-beans", { title: "欢乐豆：斗地主倍率场结算" }, [h("span.plus-bean-icon", { text: "豆" }), h("span.plus-bean-num", { text: fmt(profile.beans) }), relief]),
				h("div.plus-duo", { style: { "--tier-color": duo.color }, title: "欢乐成双排位段位", onclick: () => { activeMode = "duo"; renderRibbon(); } }, [
					h("span.plus-duo-gem"),
					h("span.plus-duo-name", { text: duo.name }),
					renderDuoStars(duo),
				]),
				h("div.plus-top-actions", null, [
					h("button.plus-icon-btn", {
						type: "button",
						title: soundOn ? "关闭大厅与特效音效" : "开启大厅与特效音效",
						text: soundOn ? "♪" : "✕",
						onclick: () => {
							game.saveConfig(PLUS_KEYS.sound, !soundOn);
							if (!soundOn) playSound("tick");
							renderTop();
						},
					}),
					h("button.plus-icon-btn", { type: "button", title: "体验设置", text: "⚙", onclick: () => openPanel("settings") }),
				]),
			])
		);
	};

	/* ---------------- 中央全幅看板大将 ---------------- */
	let bubbleTimer = 0;
	const renderHero = () => {
		const info = characterInfo(featuredId());
		if (!info) {
			hero.replaceChildren();
			return;
		}
		hero.dataset.group = info.group;
		const figure = setCharacterImage(h("div.plus-hero-img"), info.id);
		const bubble = h("div.plus-hero-bubble");
		const seal = h("div.plus-hero-seal", null, [h("div.plus-hero-name", { text: info.name }), info.title ? h("div.plus-hero-title", { text: info.title }) : null]);
		const tags = h("div.plus-hero-tags", null, [
			factionEmblem(info.group, info.groupName, { size: 42 }),
			h("div.plus-hero-plates", null, [info.series ? h("span.plus-hero-series", { text: `${info.series}系列` }) : null, rarityBadge(info.rarity, { size: 42 })]),
			h("button.plus-hero-switch", {
				type: "button",
				text: "更换看板",
				title: "前往武将图鉴切换大厅看板将",
				onclick: e => {
					e.stopPropagation();
					openPanel("codex");
				},
			}),
		]);
		const speak = () => {
			const lines = characterLines(info.id, info.skills);
			playSound("tick");
			if (!lines.length) {
				showBubble(info.title || `${info.name}，听候调遣！`);
				return;
			}
			const line = lines[Math.floor(fxRandom() * lines.length)];
			playLine(line);
			showBubble(line.text);
		};
		const showBubble = text => {
			bubble.textContent = text;
			bubble.classList.remove("show");
			void bubble.offsetWidth;
			bubble.classList.add("show");
			clearTimeout(bubbleTimer);
			bubbleTimer = setTimeout(() => bubble.classList.remove("show"), 4200);
		};
		hero.replaceChildren(
			h("div.plus-hero-glow"),
			h("div.plus-hero-stage", { onclick: speak, title: "点击立绘 · 聆听台词" }, [figure, h("div.plus-hero-shine")]),
			seal,
			tags,
			bubble
		);
	};

	/* ---------------- 官方标志性：横向金丝模式切换带 ---------------- */
	let activeMode = lib.config.mode === "doudizhu" ? "doudizhu" : lib.config.mode === "versus" ? "duo" : "identity";
	const readIdentityPlayers = () => (Number(lib.config.mode_config?.identity?.player_number) === 5 ? 5 : 8);
	const readDdzStyle = () => {
		const raw = lib.config.mode_config?.doudizhu?.doudizhu_mode || "normal";
		return DDZ_STYLES.some(([id]) => id === raw) ? raw : "normal";
	};
	let identityPlayers = readIdentityPlayers();
	let ddzStyle = readDdzStyle();

	const launchMode = key => {
		playSound("drum2");
		if (key === "doudizhu") {
			if (profile.beans < getRoom().min) {
				toast("欢乐豆不足，已为你切换到新手场", { type: "warn" });
				profile.room = "novice";
				saveProfile();
			}
			enterMode("doudizhu", { style: ddzStyle }, host);
		} else if (key === "duo") {
			enterMode("duo", {}, host);
		} else {
			enterMode("identity", { players: identityPlayers }, host);
		}
	};

	const renderRibbon = () => {
		const duo = getDuoRank(profile.stars);
		const room = getRoom();

		// 当前选中模式的精简浮动选项条
		let subBar;
		if (activeMode === "doudizhu") {
			subBar = h("div.plus-ribbon-sub", null, [
				h(
					"div.plus-ribbon-group",
					null,
					BEAN_ROOMS.map(r => {
						const locked = profile.beans < r.min;
						return h(`button.plus-rchip${r.id === room.id ? ".on" : ""}${locked ? ".locked" : ""}`, {
							type: "button",
							html: `${r.name}<em>底分${fmt(r.base)}</em>`,
							title: locked ? `需要 ${fmt(r.min)} 欢乐豆` : `底分 ${fmt(r.base)}`,
							onclick: () => {
								if (locked) {
									toast(`${r.name}需要 ${fmt(r.min)} 欢乐豆`, { type: "warn" });
									return;
								}
								profile.room = r.id;
								saveProfile();
								playSound("tick");
								renderRibbon();
							},
						});
					})
				),
				h("span.plus-rsep"),
				h(
					"div.plus-ribbon-group",
					null,
					DDZ_STYLES.map(([id, name, hint]) =>
						h(`button.plus-rchip${id === ddzStyle ? ".on" : ""}`, {
							type: "button",
							text: name,
							title: hint,
							onclick: () => {
								ddzStyle = id;
								playSound("tick");
								renderRibbon();
							},
						})
					)
				),
				h("button.plus-ribbon-go", {
					type: "button",
					text: "开始斗地主",
					onclick: () => launchMode("doudizhu"),
				}),
			]);
		} else if (activeMode === "duo") {
			subBar = h("div.plus-ribbon-sub", null, [
				h("div.plus-ribbon-duo-info", { style: { "--tier-color": duo.color } }, [
					h("span.plus-duo-gem"),
					h("b", { text: `2V2 排位 · ${duo.name}` }),
					renderDuoStars(duo),
				]),
				h("button.plus-ribbon-go", {
					type: "button",
					text: "进入排位赛",
					onclick: () => launchMode("duo"),
				}),
			]);
		} else {
			subBar = h("div.plus-ribbon-sub", null, [
				h(
					"div.plus-ribbon-group",
					null,
					[8, 5].map(n =>
						h(`button.plus-rchip${n === identityPlayers ? ".on" : ""}`, {
							type: "button",
							html: `${n === 8 ? "八人军争" : "五人军争"}<em>${IDENTITY_SETUP[n]}</em>`,
							onclick: () => {
								identityPlayers = n;
								playSound("tick");
								renderRibbon();
							},
						})
					)
				),
				h("button.plus-ribbon-go", {
					type: "button",
					text: "开始军争局",
					onclick: () => launchMode("identity"),
				}),
			]);
		}

		const modeBtn = (key, title, sub) => {
			const isOn = activeMode === key;
			return h(
				`button.plus-ribbon-tab.tab-${key}${isOn ? ".on" : ""}`,
				{
					type: "button",
					onclick: () => {
						if (activeMode === key) {
							launchMode(key);
							return;
						}
						activeMode = key;
						playSound("swish");
						renderRibbon();
					},
				},
				[h("span.plus-ribbon-title", { text: title }), h("small.plus-ribbon-cap", { text: isOn ? `${sub} · 再次点击开战` : sub })]
			);
		};

		modeRibbonWrap.replaceChildren(
			subBar,
			h("div.plus-mode-ribbon", null, [
				modeBtn("doudizhu", "斗地主", `${room.name} · ${DDZ_STYLES.find(s => s[0] === ddzStyle)?.[1] || "休闲"}`),
				modeBtn("duo", "排位赛", `欢乐成双 · ${duo.name}`),
				modeBtn("identity", "经典场", identityPlayers === 8 ? "八人军争" : "五人军争"),
			])
		);
	};

	/* ---------------- 底部通栏官方黑金导航坞 ---------------- */
	let panel = null;
	const closePanel = () => {
		if (!panel) return;
		const current = panel;
		panel = null;
		current.close();
	};
	const setBackdropPaused = paused => {
		lobby.classList.toggle("plus-panel-open", paused);
		if (paused) particles.stop();
		else particles.start();
	};
	const openPanel = (name, extra = {}) => {
		closePanel();
		playSound("swish");
		const ctx = {
			layer: panelLayer,
			host,
			...extra,
			onClose: () => {
				panel = null;
				setBackdropPaused(false);
			},
			featuredId,
			onFeatured: id => {
				profile.featured = id;
				saveProfile();
				renderTop();
				renderHero();
			},
			refresh: () => {
				identityPlayers = readIdentityPlayers();
				ddzStyle = readDdzStyle();
				renderTop();
				renderRibbon();
			},
		};
		if (name === "codex") panel = openCodex(ctx);
		else if (name === "records") panel = openRecords(ctx);
		else if (name === "settings") panel = openSettings(ctx);
		if (panel) setBackdropPaused(true);
	};

	const navButton = (iconKey, text, onclick) =>
		h("button.plus-nav-btn", { type: "button", onclick }, [h("span.plus-nav-glyph", { html: NAV_ICONS[iconKey] || "" }), h("span.plus-nav-text", { text })]);

	nav.append(
		...[
			navButton("records", "官阶战绩", () => openPanel("records")),
			navButton("codex", "武将图鉴", () => openPanel("codex")),
			navButton("settings", "体验设置", () => openPanel("settings")),
			host.context === "overlay" && host.openMenu
				? navButton("system", "系统设置", () => {
						playSound("swish");
						closePanel();
						host.openMenu();
					})
				: null,
		].filter(Boolean)
	);

	const onKey = e => {
		if (e.key === "Escape" && panel) {
			e.stopPropagation();
			if (!panel.back?.()) closePanel();
		}
	};
	window.addEventListener("keydown", onKey, true);

	renderTop();
	renderHero();
	renderRibbon();
	particles.start();
	requestAnimationFrame(() => lobby.classList.add("shown"));

	return {
		destroy() {
			clearTimeout(bubbleTimer);
			window.removeEventListener("keydown", onKey, true);
			closePanel();
			particles.destroy();
			lobby.remove();
		},
	};
}
