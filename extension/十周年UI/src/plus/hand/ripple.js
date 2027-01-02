/**
 * @fileoverview 手牌排布与涟漪让位（纯计算，不碰 DOM，方便单独测试）
 * @description
 * 坐标都是“牌面左缘在手牌区里的位置”。约定后一张牌压在前一张上面，所以一张牌露出多少只取决于它和下一张的间距。
 * - 放得下：居中排开；悬停时两侧的牌整体向外推，推力向远处逐渐衰减但不回收，所以不会互相压住；
 * - 放不下：重叠排列；悬停的那张与下一张拉开到整张牌宽，露出完整牌面，近处的牌多让一点、远处的牌略微收拢，
 *   总宽度始终不变，最左和最右两张牌不会被挤出手牌区、盖住技能键。
 */

/** 牌与牌之间的最小留白（放得下时） */
export const CARD_GAP = 3;
/** 悬停牌与右邻的留白 */
const FOCUS_GAP = 7;
/** 放得下时，紧邻悬停牌的一侧被推开的距离，以及外圈逐张追加的量 */
const PUSH = [9, 4, 2.5, 1.5, 1];

/** 推开时允许越出手牌区两端的距离 */
const EDGE_SLACK = 6;

/** 涟漪由近及远出发的时间差（毫秒） */
export const WAVE_MS = 16;
export const waveDelay = distance => Math.min(Math.max(0, distance - 1), 7) * WAVE_MS;

/** 展开后鼠标离牌边至少留这么远，不会压在边线上 */
const HOLD_IN = 8;

/** 把 sum 按权重分给若干间距，单个间距不超过 cap，多出来的再分给别人 */
function share(sum, weights, cap) {
	const gaps = new Array(weights.length).fill(0);
	const open = new Set(weights.keys());
	let rest = sum;
	while (open.size) {
		let total = 0;
		for (const k of open) total += weights[k];
		const over = [...open].filter(k => (rest * weights[k]) / total > cap);
		if (!over.length || over.length === open.size) {
			for (const k of open) gaps[k] = (rest * weights[k]) / total;
			break;
		}
		for (const k of over) {
			gaps[k] = cap;
			rest -= cap;
			open.delete(k);
		}
	}
	return gaps;
}

/** 距离悬停牌越近的间距让得越多 */
const nearWeight = d => 1 + 0.62 * Math.exp(-d / 1.15);

/**
 * @param {object} o
 * @param {number} o.n - 牌数
 * @param {number} o.card - 单张牌显示宽度
 * @param {number} o.width - 手牌区宽度
 * @param {boolean} o.center - 放得下时是否居中
 * @param {number} [o.centerOffset] - 居中时整体偏移（手牌区不在牌桌正中）
 * @param {number} [o.focus] - 悬停 / 重点展示的牌序号，-1 为没有
 * @param {number} [o.hold] - 指到这张牌那一刻鼠标的位置：展开时保证牌仍在鼠标底下，指哪张就开哪张
 * @param {(index: number) => boolean} [o.picked] - 是否已选中（多露出一点）
 * @returns {{ x: number[], folded: boolean, base: number }}
 */
export function layoutHand({ n, card, width, center, centerOffset = 0, focus = -1, hold, picked }) {
	const total = n * card + (n - 1) * CARD_GAP;
	const held = (x, w) => (hold === undefined ? x : Math.min(Math.max(x, hold - w + HOLD_IN), hold - HOLD_IN));
	if (total <= width) {
		// 按牌桌居中时，牌一多右端会伸到技能键底下，这时改为贴着手牌区边缘
		const start = center ? Math.min(Math.max((width - total) / 2 + centerOffset, 0), width - total) : 0;
		const x = Array.from({ length: n }, (_, i) => start + i * (card + CARD_GAP));
		if (focus >= 0 && n > 1) {
			const all = PUSH.reduce((a, b) => a + b, 0);
			// 手牌几乎铺满时两侧没有余地，推力按剩余空间缩小，别顶到装备栏和技能键上
			const kl = Math.min(1, Math.max(0, start + EDGE_SLACK) / all);
			const kr = Math.min(1, Math.max(0, width - start - total + EDGE_SLACK) / all);
			// 从旁边滑过来时这张牌还停在被推开的位置，直接归位会从鼠标底下溜走，所以留住它
			const slip = Math.max(-all * kl, Math.min(all * kr, held(x[focus], card) - x[focus]));
			x[focus] += slip;
			let push = 0;
			for (let d = 1; d < n; d++) {
				push += PUSH[d - 1] ?? 0;
				if (focus - d >= 0) x[focus - d] -= Math.max(push * kl, -slip);
				if (focus + d < n) x[focus + d] += Math.max(push * kr, slip);
			}
		}
		return { x, folded: false, base: card + CARD_GAP };
	}

	const span = width - card;
	const base = span / (n - 1);
	const open = Math.min(card + FOCUS_GAP, span);
	let gaps;
	if (focus >= 0 && focus < n - 1) {
		const others = n - 2;
		const even = others ? (span - open) / others : 0;
		const right = others - focus;
		let at = focus * even;
		if (focus > 0 && right > 0) at = Math.min(Math.max(held(at, open), 0), Math.min(focus * open, span - open));
		else if (right === 0) at = span - open;
		gaps = [
			...share(
				at,
				Array.from({ length: focus }, (_, k) => nearWeight(focus - 1 - k)),
				open
			),
			open,
			...share(
				span - open - at,
				Array.from({ length: right }, (_, k) => nearWeight(k)),
				open
			),
		];
	} else {
		const weights = Array.from({ length: n - 1 }, (_, k) => (focus === n - 1 ? nearWeight(n - 2 - k) : 1) + (picked?.(k) ? 0.3 : 0));
		gaps = share(span, weights, open);
	}
	const x = [0];
	for (const g of gaps) x.push(x[x.length - 1] + g);
	return { x, folded: true, base };
}

/** px 处看得见的是哪张牌；落在两张牌之间的缝里时算左边那张，超出两端取最近的一张 */
export function cardAt(px, x) {
	let index = 0;
	for (let i = 0; i < x.length; i++) if (x[i] <= px + 0.01) index = i;
	return index;
}
