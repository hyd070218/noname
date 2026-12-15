/**
 * @fileoverview 十周年主大厅
 * @description
 * 宫殿月夜背景 + Canvas 微粒；顶部状态栏（头像框、官阶、欢乐豆、欢乐成双段位、声音/设置）；
 * 左侧看板大将（呼吸、势力光晕、竖排烫金印章、点击播放台词气泡）；右侧三大模式卡；底部导航。
 * 宿主（牌桌浮层）与模式跳转见 host.js。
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

/** 斗地主玩法：直接对应本体 doudizhu_mode，叫分牌匾出现在“欢乐”“智斗”里 */
const DDZ_STYLES = [
	["normal", "休闲", "本体休闲斗地主：随机地主，倍率按一倍计"],
	["huanle", "欢乐", "欢乐斗地主：轮流抢地主"],
	["online", "智斗", "智斗三国：不叫 / 一倍 / 两倍 / 三倍 叫分"],
];

/** 身份局人数对应的身份配置（本体军争身份局） */
const IDENTITY_SETUP = { 8: "1主 2忠 4反 1内", 5: "1主 1忠 2反 1内" };

/** 模式卡底图：选画面锐利的十周年现代原画（本体自带图片） */
const MODE_ART = {
	doudizhu: ["xin_xusheng", "shen_ganning", "shen_lvbu"],
	duo: ["yue_daqiao", "yue_xiaoqiao"],
	identity: ["shen_liubei", "shen_guanyu"],
};

const firstExisting = list => list.find(id => lib.character?.[id]);

/**
 * 挂载大厅
 * @param {HTMLElement} root
 * @param {{ context: "overlay", close: Function, openMenu?: Function }} host
 * @returns {{ destroy(): void }}
 */
export function mountLobby(root, host) {
	unlockAudioOnGesture();
	const profile = getProfile();
	// 看板将不存在（如卸载了提供它的扩展）时临时用默认将展示，但不覆盖玩家的选择
	const featuredId = () => (profile.featured && lib.character?.[profile.featured] ? profile.featured : defaultFeatured());

	const lobby = h("div.plus-lobby", { dataset: { context: host.context } });
	const bg = h("div.plus-lobby-bg");
	bg.style.backgroundImage = `url("${lib.assetURL}image/background/xinsha_bg.jpg")`;
	lobby.append(bg, h("div.plus-lobby-moon"), h("div.plus-lobby-vignette"));
	root.appendChild(lobby);
	const particles = createParticles(lobby);

	const top = h("header.plus-lobby-top");
	const hero = h("section.plus-hero");
	const modes = h("section.plus-modes");
	const nav = h("nav.plus-lobby-nav");
	const panelLayer = h("div.plus-panel-layer");
	lobby.append(top, hero, modes, nav, panelLayer);

	/* ---------------- 顶部状态栏 ---------------- */
	const renderTop = () => {
		const rank = getOfficialRank(profile);
		const duo = getDuoRank(profile.stars);
		const nickname = lib.config.connect_nickname || "无名玩家";
		const avatar = setCharacterImage(h("div.plus-avatar-img"), featuredId());
		const relief = canClaimRelief(profile)
			? h("button.plus-relief", {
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
		top.replaceChildren(
			h("div.plus-profile", null, [h("div.plus-avatar", null, [avatar, h("div.plus-avatar-ring")]), h("div.plus-id", null, [h("div.plus-nick", { text: nickname }), h("div.plus-official", { style: { "--rank-color": rank.color }, title: rank.next ? `再胜 ${rank.next.wins - profile.wins} 场晋升「${rank.next.name}」` : "已至最高官阶" }, [h("span.plus-official-seal", { text: "官" }), h("span", { text: rank.name })])])]),
			h("div.plus-beans", { title: "欢乐豆：斗地主倍率场结算" }, [h("span.plus-bean-icon", { text: "豆" }), h("span.plus-bean-num", { text: fmt(profile.beans) }), relief]),
			h("div.plus-duo", { style: { "--tier-color": duo.color }, title: "欢乐成双段位" }, [
				h("span.plus-duo-gem"),
				h("span.plus-duo-name", { text: duo.name }),
				h(
					"span.plus-duo-stars",
					null,
					Array.from({ length: duo.max }, (_, i) => h(`i${i < duo.stars ? ".on" : ""}`, { text: "★" }))
				),
			]),
			h("div.plus-top-actions", null, [
				h("button.plus-icon-btn", {
					title: soundOn ? "关闭大厅与特效音效" : "开启大厅与特效音效",
					text: soundOn ? "♪" : "✕",
					onclick: () => {
						game.saveConfig(PLUS_KEYS.sound, !soundOn);
						if (!soundOn) playSound("tick");
						renderTop();
					},
				}),
				h("button.plus-icon-btn", { title: "体验设置", text: "⚙", onclick: () => openPanel("settings") }),
			])
		);
	};

	/* ---------------- 看板大将 ---------------- */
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
		const tags = h("div.plus-hero-tags", null, [factionEmblem(info.group, info.groupName, { size: 46 }), h("div.plus-hero-plates", null, [info.series ? h("span.plus-hero-series", { text: `${info.series}系列` }) : null, rarityBadge(info.rarity, { size: 46 })])]);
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
		hero.replaceChildren(h("div.plus-hero-glow"), h("div.plus-hero-stage", { onclick: speak, title: "点击聆听台词" }, [figure, h("div.plus-hero-shine")]), seal, tags, bubble, h("div.plus-hero-tip", { text: "点击立绘 · 聆听台词" }));
	};

	/* ---------------- 三大模式卡 ---------------- */
	let identityPlayers = Number(lib.config.mode_config?.identity?.player_number) === 5 ? 5 : 8;
	let ddzStyle = lib.config.mode_config?.doudizhu?.doudizhu_mode || "normal";
	const renderModes = () => {
		const duo = getDuoRank(profile.stars);
		const room = getRoom();

		const card = (key, title, sub, body, onEnter) => {
			const art = firstExisting(MODE_ART[key]);
			const artNode = h("div.plus-mode-art");
			if (art) setCharacterImage(artNode, art);
			const node = h(`div.plus-mode-card.mode-${key}`, {
				onclick: () => {
					playSound("drum2");
					node.classList.add("pressed");
					setTimeout(onEnter, 260);
				},
			});
			node.append(artNode, h("div.plus-mode-veil"), h("div.plus-mode-frame"), h("div.plus-mode-title", { text: title }), h("div.plus-mode-sub", { text: sub }), body || "", h("div.plus-mode-go.plus-plaque", null, [h("span", { text: "进入" })]), h("div.plus-mode-shine"));
			node.addEventListener("pointerenter", () => playSound("swish"));
			return node;
		};

		const styleRow = h(
			"div.plus-chip-row",
			null,
			DDZ_STYLES.map(([id, name, hint]) =>
				h(`button.plus-chip${id === ddzStyle ? ".on" : ""}`, {
					text: name,
					title: hint,
					onclick: e => {
						e.stopPropagation();
						ddzStyle = id;
						playSound("tick");
						renderModes();
					},
				})
			)
		);
		const rooms = h("div.plus-mode-options.rooms", null, [
			...BEAN_ROOMS.map(r => {
				const locked = profile.beans < r.min;
				return h(`button.plus-chip${r.id === room.id ? ".on" : ""}${locked ? ".locked" : ""}`, {
					html: `${r.name}<small>底分 ${fmt(r.base)}</small>`,
					title: locked ? `需要 ${fmt(r.min)} 欢乐豆` : `底分 ${fmt(r.base)}，叫分倍率与地主翻倍另计`,
					onclick: e => {
						e.stopPropagation();
						if (locked) {
							toast(`${r.name}需要 ${fmt(r.min)} 欢乐豆`, { type: "warn" });
							return;
						}
						profile.room = r.id;
						saveProfile();
						playSound("tick");
						renderModes();
					},
				});
			}),
			styleRow,
		]);

		const duoBadge = h("div.plus-mode-options.duo", { style: { "--tier-color": duo.color } }, [
			h("div.plus-duo-big", null, [h("span.plus-duo-gem"), h("b", { text: duo.name })]),
			h(
				"div.plus-duo-stars",
				null,
				Array.from({ length: duo.max }, (_, i) => h(`i${i < duo.stars ? ".on" : ""}`, { text: "★" }))
			),
		]);

		const counts = h(
			"div.plus-mode-options.players",
			null,
			[8, 5].map(n =>
				h(`button.plus-chip${n === identityPlayers ? ".on" : ""}`, {
					html: `${n === 8 ? "八人军争" : "五人军争"}<small>${IDENTITY_SETUP[n]}</small>`,
					onclick: e => {
						e.stopPropagation();
						identityPlayers = n;
						playSound("tick");
						renderModes();
					},
				})
			)
		);

		const go = (key, options) => {
			if (key === "doudizhu" && profile.beans < getRoom().min) {
				toast("欢乐豆不足，已为你切换到新手场", { type: "warn" });
				profile.room = "novice";
				saveProfile();
			}
			enterMode(key, options, host);
		};

		modes.replaceChildren(
			card("doudizhu", "斗地主", "欢乐豆倍率场", rooms, () => go("doudizhu", { style: ddzStyle })),
			card("duo", "欢乐成双", "2V2 排位", duoBadge, () => go("duo")),
			card("identity", "经典身份", "军争身份局", counts, () => go("identity", { players: identityPlayers }))
		);
	};

	/* ---------------- 底部导航与面板 ---------------- */
	let panel = null;
	const closePanel = () => {
		if (!panel) return;
		const current = panel;
		panel = null;
		current.close();
	};
	/** 面板盖住大厅时暂停背后的呼吸、漂移与微粒，只留面板自己的绘制 */
	const setBackdropPaused = paused => {
		lobby.classList.toggle("plus-panel-open", paused);
		if (paused) particles.stop();
		else particles.start();
	};
	const openPanel = name => {
		closePanel();
		playSound("swish");
		const ctx = {
			layer: panelLayer,
			host,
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
				renderTop();
				renderModes();
			},
		};
		if (name === "codex") panel = openCodex(ctx);
		else if (name === "records") panel = openRecords(ctx);
		else if (name === "settings") panel = openSettings(ctx);
		if (panel) setBackdropPaused(true);
	};

	const navButton = (icon, text, onclick) => h("button.plus-nav-btn", { onclick }, [h("span.plus-nav-icon", null, [h("b", { text: icon })]), h("span.plus-nav-text", { text })]);
	nav.append(
		navButton("將", "武将图鉴", () => openPanel("codex")),
		navButton("功", "战绩与战功", () => openPanel("records")),
		navButton("设", "体验设置", () => openPanel("settings")),
		host.context === "overlay" && host.openMenu
			? navButton("卷", "系统设置", () => {
					host.close();
					setTimeout(() => host.openMenu(), 400);
				})
			: null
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
	renderModes();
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
