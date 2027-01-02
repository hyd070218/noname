/**
 * @fileoverview 十周年官方主大厅（对照《三国杀：一将成名》现代实机主界面）
 * @description
 * - 顶部 46px 极细半透黑金状态条：方形官印头像、官阶、6 枚可点击系列勋章（武/冥/谋/威/乐/神，直达图鉴对应系列）、欢乐豆、段位；
 * - 中央全幅看板大将舞台（呼吸微动、势力光晕、左上竖排暗红烫金名匾、点击立绘播放台词水墨气泡）；
 * - 底部中央官方标志性「横向金丝模式切换带」：斗地主 | 欢乐成双 | 经典身份 | 单挑 | 一打七，选中的浮成金匾，上方浮现当前模式精简配置条；
 * - 底部通栏 50px 极简黑金导航坞：官阶战绩 | 武将图鉴 | 设置。
 */
import { lib, game } from "noname";
import { h, setCharacterImage, fadeCharacterImage, fmt, toast, fxRandom } from "../dom.js";
import { fillPrefixedName } from "../names.js";
import { getProfile, saveProfile, getOfficialRank, getDuoRank, canClaimRelief, claimRelief, BEAN_ROOMS, getRoom, RELIEF_LINE, RELIEF_BEANS } from "../store.js";
import { characterInfo, defaultFeatured } from "../roster.js";
import { characterLines, playLine } from "../skilltext.js";
import { factionEmblem, rarityBadge } from "../emblem.js";
import { playSound, unlockAudioOnGesture } from "../audio.js";
import { planSortie } from "../sortie.js";
import { FOE_KINDS, TURN_ORDERS, foeKind, saveFoeKind, saveTurnOrder, turnOrder } from "../duel.js";
import { SIEGE_KINDS, identityNumber, saveSiegeKind, siegeKind, siegeOn } from "../siege.js";
import { warmCatalog } from "../catalog.js";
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

/** 本体的模式对应大厅哪块牌匾，其余的都算身份局 */
const TAB_OF_MODE = { doudizhu: "doudizhu", versus: "duo", single: "solo" };

/** 顶栏系列勋章（点击直达图鉴对应系列） */
const SERIES_MEDALS = [
	{ key: "武庙", glyph: "武", color: "#d68c32", title: "武庙系列" },
	{ key: "冥", glyph: "冥", color: "#a82438", title: "冥系列" },
	{ key: "谋", glyph: "谋", color: "#3d78cc", title: "十周年谋系列" },
	{ key: "威", glyph: "威", color: "#c94432", title: "威系列" },
	{ key: "乐", glyph: "乐", color: "#3aa16c", title: "乐系列" },
	{ key: "神将", glyph: "神", color: "#d4a63c", title: "神将系列" },
];

/** 底部官方导航坞精细 SVG 图标（官印 / 兵书 / 机括，双线描金，与牌匾同一套笔触） */
const NAV_ICONS = {
	records: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v3.2c0 2.9-2.2 5.3-5 5.3s-5-2.4-5-5.3V4z"/><path d="M7 5.5H4.6c0 2.3 1.2 3.8 3 4.2M17 5.5h2.4c0 2.3-1.2 3.8-3 4.2"/><path d="M12 12.5v3.2M8.6 20h6.8l-.9-4.3H9.5z"/><path d="M10.4 7.2l1.6-1.4 1.6 1.4-1.6 1.6z" fill="currentColor" stroke="none"/></svg>`,
	codex: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5c2.6-1.2 5.3-1.2 8 .4 2.7-1.6 5.4-1.6 8-.4V19c-2.6-1.2-5.3-1.2-8 .4-2.7-1.6-5.4-1.6-8-.4V5.5z"/><path d="M12 5.9v13.5"/><path d="M6.4 9.2c1.4-.4 2.6-.3 3.6.2M6.4 12.4c1.4-.4 2.6-.3 3.6.2M14 9.4c1-.5 2.2-.6 3.6-.2M14 12.6c1-.5 2.2-.6 3.6-.2"/></svg>`,
	settings: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.8l1.7 2.3 2.8-.6.6 2.8 2.3 1.7-1.3 2.5 1.3 2.5-2.3 1.7-.6 2.8-2.8-.6L12 21.2l-1.7-2.3-2.8.6-.6-2.8-2.3-1.7L5.9 12 4.6 9.5l2.3-1.7.6-2.8 2.8.6z"/><circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></svg>`,
};

/** 看板名匾下方的朱红印章文字（两列竖排：右列系列名，左列「之印」） */
const SEAL_WORDS = {
	武庙: "武庙",
	冥: "冥将",
	谋: "谋将",
	威: "威将",
	乐: "乐将",
	神将: "神将",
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

	const lobby = h("div.plus-lobby.plus-lobby-official", {
		dataset: { context: host.context },
	});
	const bg = h("div.plus-lobby-bg");
	bg.style.backgroundImage = `url("${lib.assetURL}image/background/xinsha_bg.jpg")`;
	lobby.append(bg, h("div.plus-lobby-moon"), h("div.plus-lobby-beams", null, [h("i"), h("i"), h("i")]), h("div.plus-lobby-vignette"));
	root.appendChild(lobby);
	const particles = createParticles(lobby);

	const top = h("header.plus-lobby-top");
	const hero = h("section.plus-hero");
	const modeRibbonWrap = h("section.plus-mode-ribbon-wrap");
	const nav = h("nav.plus-lobby-nav");
	const panelLayer = h("div.plus-panel-layer");
	lobby.append(top, hero, modeRibbonWrap, nav, panelLayer);

	/** 点昵称就地改名：回车或点别处保存，Esc 放弃 */
	const renameSelf = node => {
		if (node.querySelector("input")) return;
		let settled = false;
		const finish = save => {
			if (settled) return;
			settled = true;
			const name = input.value.trim();
			if (save && name) game.saveConfig("connect_nickname", name);
			renderTop();
		};
		const input = h("input.plus-nick-input", {
			type: "text",
			maxLength: 8,
			value: node.textContent,
			onblur: () => finish(true),
			onkeydown: e => {
				e.stopPropagation();
				if (e.key === "Enter") finish(true);
				else if (e.key === "Escape") finish(false);
			},
		});
		node.replaceChildren(input);
		input.focus();
		input.select();
	};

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
							playSound("confirm");
							toast(`领取每日救济豆 <b>+${fmt(got)}</b>`, { type: "gold" });
							renderTop();
						}
					},
				})
			: null;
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
						h("div.plus-nick", { text: nickname, title: "点击改名", onclick: e => renameSelf(e.currentTarget) }),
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
				h(
					"div.plus-duo",
					{
						style: { "--tier-color": duo.color },
						title: "欢乐成双排位段位",
						onclick: () => {
							activeMode = "duo";
							renderRibbon();
						},
					},
					[h("span.plus-duo-gem"), h("span.plus-duo-name", { text: duo.name }), renderDuoStars(duo)]
				),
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
		const figure = fadeCharacterImage(h("div.plus-hero-img"), info.id);
		const bubble = h("div.plus-hero-bubble");
		const stampWord = SEAL_WORDS[info.series] || "名将";
		const stamp = h("div.plus-hero-stamp", { title: `${info.series ? `${info.series}系列` : "十周年"}珍藏` }, [h("span", { text: `${stampWord}之印` })]);
		const heroName = h("div.plus-hero-name");
		fillPrefixedName(heroName, info.id);
		const seal = h("div.plus-hero-seal", null, [heroName, info.title ? h("div.plus-hero-title", { text: info.title }) : null, stamp]);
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
		hero.replaceChildren(h("div.plus-hero-glow"), h("div.plus-hero-stage", { onclick: speak, title: "点击立绘 · 聆听台词" }, [figure, h("div.plus-hero-shine")]), h("div.plus-hero-side", null, [seal, tags]), bubble);
	};

	/* ---------------- 官方标志性：横向金丝模式切换带 ---------------- */
	let activeMode = TAB_OF_MODE[lib.config.mode] || (siegeOn() ? "siege" : "identity");
	const readIdentityPlayers = () => (identityNumber() === "5" ? 5 : 8);
	const readDdzStyle = () => {
		const raw = lib.config.mode_config?.doudizhu?.doudizhu_mode || "normal";
		return DDZ_STYLES.some(([id]) => id === raw) ? raw : "normal";
	};
	let identityPlayers = readIdentityPlayers();
	/** 上一次画出的模式：只有真正切换模式时主牌匾才播放浮起动效，改场次/玩法不重播 */
	let renderedMode = "";
	let ddzStyle = readDdzStyle();

	const launchMode = key => {
		playSound("enter");
		if (key === "doudizhu") {
			if (profile.beans < getRoom().min) {
				toast("欢乐豆不足，已为你切换到新手场", { type: "warn" });
				profile.room = "novice";
				saveProfile();
			}
			enterMode("doudizhu", { style: ddzStyle }, host);
		} else if (key === "duo") {
			enterMode("duo", {}, host);
		} else if (key === "solo") {
			enterMode("solo", {}, host);
		} else if (key === "siege") {
			enterMode("siege", {}, host);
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
									toast(`${r.name}需要 ${fmt(r.min)} 欢乐豆`, {
										type: "warn",
									});
									return;
								}
								profile.room = r.id;
								saveProfile();
								playSound("tab");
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
								playSound("tab");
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
				h("div.plus-ribbon-duo-info", { style: { "--tier-color": duo.color } }, [h("span.plus-duo-gem"), h("b", { text: `2V2 排位 · ${duo.name}` }), renderDuoStars(duo)]),
				h("button.plus-ribbon-go", {
					type: "button",
					text: "进入排位赛",
					onclick: () => launchMode("duo"),
				}),
			]);
		} else if (activeMode === "solo") {
			subBar = h("div.plus-ribbon-sub", null, [
				h(
					"div.plus-ribbon-group",
					null,
					FOE_KINDS.map(([kind, name, hint]) =>
						h(`button.plus-rchip${kind === foeKind() ? ".on" : ""}`, {
							type: "button",
							html: `${name}<em>${hint}</em>`,
							onclick: () => {
								saveFoeKind(kind);
								playSound("tab");
								renderRibbon();
							},
						})
					)
				),
				h("span.plus-rsep"),
				h(
					"div.plus-ribbon-group",
					null,
					TURN_ORDERS.map(([kind, name, hint]) =>
						h(`button.plus-rchip${kind === turnOrder() ? ".on" : ""}`, {
							type: "button",
							text: name,
							title: hint,
							onclick: () => {
								saveTurnOrder(kind);
								playSound("tab");
								renderRibbon();
							},
						})
					)
				),
				h("button.plus-ribbon-go", {
					type: "button",
					text: "开始单挑",
					onclick: () => launchMode("solo"),
				}),
			]);
		} else if (activeMode === "siege") {
			subBar = h("div.plus-ribbon-sub", null, [
				h(
					"div.plus-ribbon-group",
					null,
					SIEGE_KINDS.map(([kind, name, hint]) =>
						h(`button.plus-rchip${kind === siegeKind() ? ".on" : ""}`, {
							type: "button",
							html: `${name}<em>${hint}</em>`,
							onclick: () => {
								saveSiegeKind(kind);
								playSound("tab");
								renderRibbon();
							},
						})
					)
				),
				h("button.plus-ribbon-go", {
					type: "button",
					text: "开始一打七",
					onclick: () => launchMode("siege"),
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
								playSound("tab");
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

		const switched = renderedMode !== activeMode;
		renderedMode = activeMode;
		const modeBtn = (key, title, sub) => {
			const isOn = activeMode === key;
			return h(
				`button.plus-ribbon-tab.tab-${key}${isOn ? ".on" : ""}${isOn && switched ? ".switched" : ""}`,
				{
					type: "button",
					onclick: () => {
						if (activeMode === key) {
							launchMode(key);
							return;
						}
						activeMode = key;
						playSound("tab");
						renderRibbon();
					},
				},
				[
					isOn ? h("span.plus-ribbon-sheen") : null,
					h("span.plus-ribbon-title", { text: title }),
					h("small.plus-ribbon-cap", {
						text: isOn ? `${sub} · 再次点击开战` : sub,
					}),
				]
			);
		};

		if (switched) subBar.classList.add("switched");
		// 选中时上面那排已经写着先后手，牌匾上再写就放不下了
		const foeName = FOE_KINDS.find(([kind]) => kind === foeKind())[1];
		const soloCap = activeMode === "solo" || turnOrder() === "random" ? foeName : `${foeName} · ${TURN_ORDERS.find(([kind]) => kind === turnOrder())[1]}`;
		modeRibbonWrap.replaceChildren(subBar, h("div.plus-mode-ribbon", null, [modeBtn("doudizhu", "斗地主", `${room.name} · ${DDZ_STYLES.find(s => s[0] === ddzStyle)?.[1] || "休闲"}`), modeBtn("duo", "排位赛", `欢乐成双 · ${duo.name}`), modeBtn("identity", "经典场", identityPlayers === 8 ? "八人军争" : "五人军争"), modeBtn("solo", "单挑", soloCap), modeBtn("siege", "一打七", SIEGE_KINDS.find(([kind]) => kind === siegeKind())[1])]));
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
		playSound("open");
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
			onSortie: id => {
				planSortie(id);
				launchMode(activeMode);
			},
			refresh: () => {
				renderTop();
				renderRibbon();
			},
		};
		if (name === "codex") panel = openCodex(ctx);
		else if (name === "records") panel = openRecords(ctx);
		if (panel) setBackdropPaused(true);
	};

	const navButton = (iconKey, text, onclick) => h("button.plus-nav-btn", { type: "button", onclick }, [h("span.plus-nav-glyph", { html: NAV_ICONS[iconKey] || "" }), h("span.plus-nav-text", { text })]);

	nav.append(
		navButton("records", "官阶战绩", () => openPanel("records")),
		navButton("codex", "武将图鉴", () => openPanel("codex")),
		navButton("settings", "设置", () => {
			closePanel();
			setBackdropPaused(true);
			openSettings({
				context: "lobby",
				openNative: host.openMenu,
				onClose: () => !panel && setBackdropPaused(false),
			});
		})
	);

	const onKey = e => {
		if (e.key === "Escape" && panel && !e.isComposing) {
			e.stopPropagation();
			playSound("close");
			if (!panel.back?.()) closePanel();
		}
	};
	window.addEventListener("keydown", onKey, true);

	renderTop();
	renderHero();
	renderRibbon();
	particles.start();
	requestAnimationFrame(() => lobby.classList.add("shown"));
	// 大厅闲下来以后先把武将目录整理好，第一次打开图鉴就不用等
	const warm = setTimeout(() => warmCatalog(), 1600);

	return {
		destroy() {
			clearTimeout(bubbleTimer);
			clearTimeout(warm);
			window.removeEventListener("keydown", onKey, true);
			closePanel();
			particles.destroy();
			lobby.remove();
		},
	};
}
