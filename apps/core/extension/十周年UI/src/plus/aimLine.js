/**
 * @fileoverview 指向线：本体出牌、技能指向目标时的白色细线换成鎏金箭头，并且真正指到人
 * @description
 * 包装 game.linexy：先调原方法（角度、生长与淡出都由本体负责），再给返回的节点加类名和颜色变量，样式在 plus-guide.css。
 * - 技能自己指定了颜色（火、雷、绿等）时沿用那个颜色，只有默认的白色改成金色；
 * - 十周年UI 把“自己”的端点放在手牌区正上方，别人打你时箭头会指向桌面空处。这里改到自己的武将卡上；
 * - 箭头停在武将卡边缘，不从脸上划过去。
 * 拖拽出牌的那条线由 hand/aim.js 负责。
 */
import { lib, game, ui } from "noname";
import { plusOn } from "./keys.js";

const GOLD = [255, 212, 122];
/** 起点、终点各伸进武将卡边框多少像素 */
const FROM_INSET = 10;
const TO_INSET = 26;

function lineColor(config) {
	let color = typeof config === "string" ? config : config && typeof config === "object" && !(config instanceof Node) ? config.color : null;
	if (typeof color === "string") color = lib.lineColor?.get?.(color);
	if (!Array.isArray(color) || color.length < 3 || color.every(value => value >= 250)) return GOLD;
	return color.slice(0, 3);
}

const centerOf = player => [player.cacheLeft + player.cacheWidth / 2, player.cacheTop + player.cacheHeight / 2];

/** 端点是谁的座位：十周年UI 连线前刚量过双方座位，缓存里的中心与端点完全相等 */
function seatAt(x, y) {
	const hand = window.decadeUI?.boundsCaches?.hand;
	if (hand && x === ui.arena.offsetWidth / 2 && y === hand.y) {
		game.me?.checkBoundsCache?.(true);
		return game.me;
	}
	return [...game.players, ...game.dead].find(player => {
		const [cx, cy] = centerOf(player);
		return cx === x && cy === y;
	});
}

/** 从座位中心朝 (x, y) 走到卡边，再退回 inset 像素 */
function edgeToward(player, x, y, inset) {
	const [cx, cy] = centerOf(player);
	const dx = x - cx;
	const dy = y - cy;
	const step = Math.min((player.cacheWidth / 2 - inset) / Math.max(1, Math.abs(dx)), (player.cacheHeight / 2 - inset) / Math.max(1, Math.abs(dy)), 0.45);
	return [cx + dx * step, cy + dy * step];
}

function seatPath(path) {
	const [x1, y1, x2, y2] = path;
	const from = seatAt(x1, y1);
	const to = seatAt(x2, y2);
	if (!from && !to) return path;
	const start = from ? centerOf(from) : [x1, y1];
	const end = to ? centerOf(to) : [x2, y2];
	return [...(from ? edgeToward(from, ...end, FROM_INSET) : start), ...(to ? edgeToward(to, ...start, TO_INSET) : end)];
}

export function setupAimLine() {
	const original = game.linexy;
	if (typeof original !== "function" || original._plusLine) return;
	const wrapped = function (path, config, ...rest) {
		if (config === "drag" || game.chess || !plusOn(lib, "theme")) return original.call(this, path, config, ...rest);
		const node = original.call(this, seatPath(path), config, ...rest);
		if (node?.classList) {
			node.classList.add("plus-line");
			node.style.setProperty("--line", lineColor(config).join(", "));
		}
		return node;
	};
	wrapped._plusLine = true;
	game.linexy = wrapped;
}
