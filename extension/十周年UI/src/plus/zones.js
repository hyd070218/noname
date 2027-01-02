/**
 * @fileoverview 拆牌 / 顺牌弹窗：手牌、装备、判定分区横排，一眼看全
 * @description
 * 过河拆桥、顺手牵羊、反馈这类“挑对方一张牌”的弹窗（discardPlayerCard / gainPlayerCard / choosePlayerCard），
 * 本体按“标题、手牌、标题、装备、标题、判定”一路竖着往下堆，十周年UI 又把高度限在屏高的 45%：
 * 对方手牌一多，装备和判定就被裁到按钮底下，要滚动才看得见。
 *
 * 这里在弹窗打开的同一帧里把每个“标题 + 一排牌”包成一个分区，几个分区尽量排成一行，免得弹窗太高、挡住上方的武将：
 * 放不下时先让牌互相叠着（牌面至少露出六成，暗牌露条边就行），再把牌缩小一两档，实在不行才让手牌单独占一行。
 * 鼠标移到叠着的哪张牌，两边的牌就让开，露出完整牌面；让开时也不会挤到旁边的分区上。
 * 只搬动节点，按钮本身和 event.dialog.buttons 都不动，本体的点选、全选、AI 逻辑照常。
 */
import { ui, _status } from "noname";
import { deck } from "./deck.js";
import { roomWidth, SHORT_CARD } from "./dialogs.js";
import { trimInfo } from "./infoBar.js";

const PICK_EVENTS = new Set(["discardPlayerCard", "gainPlayerCard", "choosePlayerCard"]);
const ZONES = { 手牌区: "hand", 装备区: "equip", 判定区: "judge" };
/** 牌的原宽、原高和牌与牌之间的空：十周年UI 把整排牌按窗口高度缩放，这几个是缩放前的数 */
const CARD = 108;
const CARD_H = 150;
const GAP = 8;
/** 分区之间的空（与样式一致）；分区标题至少这么宽 */
const ZONE_GAP = 34;
const TITLE = 88;
/** 弹窗左右内边距；除牌以外的高度（弹窗标题、两行说明、内边距），每行另有分区标题 */
const PAD = 46;
const FRAME_H = 145;
/** 手机横屏上不留说明栏，内边距也收紧 */
const FRAME_SHORT = 65;
const LINE_H = 38;
/** 弹窗上沿离牌桌顶至少这么多（与 controls.js 上提弹窗的上限一致） */
const CEILING = 8;
/** 叠着放时每张至少露出多少：看得见牌面的露出点数和牌名，暗牌露条边 */
const SHOW_FACE = 0.62;
const SHOW_BACK = 0.36;
/** 指着一张、两边让开时：最外面的牌最多往外挪这么多（分区之间才空三十来像素） */
const EDGE = 10;
/** 牌缩小的档位 */
const DENSITY = [1, 0.9, 0.82, 0.75];

const div = className => {
	const node = document.createElement("div");
	node.className = className;
	return node;
};

/* ---------------- 排几行、牌多大、叠多少 ---------------- */

/** 一个分区摊开放、叠到底各占多宽；unit 是牌的缩放 */
const fullOf = (zone, unit) => Math.max(TITLE, (zone.count * (CARD + GAP) - GAP) * unit);
const leastOf = (zone, unit) => Math.max(TITLE, CARD * (1 + (zone.count - 1) * (zone.hidden ? SHOW_BACK : SHOW_FACE)) * unit);
const lineWidth = (line, widthOf, unit) => line.reduce((sum, zone) => sum + widthOf(zone, unit), ZONE_GAP * (line.length - 1));

/** 先试一行，再试手牌单独占一行；每种先避开两侧座位，再放宽到弹窗的上限；每种宽度从大牌试到小牌 */
function choosePlan(zones, base, bottom) {
	const splits = zones.length > 1 ? [[zones], [zones.slice(0, 1), zones.slice(1)]] : [[zones]];
	const widest = Math.max(420, Math.min(860, ui.arena.offsetWidth - 270 - PAD));
	let last = null;
	for (const lines of splits) {
		const heightOf = unit => (deck()?.short ? FRAME_SHORT : FRAME_H) + lines.length * (LINE_H + CARD_H * unit);
		for (const room of [Math.min(widest, roomWidth(bottom, heightOf(base)) - PAD), widest]) {
			for (const density of DENSITY) {
				const unit = base * density;
				last = { lines, room, density, unit };
				if ((lines.length > 1 || deck()?.short) && heightOf(unit) > bottom - CEILING) continue;
				if (lines.every(line => lineWidth(line, leastOf, unit) <= room)) return last;
			}
		}
	}
	return last;
}

/** 一排牌放进给定的宽度：放不下就叠起来，写给样式一个重叠量（样式在缩放之内，要换算回去） */
function squeeze({ node, row, count }, width, unit) {
	const overlap = count > 1 ? CARD + GAP - (width / unit - CARD) / (count - 1) : 0;
	const tight = overlap > 0.5;
	// 指着其中一张时，两边一共要让出这么多才露得全：外沿只挪一点，其余由里面的牌分摊，离得越近让得越多
	const need = Math.max(0, overlap - GAP + 2);
	const edge = count > 2 ? Math.min(EDGE, need / 2) : need / 2;
	const vars = { "--tight": overlap, "--part-edge": edge, "--part-share": count > 2 ? (need - 2 * edge) / (count - 2) : 0 };
	node.classList.toggle("plus-zone-tight", tight);
	for (const [name, value] of Object.entries(vars)) {
		if (tight) row.style.setProperty(name, `${Math.round(value * 10) / 10}px`);
		else row.style.removeProperty(name);
	}
}

/** 一行里差多少，就从牌最多的分区开始叠；都叠到底还放不下时，牌最多的那个再叠紧些 */
function layLine(line, room, unit) {
	const widths = new Map(line.map(zone => [zone, fullOf(zone, unit)]));
	const crowded = [...line].sort((a, b) => b.count - a.count);
	let over = lineWidth(line, fullOf, unit) - room;
	const cut = (zone, least) => {
		const amount = Math.min(Math.max(0, over), Math.max(0, widths.get(zone) - least));
		widths.set(zone, widths.get(zone) - amount);
		over -= amount;
	};
	for (const zone of crowded) cut(zone, leastOf(zone, unit));
	cut(crowded[0], CARD * unit * 1.5);
	for (const zone of line) squeeze(zone, widths.get(zone), unit);
	return lineWidth(line, zone => widths.get(zone), unit);
}

/**
 * 排一次版。由 controls.js 在给弹窗留距时调用：第一次在弹窗画出来之前，以后窗口大小或下方按钮变了才会重排
 * @param {HTMLElement} dialog
 * @param {number} bottom - 弹窗下沿最低能到哪（牌桌坐标）
 */
export function layZones(dialog, bottom) {
	const zones = dialog._plusZones;
	const base = deck()?.short ? SHORT_CARD : window.decadeUI?.zooms?.card || 0.864;
	const sign = [ui.arena.offsetWidth, base, Math.round(bottom)].join("|");
	if (dialog.dataset.plusZones === sign) return;
	dialog.dataset.plusZones = sign;
	const { lines, room, density, unit } = choosePlan(zones, base, bottom);
	const width = Math.max(...lines.map(line => layLine(line, room, unit)));
	zones[0].node.parentElement.style.width = `${Math.ceil(width) + 1}px`;
	for (const zone of zones) {
		if (density < 1 || deck()?.short) zone.row.style.setProperty("zoom", String(Math.round(unit * 1000) / 1000), "important");
		else zone.row.style.removeProperty("zoom");
		// 每行第一个分区左边不画分隔线；手牌单独占一行时撑满这一行
		zone.node.classList.toggle(
			"plus-zone-head",
			lines.some(line => line[0] === zone)
		);
		zone.node.classList.toggle("plus-zone-line", lines.length > 1 && zone === zones[0]);
	}
	// 排成两行还是高了：牌要紧，说明栏让出一两行
	const over = dialog.offsetHeight - (bottom - CEILING);
	if (over > 0 && dialog._plusInfo) trimInfo(dialog, over);
}

/* ---------------- 分区 ---------------- */

/** 把“标题 + 牌”两两包成分区，画出来之前再由 layZones 排版；重复调用无副作用 */
export function arrangeZones() {
	const event = _status.event;
	if (!event || !PICK_EVENTS.has(event.name) || !event.isMine?.()) return;
	const dialog = event.dialog;
	const content = dialog?.content;
	if (!content || !dialog.isConnected || dialog._plusZones) return;

	const pairs = [];
	for (const title of content.children) {
		const kind = ZONES[title.textContent.trim()];
		const row = title.nextElementSibling;
		if (kind && row?.classList.contains("buttons")) pairs.push([kind, title, row]);
	}
	if (!pairs.length) return;

	dialog.classList.add("plus-zone-dialog");
	const wrap = div("plus-zones");
	content.insertBefore(wrap, pairs[0][1]);
	dialog._plusZones = pairs.map(([kind, title, row]) => {
		const node = div("plus-zone");
		node.dataset.zone = kind;
		const head = div("plus-zone-title");
		head.textContent = title.textContent.trim();
		const count = row.childElementCount;
		const num = document.createElement("i");
		num.textContent = String(count);
		head.appendChild(num);
		title.classList.add("plus-zone-raw");
		node.append(title, head, row);
		wrap.appendChild(node);
		// 从左数、从右数各是第几张，悬停让位时样式要用
		[...row.children].forEach((card, i) => {
			card.style.setProperty("--part-left", i);
			card.style.setProperty("--part-right", count - 1 - i);
		});
		const hidden = !row.querySelector(".button:not(.blank):not(.infohidden)");
		node.classList.toggle("plus-zone-back", hidden);
		return { node, row, count, hidden };
	});
	if (ui.dialog === dialog) ui.update?.();
}
