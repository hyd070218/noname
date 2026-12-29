/**
 * @fileoverview 武将浏览器：势力栏 + 分类页签 + 品质 + 搜索 + 卡片墙（武将图鉴与自由选将共用）
 * @description
 * - 页签：收藏、最近、精选（将池名单）与六大系列、全部；一直记着上次停在哪一页；
 * - 一个搜索框什么都能搜（catalog.js）。当前页签里没有时自动去全部武将里找，并写明；
 * - 每张卡右上角都有收藏星标，点一下就收藏；
 * - 两千多个武将只先画一屏，滚到底再接着画，立绘进了视野才读。
 */
import { lib } from "noname";
import { h, plain, fadeCharacterImage } from "./dom.js";
import { fillPrefixedName } from "./names.js";
import { factionEmblem, rarityBadge } from "./emblem.js";
import { favoriteIds, favoriteStar, onFavoriteChange } from "./favorites.js";
import { playSound } from "./audio.js";
import { byRarity, entryOf, RARITY_FILTERS, recentIds, searchIds } from "./catalog.js";
import { characterInfo, getRoster, allRosterIds } from "./roster.js";
import { isBanned } from "./scroll.js";

const FACTION_ORDER = ["wei", "shu", "wu", "qun", "jin", "shen", "ming"];
/** 每次往下接着画几张 */
const PAGE = 72;
/** 一屏大约看得见几张 */
const FIRST_SCREEN = 36;
const CARD_GEMS = 5;

const FAVORITE = "收藏";
const RECENT = "最近";
const PICKED = "精选";
const EVERY = "全部";

/** 上次停在哪一页（刷新页面后回到默认） */
let lastTab = "";

function cardHp(info) {
	const [hp, maxHp] = [info.hp, info.maxHp].map(n => (Number.isFinite(n) ? String(n) : "∞"));
	const finite = hp !== "∞" && maxHp !== "∞";
	const hpText = hp === maxHp && !finite ? "∞" : `${hp}/${maxHp}`;
	const node = h("div.plus-card-hp", { title: `体力 ${hpText}` });
	if (!finite || info.maxHp > CARD_GEMS) {
		node.classList.add("compact");
		node.append(h("span.plus-hp-num", { text: hp }), h("span.plus-hp-slash", { text: "/" }), h("span.plus-hp-num", { text: maxHp }), h("i.plus-gem"));
		return node;
	}
	for (let i = 0; i < info.maxHp; i++) node.append(h(`i.plus-gem${i < info.hp ? "" : ".empty"}`));
	return node;
}

/**
 * @param {{
 *   universe: () => string[],
 *   onSelect: (id: string) => void,
 *   onActivate?: (id: string) => void,
 *   selected?: () => string[],
 *   initialTab?: string,
 *   placeholder?: string,
 * }} options
 *   universe：能出现的全部武将；onSelect：点一下；onActivate：连点两下或在搜索框里按回车
 */
export function createBrowser({ universe, onSelect, onActivate, selected = () => [], initialTab }) {
	const all = universe();
	const allowed = new Set(all);
	const roster = getRoster();
	const keep = ids => ids.filter(id => allowed.has(id));
	const series = Object.keys(roster).filter(name => keep(roster[name]).length);
	/** 全部：将池里的排前面，其余按品质 */
	let everyone = null;
	const sorted = () => {
		if (everyone) return everyone;
		const picked = keep(allRosterIds());
		const first = new Set(picked);
		everyone = [...picked, ...byRarity(all.filter(id => !first.has(id)))];
		return everyone;
	};
	const lists = {
		[FAVORITE]: () => keep(favoriteIds()),
		[RECENT]: () => keep(recentIds()),
		[PICKED]: () => keep(allRosterIds()),
		...Object.fromEntries(series.map(name => [name, () => keep(roster[name])])),
		[EVERY]: sorted,
	};
	const tabs = [FAVORITE, RECENT, PICKED, ...series, EVERY];
	let tab = [initialTab, lastTab].find(name => tabs.includes(name)) ?? (lists[FAVORITE]().length ? FAVORITE : PICKED);
	let faction = "all";
	let rarity = "all";
	let query = "";
	/** 正在显示的结果，与已经画出来几张 */
	let results = [];
	let drawn = 0;

	/* ---------------- 搜索框 ---------------- */
	let composing = false;
	let typing = 0;
	const applyQuery = () => {
		const next = input.value.trim();
		clear.hidden = !input.value;
		if (next === query) return;
		query = next;
		render();
	};
	const input = h("input.plus-search", {
		type: "text",
		placeholder: "搜武将、拼音、技能，如 赵云 / zy / 摸牌",
		autocomplete: "off",
		spellcheck: false,
		oncompositionstart: () => (composing = true),
		oncompositionend: () => {
			composing = false;
			applyQuery();
		},
		oninput: () => {
			if (composing) return;
			clearTimeout(typing);
			typing = setTimeout(applyQuery, 90);
		},
		onkeydown: e => {
			e.stopPropagation();
			if (composing || e.isComposing) return;
			if (e.key === "Enter") {
				applyQuery();
				const pick = selected()[0];
				const target = results.some(item => item.id === pick) ? pick : results[0]?.id;
				if (target) (target === pick ? onActivate : onSelect)?.(target);
			}
		},
	});
	/** 清空搜索框；本来就是空的返回 false */
	const clearQuery = () => {
		if (!input.value) return false;
		input.value = "";
		applyQuery();
		if (!lib.config.touchscreen) input.focus();
		return true;
	};
	const clear = h("button.plus-search-clear", {
		type: "button",
		text: "×",
		title: "清空",
		hidden: true,
		onclick: () => clearQuery(),
	});
	const searchBox = h("div.plus-search-box", null, [input, clear]);

	/* ---------------- 骨架 ---------------- */
	const rail = h("div.plus-faction-rail");
	const tabBar = h("div.plus-tabs");
	const chips = h("div.plus-chips");
	const count = h("div.plus-browse-count");
	const grid = h("div.plus-codex-grid");
	const more = h("div.plus-browse-more");
	const root = h("div.plus-codex-list", null, [rail, h("div.plus-codex-main", null, [tabBar, h("div.plus-browse-bar", null, [chips, count]), grid])]);

	const images = new IntersectionObserver(
		items => {
			for (const { isIntersecting, target } of items) {
				if (!isIntersecting) continue;
				fadeCharacterImage(target.querySelector(".plus-card-img"), target.dataset.id);
				images.unobserve(target);
			}
		},
		{ root: grid, rootMargin: "240px" }
	);
	const tail = new IntersectionObserver(items => items.some(item => item.isIntersecting) && drawMore(), { root: grid, rootMargin: "480px" });
	tail.observe(more);

	/* ---------------- 筛选 ---------------- */
	const fitsRarity = id => {
		const match = RARITY_FILTERS.find(item => item.key === rarity)?.match;
		return !match || match.includes(entryOf(id)?.rarity);
	};

	/** 搜索与品质都算过、只差势力的结果；当前页签里搜不到就去全部里找。rest：别的页签里还有几名对得上 */
	function collect() {
		const scope = ids => searchIds(ids.filter(fitsRarity), query);
		const own = scope(lists[tab]());
		if (!query || tab === EVERY) return { items: own, rest: 0 };
		const wide = scope(sorted());
		return own.length ? { items: own, rest: wide.length - own.length } : { items: wide, rest: 0, widened: true };
	}

	function pickTab(name) {
		if (tab === name) return;
		tab = name;
		lastTab = name;
		playSound("tab");
		render();
	}

	function renderTabs() {
		tabBar.replaceChildren(
			...tabs.map(name =>
				h(`button.plus-tab${name === tab ? ".on" : ""}${name === FAVORITE ? ".fav" : ""}`, {
					type: "button",
					html: `${name === FAVORITE ? "<i>★</i>" : ""}${name}<small>${lists[name]().length}</small>`,
					onclick: () => pickTab(name),
				})
			)
		);
	}

	function renderChips() {
		chips.replaceChildren(
			...RARITY_FILTERS.map(({ key, text }) =>
				h(`button.plus-chip${key === rarity ? ".on" : ""}`, {
					type: "button",
					text,
					dataset: { rarity: key },
					onclick: () => {
						// 再点一下已选的品质等于取消
						rarity = rarity === key ? "all" : key;
						playSound("tick");
						render();
					},
				})
			)
		);
	}

	function renderRail(items) {
		const counts = new Map();
		for (const { id } of items) {
			const { group } = entryOf(id);
			counts.set(group, (counts.get(group) || 0) + 1);
		}
		const order = group => {
			const index = FACTION_ORDER.indexOf(group);
			return index < 0 ? 99 : index;
		};
		const groups = [...counts.keys()].sort((a, b) => order(a) - order(b));
		if (faction !== "all" && !counts.has(faction)) faction = "all";
		const button = (key, emblem, label, amount) =>
			h(
				`button.plus-rail-btn${faction === key ? ".on" : ""}`,
				{
					type: "button",
					title: `${label}（${amount}）`,
					onclick: () => {
						faction = faction === key ? "all" : key;
						playSound("tab");
						render();
					},
				},
				[emblem, h("span.plus-rail-label", { text: label }), h("small", { text: amount })]
			);
		rail.replaceChildren(
			button("all", h("span.plus-emblem.all", { dataset: { glyph: "text" } }, [h("b.plus-emblem-text", { text: "全" })]), "全部", items.length),
			...groups.map(group => {
				const name = groupLabel(group);
				return button(group, factionEmblem(group, name, { title: false }), name, counts.get(group));
			})
		);
	}

	/* ---------------- 卡片墙 ---------------- */
	function cardOf({ id, why }) {
		const info = characterInfo(id);
		if (!info) return null;
		const nameEl = h("div.plus-card-name");
		fillPrefixedName(nameEl, id);
		const node = h(
			`div.plus-card${selected().includes(id) ? ".on" : ""}${isBanned(id) ? ".banned" : ""}`,
			{
				dataset: { id, group: info.group, rarity: info.rarity },
				title: info.title ? `${info.name}「${info.title}」` : info.name,
				onclick: () => onSelect(id),
				ondblclick: () => onActivate?.(id),
			},
			[h("div.plus-card-img"), h("div.plus-card-strip"), factionEmblem(info.group, info.groupName, { title: false }), nameEl, cardHp(info), rarityBadge(info.rarity, { size: 46 }), why ? h("div.plus-card-why", { text: why }) : null, h("div.plus-card-frame"), favoriteStar(id)]
		);
		images.observe(node);
		return node;
	}

	function drawMore() {
		if (drawn >= results.length) return;
		const next = results.slice(drawn, drawn + PAGE);
		const nodes = next.map(cardOf).filter(Boolean);
		// 头一屏一张接一张落位；往下滚接着画的不再演
		if (!drawn) for (const [i, node] of nodes.slice(0, FIRST_SCREEN).entries()) node.style.setProperty("--i", i);
		drawn += next.length;
		more.before(...nodes);
		// 画了一批还没出视野的话，下一帧接着画
		if (drawn < results.length) {
			tail.unobserve(more);
			requestAnimationFrame(() => root.isConnected && tail.observe(more));
		}
	}

	function emptyHint() {
		if (query)
			return h("div.plus-empty", {
				html: `没有找到“<b></b>”<br><small>可以试试武将名、拼音首字母、技能名或描述里的词</small>`,
			});
		if (faction === "all" && rarity === "all" && tab === FAVORITE)
			return h("div.plus-empty", {
				html: "还没有收藏武将<br><small>点武将卡右上角的 ☆，下次在这里就能直接找到</small>",
			});
		if (faction === "all" && rarity === "all" && tab === RECENT)
			return h("div.plus-empty", {
				html: "还没有用过的武将<br><small>打过一局以后，这里会记下最近用的武将</small>",
			});
		return h("div.plus-empty", { text: "没有符合条件的武将" });
	}

	function render() {
		renderTabs();
		renderChips();
		const { items, widened, rest } = collect();
		renderRail(items);
		results = faction === "all" ? items : items.filter(item => entryOf(item.id).group === faction);
		drawn = 0;
		images.disconnect();
		grid.replaceChildren(more);
		grid.scrollTop = 0;
		count.textContent = widened && results.length ? `“${tab}”里没有，在全部武将里找到 ${results.length} 名` : `共 ${results.length} 名`;
		if (rest)
			count.append(
				h("button.plus-browse-rest", {
					type: "button",
					text: `全部武将里还有 ${rest} 名 ›`,
					onclick: () => pickTab(EVERY),
				})
			);
		if (results.length) drawMore();
		else {
			const hint = emptyHint();
			const word = hint.querySelector("b");
			if (word) word.textContent = query;
			more.before(hint);
		}
	}

	const stop = onFavoriteChange(() => {
		// 在收藏页里取消收藏：卡片留在原处，免得手滑点错了找不回来；数字先改
		const tabNode = tabBar.querySelector(".plus-tab.fav small");
		if (!tabNode) return;
		tabNode.textContent = lists[FAVORITE]().length;
		tabNode.classList.remove("bump");
		void tabNode.offsetWidth;
		tabNode.classList.add("bump");
	});

	return {
		root,
		searchBox,
		render,
		clearSearch: clearQuery,
		focusSearch: () => input.focus({ preventScroll: true }),
		/** 选中的武将变了：只改高亮，不重画 */
		mark() {
			const ids = selected();
			for (const node of grid.querySelectorAll(".plus-card")) node.classList.toggle("on", ids.includes(node.dataset.id));
		},
		/** 某张卡的禁用状态变了 */
		setBanned(id, on) {
			for (const node of grid.querySelectorAll(".plus-card")) if (node.dataset.id === id) node.classList.toggle("banned", on);
		},
		destroy() {
			clearTimeout(typing);
			stop();
			images.disconnect();
			tail.disconnect();
		},
	};
}

/** 势力栏里只写一个字 */
const groupLabel = group => plain(lib.translate?.[group] || "").slice(0, 1) || group;
