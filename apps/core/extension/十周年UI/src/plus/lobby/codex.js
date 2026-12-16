/**
 * @fileoverview 武将图鉴：1:1 对照官方《三国杀十周年》暖宣纸砂金「武将」与「武将详情」两级页面
 * @description
 * - 列表页：左侧深栗色系列/势力栏（选中呈暖米金高光）+ 顶部简洁筛选与搜索 + 暖砂金宣纸画布上的官方大卡；
 * - 详情页：左侧高清立绘竖卡（势力竖条、底部 SSS/SS 品质、右下勾玉、「经典形象」条）+ 右侧半透可可色技能板（带右侧竖排「技能 / 配音」金书签页签）+ 底部暗棕按钮；
 * - 顶栏左上角「← 武将图鉴 / ← 武将详情」斜切大牌匾 + 右上角 44px 稳态不跳位关闭键。
 */
import { lib, game } from "noname";
import { h, setCharacterImage, toast, fxRandom } from "../dom.js";
import { getRoster, characterInfo, rosterSource, allRosterIds, defaultFeatured } from "../roster.js";
import { skillScroll, isBanned, markPlaying } from "../scroll.js";
import { characterLines, dieLines, skillName, playLine } from "../skilltext.js";
import { factionEmblem, rarityBadge, RARITY_TEXT } from "../emblem.js";
import { getProfile } from "../store.js";
import { playSound } from "../audio.js";
import { createPanel } from "./panel.js";

const FACTION_ORDER = ["wei", "shu", "wu", "qun", "jin", "shen", "ming"];
const POOL_MODES = ["斗地主", "欢乐成双", "八人军争"];
const CARD_GEMS = 5;

function toggleBan(id) {
	const banned = [...(lib.config.banned || [])];
	const index = banned.indexOf(id);
	if (index >= 0) banned.splice(index, 1);
	else banned.push(id);
	game.saveConfig("banned", banned);
	return index < 0;
}

function cardHp(info) {
	const finite = Number.isFinite(info.hp) && Number.isFinite(info.maxHp);
	const hpText = finite ? `${info.hp}/${info.maxHp}` : "∞";
	const node = h("div.plus-card-hp", { title: `体力 ${hpText}` });
	if (!finite || info.maxHp > CARD_GEMS) {
		node.classList.add("compact");
		node.append(h("span.plus-hp-num", { text: finite ? String(info.hp) : "∞" }), h("span.plus-hp-slash", { text: "/" }), h("span.plus-hp-num", { text: finite ? String(info.maxHp) : "∞" }), h("i.plus-gem"));
		return node;
	}
	for (let i = 0; i < info.maxHp; i++) node.append(h(`i.plus-gem${i < info.hp ? "" : ".empty"}`));
	return node;
}

/**
 * 详情卡右下角官方竖排体力（对照威吕布官方实机）：5 体力以内一颗颗勾玉自下而上竖排，空血槽暗显；
 * 超过 5 体力改成「4 / 7 勾玉」紧凑数字，绝不撞品质徽章。
 */
function detailCardHp(info) {
	const finite = Number.isFinite(info.hp) && Number.isFinite(info.maxHp);
	const hpText = finite ? `${info.hp}/${info.maxHp}` : "∞";
	const armor = info.hujia ? h("span.plus-dp-hp-armor", { text: `+${info.hujia}`, title: `护甲 ${info.hujia}` }) : null;
	if (finite && info.maxHp > 0 && info.maxHp <= CARD_GEMS) {
		const gems = Array.from({ length: info.maxHp }, (_, i) => h(`i.plus-gem${i < info.hp ? "" : ".empty"}`));
		return h("div.plus-dp-hp-stack.gems", { title: `体力 ${hpText}` }, [...gems, armor]);
	}
	return h("div.plus-dp-hp-stack", { title: `体力 ${hpText}` }, [h("span.plus-dp-hp-cur", { text: finite ? String(info.hp) : "∞" }), h("span.plus-dp-hp-sep", { text: "/" }), h("span.plus-dp-hp-max", { text: finite ? String(info.maxHp) : "∞" }), h("i.plus-gem"), armor]);
}

/** 详情竖卡四角鎏金云纹包角（单个 SVG，四角各放一份、用 CSS 镜像） */
const CORNER_SVG = `<svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="plusCornerGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff4c8"/><stop offset=".45" stop-color="#e8b85a"/><stop offset="1" stop-color="#8a5418"/></linearGradient></defs><path d="M3 45V12C3 6.5 6.5 3 12 3h33" fill="none" stroke="url(#plusCornerGold)" stroke-width="3" stroke-linecap="round"/><path d="M8.5 40V14.5c0-3.5 2.5-6 6-6H40" fill="none" stroke="url(#plusCornerGold)" stroke-width="1.2" stroke-linecap="round" opacity=".85"/><path d="M14 22c0-4.4 3.6-8 8-8 3.3 0 6 2.7 6 6 0 2.4-2 4.4-4.4 4.4-1.8 0-3.2-1.4-3.2-3.2 0-1.3 1-2.3 2.3-2.3" fill="none" stroke="url(#plusCornerGold)" stroke-width="2" stroke-linecap="round"/><circle cx="3.2" cy="3.2" r="2.6" fill="url(#plusCornerGold)"/></svg>`;

const corners = () =>
	h(
		"div.plus-dp-corners",
		null,
		["tl", "tr", "bl", "br"].map(pos => h(`i.plus-dp-corner.${pos}`, { html: CORNER_SVG }))
	);

const plaque = (text, onclick, extra = "") => h(`button.plus-plaque${extra}`, { type: "button", onclick }, [h("span", { text })]);

export function openCodex(ctx) {
	const roster = getRoster();
	const tabs = ["全部", ...Object.keys(roster)];
	const infos = new Map();
	for (const id of allRosterIds()) {
		const info = characterInfo(id);
		if (info) infos.set(id, info);
	}
	let tab = ctx.initialTab && tabs.includes(ctx.initialTab) ? ctx.initialTab : "全部";
	let faction = "all";
	let keyword = "";
	let detailTab = "skills";
	const currentFeatured = () => (typeof ctx.featuredId === "function" ? ctx.featuredId() : getProfile().featured || defaultFeatured());
	let selected = currentFeatured();

	const search = h("input.plus-search", {
		type: "search",
		placeholder: "搜索关键字（如：赵云）",
		oninput: e => {
			keyword = e.target.value.trim();
			showList();
			renderGrid();
		},
	});
	const panel = createPanel(ctx, "武将图鉴", "codex", [search]);

	const rail = h("div.plus-faction-rail");
	const tabBar = h("div.plus-tabs");
	const grid = h("div.plus-codex-grid");
	const footer = h("div.plus-codex-source");
	const listView = h("div.plus-codex-list", null, [rail, h("div.plus-codex-main", null, [tabBar, grid, footer])]);
	const page = h("div.plus-codex-page");
	panel.body.append(listView, page);

	const setView = view => {
		panel.root.dataset.view = view;
		panel.setTitle(view === "detail" ? "武将详情" : "武将图鉴");
	};
	const showList = () => setView("list");
	setView("list");

	const lazy = new IntersectionObserver(
		entries => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				const node = entry.target;
				setCharacterImage(node.querySelector(".plus-card-img"), node.dataset.id);
				lazy.unobserve(node);
			}
		},
		{ root: grid, rootMargin: "160px" }
	);

	const idsOfTab = () => (tab === "全部" ? [...infos.keys()] : (roster[tab] || []).filter(id => infos.has(id)));

	/* ---------------- 左侧势力栏 ---------------- */
	const renderRail = () => {
		const counts = new Map();
		for (const id of idsOfTab()) {
			const group = infos.get(id).group;
			counts.set(group, (counts.get(group) || 0) + 1);
		}
		const groups = [...counts.keys()].sort((a, b) => {
			const ia = FACTION_ORDER.indexOf(a);
			const ib = FACTION_ORDER.indexOf(b);
			return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
		});
		if (faction !== "all" && !counts.has(faction)) faction = "all";
		const total = [...counts.values()].reduce((a, b) => a + b, 0);
		const button = (key, emblem, label, count) =>
			h(
				`button.plus-rail-btn${faction === key ? ".on" : ""}`,
				{
					type: "button",
					onclick: () => {
						if (faction === key) return;
						faction = key;
						playSound("tick");
						renderRail();
						renderGrid();
					},
					title: `${label}（${count}）`,
				},
				[emblem, h("span.plus-rail-label", { text: label }), h("small", { text: count })]
			);
		rail.replaceChildren(
			button("all", h("span.plus-emblem.all", { dataset: { glyph: "text" } }, [h("b.plus-emblem-text", { text: "全" })]), "全部", total),
			...groups.map(group => {
				const name = plainGroupName(group);
				return button(group, factionEmblem(group, name, { title: false }), name, counts.get(group));
			})
		);
	};

	/* ---------------- 顶部系列标签 ---------------- */
	const renderTabs = () => {
		tabBar.replaceChildren(
			...tabs.map(name =>
				h(`button.plus-tab${name === tab ? ".on" : ""}`, {
					type: "button",
					html: `${name}<small>${name === "全部" ? infos.size : (roster[name] || []).filter(id => infos.has(id)).length}</small>`,
					onclick: () => {
						if (tab === name) return;
						tab = name;
						playSound("tick");
						renderTabs();
						renderRail();
						renderGrid();
					},
				})
			)
		);
	};

	/* ---------------- 武将卡网格 ---------------- */
	const renderGrid = () => {
		lazy.disconnect();
		const kw = keyword.toLowerCase();
		const list = idsOfTab()
			.map(id => infos.get(id))
			.filter(info => (faction === "all" || info.group === faction) && (!kw || info.name.toLowerCase().includes(kw) || info.id.toLowerCase().includes(kw) || info.title.toLowerCase().includes(kw)));
		grid.replaceChildren(
			...list.map(info => {
				const node = h(`div.plus-card${info.id === selected ? ".on" : ""}${isBanned(info.id) ? ".banned" : ""}`, {
					dataset: { id: info.id, group: info.group, rarity: info.rarity },
					title: info.title ? `${info.name}「${info.title}」` : info.name,
					onclick: () => openDetail(info.id),
				});
				node.append(...[h("div.plus-card-img"), h("div.plus-card-strip"), factionEmblem(info.group, info.groupName, { title: false }), h("div.plus-card-name", { text: info.name }), cardHp(info), rarityBadge(info.rarity, { size: 46 }), h("div.plus-card-frame")].filter(Boolean));
				lazy.observe(node);
				return node;
			})
		);
		if (!list.length) grid.append(h("div.plus-empty", { text: "没有找到符合条件的武将" }));
		footer.textContent = `共 ${list.length} 名 · 名单来源：${rosterSource()}`;
	};

	/* ---------------- 官方风格详情页（对照威吕布官方图） ---------------- */
	let quoteTimer = 0;
	const openDetail = id => {
		selected = id;
		detailTab = "skills";
		playSound("swish");
		grid.querySelectorAll(".plus-card.on").forEach(n => n.classList.remove("on"));
		const safeId = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(id) : id.replace(/"/g, '\\"');
		grid.querySelector(`.plus-card[data-id="${safeId}"]`)?.classList.add("on");
		renderDetail();
		setView("detail");
	};

	const renderDetail = () => {
		const info = infos.get(selected) || characterInfo(selected);
		if (!info) {
			page.replaceChildren(h("div.plus-empty", { text: "选择武将查看详情" }));
			return;
		}
		clearTimeout(quoteTimer);
		const banned = isBanned(info.id);
		const featured = currentFeatured() === info.id;
		page.dataset.group = info.group;

		const skillVoiceLines = characterLines(info.id, info.skills).filter(line => line.text);
		const deathVoiceLines = dieLines(info.id)
			.filter(line => line.text)
			.map(line => ({ skill: "", isDeath: true, ...line }));
		const lines = [...skillVoiceLines, ...deathVoiceLines];
		const quote = h("div.plus-dp-quote");
		const speak = (specificLine, row) => {
			playSound("tick");
			const pool = skillVoiceLines.length ? skillVoiceLines : lines;
			const line = specificLine || (pool.length ? pool[Math.floor(fxRandom() * pool.length)] : null);
			const audio = line ? playLine(line) : undefined;
			markPlaying(row || heroCard, audio);
			quote.textContent = line ? line.text : info.title || `${info.name}，听候调遣！`;
			quote.classList.remove("show");
			void quote.offsetWidth;
			quote.classList.add("show");
			clearTimeout(quoteTimer);
			quoteTimer = setTimeout(() => quote.classList.remove("show"), 4200);
		};

		// 左侧官方竖版大卡（对照威吕布官方实机：龙纹角饰 + 势力竖条 + 名字 + 底部 SSS/SS + 右下竖排体力 + 经典形象条）
		const heroCard = h(
			"div.plus-dp-card",
			{
				dataset: { group: info.group, rarity: info.rarity },
				onclick: () => speak(),
				title: "点击立绘 · 聆听台词",
			},
			[setCharacterImage(h("div.plus-dp-img"), info.id), h("div.plus-dp-strip", null, [factionEmblem(info.group, info.groupName, { size: 38 }), h("span.plus-dp-vname", { text: info.name }), h("span.plus-dp-tier", { text: info.series ? `${info.series}` : "五阶" }), h("span.plus-dp-fseal", { dataset: { group: info.group }, title: `${info.groupName || ""}势力`, text: (info.groupName || "群").slice(0, 1) })]), h("div.plus-dp-card-rarity", { dataset: { rarity: info.rarity } }, [rarityBadge(info.rarity, { size: 70 })]), h("div.plus-dp-card-hp", null, [detailCardHp(info)]), h("div.plus-dp-card-foot", { text: info.title ? `${info.title} · 经典形象` : "经典形象" }), corners()]
		);

		const stage = h("div.plus-dp-stage", null, [heroCard, quote, h("div.plus-dp-stand", null, [plaque("聆听台词", () => speak())])]);

		// 右侧半透可可色信息板 + 右边缘竖排「技能 / 配音」金书签
		const contentArea =
			detailTab === "skills"
				? h("div.plus-dp-skills", null, [skillScroll(info, { voice: true })])
				: h(
						"div.plus-dp-voices",
						null,
						lines.length
							? lines.map(line =>
									h(
										`button.plus-dp-voice-row${line.isDeath ? ".die" : ""}`,
										{
											type: "button",
											onclick: e => speak(line, e.currentTarget),
										},
										[h("span.plus-dp-voice-tag", { text: line.isDeath ? "阵亡" : line.skill ? skillName(line.skill) : "台词" }), h("span.plus-dp-voice-text", { text: line.text }), h("span.plus-dp-voice-icon", { title: "播放" }, [h("i"), h("i"), h("i"), h("i")])]
									)
								)
							: [h("div.plus-empty", { text: "暂无文字台词记录" })]
					);

		const bookmarks = h("div.plus-dp-bookmarks", null, [
			h(`button.plus-dp-bookmark${detailTab === "skills" ? ".on" : ""}`, {
				type: "button",
				text: "技能",
				onclick: () => {
					if (detailTab === "skills") return;
					detailTab = "skills";
					playSound("tick");
					renderDetail();
				},
			}),
			h(`button.plus-dp-bookmark${detailTab === "voices" ? ".on" : ""}`, {
				type: "button",
				text: "配音",
				onclick: () => {
					if (detailTab === "voices") return;
					detailTab = "voices";
					playSound("tick");
					renderDetail();
				},
			}),
		]);

		const modes = POOL_MODES.map(name => h(`span.plus-dp-mode${banned ? "" : ".on"}`, { text: name }));
		const sheet = h("div.plus-dp-sheet-wrap", null, [
			h("div.plus-dp-sheet", null, [
				h("div.plus-dp-headbar", null, [h("span.plus-dp-rec-tag", { text: "排位推荐" }), info.series ? h("span.plus-dp-series", { text: `${info.series}系列` }) : null, h("span.plus-dp-grade", { text: `品质：${RARITY_TEXT[info.rarity] || "史诗"}` }), h("div.plus-dp-modes", null, modes)]),
				contentArea,
				h("div.plus-dp-actions", null, [
					plaque("返回图鉴", () => {
						playSound("tick");
						showList();
					}),
					plaque(
						featured ? "已是看板" : "设为看板",
						() => {
							if (currentFeatured() === info.id) return;
							ctx.onFeatured(info.id);
							playSound("chime");
							toast(`已将 <b>${info.name}</b> 设为大厅看板将`, { type: "gold" });
							renderDetail();
						},
						featured ? ".disabled" : ""
					),
					plaque(
						banned ? "启用此将" : "禁用此将",
						() => {
							const nowBanned = toggleBan(info.id);
							playSound("tick");
							toast(nowBanned ? `${info.name} 已禁用，下一局生效` : `${info.name} 已启用`, { type: nowBanned ? "warn" : "info" });
							renderDetail();
							const safeId = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(info.id) : info.id.replace(/"/g, '\\"');
							grid.querySelector(`.plus-card[data-id="${safeId}"]`)?.classList.toggle("banned", nowBanned);
						},
						banned ? ".red" : ""
					),
				]),
			]),
			bookmarks,
		]);
		page.replaceChildren(stage, sheet);
	};

	renderTabs();
	renderRail();
	renderGrid();

	panel.back = () => {
		if (panel.root.dataset.view !== "detail") return false;
		showList();
		return true;
	};
	const close = panel.close;
	panel.close = () => {
		clearTimeout(quoteTimer);
		lazy.disconnect();
		close();
	};
	return panel;
}

function plainGroupName(group) {
	const text = String(lib.translate?.[group] || "").replace(/<[^>]*>/g, "");
	return text.slice(0, 1) || group;
}
