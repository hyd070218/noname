/**
 * @fileoverview 牌桌表现层修正：阵亡端正不翻转、出牌不在武将脸上叠牌名大字、拼点牌写明是谁的
 * @description
 * - 阵亡：本体 Player.prototype.$dieflip（$die 里在「阵亡动画」开启时调用）会给阵亡角色写入
 *   rotate(±10deg) + rotateX/rotateY(180deg) 的行内 transform，十周年UI 的竖版座次卡被翻成倒立/镜像。
 *   这里把它换成“什么都不做”：角色保持端正，只由十周年UI 原有的灰度遮罩与阵亡印章表现阵亡；
 *   样式里再兜底清掉阵亡座次及立绘层上的旋转（plus-tune.css）。
 * - 出牌牌名：本体在使用/打出牌时（content.ts 的 useCard / respond → player.tryCardAnimate）调用 player.popup，
 *   在武将脸上叠出「无中生有 / 杀 / 闪」大字，牌桌中央已经有实体牌，纯属重复遮挡。这里只在 tryCardAnimate 执行期间
 *   拦掉 popup，技能名、「判定生效」「质疑」等其它弹字照常显示；卡牌自带的专属动画（lib.animate.card）不受影响。
 * - 拼点：十周年UI 翻开的两张牌被压暗，也没写是谁出的。这里在原动画之后给每张牌挂上武将名、保持原亮度。
 * 都是对原型方法的包装，可由体验设置里的「局内十周年 HUD」开关整体还原。
 */
import { lib, ui, get } from "noname";
import { plusOn } from "./keys.js";

let installed = false;
/** tryCardAnimate 嵌套深度：>0 时属于“出牌牌名弹字” */
let cardPopDepth = 0;

const active = () => plusOn(lib, "hud");

/** 给刚翻开的拼点牌挂名字：十周年UI 把它们依次推进 ui.thrown，取最后一张 */
function nameCompareCard(player) {
	const node = ui.thrown?.[ui.thrown.length - 1];
	if (!node?.classList || node.classList.contains("plus-compare-card")) return;
	node.classList.add("plus-compare-card");
	const label = document.createElement("div");
	label.className = "plus-compare-name";
	label.textContent = get.plainText?.(get.slimNameHorizontal(player.name)) ?? get.translation(player);
	node.appendChild(label);
}

/** 十周年UI 的发起者那张立即建，其余的每隔 200 毫秒建一张；同样时长的定时器排在它后面执行 */
function wrapCompare(proto, name, targetsOf) {
	const original = proto[name];
	if (typeof original !== "function" || original._plusNamed) return;
	const wrapped = function (...args) {
		const result = original.apply(this, args);
		if (active()) {
			nameCompareCard(this);
			targetsOf(args).forEach((target, i) => setTimeout(nameCompareCard, 200 * (i + 1), target));
		}
		return result;
	};
	wrapped._plusNamed = true;
	proto[name] = wrapped;
}

export function setupTable() {
	if (installed) return;
	installed = true;
	const proto = lib.element.Player.prototype;

	const dieflip = proto.$dieflip;
	if (typeof dieflip === "function" && !dieflip._plusUpright) {
		const upright = function (...args) {
			// 不写入任何旋转：阵亡角色保持端正（之前排队的受伤抖动等复位照常执行）
			if (active()) return;
			return dieflip.apply(this, args);
		};
		upright._plusUpright = true;
		proto.$dieflip = upright;
	}

	const tryCardAnimate = proto.tryCardAnimate;
	if (typeof tryCardAnimate === "function" && !tryCardAnimate._plusNoCardPop) {
		const wrapped = function (...args) {
			cardPopDepth++;
			try {
				return tryCardAnimate.apply(this, args);
			} finally {
				cardPopDepth--;
			}
		};
		wrapped._plusNoCardPop = true;
		proto.tryCardAnimate = wrapped;
	}

	const popup = proto.popup;
	if (typeof popup === "function" && !popup._plusNoCardPop) {
		const wrapped = function (...args) {
			if (cardPopDepth > 0 && active()) return;
			return popup.apply(this, args);
		};
		wrapped._plusNoCardPop = true;
		proto.popup = wrapped;
	}

	wrapCompare(proto, "$compare", args => [args[1]]);
	wrapCompare(proto, "$compareMultiple", args => args[1] ?? []);
}
