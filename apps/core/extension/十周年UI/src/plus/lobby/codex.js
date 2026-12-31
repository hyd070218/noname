/**
 * @fileoverview 武将图鉴：1:1 对照官方《三国杀十周年》暖宣纸砂金「武将」与「武将详情」两级页面
 * @description
 * - 列表页：左侧深栗色系列/势力栏（选中呈暖米金高光）+ 顶部简洁筛选与搜索 + 暖砂金宣纸画布上的官方大卡；
 * - 详情页：左侧高清立绘竖卡（势力竖条、底部 SSS/SS 品质、右下勾玉、「经典形象」条）+ 右侧半透可可色技能板（带右侧竖排「技能 / 配音」金书签页签）+ 底部暗棕按钮；
 * - 顶栏左上角「← 武将图鉴 / ← 武将详情」斜切大牌匾 + 右上角 44px 稳态不跳位关闭键。
 */
import { lib, game } from "noname";
import { h, fadeCharacterImage, toast, fxRandom } from "../dom.js";
import { fillPrefixedName } from "../names.js";
import { createBrowser } from "../browser.js";
import { freeIds } from "../catalog.js";
import { favoriteStar } from "../favorites.js";
import { heroTags } from "../filterPanel.js";
import { characterInfo, defaultFeatured } from "../roster.js";
import { skillScroll, isBanned, markPlaying } from "../scroll.js";
import { characterLines, dieLines, skillName, playLine } from "../skilltext.js";
import { factionEmblem, rarityBadge, RARITY_TEXT } from "../emblem.js";
import { getProfile } from "../store.js";
import { playSound } from "../audio.js";
import { createPanel } from "./panel.js";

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

/**
 * 详情卡右下角官方竖排体力（对照威吕布官方实机）：5 体力以内一颗颗勾玉自下而上竖排，空血槽暗显；
 * 超过 5 体力改成「4 / 7 勾玉」紧凑数字，绝不撞品质徽章。
 */
function detailCardHp(info) {
	const [hp, maxHp] = [info.hp, info.maxHp].map(n => (Number.isFinite(n) ? String(n) : "∞"));
	const finite = hp !== "∞" && maxHp !== "∞";
	const hpText = hp === maxHp && !finite ? "∞" : `${hp}/${maxHp}`;
	const armor = info.hujia ? h("span.plus-dp-hp-armor", { text: `+${info.hujia}`, title: `护甲 ${info.hujia}` }) : null;
	if (finite && info.maxHp > 0 && info.maxHp <= CARD_GEMS) {
		const gems = Array.from({ length: info.maxHp }, (_, i) => h(`i.plus-gem${i < info.hp ? "" : ".empty"}`));
		return h("div.plus-dp-hp-stack.gems", { title: `体力 ${hpText}` }, [...gems, armor]);
	}
	return h("div.plus-dp-hp-stack", { title: `体力 ${hpText}` }, [h("span.plus-dp-hp-cur", { text: hp }), h("span.plus-dp-hp-sep", { text: "/" }), h("span.plus-dp-hp-max", { text: maxHp }), h("i.plus-gem"), armor]);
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
	let detailTab = "skills";
	const currentFeatured = () => (typeof ctx.featuredId === "function" ? ctx.featuredId() : getProfile().featured || defaultFeatured());
	let selected = currentFeatured();

	const browser = createBrowser({
		universe: () => freeIds(null, { banned: true }),
		selected: () => [selected],
		initialTab: ctx.initialTab || "精选",
		onSelect: id => openDetail(id),
	});
	const panel = createPanel(ctx, "武将图鉴", "codex", [browser.searchBox]);
	const page = h("div.plus-codex-page");
	panel.body.append(browser.root, page);

	const setView = view => {
		panel.root.dataset.view = view;
		panel.setTitle(view === "detail" ? "武将详情" : "武将图鉴");
	};
	const showList = () => setView("list");
	setView("list");

	/* ---------------- 官方风格详情页（对照威吕布官方图） ---------------- */
	let quoteTimer = 0;
	const openDetail = id => {
		selected = id;
		detailTab = "skills";
		playSound("open");
		browser.mark();
		renderDetail();
		setView("detail");
	};

	const renderDetail = () => {
		const info = characterInfo(selected);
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

		// 左侧官方竖版大卡（前缀直写于武将名正上方，不再在名字下方额外挂系列/前缀标签）
		const vname = h("span.plus-dp-vname");
		fillPrefixedName(vname, info.id);
		const heroCard = h(
			"div.plus-dp-card",
			{
				dataset: { group: info.group, rarity: info.rarity },
				onclick: () => speak(),
				title: "点击立绘 · 聆听台词",
			},
			[fadeCharacterImage(h("div.plus-dp-img"), info.id), h("div.plus-dp-strip", null, [factionEmblem(info.group, info.groupName, { size: 38 }), vname, h("span.plus-dp-fseal", { dataset: { group: info.group }, title: `${info.groupName || ""}势力`, text: (info.groupName || "群").slice(0, 1) })]), h("div.plus-dp-card-rarity", { dataset: { rarity: info.rarity } }, [rarityBadge(info.rarity, { size: 70 })]), h("div.plus-dp-card-hp", null, [detailCardHp(info)]), h("div.plus-dp-card-foot", { text: info.title ? `${info.title} · 经典形象` : "经典形象" }), corners()]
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
					playSound("tab");
					renderDetail();
				},
			}),
			h(`button.plus-dp-bookmark${detailTab === "voices" ? ".on" : ""}`, {
				type: "button",
				text: "配音",
				onclick: () => {
					if (detailTab === "voices") return;
					detailTab = "voices";
					playSound("tab");
					renderDetail();
				},
			}),
		]);

		const tags = heroTags(info.id);
		const modes = POOL_MODES.map(name => h(`span.plus-dp-mode${banned ? "" : ".on"}`, { text: name }));
		const sheet = h("div.plus-dp-sheet-wrap", null, [
			h("div.plus-dp-sheet", null, [
				h("div.plus-dp-headbar", null, [tags.roles, info.series ? h("span.plus-dp-series", { text: `${info.series}系列` }) : null, h("span.plus-dp-grade", { text: `品质：${RARITY_TEXT[info.rarity] || "史诗"}` }), h("div.plus-dp-modes", null, modes)]),
				h("div.plus-dp-traits", null, [tags.traits]),
				contentArea,
				h("div.plus-dp-actions", null, [
					favoriteStar(info.id, { label: true }),
					plaque(
						featured ? "已是看板" : "设为看板",
						() => {
							if (currentFeatured() === info.id) return;
							ctx.onFeatured(info.id);
							playSound("confirm");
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
							browser.setBanned(info.id, nowBanned);
						},
						banned ? ".red" : ""
					),
					ctx.onSortie && !banned ? plaque("立即出战", () => ctx.onSortie(info.id), ".gold") : null,
				]),
			]),
			bookmarks,
		]);
		page.replaceChildren(stage, sheet);
	};

	// 先让面板亮出来，下一帧再去整理两千多名武将，点下去不发愣
	requestAnimationFrame(() => setTimeout(() => panel.root.isConnected && browser.render()));

	panel.back = () => {
		// 列表里开着筛选面板、搜着东西时，Esc 先收起它们
		if (panel.root.dataset.view !== "detail") return browser.back();
		showList();
		return true;
	};
	const close = panel.close;
	panel.close = () => {
		clearTimeout(quoteTimer);
		browser.destroy();
		close();
	};
	return panel;
}
