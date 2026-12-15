/**
 * @fileoverview 武将图鉴：系列标签 + 中文搜索 + 大立绘详情 + 技能卷轴 + 台词试听 + 单将开关 + 设为看板将
 */
import { lib, game } from "noname";
import { h, setCharacterImage, toast } from "../dom.js";
import { getRoster, characterInfo, rosterSource, allRosterIds, defaultFeatured } from "../roster.js";
import { skillScroll, hpGems, isBanned } from "../scroll.js";
import { getProfile } from "../store.js";
import { playSound } from "../audio.js";
import { createPanel } from "./panel.js";

const RARITY_TEXT = { legend: "传说", epic: "史诗", rare: "稀有", common: "普通", junk: "平凡" };

/** 切换本体禁将表中的某个武将（下一局生效） */
function toggleBan(id) {
	const banned = [...(lib.config.banned || [])];
	const index = banned.indexOf(id);
	if (index >= 0) banned.splice(index, 1);
	else banned.push(id);
	game.saveConfig("banned", banned);
	return index < 0;
}

export function openCodex(ctx) {
	const roster = getRoster();
	const tabs = ["全部", ...Object.keys(roster)];
	let tab = "全部";
	let keyword = "";
	const currentFeatured = () => (typeof ctx.featuredId === "function" ? ctx.featuredId() : getProfile().featured || defaultFeatured());
	let selected = currentFeatured();

	const search = h("input.plus-search", {
		type: "search",
		placeholder: "搜索武将，如：赵云",
		oninput: e => {
			keyword = e.target.value.trim();
			renderGrid();
		},
	});
	const panel = createPanel(ctx, "武将图鉴", "codex", [search]);

	const tabBar = h("div.plus-tabs");
	const grid = h("div.plus-codex-grid");
	const detail = h("div.plus-codex-detail");
	const footer = h("div.plus-codex-source");
	panel.body.append(h("div.plus-codex-left", null, [tabBar, grid, footer]), detail);

	const lazy = new IntersectionObserver(
		entries => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				const node = entry.target;
				setCharacterImage(node.querySelector(".plus-card-img"), node.dataset.id);
				lazy.unobserve(node);
			}
		},
		{ root: grid, rootMargin: "120px" }
	);

	const renderTabs = () => {
		tabBar.replaceChildren(
			...tabs.map(name =>
				h(`button.plus-tab${name === tab ? ".on" : ""}`, {
					html: `${name}<small>${name === "全部" ? allRosterIds().length : roster[name].length}</small>`,
					onclick: () => {
						tab = name;
						playSound("tick");
						renderTabs();
						renderGrid();
					},
				})
			)
		);
	};

	const renderGrid = () => {
		lazy.disconnect();
		const ids = tab === "全部" ? allRosterIds() : roster[tab] || [];
		const list = ids.map(characterInfo).filter(info => info && (!keyword || info.name.includes(keyword) || info.id.includes(keyword) || info.title.includes(keyword)));
		grid.replaceChildren(
			...list.map(info => {
				const node = h(`div.plus-card${info.id === selected ? ".on" : ""}${isBanned(info.id) ? ".banned" : ""}`, {
					dataset: { id: info.id, group: info.group, rarity: info.rarity },
					onclick: () => {
						selected = info.id;
						playSound("tick");
						grid.querySelectorAll(".plus-card.on").forEach(n => n.classList.remove("on"));
						node.classList.add("on");
						renderDetail();
					},
				});
				node.append(h("div.plus-card-img"), h("div.plus-card-band"), h("div.plus-card-group", { text: info.groupName.slice(0, 1) }), h("div.plus-card-name", { text: info.name }), h("div.plus-card-hp", { text: `${info.hp}/${info.maxHp}` }));
				lazy.observe(node);
				return node;
			})
		);
		if (!list.length) grid.append(h("div.plus-empty", { text: "没有找到符合条件的武将" }));
		footer.textContent = `共 ${list.length} 名 · 名单来源：${rosterSource()}`;
	};

	const renderDetail = () => {
		const info = characterInfo(selected);
		if (!info) {
			detail.replaceChildren(h("div.plus-empty", { text: "选择左侧武将查看详情" }));
			return;
		}
		const banned = isBanned(info.id);
		const featured = currentFeatured() === info.id;
		detail.dataset.group = info.group;
		detail.replaceChildren(
			h("div.plus-detail-art", null, [setCharacterImage(h("div.plus-detail-img"), info.id), h("div.plus-detail-glow"), h("div.plus-detail-rarity", { dataset: { rarity: info.rarity }, text: RARITY_TEXT[info.rarity] || "" })]),
			h("div.plus-detail-info", null, [
				h("div.plus-detail-head", null, [h("span.plus-detail-group", { text: info.groupName.slice(0, 1) || "?" }), h("b.plus-detail-name", { text: info.name }), info.title ? h("span.plus-detail-title", { text: info.title }) : null]),
				h("div.plus-detail-meta", null, [hpGems(info), info.series ? h("span.plus-detail-series", { text: `${info.series}系列` }) : null]),
				skillScroll(info, { voice: true }),
				h("div.plus-detail-actions", null, [
					h(`button.plus-btn.gold${featured ? ".disabled" : ""}`, {
						text: featured ? "已是大厅看板将" : "设为大厅看板将",
						onclick: () => {
							if (currentFeatured() === info.id) return;
							ctx.onFeatured(info.id);
							playSound("chime");
							toast(`已将 <b>${info.name}</b> 设为大厅看板将`, { type: "gold" });
							renderDetail();
						},
					}),
					h(`button.plus-btn${banned ? ".red" : ""}`, {
						text: banned ? "已禁用 · 点击启用" : "已启用 · 点击禁用",
						title: "单将开关：写入本体禁将表，下一局起选将框不再出现该武将",
						onclick: () => {
							const nowBanned = toggleBan(info.id);
							playSound("tick");
							toast(nowBanned ? `${info.name} 已禁用，下一局生效` : `${info.name} 已启用`, { type: nowBanned ? "warn" : "info" });
							renderDetail();
							grid.querySelector(`.plus-card[data-id="${info.id}"]`)?.classList.toggle("banned", nowBanned);
						},
					}),
				]),
			])
		);
	};

	renderTabs();
	renderGrid();
	renderDetail();

	const close = panel.close;
	panel.close = () => {
		lazy.disconnect();
		close();
	};
	return panel;
}
