/**
 * @fileoverview 装备区：看得清、点得明白
 * @description
 * 十周年UI 的装备条五件都套着黄角框，能点的、选中的、正在发动的长得一样，点了没反应也不说为什么，也看不到装备的说明。
 * 这里按官方牌桌重排（图标在左、牌名居中、花色点数在右，空槽只留暗色图标），并给每一件写清楚状态（data-plus-eq）：
 * - ready 能发动 / on 正在发动，再点一次退回来 / asked 正在问要不要发动它，点它就等于点「发动」；
 * - pick 可以选来当代价 / picked 已选 / off 这一步不能选；
 * - 其余的点了弹出说明，第一行写明为什么现在不能点。
 * 鼠标停在任何人的装备条上，都会浮出那件装备的大图与说明（和手牌预览同一套）。
 * 能不能发动仍由十周年UI 的 equipAlone.js 和本体判断，这里只读结果；样式在 plus-equip.css。
 */
import { lib, game, ui, get, _status } from "noname";
import { askedSkill } from "./ask.js";
import { onControlsSync } from "./controls.js";
import { h } from "./dom.js";
import { isAsking } from "./guide.js";
import { cardInfo } from "./hand/preview.js";
import { plusOn } from "./keys.js";
import { activeSkill, pressSkill, readySkills, sameSkill, whyNot } from "./skillKeys.js";

const HOVER_MS = 260;
/** 刚看完一件再移到另一件时，立即切换 */
const WARM_MS = 500;
const ROW = ".equips > .card:not(.emptyequip)";

let installed = false;

/* ---------------- 一条装备写什么 ---------------- */

const HAN = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

/** 官方写法：武器前面写攻击范围（四方天画戟），坐骑前面写 +1 / -1 */
function officialName(card, name) {
	const horse = name.match(/^(.+?)([+\-−])1?$/);
	if (horse) return `${horse[2] === "+" ? "+1" : "-1"}${horse[1]}`;
	if (get.subtype(card) !== "equip1") return name;
	const reach = 1 - (get.info(card)?.distance?.attackFrom ?? 0);
	return HAN[reach] ? HAN[reach] + name : name;
}

/** 本体把整条写成“♠︎Q 丈八蛇矛”，拆成牌名和花色点数两截，由样式各放一边 */
function dressRow(card) {
	const label = card.node?.name2;
	if (!label) return;
	const text = label.textContent.trim();
	if (label._plusText === text) return;
	label._plusText = text;
	const match = text.match(/^([♠♥♣♦◈])\uFE0E?\s*(\S*)\s+(.+)$/);
	label.dataset.plusName = officialName(card, (match ? match[3] : text).replace(/\s+/g, " "));
	label.dataset.plusNum = match && match[1] !== "◈" ? `${match[2]}${match[1]}` : "";
	label.classList.toggle("plus-long", label.dataset.plusName.length > 5);
	// 种类小图标：武器、防具、+1 马、-1 马、宝物；六号位是占两格的坐骑，按 +1 马画
	const slot = /equip(\d)/.exec(get.subtype(card) || card.name || "")?.[1];
	if (slot) card.dataset.plusSlot = slot === "6" ? "3" : slot;
}

const isRow = node => node.nodeType === 1 && node.classList.contains("card") && !node.classList.contains("emptyequip");

/** 装上时从外侧滑进来一次；离开装备区时把写在牌上的状态擦掉 */
const rowWatcher = new MutationObserver(records => {
	for (const { target, addedNodes, removedNodes } of records) {
		for (const card of removedNodes) {
			if (!isRow(card) || card.parentNode === target) continue;
			delete card.dataset.plusEq;
			card._plusRow = null;
			if (shown?.card === card) hideInfo();
		}
		for (const card of addedNodes) {
			if (!isRow(card) || card.parentNode !== target) continue;
			dressRow(card);
			if (card._plusRow === target) continue;
			card._plusRow = target;
			card.classList.add("plus-eq-in");
			setTimeout(() => card.classList.remove("plus-eq-in"), 460);
		}
	}
	scheduleSync();
});

function watchSeat(player) {
	const box = player?.node?.equips;
	if (!box || box._plusWatched) return;
	box._plusWatched = true;
	for (const card of box.children) {
		if (!isRow(card)) continue;
		card._plusRow = box;
		dressRow(card);
	}
	rowWatcher.observe(box, { childList: true });
}

/* ---------------- 每一件现在是什么状态 ---------------- */

function skillsOf(card) {
	const [source, name] = Array.isArray(card.extraEquip) ? card.extraEquip : [];
	const skills = lib.card[name || card.name]?.skills;
	return [...(source ? [source] : []), ...(skills ? game.expandSkills(skills.slice()) : [])];
}

let queued = false;
function scheduleSync() {
	if (queued) return;
	queued = true;
	queueMicrotask(() => {
		queued = false;
		syncRows();
	});
}

function stateOf(card, now) {
	if (ui.selected.cards.includes(card)) return "picked";
	const has = skill => skill && skillsOf(card).some(own => sameSkill(own, skill));
	if (has(now.active)) return "on";
	if (has(now.asked)) return "asked";
	// 十周年UI 绑在装备上的技能，换到“是否发动”这类询问时不会清掉，只在用牌的场合才算数
	const bound = now.using && card._equipSkills?.length > 0;
	if (!card._equipSkills?.length && (card.classList.contains("selectable") || card.classList.contains("plus-switchable"))) return "pick";
	if (bound || now.ready.some(has)) return "ready";
	return "";
}

function syncRows() {
	const box = game.me?.node?.equips;
	if (!box) return;
	const rows = [...box.children].filter(isRow);
	const asking = isAsking(_status.event) && !_status.auto;
	const using = ["chooseToUse", "chooseToRespond"].includes(_status.event?.name);
	const now = asking
		? {
				using,
				active: activeSkill(),
				asked: askedSkill(),
				ready: readySkills(),
			}
		: null;
	const states = rows.map(card => (asking ? stateOf(card, now) : ""));
	const costing = states.some(state => state === "pick" || state === "picked");
	rows.forEach((card, i) => {
		dressRow(card);
		const state = states[i] || (costing ? "off" : "");
		if (state) {
			if (card.dataset.plusEq !== state) card.dataset.plusEq = state;
		} else if (card.dataset.plusEq) delete card.dataset.plusEq;
	});
}

/* ---------------- 点一下 ---------------- */

const HINTS = {
	ready: "点它就能发动",
	on: "正在发动，再点一次退回来",
	asked: "点它就发动",
};

function reasonOf(card) {
	if (card.classList.contains("feichu")) return "这个装备栏已经废除";
	if (card.dataset.plusEq === "off") return "这一步不能选它";
	const skill = skillsOf(card).find(id => lib.skill[id] && !lib.skill[id].sub);
	if (!skill) return "装备着就一直生效";
	try {
		return whyNot(skill);
	} catch {
		return "";
	}
}

/** 按下那一刻的状态：本体在按下时就发动了，松手时不能又当成“再点一次退回来” */
let downState = "";

function onPress(e) {
	if (e.type !== (lib.config.touchscreen ? "touchend" : "click") || ui.intro || _status.paused2 || _status.dragged) return;
	const card = e.target?.closest?.(ROW);
	if (!card || !ui.equipSolts?.contains(card)) return;
	const state = card.dataset.plusEq;
	if (state === "pick" || state === "picked") return;
	if (state === "on" && downState === "ready") return hideInfo();
	// 十周年UI 已经绑好技能的，由它来发动（一件装备有几个技能时它会先问发动哪个）
	if (state === "ready" && card._equipSkills?.length && card.classList.contains("selectable")) return hideInfo();
	_status.clicked = true;
	e.stopPropagation();
	if (state) {
		hideInfo();
		const now = [askedSkill(), activeSkill(), ...readySkills()].filter(Boolean);
		const own = skillsOf(card);
		const skill = now.find(id => own.some(item => sameSkill(item, id)));
		setTimeout(() => skill && pressSkill(skill));
	} else showInfo(card, reasonOf(card));
	setTimeout(() => (_status.clicked = false));
}

/* ---------------- 说明浮窗 ---------------- */

/** @type {{ card: HTMLElement, panel: HTMLElement } | null} */
let shown = null;
let hoverCard = null;
let timer = 0;
let closedAt = -Infinity;

function hideInfo() {
	clearTimeout(timer);
	timer = 0;
	if (!shown) return;
	const { panel } = shown;
	shown = null;
	closedAt = performance.now();
	panel.classList.remove("show");
	setTimeout(() => panel.remove(), 140);
}

/** 自己的放在装备区正上方；别人的放在座位旁边靠牌桌中间的一侧。只在浮出那一刻量一次 */
function place(panel, card) {
	const zoom = game.documentZoom || 1;
	const seat = card.closest("#arena > .player");
	const rect = (seat ?? ui.equipSolts.back).getBoundingClientRect();
	const box = {
		left: rect.left / zoom,
		right: rect.right / zoom,
		top: rect.top / zoom,
		bottom: rect.bottom / zoom,
	};
	if (!seat) {
		const rows = [...ui.equipSolts.back.children];
		box.top = Math.min(...rows.map(node => node.getBoundingClientRect().top)) / zoom;
	}
	const vw = document.body.offsetWidth;
	const vh = document.body.offsetHeight;
	const width = panel.offsetWidth;
	const height = panel.offsetHeight;
	const center = (box.left + box.right) / 2;
	let left;
	let top;
	if (!seat) {
		left = center < vw / 2 ? box.left : box.right - width;
		top = box.top - height - 10;
	} else if (box.top < vh * 0.2 && center > vw * 0.15 && center < vw * 0.85) {
		left = center - width / 2;
		top = box.bottom + 30;
	} else {
		left = center < vw / 2 ? box.right + 14 : box.left - width - 14;
		// 顶排座位的下沿以下：不盖住别的武将
		top = Math.max((box.top + box.bottom - height) / 2, vh * 0.35);
	}
	panel.style.left = `${Math.round(Math.max(10, Math.min(vw - width - 10, left)))}px`;
	panel.style.top = `${Math.round(Math.max(44, Math.min(vh - height - 10, top)))}px`;
}

function showInfo(card, why = HINTS[card.dataset.plusEq] ?? "") {
	clearTimeout(timer);
	timer = 0;
	if (!card.isConnected || _status.over || document.body.classList.contains("plus-choosing")) return;
	const panel = cardInfo(card);
	if (!panel) return;
	panel.classList.add("plus-eq-info");
	if (why) panel.querySelector(".plus-card-info-name")?.after(h("div.plus-eq-why", { text: why }));
	const warm = !!shown || performance.now() - closedAt < 60;
	shown?.panel.remove();
	shown = { card, panel };
	if (warm) panel.classList.add("show", "warm");
	document.body.appendChild(panel);
	place(panel, card);
	if (!warm) requestAnimationFrame(() => panel.classList.add("show"));
}

function onHover(e) {
	if (e.pointerType === "touch") return;
	const card = e.target?.closest?.(ROW) ?? null;
	if (card === hoverCard) return;
	hoverCard = card;
	clearTimeout(timer);
	if (!card || e.buttons || !plusOn(lib, "cardPreview")) return hideInfo();
	// 本体那块盖在牌上的说明不再弹
	card._nopup = true;
	timer = setTimeout(() => hoverCard === card && showInfo(card), shown || performance.now() - closedAt < WARM_MS ? 60 : HOVER_MS);
}

export function setupEquips() {
	if (installed || !ui.arena || !plusOn(lib, "theme")) return;
	installed = true;
	document.body.classList.add("dui-plus-equips");
	const proto = lib.element.Player.prototype;
	proto.inits = [...(proto.inits || []), watchSeat];
	game.players?.forEach(watchSeat);
	// 自己的装备区要到开局才建，挂在牌桌上等它
	ui.arena.addEventListener("click", onPress, true);
	ui.arena.addEventListener("touchend", onPress, true);
	document.addEventListener("pointerover", onHover, {
		passive: true,
		capture: true,
	});
	document.documentElement.addEventListener("pointerleave", () => {
		hoverCard = null;
		hideInfo();
	});
	document.addEventListener(
		"pointerdown",
		e => {
			downState = e.target?.closest?.(ROW)?.dataset.plusEq ?? "";
			// 按的就是这一件：说明留到知道这一下做了什么再说
			if (!shown?.card.contains(e.target)) hideInfo();
		},
		true
	);
	onControlsSync(syncRows);
	scheduleSync();
}
