/**
 * @fileoverview 武将图鉴：照官方十周年「武将」页的两级结构
 * @description
 * - 列表页：左侧势力栏（书法势力徽记）+ 顶部系列标签 + 中文搜索 + 官方收藏卡样式的武将卡（左侧势力色竖条、竖排名字、勾玉、品质字）；
 * - 详情页：左侧圆形木框里的金龙框立绘 + 底座「聆听台词」牌匾；右侧木纹信息板（势力徽记、名字、勾玉、评价、推荐使用、武将技能），
 *   底部三块牌匾「返回图鉴 / 设为看板 / 禁用此将」。单将开关写入本体禁将表，下一局生效。
 */
import { lib, game } from "noname";
import { h, setCharacterImage, toast, fxRandom } from "../dom.js";
import { getRoster, characterInfo, rosterSource, allRosterIds, defaultFeatured } from "../roster.js";
import { skillScroll, hpGems, isBanned } from "../scroll.js";
import { characterLines, playLine } from "../skilltext.js";
import { factionEmblem, rarityBadge, RARITY_TEXT } from "../emblem.js";
import { getProfile } from "../store.js";
import { playSound } from "../audio.js";
import { createPanel } from "./panel.js";

/** 势力栏顺序（不在表里的势力排在后面） */
const FACTION_ORDER = ["wei", "shu", "wu", "qun", "jin", "shen", "ming"];

/** 卡面上写出品质字的档位（普通、平凡不写，和官方一样只突出好卡） */
const CARD_RARITY = new Set(["legend", "epic", "rare"]);

/** 详情页「推荐使用」：十周年神仙精选将池生效的模式 */
const POOL_MODES = ["斗地主", "欢乐成双", "八人军争"];

/** 卡面勾玉最多画几颗，再多就写数字 */
const CARD_GEMS = 6;

/** 切换本体禁将表中的某个武将（下一局生效） */
function toggleBan(id) {
	const banned = [...(lib.config.banned || [])];
	const index = banned.indexOf(id);
	if (index >= 0) banned.splice(index, 1);
	else banned.push(id);
	game.saveConfig("banned", banned);
	return index < 0;
}

/** 卡面竖排勾玉 */
function cardHp(info) {
	const node = h("div.plus-card-hp", { title: `体力 ${info.hp}/${info.maxHp}` });
	if (info.maxHp > CARD_GEMS) {
		node.append(h("i.plus-gem"), h("span", { text: `${info.hp}/${info.maxHp}` }));
		return node;
	}
	for (let i = 0; i < info.maxHp; i++) node.append(h(`i.plus-gem${i < info.hp ? "" : ".empty"}`));
	return node;
}

/** 官方牌匾按钮 */
const plaque = (text, onclick, extra = "") => h(`button.plus-plaque${extra}`, { onclick }, [h("span", { text })]);

export function openCodex(ctx) {
	const roster = getRoster();
	const tabs = ["全部", ...Object.keys(roster)];
	const infos = new Map();
	for (const id of allRosterIds()) {
		const info = characterInfo(id);
		if (info) infos.set(id, info);
	}
	let tab = "全部";
	let faction = "all";
	let keyword = "";
	const currentFeatured = () => (typeof ctx.featuredId === "function" ? ctx.featuredId() : getProfile().featured || defaultFeatured());
	let selected = currentFeatured();

	const search = h("input.plus-search", {
		type: "search",
		placeholder: "搜索武将，如：赵云",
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

	/* ---------------- 势力栏 ---------------- */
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

	/* ---------------- 系列标签 ---------------- */
	const renderTabs = () => {
		tabBar.replaceChildren(
			...tabs.map(name =>
				h(`button.plus-tab${name === tab ? ".on" : ""}`, {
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

	/* ---------------- 武将卡 ---------------- */
	const renderGrid = () => {
		lazy.disconnect();
		const list = idsOfTab()
			.map(id => infos.get(id))
			.filter(info => (faction === "all" || info.group === faction) && (!keyword || info.name.includes(keyword) || info.id.includes(keyword) || info.title.includes(keyword)));
		grid.replaceChildren(
			...list.map(info => {
				const node = h(`div.plus-card${info.id === selected ? ".on" : ""}${isBanned(info.id) ? ".banned" : ""}`, {
					dataset: { id: info.id, group: info.group, rarity: info.rarity },
					title: info.title ? `${info.name}「${info.title}」` : info.name,
					onclick: () => openDetail(info.id),
				});
				node.append(h("div.plus-card-img"), h("div.plus-card-strip"), factionEmblem(info.group, info.groupName, { title: false }), h("div.plus-card-name", { text: info.name }), cardHp(info), CARD_RARITY.has(info.rarity) ? h("div.plus-card-rarity", { dataset: { rarity: info.rarity }, text: RARITY_TEXT[info.rarity] }) : null, h("div.plus-card-frame"));
				lazy.observe(node);
				return node;
			})
		);
		if (!list.length) grid.append(h("div.plus-empty", { text: "没有找到符合条件的武将" }));
		footer.textContent = `共 ${list.length} 名 · 名单来源：${rosterSource()}`;
	};

	/* ---------------- 详情页 ---------------- */
	let quoteTimer = 0;
	const openDetail = id => {
		selected = id;
		playSound("swish");
		grid.querySelectorAll(".plus-card.on").forEach(n => n.classList.remove("on"));
		grid.querySelector(`.plus-card[data-id="${id}"]`)?.classList.add("on");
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

		const quote = h("div.plus-dp-quote");
		const speak = () => {
			const lines = characterLines(info.id, info.skills).filter(line => line.text);
			playSound("tick");
			const line = lines.length ? lines[Math.floor(fxRandom() * lines.length)] : null;
			if (line) playLine(line);
			quote.textContent = line ? line.text : info.title || `${info.name}，听候调遣！`;
			quote.classList.remove("show");
			void quote.offsetWidth;
			quote.classList.add("show");
			clearTimeout(quoteTimer);
			quoteTimer = setTimeout(() => quote.classList.remove("show"), 4200);
		};

		const stage = h("div.plus-dp-stage", null, [h("div.plus-dp-moon"), h("div.plus-dp-frame", { onclick: speak, title: "点击立绘 · 聆听台词" }, [setCharacterImage(h("div.plus-dp-img"), info.id), h("i.plus-dp-dragon.head"), h("i.plus-dp-dragon.tail")]), quote, h("div.plus-dp-stand", null, [plaque("聆听台词", speak)])]);

		const modes = POOL_MODES.map(name => h(`span.plus-dp-mode${banned ? "" : ".on"}`, { text: name }));
		const sheet = h("div.plus-dp-sheet", null, [
			h("div.plus-dp-head", null, [factionEmblem(info.group, info.groupName, { size: 46 }), h("b.plus-dp-name", { text: info.name }), hpGems(info), h("div.plus-dp-shield", { title: info.name }, [setCharacterImage(h("div.plus-dp-shield-img"), info.id)])]),
			h("div.plus-dp-rate", null, [h("span.plus-dp-diamond", null, [h("span", { text: "评价" })]), rarityBadge(info.rarity), h("span.plus-dp-grade", { html: `品质 <b>${RARITY_TEXT[info.rarity] || "普通"}</b>` }), info.title ? h("span.plus-dp-title", { text: info.title }) : null]),
			h("div.plus-dp-modes", null, [h("span.plus-dp-label", { text: "推荐使用" }), ...modes]),
			h("div.plus-dp-bar", null, [h("b", { text: "武将技能" }), info.series ? h("span.plus-dp-series", { text: `${info.series}系列` }) : null]),
			h("div.plus-dp-skills", null, [skillScroll(info, { voice: true })]),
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
						grid.querySelector(`.plus-card[data-id="${info.id}"]`)?.classList.toggle("banned", nowBanned);
					},
					banned ? ".red" : ""
				),
			]),
		]);
		page.replaceChildren(stage, sheet);
	};

	renderTabs();
	renderRail();
	renderGrid();

	/** Esc：详情页先退回列表，列表页再关面板（由大厅调用） */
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

/** 势力中文名（只取首字，如「魏」） */
function plainGroupName(group) {
	const text = String(lib.translate?.[group] || "").replace(/<[^>]*>/g, "");
	return text.slice(0, 1) || group;
}
