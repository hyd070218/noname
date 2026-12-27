/**
 * @fileoverview 全局去掉“新杀”字样 + 武将前缀统一置顶显示
 * @description
 * 1. 去掉“新杀”字样：本体把十周年服的武将记作“新杀××”（名字、前缀、同名武将标记），背景列表和十周年UI 的更新说明里也有这个词。
 *    这里统一清理运行时的翻译表和菜单数据，不动本体与十周年UI 的任何文件。
 * 2. 武将前缀统一置顶（牌局座位、龙纹选将、武将图鉴列表/详情、自由选将、大厅看板全部一致）：
 *    - 关闭十周年UI 在牌局座位名字下方追加的黄色前缀角标（`prefixMark` 的 `v-mark` / `sb-mark` / `wu-mark` / `shen-mark` 等），
 *      不再把前缀从武将名里截掉，而是直接把前缀（武、谋、威、神、乐、冥、界、SP 等）顺排写在武将名字正上方
 *      （如「武诸葛亮」「威张辽」「谋诸葛亮」「威公孙瓒」）；
 *    - 导出 `splitPrefixedName` / `fillPrefixedName`，供牌局座位、图鉴、自由选将、龙纹选将、大厅看板统一调用；
 *      名字写成一字一格，字号字距由 `plus-name.css` 按竖框大小算，任何字数都居中、不超出。
 */
import { lib, game, _status } from "noname";
import { UPDATE_HISTORY } from "../features/welcomeUpdateHistory.js";
import { plain } from "./dom.js";

const WORD = "新杀";
const SERVER_NAME = "十周年";
/** 作为名称出现的“新杀”（排除“重新杀”之类的正常用语） */
const WORD_RE = /(?<!重)新杀/g;
/** 隐藏的渠道/分服前缀（与 characterNamePrefix.js 保持一致） */
const HIDDEN_PREFIXES = new Set(["新杀", "手杀", "OL", "TW"]);

/** 名字前缀：按“|”拆开逐段去掉“新杀” */
const cleanPrefix = value =>
	value
		.split("|")
		.map(part => part.replace(/^新杀/, ""))
		.filter(Boolean)
		.join("|");

/** 名称类文字：“新杀”改叫“十周年” */
const renameServer = text => text.replace(WORD_RE, SERVER_NAME);

/**
 * 清理一遍。可以重复调用（后来登记的武将也能清到），没有“新杀”时什么也不做。
 * @returns {number} 改动的条目数
 */
export function scrubXinsha() {
	let changed = 0;
	const translate = lib.translate || {};
	for (const key of Object.keys(translate)) {
		const value = translate[key];
		if (typeof value !== "string" || !value.includes(WORD)) continue;
		if (key.endsWith("_prefix")) {
			const next = cleanPrefix(value);
			if (next) translate[key] = next;
			else delete translate[key];
		} else if (lib.character?.[key] || key.endsWith("_ab")) {
			translate[key] = value.replace(/^新杀/, "").replace(WORD_RE, "");
		} else {
			translate[key] = renameServer(value);
		}
		changed++;
	}

	const titles = lib.characterTitle || {};
	for (const [id, title] of Object.entries(titles)) {
		if (typeof title !== "string" || !title.includes(WORD)) continue;
		const next = title.replace(WORD_RE, "");
		// 本体给个别武将的“称号”就是“新杀××”，去掉后只剩名字，干脆不显示
		if (!next || next === translate[id]) delete titles[id];
		else titles[id] = next;
		changed++;
	}

	for (const [key, value] of Object.entries(lib.duplicatePrefix || {})) {
		if (typeof value === "string" && value.includes(WORD)) {
			lib.duplicatePrefix[key] = renameServer(value);
			changed++;
		}
	}

	// 外观设置里的背景名（xinsha_bg 叫“新杀”）
	const backgrounds = lib.configMenu?.appearence?.config?.image_background?.item;
	if (backgrounds) {
		for (const [key, value] of Object.entries(backgrounds)) {
			if (typeof value === "string" && value.includes(WORD)) {
				backgrounds[key] = renameServer(value);
				changed++;
			}
		}
	}
	return changed;
}

/** 十周年UI 作者公告里的历史更新说明 */
function scrubUpdateHistory() {
	for (const item of UPDATE_HISTORY) {
		for (const field of ["title", "md"]) {
			if (typeof item[field] === "string" && item[field].includes(WORD)) item[field] = renameServer(item[field]);
		}
	}
}

/**
 * 本体斗地主智斗模式的规则技（如 online_juzhong）只给“_juzhong”登记了中文名，
 * 出牌提示条会直接显示英文 ID。缺名时借用同名规则技的翻译（“聚众”），只补不改。
 */
export function fillRuleSkillNames() {
	const translate = lib.translate || {};
	let filled = 0;
	for (const id of Object.keys(lib.skill || {})) {
		if (!id.startsWith("online_") || translate[id]) continue;
		const base = id.slice("online_".length);
		const name = translate[`_${base}`] || translate[base];
		if (typeof name === "string" && name) {
			translate[id] = name;
			filled++;
		}
	}
	return filled;
}

/* ---------------- 武将前缀统一置顶显示 ---------------- */

/**
 * 拆分武将名的可见前缀与本名（如 wu_zhugeliang → { prefixes: ["武"], base: "诸葛亮", full: "武诸葛亮" }）
 * @param {string} id
 */
export function splitPrefixedName(id) {
	const translate = lib.translate || {};
	let full = plain(translate[`${id}_ab`] || translate[id] || id).trim();
	// 兜底去掉残留的隐藏渠道前缀
	for (const hidden of HIDDEN_PREFIXES) {
		if (full.startsWith(hidden) && full.length > hidden.length) {
			full = full.slice(hidden.length);
		}
	}
	const rawPrefix = plain(translate[`${id}_prefix`] || "").trim();
	const prefixes = [];
	let rest = full;

	if (rawPrefix) {
		const parts = rawPrefix
			.split("|")
			.map(p => p.trim())
			.filter(Boolean);
		for (const part of parts) {
			if (HIDDEN_PREFIXES.has(part)) {
				if (rest.startsWith(part)) rest = rest.slice(part.length);
				continue;
			}
			// 处理“新杀谋”这类连写前缀
			let clean = part;
			for (const hidden of HIDDEN_PREFIXES) {
				if (clean.startsWith(hidden) && clean.length > hidden.length) {
					clean = clean.slice(hidden.length);
				}
			}
			if (rest.startsWith(clean) && rest.length > clean.length) {
				prefixes.push(clean);
				rest = rest.slice(clean.length);
			} else if (rest.startsWith(part) && rest.length > part.length) {
				prefixes.push(clean);
				rest = rest.slice(part.length);
			}
		}
	}

	const cleanFull = prefixes.join("") + rest;
	return { prefixes, base: rest || cleanFull, full: cleanFull };
}

/** 每格占的高度，以字号为 1（与 plus-name.css 里 .plus-nc 的高度一致） */
const CELL = { full: 1, latin: 0.78, dot: 0.42 };

/** 把一段文字拆成竖排的格子：汉字一字一格，连着的英文数字（SP、26）横写在一格里，间隔点只占小半格 */
function cellsOf(text, prefix) {
	const cells = [];
	for (const [token] of text.replace(/\s+/g, "").matchAll(/[A-Za-z0-9.]+|./gu)) {
		const kind = /^[A-Za-z0-9.]+$/.test(token) ? "latin" : /^[·・•]$/.test(token) ? "dot" : "full";
		const cell = document.createElement("span");
		cell.className = `plus-nc${kind === "full" ? "" : ` ${kind}`}${prefix ? " plus-pfx" : ""}`;
		if (prefix) cell.dataset.pfx = prefix;
		if (kind === "latin") {
			const word = document.createElement("i");
			word.textContent = token;
			word.style.setProperty("--l", String(token.length));
			cell.appendChild(word);
		} else cell.textContent = token;
		cells.push({ cell, size: CELL[kind] });
	}
	return cells;
}

/** 把格子写进名牌；样式按 --n（一共几格高）算字号和字距，名字几个字都正好排在竖框中间 */
function writeCells(el, cells) {
	const column = document.createElement("span");
	column.className = "plus-nm";
	column.style.setProperty("--n", String(Math.round(cells.reduce((sum, { size }) => sum + size, 0) * 100) / 100));
	column.append(...cells.map(({ cell }) => cell));
	el.replaceChildren(column);
	el.classList.add("plus-inline-name");
}

/**
 * 将武将名按「前缀置顶 + 本名顺排」写入竖框，前缀带各自的颜色
 * @param {HTMLElement | null | undefined} el
 * @param {string} id
 */
export function fillPrefixedName(el, id) {
	if (!el || !id) return;
	const { prefixes, base, full } = splitPrefixedName(id);
	if (!full) return;
	writeCells(el, [...prefixes.flatMap(prefix => cellsOf(prefix, prefix)), ...cellsOf(base)]);
}

/** 不是武将名的字（“一号位”“自选主将”“隐匿”）也按同一种排法写进竖框 */
export function fillPlainName(el, text) {
	if (el && text) writeCells(el, cellsOf(text));
}

/* 本体在变身、易主、选将途中会直接改写名牌的内容，改完要重新排一遍 */
const nameOwners = new WeakMap();
const nameWatcher = new MutationObserver(records => {
	for (const el of new Set(records.map(record => record.target))) {
		if (el.childNodes.length === 1 && el.firstChild.classList?.contains("plus-nm")) continue;
		const text = plain(el.innerHTML).replace(/\s+/g, "");
		if (!text) {
			el.classList.remove("plus-inline-name");
			continue;
		}
		const { player, slot } = nameOwners.get(el) || {};
		const id = slot === 2 ? player?.name2 : player?.name1 || player?.name;
		const known = id && lib.character?.[id] ? splitPrefixedName(id) : null;
		if (known && text.endsWith(known.base)) fillPrefixedName(el, id);
		else fillPlainName(el, text);
	}
});

function watchName(el, player, slot) {
	if (!el || nameOwners.has(el)) return;
	nameOwners.set(el, { player, slot });
	nameWatcher.observe(el, { childList: true });
}

/** 清理座位上遗留的底部黄色前缀角标，并将主副将全名（前缀置顶）写回名称栏 */
function formatPlayerNames(player) {
	if (!player || !player.isConnected) return;
	const pm = window.decadeModule?.prefixMark;
	if (typeof pm?.clearPrefixMarks === "function") {
		try {
			pm.clearPrefixMarks(player);
		} catch {
			/* 忽略清理异常 */
		}
	}
	watchName(player.node?.name, player, 1);
	watchName(player.node?.name2, player, 2);
	// 没亮出武将时竖框里写的是“主将”“隐匿”
	const hidden = player.node?.campWrap?.node?.avatarDefaultName;
	if (hidden && !hidden.classList.contains("plus-inline-name")) fillPlainName(hidden, plain(hidden.innerHTML).trim());
	const char1 = player.name1 || player.name;
	if (char1 && lib.character?.[char1] && player.node?.name) {
		if (!(getModeSafe() === "guozhan" && player.isUnseen?.(0))) {
			fillPrefixedName(player.node.name, char1);
		}
	}
	const char2 = player.name2;
	if (char2 && lib.character?.[char2] && player.node?.name2) {
		if (!(getModeSafe() === "guozhan" && player.isUnseen?.(1))) {
			fillPrefixedName(player.node.name2, char2);
		}
	}
}

const getModeSafe = () => _status.mode_name || lib.config?.mode || "";

function sweepPlayers() {
	const list = game.players?.length ? [...game.players, ...(game.dead || [])] : [...document.querySelectorAll("#arena > .player")];
	for (const p of list) formatPlayerNames(p);
}

let prefixInstalled = false;

/** 接管十周年UI 的底部黄色角标模块：不再在名字下方挂角标，统一将前缀置顶顺排 */
function setupInlinePrefixes() {
	if (prefixInstalled) return;
	prefixInstalled = true;

	// 补齐自定义「冥」系列前缀配色（供本体 get.slimName 等同步受益）
	if (lib.namePrefix instanceof Map && !lib.namePrefix.has("冥")) {
		lib.namePrefix.set("冥", { color: "#e6b8ff", nature: "blackmm" });
	}

	const pm = window.decadeModule?.prefixMark;
	if (pm && !pm._plusInlinePatched) {
		pm._plusInlinePatched = true;
		pm.shouldShowPrefixMark = () => false;
		pm.showPrefixMark = function (_character, playerElement) {
			if (playerElement) formatPlayerNames(playerElement);
		};
	}

	const proto = lib.element?.Player?.prototype;
	if (proto) {
		for (const method of ["$init", "reinit", "showCharacter"]) {
			const original = proto[method];
			if (typeof original !== "function" || original._plusInlineName) continue;
			const wrapped = function (...args) {
				const result = original.apply(this, args);
				try {
					formatPlayerNames(this);
				} catch {
					/* 名称格式化异常不影响牌局结算 */
				}
				return result;
			};
			wrapped._plusInlineName = true;
			proto[method] = wrapped;
		}
	}

	sweepPlayers();
	setTimeout(sweepPlayers, 180);
}

export function setupNames() {
	scrubXinsha();
	scrubUpdateHistory();
	fillRuleSkillNames();
	setupInlinePrefixes();
	// 模式或扩展在开局时才登记的武将与规则技：每局开始前再清一次（很快，没有“新杀”时只是遍历一遍翻译表）
	lib.onfree?.push?.(() => {
		scrubXinsha();
		fillRuleSkillNames();
		sweepPlayers();
	});
}
