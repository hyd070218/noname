/**
 * @fileoverview 十周年体验增强 - 连招技充能剑键与全屏特写动画
 * @description
 * 还原《三国杀十周年》拥有「连招技」武将（威张辽、威马腾、威马超、威吕布、威公孙瓒、威董卓等）的专属视觉机制：
 * 1. 角色身旁常驻「连招剑/连招键」：
 *    - 未充能（idle）：古铜剑身，空能量槽；
 *    - 满足第一段条件（half）：监听本体 `${skill}_mark` 提示标记，剑身下半截流畅充入 50% 鎏金能量并轻鸣，
 *      同时隐藏头像上重复的“×× 可连击”纯文字小条，保持立绘整洁；
 *    - 触发第二段并真正发动连招技（full）：监听 `Player.prototype.logSkill`，剑身瞬间满能爆发（100%）并震荡出金环，
 *      爆发展示 1.15s 后按实时标记回落至未充能或半充能（连续连招不断档）；
 *    - 悬停或点击连招键弹出半透明「连招公式」卡（如 ① 伤害牌 ✓ ＋ ② 【杀】 + 技能效果），支持 Esc / 点击空白收起。
 * 2. 连招技发动全屏特写动画（pointer-events: none，不阻塞选目标/弹窗操作）：
 *    - 展示武将当前已装备的实机皮肤立绘（优先读取角色头像节点实图，换肤自动同步）、斜切势力鎏金横幅、斩击刀光、
 *      朱金「连招技」印章、已完成连招公式牌、烫金大字技能名、武将名号，并叠加 fx/stage.js 画布剑芒与飞溅金尘。
 * 全程只动画 transform / opacity / clip-path，不使用 filter 模糊，不逐帧读布局；零上游文件改动。
 */
import { lib, game, ui, get, _status } from "noname";
import { h, plain, setCharacterImage } from "./dom.js";
import { PLUS_KEYS } from "./keys.js";
import { playSound } from "./audio.js";
import { play, easeOut, rand } from "./fx/stage.js";

const LEVELS = { off: 0, low: 1, mid: 2, high: 3 };
const fxLevel = () => LEVELS[lib.config[PLUS_KEYS.fx]] ?? 2;

const FULL_HOLD_MS = 1150;
const CINE_DURATION_MS = 1680;
const SVG_NS = "http://www.w3.org/2000/svg";

const GROUP_PALETTE = {
	wei: { glow: "rgba(96, 172, 255, 0.92)", spark: "rgba(180, 224, 255, 0.95)" },
	shu: { glow: "rgba(255, 118, 62, 0.94)", spark: "rgba(255, 220, 146, 0.96)" },
	wu: { glow: "rgba(86, 224, 152, 0.9)", spark: "rgba(196, 255, 212, 0.95)" },
	qun: { glow: "rgba(246, 198, 92, 0.95)", spark: "rgba(255, 238, 174, 0.98)" },
	jin: { glow: "rgba(176, 128, 255, 0.92)", spark: "rgba(228, 206, 255, 0.96)" },
	shen: { glow: "rgba(255, 210, 96, 0.98)", spark: "rgba(255, 248, 204, 1)" },
	ming: { glow: "rgba(196, 108, 255, 0.95)", spark: "rgba(240, 202, 255, 0.98)" },
};

const COMBO_FORMULA_RE = /连招技\s*[（(]\s*([^+＋）)]+?)\s*[+＋]\s*([^）)]+?)\s*[）)]\s*[，,：:。.\s]*/;

/** @type {WeakMap<HTMLElement, { key: HTMLButtonElement, charge: string, fullUntil: number, fullTimer: number, skills: string[], side: string, uid: number }>} */
const states = new WeakMap();
/** @type {Set<HTMLElement>} */
const pendingPlayers = new Set();
let syncQueued = false;
let uidSeq = 1;
let installed = false;

/** @type {HTMLDivElement | null} */
let tipNode = null;
/** @type {HTMLButtonElement | null} */
let tipOwner = null;
let tipPinned = false;
let tipShowTimer = 0;
let tipHideTimer = 0;

/** @type {HTMLDivElement | null} */
let activeCine = null;
let activeCineTimer = 0;
let lastUnleashKey = "";
let lastUnleashAt = 0;

const sparkSprites = new Map();

const safe = fn => {
	try {
		fn();
	} catch (e) {
		console.warn("[十周年UI·体验增强] 连招技界面异常（已忽略，不影响结算）：", e);
	}
};

function isFxSuppressed() {
	if (_status.over) return true;
	if (ui.menuContainer && !ui.menuContainer.classList.contains("hidden")) return true;
	if (document.querySelector(".plus-lobby-overlay:not(.closing), .plus-result.shown, .plus-ingame-layer, .plus-sys-layer, .plus-confirm-mask.show")) return true;
	return false;
}

const prefersReducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const isComboSkill = skill => typeof skill === "string" && lib.skill?.[skill]?.comboSkill === true;

/** 解析连招技名称、两段条件与效果文本 */
function parseComboMeta(skill) {
	const name = plain(get.translation(skill) || skill).trim();
	const rawInfo = plain(get.translation(`${skill}_info`) || "").trim();
	const match = rawInfo.match(COMBO_FORMULA_RE);
	if (match) {
		const part1 = match[1].trim();
		const part2 = match[2].trim();
		const effect = rawInfo.slice(match.index + match[0].length).trim() || rawInfo;
		return { id: skill, name, part1, part2, effect };
	}
	return { id: skill, name, part1: "第一段条件", part2: "第二段条件", effect: rawInfo };
}

/** 收集该角色当前生效的所有连招技 */
function getComboSkills(player) {
	if (!player || !player.isConnected) return [];
	if (player.classList.contains("dead") || player.isDead?.()) return [];
	if (!player.name1 && !player.name) return [];
	if (player !== game.me && player.isUnseen?.(0) && player.isUnseen?.(1)) return [];
	const seen = new Set();
	const out = [];
	const push = skill => {
		if (!isComboSkill(skill) || seen.has(skill)) return;
		if (player !== game.me && player.getHiddenSkills?.(true, true)?.includes(skill)) return;
		seen.add(skill);
		out.push(skill);
	};
	if (Array.isArray(player.skills)) {
		for (const s of player.skills) push(s);
	}
	if (player.additionalSkills && typeof player.additionalSkills === "object") {
		for (const list of Object.values(player.additionalSkills)) {
			if (Array.isArray(list)) {
				for (const s of list) push(s);
			}
		}
	}
	if (typeof player.getSkills === "function") {
		for (const s of player.getSkills(null, false, false) || []) push(s);
	}
	return out;
}

/** 查询某连招技是否已满足第一段（本体 `${skill}_mark` 提示存在） */
function isSkillHalfCharged(player, skill) {
	if (!player?.tips || typeof player.tips.has !== "function") return false;
	return player.tips.has(`${skill}_mark`) || player.tips.has(`${skill}_combo`);
}

/** 隐藏本体头像上重复的“×× 可连击”纯文字小条，避免与连招剑重复叠字 */
function syncRawMarkTips(player, skills) {
	if (!player?.tips || typeof player.tips.get !== "function") return;
	for (const skill of skills) {
		for (const key of [`${skill}_mark`, `${skill}_combo`]) {
			const node = player.tips.get(key);
			if (node?.classList) node.classList.add("plus-combo-tip-hidden");
		}
	}
	const box = player.node?.tipContainer;
	if (box?.children) {
		const hasVisible = [...box.children].some(child => !child.classList.contains("plus-combo-tip-hidden"));
		box.classList.toggle("plus-combo-tip-empty", !hasVisible);
	}
}

/* ---------------- 连招剑 SVG 构建 ---------------- */

function svgEl(tag, attrs = {}, children = []) {
	const el = document.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) {
		if (v !== undefined && v !== null) el.setAttribute(k, String(v));
	}
	for (const child of children) {
		if (child) el.appendChild(child);
	}
	return el;
}

function buildSwordSvg(uid) {
	const clipId = `plus-combo-blade-${uid}`;
	const metalId = `plus-combo-metal-${uid}`;
	const rimId = `plus-combo-rim-${uid}`;
	const energyId = `plus-combo-energy-${uid}`;

	const defs = svgEl("defs", {}, [
		svgEl("clipPath", { id: clipId }, [svgEl("path", { d: "M20 9 L26.2 19 L25 58 L15 58 L13.8 19 Z" })]),
		svgEl("linearGradient", { id: metalId, x1: "0", y1: "0", x2: "1", y2: "0" }, [
			svgEl("stop", { offset: "0%", "stop-color": "#3d2a18" }),
			svgEl("stop", { offset: "48%", "stop-color": "#6f502d" }),
			svgEl("stop", { offset: "52%", "stop-color": "#26180d" }),
			svgEl("stop", { offset: "100%", "stop-color": "#4f371e" }),
		]),
		svgEl("linearGradient", { id: rimId, x1: "0", y1: "0", x2: "0", y2: "1" }, [
			svgEl("stop", { offset: "0%", "stop-color": "#f6d88b" }),
			svgEl("stop", { offset: "50%", "stop-color": "#b98434" }),
			svgEl("stop", { offset: "100%", "stop-color": "#7b5119" }),
		]),
		svgEl("linearGradient", { id: energyId, x1: "0", y1: "1", x2: "0", y2: "0" }, [
			svgEl("stop", { offset: "0%", "stop-color": "#ff6a1a" }),
			svgEl("stop", { offset: "42%", "stop-color": "#ffbd38" }),
			svgEl("stop", { offset: "82%", "stop-color": "#ffe88a" }),
			svgEl("stop", { offset: "100%", "stop-color": "#fffbe0" }),
		]),
	]);

	// 外剑轮廓 + 剑格护手 + 剑柄
	const outerBlade = svgEl("path", {
		class: "plus-combo-blade-shell",
		d: "M20 4 L29 17.5 L27.6 59 L12.4 59 L11 17.5 Z",
		fill: `url(#${metalId})`,
		stroke: `url(#${rimId})`,
		"stroke-width": "1.6",
		"stroke-linejoin": "round",
	});

	// 剑身内部深色晶槽（空槽底）
	const innerGroove = svgEl("path", {
		class: "plus-combo-blade-groove",
		d: "M20 9 L26.2 19 L25 58 L15 58 L13.8 19 Z",
		fill: "rgba(14, 9, 6, 0.88)",
		stroke: "rgba(218, 174, 96, 0.32)",
		"stroke-width": "0.8",
	});

	// 充能能量柱：只靠 scaleY(0 -> 0.5 -> 1) 在合成层平滑爬升，零布局开销
	const energyFill = svgEl("g", { "clip-path": `url(#${clipId})` }, [
		svgEl("g", { class: "plus-combo-energy-scale" }, [
			svgEl("rect", {
				class: "plus-combo-energy-bar",
				x: "12",
				y: "8",
				width: "16",
				height: "51",
				fill: `url(#${energyId})`,
			}),
			svgEl("rect", {
				class: "plus-combo-energy-core",
				x: "18.6",
				y: "8",
				width: "2.8",
				height: "51",
				fill: "rgba(255, 252, 232, 0.78)",
			}),
			svgEl("rect", {
				class: "plus-combo-energy-meniscus",
				x: "12",
				y: "8",
				width: "16",
				height: "3",
				fill: "#ffffff",
			}),
		]),
		// 上升微光条纹（仅 half / full 时在合成层平缓上移）
		svgEl("rect", {
			class: "plus-combo-energy-sheen",
			x: "12",
			y: "26",
			width: "16",
			height: "14",
			fill: "rgba(255, 250, 214, 0.36)",
		}),
	]);

	// 剑身中脊线 + 50% 半充能黄金刻度线（直观区分第一段 / 第二段）
	const midMark = svgEl("g", { class: "plus-combo-mid-mark" }, [
		svgEl("line", { x1: "20", y1: "10", x2: "20", y2: "57", stroke: "rgba(255, 230, 165, 0.35)", "stroke-width": "0.9" }),
		svgEl("path", { d: "M11.6 34.5 L15.5 34.5 M24.5 34.5 L28.4 34.5", stroke: "#f4d282", "stroke-width": "1.6", "stroke-linecap": "round" }),
		svgEl("polygon", { points: "20,32.2 22.3,34.5 20,36.8 17.7,34.5", fill: "#2a1a0d", stroke: "#f4d282", "stroke-width": "1.1" }),
	]);

	// 翼形剑格护手 + 核心宝珠 + 剑首
	const guard = svgEl("g", { class: "plus-combo-guard" }, [
		svgEl("path", {
			d: "M5.5 60.5 C10 57.5, 14 58.2, 20 58.2 C26 58.2, 30 57.5, 34.5 60.5 L31 66.2 L20 69.2 L9 66.2 Z",
			fill: `url(#${metalId})`,
			stroke: `url(#${rimId})`,
			"stroke-width": "1.4",
			"stroke-linejoin": "round",
		}),
		svgEl("rect", { x: "17.4", y: "67", width: "5.2", height: "13", rx: "1.5", fill: "#382212", stroke: "#c49042", "stroke-width": "1.1" }),
		svgEl("polygon", { points: "20,79 24.5,83.5 20,88 15.5,83.5", fill: "#5a3a1c", stroke: "#e5ba68", "stroke-width": "1.2" }),
		svgEl("circle", { class: "plus-combo-gem", cx: "20", cy: "63.2", r: "3.7" }),
	]);

	return svgEl("svg", { class: "plus-combo-svg", viewBox: "0 0 40 90", "aria-hidden": "true" }, [defs, outerBlade, innerGroove, energyFill, midMark, guard]);
}

function createKeyButton(player, uid) {
	const key = document.createElement("button");
	key.type = "button";
	key.className = "plus-combo-key";
	key.dataset.charge = "idle";
	key.dataset.side = "left";

	const ring = h("span.plus-combo-ring");
	const aura = h("span.plus-combo-aura");
	const badge = h("span.plus-combo-pip", { text: "1/2" });
	const label = h("span.plus-combo-label");

	key.append(ring, aura, buildSwordSvg(uid), badge, label);

	// 阻止冒泡，避免点击连招键时误触选中该角色作为出牌目标
	key.addEventListener("pointerdown", e => e.stopPropagation());
	key.addEventListener("click", e => {
		e.stopPropagation();
		e.preventDefault();
		playSound("tab");
		if (tipPinned && tipOwner === key) {
			hideTip(true);
		} else {
			tipPinned = true;
			openTip(key, player);
		}
	});
	key.addEventListener("pointerenter", () => {
		clearTimeout(tipHideTimer);
		clearTimeout(tipShowTimer);
		tipShowTimer = setTimeout(() => openTip(key, player), 80);
	});
	key.addEventListener("pointerleave", () => {
		clearTimeout(tipShowTimer);
		if (!tipPinned) scheduleHideTip();
	});
	key.addEventListener("focus", () => openTip(key, player));
	key.addEventListener("blur", () => {
		if (!tipPinned) scheduleHideTip();
	});
	return key;
}

/* ---------------- 座位侧翼定位 ---------------- */

function positionKey(player, state) {
	const { key } = state;
	const isSelf = player === game.me || player.dataset?.position === "0";
	key.dataset.self = isSelf ? "1" : "0";
	key.dataset.group = player.group || player.dataset?.group || "";

	if (isSelf) {
		const rightLayout = ui.arena?.dataset?.rightLayout === "on";
		const side = rightLayout ? "left" : "right";
		if (state.side !== side) {
			state.side = side;
			key.dataset.side = side;
		}
		// 若上方有额外技能列（如斗地主飞扬/跋扈 + 两行自身技能），自动轻抬避免重叠
		const gskill = ui.arena?.querySelector(":scope > .gskill-control");
		const skillCol = ui.arena?.querySelector(":scope > .skill-control, :scope > .skill-controlzuoshou");
		let lift = 0;
		const arenaRect = ui.arena?.getBoundingClientRect();
		const seatRect = player.getBoundingClientRect();
		if (arenaRect && seatRect.height > 0) {
			const zoom = game.documentZoom || 1;
			let topMostSkill = Infinity;
			for (const col of [skillCol, gskill]) {
				if (!col || !col.childElementCount) continue;
				const r = col.getBoundingClientRect();
				if (r.height > 4) topMostSkill = Math.min(topMostSkill, r.top);
			}
			// 剑身默认底部约在 seatRect.top + 88 * zoom；若技能列顶边高于该线则顺势抬起
			const keyBottom = seatRect.top + 88 * zoom;
			if (topMostSkill < keyBottom + 6 * zoom) {
				lift = Math.min(54, Math.ceil((keyBottom + 8 * zoom - topMostSkill) / zoom));
			}
		}
		key.style.setProperty("--plus-combo-lift", `${-lift}px`);
		return;
	}

	key.style.removeProperty("--plus-combo-lift");
	if (!ui.arena) return;
	const arenaRect = ui.arena.getBoundingClientRect();
	const seatRect = player.getBoundingClientRect();
	if (!arenaRect.width || !seatRect.width) return;
	const centerRatio = (seatRect.left + seatRect.width / 2 - arenaRect.left) / arenaRect.width;
	// 左侧座位放右翼，右侧座位放左翼，顶排居中座位放右翼（避开左侧势力条）
	const side = centerRatio > 0.65 ? "left" : "right";
	if (state.side !== side) {
		state.side = side;
		key.dataset.side = side;
	}
}

/* ---------------- 悬停/点击连招公式浮卡 ---------------- */

function ensureTipNode() {
	if (tipNode?.isConnected) return tipNode;
	tipNode = h("div.plus-combo-tip", { role: "tooltip" });
	tipNode.addEventListener("pointerenter", () => clearTimeout(tipHideTimer));
	tipNode.addEventListener("pointerleave", () => {
		if (!tipPinned) scheduleHideTip();
	});
	document.documentElement.appendChild(tipNode);
	return tipNode;
}

function renderTipContent(player, state) {
	const node = ensureTipNode();
	node.textContent = "";
	const now = performance.now();
	const isFull = state.fullUntil > now;
	for (const skill of state.skills) {
		const meta = parseComboMeta(skill);
		const half = isSkillHalfCharged(player, skill);
		const stage = isFull ? "full" : half ? "half" : "idle";
		const statusText = stage === "full" ? "连招爆发" : stage === "half" ? "已充能 1/2 · 待触发" : "未充能 0/2";
		const item = h("div.plus-combo-tip-item", { dataset: { stage } }, [
			h("div.plus-combo-tip-head", null, [
				h("span.plus-combo-tip-seal", { text: "连招技" }),
				h("strong.plus-combo-tip-name", { text: meta.name }),
				h("span.plus-combo-tip-state", { text: statusText }),
			]),
			h("div.plus-combo-tip-formula", null, [
				h(`span.plus-combo-step${stage === "half" || stage === "full" ? ".lit" : ""}`, {
					text: `${stage === "half" || stage === "full" ? "✓ " : "① "}${meta.part1}`,
				}),
				h("span.plus-combo-plus", { text: "＋" }),
				h(`span.plus-combo-step${stage === "full" ? ".lit" : stage === "half" ? ".ready" : ""}`, {
					text: `${stage === "full" ? "✓ " : "② "}${meta.part2}`,
				}),
			]),
			meta.effect ? h("div.plus-combo-tip-desc", { text: meta.effect }) : null,
		]);
		node.appendChild(item);
	}
}

function positionTip(key) {
	if (!tipNode || !key?.isConnected) return;
	const rect = key.getBoundingClientRect();
	const zoom = game.documentZoom || 1;
	const vw = window.innerWidth;
	const vh = window.innerHeight;
	const pad = 12;
	const tipW = (tipNode.offsetWidth || 276) * zoom;
	const tipH = (tipNode.offsetHeight || 116) * zoom;

	// 优先在连招键远离角色卡的一侧展开；空间不够则自动翻转
	const preferLeft = key.dataset.side === "left";
	let left = preferLeft ? rect.left - tipW - 10 : rect.right + 10;
	if (left < pad) left = rect.right + 10;
	if (left + tipW > vw - pad) left = rect.left - tipW - 10;
	left = Math.max(pad, Math.min(vw - tipW - pad, left));

	let top = key.dataset.self === "1" ? rect.top - tipH * 0.42 : rect.top + rect.height / 2 - tipH / 2;
	top = Math.max(46 * zoom, Math.min(vh - tipH - pad, top));

	tipNode.style.left = `${Math.round(left / zoom)}px`;
	tipNode.style.top = `${Math.round(top / zoom)}px`;
}

function openTip(key, player) {
	const state = states.get(player);
	if (!state || !state.skills.length || !key.isConnected) return;
	clearTimeout(tipHideTimer);
	tipOwner = key;
	renderTipContent(player, state);
	tipNode.classList.add("show");
	positionTip(key);
}

function scheduleHideTip() {
	clearTimeout(tipHideTimer);
	tipHideTimer = setTimeout(() => hideTip(false), 150);
}

function hideTip(force) {
	clearTimeout(tipShowTimer);
	clearTimeout(tipHideTimer);
	if (!force && tipPinned) return;
	tipPinned = false;
	tipOwner = null;
	if (tipNode) tipNode.classList.remove("show");
}

/* ---------------- 玩家状态同步 ---------------- */

function syncPlayer(player, { playChargeAudio = false } = {}) {
	if (!player) return;
	const skills = getComboSkills(player);
	const existing = states.get(player);

	if (!skills.length) {
		if (existing) {
			clearTimeout(existing.fullTimer);
			if (tipOwner === existing.key) hideTip(true);
			existing.key.remove();
			states.delete(player);
		}
		return;
	}

	let state = existing;
	if (!state || !state.key.isConnected) {
		const uid = uidSeq++;
		const key = createKeyButton(player, uid);
		state = { key, charge: "idle", fullUntil: 0, fullTimer: 0, skills, side: "", uid };
		states.set(player, state);
		player.appendChild(key);
	}
	state.skills = skills;

	const primaryMeta = parseComboMeta(skills[0]);
	const label = state.key.querySelector(".plus-combo-label");
	if (label && label.textContent !== primaryMeta.name) label.textContent = primaryMeta.name;

	const anyHalf = skills.some(s => isSkillHalfCharged(player, s));
	const now = performance.now();
	const nextCharge = state.fullUntil > now ? "full" : anyHalf ? "half" : "idle";
	const prevCharge = state.charge;

	if (prevCharge !== nextCharge) {
		state.charge = nextCharge;
		state.key.dataset.charge = nextCharge;
		const pip = state.key.querySelector(".plus-combo-pip");
		if (pip) pip.textContent = nextCharge === "full" ? "满" : "1/2";
		if (playChargeAudio && prevCharge === "idle" && nextCharge === "half" && !isFxSuppressed()) {
			playSound("comboCharge");
		}
	}

	const stateDesc = nextCharge === "full" ? "满能爆发" : nextCharge === "half" ? "已充能一半，待触发第二段" : "未充能";
	state.key.setAttribute("aria-label", `连招技 ${primaryMeta.name}（${primaryMeta.part1}＋${primaryMeta.part2}）：${stateDesc}`);

	syncRawMarkTips(player, skills);
	positionKey(player, state);

	if (tipOwner === state.key && tipNode?.classList.contains("show")) {
		renderTipContent(player, state);
		positionTip(state.key);
	}
}

function scheduleSync(player, playChargeAudio = false) {
	if (player) {
		player._plusComboAudio = player._plusComboAudio || playChargeAudio;
		pendingPlayers.add(player);
	}
	if (syncQueued) return;
	syncQueued = true;
	queueMicrotask(() => {
		syncQueued = false;
		const batch = [...pendingPlayers];
		pendingPlayers.clear();
		for (const p of batch) {
			const audio = !!p._plusComboAudio;
			p._plusComboAudio = false;
			safe(() => syncPlayer(p, { playChargeAudio: audio }));
		}
	});
}

function syncAllPlayers() {
	const list = game.players?.length ? [...game.players, ...(game.dead || [])] : [...document.querySelectorAll("#arena > .player")];
	for (const p of list) safe(() => syncPlayer(p));
}

let soonQueued = false;
/** 攒到下一帧再同步：电脑挑牌时一步要检查好几遍，每遍都量一次位置会逼浏览器反复重排，手牌多时很慢 */
function syncSoon() {
	if (soonQueued) return;
	soonQueued = true;
	requestAnimationFrame(() => {
		soonQueued = false;
		syncAllPlayers();
	});
}

/* ---------------- 连招技爆发：全屏立绘特写 + Canvas 剑芒 ---------------- */

function getSparkSprite(color) {
	if (sparkSprites.has(color)) return sparkSprites.get(color);
	const c = document.createElement("canvas");
	c.width = c.height = 64;
	const g = c.getContext("2d");
	const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
	grad.addColorStop(0, "rgba(255,255,255,1)");
	grad.addColorStop(0.22, color);
	grad.addColorStop(1, "rgba(0,0,0,0)");
	g.fillStyle = grad;
	g.fillRect(0, 0, 64, 64);
	sparkSprites.set(color, c);
	return c;
}

/** 复用 fx/stage.js 唯一画布叠加斩击剑芒与飞溅金尘（空闲零开销） */
function playComboCanvasFx(group) {
	const pal = GROUP_PALETTE[group] || GROUP_PALETTE.qun;
	const sprite = getSparkSprite(pal.glow);
	const sparkSprite = getSparkSprite(pal.spark);
	const w = window.innerWidth;
	const h0 = window.innerHeight;
	const cy = h0 * 0.49;
	const angle = -0.1;

	const embers = Array.from({ length: fxLevel() >= 3 ? 34 : 24 }, () => ({
		x: rand(w * 0.08, w * 0.92),
		y: cy + rand(-h0 * 0.19, h0 * 0.19),
		vx: rand(140, 520),
		vy: rand(-90, 45),
		size: rand(6, 17),
		delay: rand(0, 0.28),
	}));

	play(1150, (ctx, t) => {
		ctx.globalCompositeOperation = "lighter";

		// 0~0.38：横贯全屏的炽金弧形剑芒
		if (t < 0.42) {
			const k = easeOut(Math.min(1, t / 0.24));
			const fade = t < 0.2 ? 1 : 1 - (t - 0.2) / 0.22;
			ctx.save();
			ctx.translate(w * 0.5, cy);
			ctx.rotate(angle);
			const span = w * 1.12;
			const startX = -span * 0.52;
			const curX = startX + span * k;
			const grad = ctx.createLinearGradient(startX, 0, curX, 0);
			grad.addColorStop(0, "rgba(255,255,255,0)");
			grad.addColorStop(0.58, pal.glow);
			grad.addColorStop(0.9, "#fff4c2");
			grad.addColorStop(1, "#ffffff");

			ctx.globalAlpha = Math.max(0, fade * 0.95);
			ctx.fillStyle = grad;
			ctx.beginPath();
			ctx.moveTo(startX, 0);
			ctx.quadraticCurveTo((startX + curX) * 0.5, -24, curX, 0);
			ctx.quadraticCurveTo((startX + curX) * 0.5, 9, startX, 0);
			ctx.fill();

			// 剑尖耀斑
			const r = 72 * fade;
			ctx.drawImage(sparkSprite, curX - r, -r, r * 2, r * 2);
			ctx.restore();
		}

		// 飞溅金尘与剑气火星
		for (const p of embers) {
			const k = (t - p.delay) / (1 - p.delay);
			if (k <= 0 || k >= 1) continue;
			const alpha = k < 0.18 ? k / 0.18 : 1 - (k - 0.18) / 0.82;
			const px = p.x + p.vx * k;
			const py = p.y + p.vy * k + Math.sin(k * 7 + p.size) * 8;
			const s = p.size * (1 - k * 0.45);
			ctx.globalAlpha = Math.max(0, alpha * 0.9);
			ctx.drawImage(p.size > 11 ? sprite : sparkSprite, px - s, py - s, s * 2, s * 2);
		}
	});
}

/** 优先提取角色当前已装备皮肤的实图背景，缺省时走本体 setCharacterImage */
function applyEquippedPortrait(el, player) {
	const avatar = player?.node?.avatar;
	let bg = avatar?.style?.backgroundImage;
	if ((!bg || bg === "none") && avatar) {
		const computed = getComputedStyle(avatar).backgroundImage;
		if (computed && computed !== "none" && computed.includes("url(")) bg = computed;
	}
	if (bg && bg !== "none" && bg.includes("url(")) {
		el.style.backgroundImage = bg;
		return;
	}
	const charId = player?.name1 || player?.name;
	if (charId) setCharacterImage(el, charId);
}

/** 轻微震屏（120ms，合成层 translate，不触发重排） */
function microShake() {
	if (prefersReducedMotion() || !ui.window?.animate) return;
	ui.window.animate([{ translate: "0 0" }, { translate: "-4px 2px" }, { translate: "4px -2px" }, { translate: "-2px 1px" }, { translate: "0 0" }], { duration: 120, easing: "linear" });
}

/**
 * 播放全屏连招技特写动画（pointer-events: none，不阻塞任何操作）
 * @param {HTMLElement} player
 * @param {string} skill
 */
export function playComboCutIn(player, skill) {
	const L = fxLevel();
	if (!L || isFxSuppressed()) return;

	if (activeCine) {
		clearTimeout(activeCineTimer);
		activeCine.remove();
		activeCine = null;
	}

	const meta = parseComboMeta(skill);
	const charId = player?.name1 || player?.name || "";
	const charName = plain(get.translation(charId) || get.translation(player) || "").trim();
	const rawTitle = plain(lib.characterTitle?.[charId] || "").trim();
	const group = player?.group || player?.dataset?.group || "qun";

	const portrait = h("div.plus-combo-cine-art");
	applyEquippedPortrait(portrait, player);

	// 技能名做适当字距展开（2 字如“破戎”大气舒展）
	const cine = h("div.plus-combo-cine", { dataset: { group, mine: player === game.me ? "1" : "0" } }, [
		h("div.plus-combo-cine-dim"),
		h("div.plus-combo-cine-band", null, [
			h("div.plus-combo-cine-streaks"),
			h("div.plus-combo-cine-rim.top"),
			h("div.plus-combo-cine-rim.bottom"),
			h("div.plus-combo-cine-art-wrap", null, [h("div.plus-combo-cine-aura"), portrait]),
			h("div.plus-combo-cine-slash"),
			h("div.plus-combo-cine-info", null, [
				h("div.plus-combo-cine-badges", null, [
					h("span.plus-combo-cine-seal", { text: "连招技" }),
					h("span.plus-combo-cine-formula", null, [h("em", { text: `${meta.part1} ✓` }), h("i", { text: "＋" }), h("em", { text: `${meta.part2} ✓` })]),
				]),
				h("div.plus-combo-cine-skill", { text: meta.name }),
				h("div.plus-combo-cine-bar", null, [h("span.plus-combo-cine-bar-fill")]),
				h("div.plus-combo-cine-who", null, [h("b", { text: charName }), rawTitle ? h("span", { text: ` · ${rawTitle}` }) : null]),
			]),
		]),
	]);

	document.documentElement.appendChild(cine);
	activeCine = cine;

	if (L >= 2 && !prefersReducedMotion()) {
		playComboCanvasFx(group);
		microShake();
	}

	activeCineTimer = setTimeout(() => {
		if (activeCine === cine) activeCine = null;
		cine.remove();
	}, CINE_DURATION_MS + 100);
}

/** 连招技实际发动（logSkill）入口：键体满能爆发 + 音效 + 全屏特写 */
function onComboUnleash(player, skill) {
	const key = `${player.playerid || ""}|${skill}`;
	const now = performance.now();
	if (key === lastUnleashKey && now - lastUnleashAt < 260) return;
	lastUnleashKey = key;
	lastUnleashAt = now;

	syncPlayer(player);
	const state = states.get(player);
	if (state) {
		state.fullUntil = now + FULL_HOLD_MS;
		state.charge = "full";
		state.key.dataset.charge = "full";
		const pip = state.key.querySelector(".plus-combo-pip");
		if (pip) pip.textContent = "满";
		// 每次爆发重播冲击金环动画
		const ring = state.key.querySelector(".plus-combo-ring");
		if (ring) {
			ring.classList.remove("burst");
			void ring.offsetWidth;
			ring.classList.add("burst");
		}
		clearTimeout(state.fullTimer);
		state.fullTimer = setTimeout(() => {
			safe(() => {
				if (state.fullUntil <= performance.now() + 20) {
					state.fullUntil = 0;
					syncPlayer(player);
				}
			});
		}, FULL_HOLD_MS + 40);
		if (tipOwner === state.key && tipNode?.classList.contains("show")) {
			renderTipContent(player, state);
		}
	}

	if (!isFxSuppressed()) {
		playSound("comboUnleash");
		playComboCutIn(player, skill);
	}
}

/* ---------------- 挂载（只做非侵入式方法包装，零上游改动） ---------------- */

function wrap(proto, method, after) {
	const original = proto[method];
	if (typeof original !== "function" || original._plusComboWrapped) return;
	const wrapped = function (...args) {
		const result = original.apply(this, args);
		safe(() => after.call(this, result, ...args));
		return result;
	};
	wrapped._plusComboWrapped = true;
	wrapped._plusComboOriginal = original;
	proto[method] = wrapped;
}

export function setupCombo() {
	if (installed) return;
	installed = true;

	const proto = lib.element?.Player?.prototype;
	if (!proto) return;

	wrap(proto, "init", function () {
		scheduleSync(this);
	});
	wrap(proto, "addSkill", function () {
		scheduleSync(this);
	});
	wrap(proto, "removeSkill", function () {
		scheduleSync(this);
	});
	wrap(proto, "addTip", function (_r, index) {
		const isComboMark = typeof index === "string" && (index.endsWith("_mark") || index.endsWith("_combo"));
		scheduleSync(this, isComboMark);
	});
	wrap(proto, "removeTip", function () {
		scheduleSync(this);
	});
	wrap(proto, "$die", function () {
		scheduleSync(this);
	});
	wrap(proto, "logSkill", function (_r, name) {
		const skill = Array.isArray(name) ? name[0] : name;
		if (isComboSkill(skill)) onComboUnleash(this, skill);
	});

	if (Array.isArray(lib.hooks?.checkEnd)) {
		lib.hooks.checkEnd.push(syncSoon);
	}

	// 全局 Esc 与外部点击关闭浮卡（WCAG 1.4.13）
	window.addEventListener("keydown", e => {
		if (e.key === "Escape" && tipNode?.classList.contains("show")) hideTip(true);
	});
	window.addEventListener("pointerdown", e => {
		if (!tipNode?.classList.contains("show")) return;
		if (tipNode.contains(e.target) || tipOwner?.contains(e.target)) return;
		hideTip(true);
	});

	let resizeTimer = 0;
	window.addEventListener("resize", () => {
		clearTimeout(resizeTimer);
		resizeTimer = setTimeout(syncAllPlayers, 120);
	});

	// 兼容开局后延迟加载的座位
	setTimeout(syncAllPlayers, 200);
}
