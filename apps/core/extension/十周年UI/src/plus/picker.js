/**
 * @fileoverview 自由选将：整屏的武将浏览器，代替本体那个小窗口
 * @description
 * 本体的自由选将一开局就把两千多个武将按钮全部建好（每次进牌局都要卡一下），筛选靠一排 A~Z 字母和下拉框，
 * 默认停在“最近”，第一次玩时打开是一片空白，也没有收藏入口。这里：
 * - 本体要建那个窗口时，换成一个空壳（dialog 照常交给本体的选将流程），武将等打开时再列；
 * - 点「自由选将」打开浏览器（browser.js）：收藏、最近、精选、各系列、全部，加势力、品质和一个什么都能搜的搜索框；
 * - 点一下看技能，点「确定出战」或连点两下直接选定；双将模式先后点两名。返回则回到原来的候选。
 * 选定时才为所选武将建一个真正的本体按钮并按下「确定」，之后全部是本体自己的流程。
 * 只接管身份局、斗地主、欢乐成双；单挑由 duel.js 直接要这个窗口，其余模式照旧用本体的。
 * 一打七指定七名对手也用这个窗口，不经过本体的选将流程（pickTeam）。
 */
import { lib, game, ui, get, _status } from "noname";
import { createBrowser } from "./browser.js";
import { freeIds } from "./catalog.js";
import { h, setCharacterImage, toast } from "./dom.js";
import { factionEmblem, rarityBadge } from "./emblem.js";
import { favoriteStar } from "./favorites.js";
import { heroTags } from "./filterPanel.js";
import { plusOn } from "./keys.js";
import { createPanel } from "./lobby/panel.js";
import { playSound } from "./audio.js";
import { characterInfo } from "./roster.js";
import { hpGems, skillScroll } from "./scroll.js";
import { pressNode, selectRange } from "./selection.js";

/** 松手之后，浏览器最迟多久会补发点击 */
const GHOST_CLICK_MS = 350;

let open = null;

const supported = () => {
	const mode = get.mode();
	return mode === "identity" || mode === "doudizhu" || (mode === "versus" && (_status.mode || get.config("versus_mode")) === "two");
};

/** 选定：为所选武将建出真正的按钮，交给本体选上并确定；返回选上没有 */
export function commitPick(dialog, ids) {
	const event = _status.event;
	if (event?.dialog !== dialog || !event.isMine?.()) return false;
	const { buttons } = dialog;
	const box = ui.create.div(".buttons", dialog.content);
	dialog.buttons = ids.map(id => ui.create.button(id, "character", box));
	game.uncheck();
	game.check();
	for (const button of dialog.buttons) {
		_status.clicked = false;
		ui.click.button.call(button);
	}
	_status.clicked = false;
	if (ui.selected.buttons.length === ids.length) {
		// 要把按钮交给它，不然本体不收「确定」，会一直留在牌桌上
		ui.click.ok(ui.confirm?.node?.ok);
		return true;
	}
	// 本体不收（模式另有限制）：退回来重选
	game.uncheck();
	dialog.buttons = buttons ?? [];
	box.remove();
	game.check();
	toast("这名武将在当前模式里不能选", { type: "warn" });
	return false;
}

/**
 * 打开浏览器窗口
 * @param {{
 *   owner: object, title: string, confirm: string, need: number, exclude?: (id: string) => boolean,
 *   chosen?: string[], onConfirm: (ids: string[]) => void, onBack: () => void,
 *   team?: { heading: string, fill: (chosen: string[]) => string[] },
 * }} options
 *   owner：谁开的，关的时候核对；need：要选几名；chosen：一打开就选着的；
 *   team：一次点一队人，底下摆一排头像，能随机补满、能清空；不写的是选自己的武将
 */
function openWindow({ owner, title, confirm: confirmText, need, exclude, chosen: initial = [], onConfirm, onBack, team }) {
	closePicker();
	const layer = h("div.plus-panel-layer.plus-ingame-layer.plus-picker-layer");
	document.body.appendChild(layer);
	// 触屏松手时窗口就开了，浏览器随后补发的那一下点击会落在窗口里，凭空点中一名武将
	if (lib.config.touchscreen) {
		const opened = performance.now();
		layer.addEventListener("click", e => performance.now() - opened < GHOST_CLICK_MS && e.stopPropagation(), true);
	}
	/** 已选定的武将，按先后 */
	let chosen = initial;
	let shown = "";

	const confirm = () => {
		if (chosen.length < need) return;
		playSound("confirm");
		onConfirm(chosen);
	};
	const setChosen = ids => {
		chosen = ids;
		browser.mark();
		renderFoot();
	};
	const pick = id => {
		show(id);
		if (team && !chosen.includes(id) && chosen.length >= need) {
			// 只是想看看技能的话，右边已经换成这名武将了
			playSound("tick");
			renderFoot();
			toast(`已经选满 ${need} 名，先点右下角的头像去掉一名`, { type: "warn" });
			return;
		}
		playSound("card");
		if (need === 1) setChosen([id]);
		else if (chosen.includes(id)) setChosen(chosen.filter(item => item !== id));
		else setChosen(chosen.length < need ? [...chosen, id] : [...chosen.slice(1), id]);
	};

	const browser = createBrowser({
		universe: () => freeIds(exclude),
		selected: () => chosen,
		onSelect: pick,
		onActivate: id => {
			if (!chosen.includes(id)) pick(id);
			if (need === 1) confirm();
		},
	});

	/* ---------------- 右侧：所指武将的技能 ---------------- */
	const side = h("div.plus-pick-side");
	const info = h("div.plus-pick-info", null, [h("div.plus-pick-hint", { html: "点一名武将<br>查看技能" })]);
	const foot = h("div.plus-pick-foot");
	side.append(info, foot);
	const show = id => {
		if (shown === id) return;
		const data = characterInfo(id);
		if (!data) return;
		shown = id;
		info.dataset.group = data.group;
		const tags = heroTags(id);
		info.replaceChildren(
			h("div.plus-pick-hero", null, [setCharacterImage(h("div.plus-pick-img"), id), h("div.plus-pick-name", null, [factionEmblem(data.group, data.groupName, { size: 34 }), h("b", { text: data.name }), rarityBadge(data.rarity, { size: 42 })])]),
			h("div.plus-pick-meta", null, [
				hpGems(data),
				h("span", {
					text: [data.title, data.series && `${data.series}系列`].filter(Boolean).join(" · "),
				}),
			]),
			h("div.plus-pick-tags", null, [tags.roles, tags.traits]),
			skillScroll(data, { voice: true, compact: true })
		);
		info.scrollTop = 0;
	};
	const nameOf = id => characterInfo(id)?.name ?? "";

	/** 双将：主将、副将两格 */
	const pairSlots = () =>
		h(
			"div.plus-pick-slots",
			null,
			Array.from({ length: need }, (_, i) =>
				h(`span${chosen[i] ? ".on" : ""}`, {
					text: chosen[i] ? nameOf(chosen[i]) : i ? "副将" : "主将",
				})
			)
		);
	/** 一队人：一排头像，点一下去掉 */
	const teamSlots = () => [
		h("div.plus-team-head", null, [
			h("span", { text: `${team.heading} ${chosen.length}/${need}` }),
			h("button", {
				type: "button",
				text: "清空",
				hidden: !chosen.length,
				onclick: () => {
					playSound("close");
					setChosen([]);
				},
			}),
		]),
		h(
			"div.plus-team-slots",
			null,
			Array.from({ length: need }, (_, i) => {
				const id = chosen[i];
				if (!id) return h("span");
				return h("button", { type: "button", title: `${nameOf(id)}：点一下去掉`, onclick: () => pick(id) }, [setCharacterImage(h("div"), id), h("i", { text: "×" })]);
			})
		),
	];
	const renderFoot = () => {
		const ready = chosen.length === need;
		const extra = team
			? h("button.plus-pick-fill", {
					type: "button",
					text: "随机补满",
					disabled: ready,
					onclick: () => {
						playSound("tab");
						setChosen(team.fill(chosen));
					},
				})
			: shown
				? favoriteStar(shown, { label: true })
				: null;
		foot.replaceChildren(...(team ? teamSlots() : need > 1 ? [pairSlots()] : []), h("div.plus-pick-keys", null, [extra, h("button.plus-pick-go", { type: "button", text: confirmText, disabled: !ready, onclick: confirm })]));
	};

	const panel = createPanel({ layer, onClose: onBack, host: { context: "game" } }, title, "codex.plus-panel-picker", [browser.searchBox]);
	panel.root.dataset.view = "list";
	panel.body.append(browser.root, side);
	if (chosen.length) show(chosen[0]);
	renderFoot();
	browser.render();

	const onKey = e => {
		if (e.key !== "Escape" || e.defaultPrevented) return;
		e.preventDefault();
		e.stopPropagation();
		// 正在打拼音时，Esc 是取消输入法；开着筛选面板、搜着东西时先收起它们，再按才返回
		if (e.isComposing || browser.back()) return;
		playSound("close");
		panel.close();
	};
	window.addEventListener("keydown", onKey, true);
	document.body.classList.add("plus-picking");
	open = {
		owner,
		destroy() {
			window.removeEventListener("keydown", onKey, true);
			document.body.classList.remove("plus-picking");
			browser.destroy();
			layer.remove();
		},
	};
	if (!lib.config.touchscreen) browser.focusSearch();
}

/** 本体选将流程里的「自由选将」 */
function openPicker(dialog) {
	openWindow({
		owner: dialog,
		...dialog.plusWords,
		need: Math.max(1, selectRange(_status.event?.selectButton)[1] || 1),
		exclude: dialog.plusExclude,
		onConfirm: ids => commitPick(dialog, ids),
		onBack() {
			if (open?.owner !== dialog) return;
			// 和再点一次「自由选将」一样，由本体换回原来的候选
			const key = ui.cheat2?.firstElementChild;
			if (key && ui.cheat2.dialog === dialog) pressNode(key);
			else closePicker();
		},
	});
}

/**
 * 一次点一队武将，等玩家选好；返回选定的武将，按了返回则是 null
 * @param {{ title: string, confirm: string, heading: string, need: number, chosen: string[], exclude: (id: string) => boolean, fill: (chosen: string[]) => string[] }} options
 */
export function pickTeam({ heading, fill, ...options }) {
	return new Promise(resolve => {
		const owner = {};
		const finish = result => {
			if (open?.owner !== owner) return;
			closePicker();
			resolve(result);
		};
		openWindow({ ...options, owner, team: { heading, fill }, onConfirm: finish, onBack: () => finish(null) });
	});
}

function closePicker() {
	const current = open;
	open = null;
	current?.destroy();
}

/**
 * 交给本体选将流程的空壳：打开它就打开浏览器，关上它就收起浏览器
 * @param {(id: string) => boolean} [exclude] - 返回 true 的武将不列出来
 * @param {{ title?: string, confirm?: string }} [words] - 窗口标题、确定键上的字
 */
export function createPickShell(exclude, words = {}) {
	const dialog = ui.create.dialog("hidden");
	dialog.classList.add("plus-pick-shell");
	dialog.plusExclude = exclude;
	dialog.plusWords = { title: "自由选将", confirm: "确定出战", ...words };
	for (const [name, after] of [
		["open", () => openPicker(dialog)],
		["close", () => open?.owner === dialog && closePicker()],
	]) {
		const original = dialog[name];
		dialog[name] = function (...args) {
			const result = original.apply(this, args);
			after();
			return result;
		};
	}
	return dialog;
}

export function setupPicker() {
	const original = ui.create.characterDialog;
	if (typeof original !== "function" || original._plusPicker) return;
	const wrapped = function (...args) {
		const [kind, exclude, ...rest] = args;
		// 只有模式里「自由选将」用的那一种：("heightset") 或 ("heightset", 过滤函数)
		if (plusOn(lib, "choose") && kind === "heightset" && !rest.length && (exclude === undefined || typeof exclude === "function") && supported()) return createPickShell(exclude);
		return original.apply(this, args);
	};
	wrapped._plusPicker = true;
	ui.create.characterDialog = wrapped;
}
