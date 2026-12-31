/**
 * @fileoverview 武将筛选的界面：定位快捷键、正在用的条件、盖在卡片墙上的筛选面板（武将图鉴与自由选将共用）
 * @description 有哪些条件、怎么算都在 filters.js，这里只管画和点。
 */
import { h } from "./dom.js";
import { playSound } from "./audio.js";
import { profileOf } from "./catalog.js";
import { SORTS } from "./filters.js";
import { ROLES, TRAITS } from "./traits.js";

/** 摆在外面、一点就筛的那一栏 */
const QUICK = "role";

/** 看一名武将时写清楚它的定位和特点（和筛选用的是同一份）；roles：几块定位小牌，traits：一行特点 */
export function heroTags(id) {
	const { roles = [], traits = [] } = profileOf(id) ?? {};
	return {
		roles: h(
			"span.plus-hero-roles",
			null,
			roles.map(role => h("b", { text: role, title: ROLES.find(({ key }) => key === role)?.tip }))
		),
		traits: h(
			"span.plus-hero-traits",
			null,
			traits.map(trait => h("i", { text: trait, title: TRAITS.find(({ key }) => key === trait)?.tip }))
		),
	};
}

/**
 * @param {{ filters: ReturnType<import("./filters.js").createFilters>, onChange: () => void }} options
 *   onChange：条件变了，重新算结果，再调用 update
 */
export function createFilterPanel({ filters, onChange }) {
	const change = sound => {
		playSound(sound);
		onChange();
	};
	const toggle = (group, key) => {
		filters.toggle(group, key);
		change("tick");
	};

	/* ---------------- 筛选条 ---------------- */
	const badge = h("b");
	const openKey = h("button.plus-filter-open", { type: "button", title: "体力、技能特点、武将包等更多条件", onclick: () => setOpen(!isOpen()) }, [h("i"), h("span", { text: "筛选" }), badge]);
	const quick = filters.groups.find(({ key }) => key === QUICK);
	const roles = h(
		"div.plus-filter-roles",
		null,
		quick.options.map(({ key, text, tip }) => h("button.plus-chip", { type: "button", text, title: tip, dataset: { key }, onclick: () => toggle(QUICK, key) }))
	);
	const conds = h("div.plus-filter-conds");

	/* ---------------- 面板 ---------------- */
	/** 每个选项的按钮，重算时只改字和样子，不重画，滚到哪儿还在哪儿 */
	const options = [];
	const optionOf = (group, { key, text, tip }) => {
		const amount = h("small");
		const node = h("button.plus-chip", { type: "button", title: tip, onclick: () => toggle(group.key, key) }, [text, amount]);
		options.push({ node, amount, group: group.key, key });
		return node;
	};
	const rowOf = group => {
		const subs = [...new Set(group.options.map(({ sub }) => sub))];
		const chips = subs.map(sub =>
			h(`div.plus-filter-chips${sub ? ".sub" : ""}`, null, [
				sub ? h("em", { text: sub }) : null,
				h(
					"div",
					null,
					group.options.filter(option => option.sub === sub).map(option => optionOf(group, option))
				),
			])
		);
		return h("section.plus-filter-row", { dataset: { group: group.key } }, [h("h4", null, [group.name, group.every && group.options.length > 5 ? h("small", { text: "可多选，要同时具备" }) : null]), h("div.plus-filter-body", null, chips)]);
	};
	const sorts = SORTS.map(({ key, text }) =>
		h("button.plus-chip", {
			type: "button",
			text,
			dataset: { key },
			onclick: () => {
				filters.setSort(filters.sort === key ? "" : key);
				change("tick");
			},
		})
	);
	const scroll = h("div.plus-filter-scroll.plus-scroll-gold", null, [...filters.groups.map(rowOf), h("section.plus-filter-row", null, [h("h4", { text: "排序" }), h("div.plus-filter-body", null, [h("div.plus-filter-chips", null, [h("div", null, sorts)])])])]);
	const summary = h("div.plus-browse-count");
	const reset = h("button.plus-filter-reset", {
		type: "button",
		text: "清空条件",
		onclick: () => {
			filters.clear();
			change("close");
		},
	});
	const done = h("button.plus-filter-done", { type: "button", onclick: () => setOpen(false) });
	const root = h("div.plus-filter-panel", { hidden: true }, [scroll, h("div.plus-filter-foot", null, [summary, reset, done])]);

	const isOpen = () => !root.hidden;
	function setOpen(on) {
		if (on === isOpen()) return;
		root.hidden = !on;
		openKey.classList.toggle("open", on);
		playSound(on ? "open" : "close");
		// 各选项剩几名只在面板开着时才算
		if (on) onChange();
	}

	return {
		root,
		openKey,
		roles,
		conds,
		isOpen,
		close: () => setOpen(false),
		/**
		 * @param {number} total - 现在有几名符合
		 * @param {Node[]} words - 写在面板底下的结果说明
		 * @param {() => string[]} scope - 当前范围里的全部武将（还没按条件筛）
		 */
		update(total, words, scope) {
			const picked = filters.active([QUICK]);
			const used = picked.length + (filters.sort ? 1 : 0);
			badge.textContent = used || "";
			openKey.classList.toggle("on", used > 0);
			for (const node of roles.children) node.classList.toggle("on", filters.has(QUICK, node.dataset.key));
			const cond = (text, off) => h("button.plus-cond", { type: "button", title: "点一下去掉", onclick: off }, [text, h("i", { text: "×" })]);
			conds.replaceChildren(
				...picked.map(({ group, key, text }) => cond(group === "hp" ? `体力 ${text}` : text, () => toggle(group, key))),
				...(filters.sort
					? [
							cond(SORTS.find(({ key }) => key === filters.sort).text, () => {
								filters.setSort("");
								change("tick");
							}),
						]
					: [])
			);
			if (!isOpen()) return;
			const counts = filters.counts(scope());
			for (const { node, amount, group, key } of options) {
				const left = counts[group][key] || 0;
				amount.textContent = left;
				node.classList.toggle("on", filters.has(group, key));
				node.classList.toggle("none", !left);
			}
			for (const node of sorts) node.classList.toggle("on", filters.sort === node.dataset.key);
			reset.disabled = !filters.active().length && !filters.sort;
			summary.replaceChildren(...words);
			done.textContent = total ? `查看 ${total} 名` : "收起";
		},
	};
}
