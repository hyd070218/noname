/**
 * @fileoverview “是否发动某技能”这类询问：是哪个技能在问、因为什么事问
 * @description
 * 本体只写“是否发动〖八卦阵〗？”加一段技能说明，看不出是谁的哪张牌引起的，按钮也只写“确定 / 取消”。这里：
 * - 找出正在问的技能，供技能键（skillDress.js）和装备条（equips.js）点亮：点它就等于点「发动」；
 * - 把起因写成一句话（“威吕布 对你使用【杀】”），加在标题下面，并在座位上标出双方；
 * - 只问发动不发动时，按钮改写成“发动 / 不发动”。
 * 只读事件，不改任何流程。
 */
import { game, ui, get, _status } from "noname";
import { cardName, nameOf, plain } from "./words.js";

/** 问一句话、不用再选东西的两种事件里，前者的「确定」就是发动 */
const isYesNo = event => event?.name === "chooseBool";

/** 正在因为哪件事询问：本体把起因挂在触发事件（createTrigger）或技能的 cost 事件上 */
function askingNode(event) {
	const parent = event?.getParent?.();
	if (!parent?.skill || !parent._trigger) return null;
	return parent.name === "trigger" || parent.name === `${parent.skill}_cost` ? parent : null;
}

/** 正在问要不要发动的技能；问的不是这种事时返回 null */
export function askedSkill(event = _status.event) {
	if (!event?.isMine?.() || !_status.imchoosing) return null;
	const node = askingNode(event);
	if (!node || !/^(###)?是否/.test(plain(String(event.prompt ?? "")))) return null;
	return node.skill;
}

/** 现在按「确定」就等于发动它（不用再选牌、选人） */
export const canConfirmAsk = event => isYesNo(event) && !!ui.confirm?.node?.ok && !ui.confirm.node.ok.classList.contains("disabled");

const PHASES = {
	phase: "回合",
	phaseZhunbei: "准备阶段",
	phaseJudge: "判定阶段",
	phaseDraw: "摸牌阶段",
	phaseUse: "出牌阶段",
	phaseDiscard: "弃牌阶段",
	phaseJieshu: "结束阶段",
};

const isPlayer = value => get.itemtype(value) === "player";
const targetText = targets => {
	const names = targets.slice(0, 3).map(target => (target === game.me ? "你" : nameOf(target)));
	return targets.length > 3 ? `${names.join("、")}等 ${targets.length} 人` : names.join("、");
};

/** “甲 对 乙 使用【杀】” */
function useText(user, targets, card) {
	const others = targets.filter(target => isPlayer(target) && (targets.length > 1 || target !== user));
	return {
		text: `${nameOf(user)}${others.length ? ` 对 ${targetText(others)}` : ""} 使用【${cardName(card)}】`,
		from: user,
		to: others.length === 1 ? others[0] : null,
	};
}

/**
 * 起因写成一句话
 * @returns {{ text: string, from?: object, to?: object, fromTag?: string } | null}  fromTag 不写时座位上标“出牌”
 */
export function askContext(event = _status.event) {
	const node = askingNode(event);
	const cause = node?._trigger;
	if (!cause) return null;
	const { name, player, card } = cause;
	const when = String(node.triggername ?? "");
	if (Array.isArray(cause.respondTo) && isPlayer(cause.respondTo[0]) && cause.respondTo[1]?.name) return useText(cause.respondTo[0], [player], cause.respondTo[1]);
	if (!isPlayer(player)) return null;
	if (PHASES[name]) {
		const edge = /Before|Begin/.test(when) ? "开始" : /End|After/.test(when) ? "结束" : "";
		return {
			text: `${nameOf(player)}的${PHASES[name]}${name === "phase" || name === "phaseUse" ? edge : ""}`,
		};
	}
	if (name.startsWith("useCard") && card?.name) return useText(player, name === "useCard" || !cause.target ? (cause.targets ?? []) : [cause.target], card);
	if (name === "respond" && card?.name)
		return {
			text: `${nameOf(player)} 打出【${cardName(card)}】`,
			from: player,
		};
	if (name === "damage") {
		const { source, num, nature } = cause;
		const kind = nature ? plain(get.translation(nature)) : "";
		const amount = `${num ?? 1} 点${kind}${kind && !kind.endsWith("属性") ? "属性" : ""}伤害`;
		const soon = /Before|Begin/.test(when) ? "即将" : "";
		if (!isPlayer(source)) return { text: `${nameOf(player)}${soon}受到 ${amount}`, to: player };
		return {
			text: `${nameOf(source)} ${soon}对 ${nameOf(player)} 造成 ${amount}`,
			from: source,
			to: player,
			fromTag: "来源",
		};
	}
	if (name === "recover")
		return {
			text: `${nameOf(player)} 回复 ${cause.num ?? 1} 点体力`,
			to: player,
		};
	if (name === "loseHp")
		return {
			text: `${nameOf(player)} 失去 ${cause.num ?? 1} 点体力`,
			to: player,
		};
	if (name === "dying") return { text: `${nameOf(player)} 濒死`, to: player };
	if (name === "die") return { text: `${nameOf(player)} 阵亡`, to: player };
	if (name === "judge") {
		const shown = cause.result?.card ?? cause.player?.judging?.[0];
		const title = plain(cause.judgestr || "");
		const face = shown?.name ? `，亮出 ${plain(get.translation(get.suit(shown)))}${get.strNumber?.(get.number(shown)) ?? ""}【${cardName(shown)}】` : "";
		return {
			text: `${nameOf(player)} 的${title ? `【${title.replace(/[【】]/g, "")}】` : ""}判定${face}`,
			from: player,
			fromTag: "判定",
		};
	}
	return null;
}

/** 只问发动不发动时，按钮写成“发动 / 不发动”；其它时候换回“确定 / 取消” */
export function wordConfirm() {
	const { ok, cancel } = ui.confirm?.node ?? {};
	if (!ok || !cancel) return;
	const event = _status.event;
	const asks = isYesNo(event) && !!askedSkill();
	// 按钮条是反复用的：上个回合写的「回合结束」会留到这次询问上，看着像点了就结束回合
	const stale = !(event?.name === "chooseToUse" && event.type === "phase") && /^(回合结束|结束出牌)$/.test(cancel.textContent);
	if (!asks && !stale && !ui.confirm._plusWords) return;
	ui.confirm._plusWords = asks;
	const label = ok.querySelector("span") ?? ok;
	const yes = asks ? "发动" : "确定";
	const no = asks ? "不发动" : "取消";
	if (label.textContent !== yes) label.textContent = yes;
	if (cancel.dataset.type !== "endButton" && cancel.textContent !== no) cancel.textContent = no;
}

/** 起因写在标题下面一行；同一次询问只写一次 */
export function writeContext(event, context) {
	const content = event?.dialog?.classList?.contains("prompt") ? event.dialog.content : null;
	if (!content || !context?.text || content.querySelector(":scope > .plus-cause")) return;
	const line = document.createElement("div");
	line.className = "caption plus-cause";
	line.textContent = context.text;
	const title = content.firstElementChild;
	if (title) title.after(line);
	else content.appendChild(line);
}
