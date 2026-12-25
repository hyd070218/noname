/**
 * @fileoverview 操作引导：提示条说清楚“现在轮到你做什么、还差什么、是谁对你出了什么牌”
 * @description
 * 十周年UI 的出牌提示条在这些时候说得不够：
 * - 点了技能按钮，提示条仍停在“出牌阶段，请选择一张卡牌”，不知道该选牌还是选目标、选几个；
 * - 要出闪 / 出杀响应时只写“请使用1张闪响应杀”，看不出是谁打的；
 * - 技能让你弃牌时把条件（“弃置一张红色手牌，否则……”）吞掉，只剩“是否弃置0/1张手牌”；
 * - 选好目标以后仍显示“选择1名角色”，没有任何确认感。
 * 另外它会在没有任何目标可选时把整桌武将都压暗，像断线一样。
 *
 * 做法：提示条仍由十周年UI 建，我们在它写完之后的同一个微任务里（theme.js 的 onTipWrite）按当前事件改写文字，
 * 因此不会闪一下旧文字；长说明放进提示条上方的说明栏 .plus-guide。只读事件与已选内容，不改任何规则与流程。
 */
import { lib, game, ui, get, _status } from "noname";
import { dropLoneQuote } from "./dom.js";
import { selectRange, supposing } from "./selection.js";
import { onTipWrite, tipFits } from "./theme.js";

const STEP_TYPES = ["button", "card", "target"];
const UNIT = { button: "项", card: "张牌", target: "名目标" };
const NOUN = { button: "选项", card: "牌", target: "目标" };
/** 技能自带的一句话提示不超过这么多字时直接写进提示条，更长的放说明栏 */
const SHORT_TEXT = 26;
/** 再长的话一眼读不完一行，也放说明栏 */
const LINE_TEXT = 40;
/** 还能点的选项不超过这么多时，才两个两个地试 */
const PAIR_MAX = 16;

let installed = false;
let panel = null;
let panelText = "";
/** 当前高亮的出牌者 / 目标座位 */
let marked = [];
/** 当前顶上写着身份（“被借刀”）或小字（“不可响应”）的座位 */
let tagged = [];

/* ---------------- 文字工具 ---------------- */

/** 去掉标签与多余空白，得到能直接显示的一行字 */
const plain = html => {
	if (typeof html !== "string" || !html) return "";
	const text = get.plainText?.(html) ?? html.replace(/<[^>]*>/g, "");
	return dropLoneQuote(text.replace(/[＃#]/g, "").replace(/\s+/g, " ").trim());
};

const nameOf = player => {
	if (player === game.me) return "你";
	return plain(get.slimNameHorizontal?.(player.name) || get.translation(player)) || "对方";
};

const namesOf = players => {
	const names = players.map(player => (player === game.me ? "自己" : nameOf(player)));
	return names.length > 3 ? `${names.slice(0, 2).join("、")}等 ${names.length} 名角色` : names.join("、");
};

/** 牌名，不带花色点数；属性杀写成“火杀” */
const cardName = card => plain(get.translation(typeof card === "string" ? card : { name: card.name, nature: card.nature }));

const skillName = skill => {
	const clean = String(skill).replace(/_(backup|cost)$/, "");
	const source = get.sourceSkillFor?.(clean) || clean;
	const id = [skill, clean, source].find(key => typeof lib.translate[key] === "string" && lib.translate[key]);
	return plain(id ? lib.translate[id] : get.translation(source));
};

/** 是哪个技能（或哪张牌）在问：没有译名就返回空串，不把内部代号写给玩家看 */
function askerOf(event) {
	const parent = event.getParent?.();
	const id = String(parent?.skill || parent?.name || "").replace(/_(backup|cost)$/, "");
	return lib.skill[id] || lib.card[id] ? plain(lib.translate[id] || lib.translate[get.sourceSkillFor?.(id)]) : "";
}

/* ---------------- 选择进度 ---------------- */

const rangeText = (min, max, unit) => {
	if (min === max) return `${min} ${unit}`;
	if (!Number.isFinite(max) || max >= 20) return min > 1 ? `至少 ${min} ${unit}` : `任意${unit}`;
	return min > 1 ? `${min}~${max} ${unit}` : `至多 ${max} ${unit}`;
};

/** 某一步（选项 / 牌 / 目标）要选几个、已选几个；这一步不需要玩家动手时返回 null */
function stepOf(event, type) {
	const key = type[0].toUpperCase() + type.slice(1);
	if (!event[`filter${key}`]) return null;
	const range = get.select(event[`select${key}`]);
	if (!Array.isArray(range)) return null;
	const [min, max] = range;
	if (!(max > 0)) return null;
	return { type, min, max, picked: ui.selected[`${type}s`].length };
}

/** 接在汉字后面用：以数字开头时前面空一格 */
const amountOf = (step, unit = UNIT[step.type]) => rangeText(step.min, step.max, unit).replace(/^(?=\d)/, " ");

const askFor = step => {
	const left = step.min - step.picked;
	if (step.picked > 0) return `还差 ${left} ${UNIT[step.type]}`;
	return `请选择${amountOf(step)}`;
};

/** 这一步眼下还有没有能点的 */
function hasMore(event, { type, picked, max }) {
	if (picked >= max) return false;
	const nodes = type === "button" ? event.dialog?.buttons : type === "card" ? event.player.getCards("hes") : [...game.players, ...game.dead];
	return !!nodes?.some(({ classList }) => classList.contains("selectable") && !classList.contains("selected"));
}

/**
 * 下一步还需要玩家选什么；都够了返回 null。
 * 没选够的那一项眼下一个能点的都没有、别的项却有（【国色】选了牌才有人可点），就先说别的
 */
function nextStep(event, steps) {
	const next = steps.find(step => step.picked < step.min);
	if (!next || hasMore(event, next)) return next ?? null;
	const other = steps.find(step => hasMore(event, step));
	return other ? { ...other, min: Math.max(other.min, other.picked + 1) } : next;
}

/**
 * 张数、人数都够了，技能却还有别的条件（【摧决】有人可打就得点人，有的要几张牌凑成一组），「确定」仍点不了：
 * 说清还能选什么。没有别的条件或已经满足时返回空串
 */
function askMore(event, steps) {
	if (typeof event.filterOk !== "function" || event.filterOk()) return "";
	const open = steps.filter(step => hasMore(event, step));
	if (!open.length) return "所选还不符合要求";
	if (open.length === 1 && !open[0].picked) return `请选择${amountOf({ ...open[0], min: Math.max(1, open[0].min) })}`;
	return `请${steps.some(step => step.picked) ? "继续" : ""}选择${open.map(step => NOUN[step.type]).join("或")}`;
}

/** 技能自己写的那句话有没有交代这一步要选什么（【狩骊】只写“将场上的一张坐骑牌当做【杀】”，其实要点的是人） */
const MENTIONS = { button: /选/, card: /选|牌/, target: /选|角色|目标/ };

const progressOf = step => [`（${step.picked}/${step.max >= 20 ? "任意" : step.max}）`, "number"];

/* ---------------- 先后点几个人、各司其职的目标 ---------------- */

/** 借刀杀人、驱虎这类牌和技能，本体给每个位置起了名字（“被借刀”“出杀目标”）。取法与本体 ui.click.target 一致 */
function targetRoles(event) {
	if (!["chooseTarget", "chooseToUse", "chooseCardTarget", "chooseButtonTarget"].includes(event.name)) return null;
	if (event.targetprompt) return event.targetprompt;
	const skill = event.skill && get.info(event.skill);
	if (skill && !skill.viewAs) return skill.targetprompt;
	const card = event.name === "chooseToUse" ? get.card() : null;
	return card?.name ? get.info(card)?.targetprompt : null;
}

/** 第几个被点的人是什么身份；超出的都算最后一种。有的技能按人给字，写成函数 */
const roleAt = (roles, index, player) => {
	const role = Array.isArray(roles) ? roles[Math.min(index, roles.length - 1)] : typeof roles === "function" ? roles(player) : roles;
	return typeof role === "string" ? plain(role) : "";
};

/** “打人：甲，请选择第 2 名角色（被打）”；more 是人数够了以后还要做的事 */
function roleSegs(roles, step, more = "") {
	const segs = [];
	ui.selected.targets.forEach((player, index) => segs.push([`${index ? "，" : ""}${roleAt(roles, index)}：`], [nameOf(player), "player"]));
	if (step.picked < step.min) segs.push([`${step.picked ? "，" : ""}请选择第 ${step.picked + 1} 名角色（`], [roleAt(roles, step.picked), "card"], ["）"]);
	else segs.push([more ? `，${more}` : step.picked < step.max ? "，可继续选择，或点「确定」" : "，点「确定」发动"]);
	return segs;
}

/** 本体按技能在候选目标身上写的小字（“不可响应”“加伤”），合成一行；自带样式的保留原样 */
const hintOf = player => {
	const html = player.node?.prompt2?.innerHTML;
	return html && !html.includes("<span") ? plain(html.replace(/<br\s*\/?>/g, "·")) : "";
};

/**
 * 把身份与小字写进座位顶上的小牌子（本体是一行大字压在人物脸上，和准星、装备叠在一起看不清）。
 * 被点中的人写身份，其余候选人写小字。
 */
function markTags(event) {
	const roles = event ? targetRoles(event) : null;
	const next = [];
	for (const player of event ? game.players : []) {
		const index = roles ? ui.selected.targets.indexOf(player) : -1;
		const text = (index >= 0 && roleAt(roles, index, player)) || hintOf(player);
		const aim = text && player.querySelector(":scope > .plus-seat-aim");
		if (!aim) continue;
		aim.dataset.plusRole = text;
		player.classList.add("plus-seat-role");
		next.push(player);
	}
	for (const player of tagged) if (!next.includes(player)) player.classList.remove("plus-seat-role");
	tagged = next;
}

/* ---------------- 各种场合的提示 ---------------- */

/** 本体给技能建的说明框（标题 + 说明），牌桌风格下被隐藏，取它的文字用，不重复执行技能的 prompt 函数 */
function skillText(event) {
	const content = event.skillDialog?.content;
	if (!content) return "";
	const parts = [...content.children];
	const body = parts.length > 1 ? parts.slice(1) : parts;
	return plain(body.map(node => node.innerHTML).join(" "));
}

function describeSkill(event) {
	const info = get.info(event.skill) || {};
	const segs = [[`【${skillName(event.skill)}】`, "phase"]];
	const steps = STEP_TYPES.map(type => stepOf(event, type)).filter(Boolean);
	const picked = steps.reduce((sum, step) => sum + step.picked, 0);
	const next = nextStep(event, steps);
	const missing = next ? "" : askMore(event, steps);
	const body = skillText(event);
	const short = body && body.length <= SHORT_TEXT ? body.replace(/[。；]$/, "") : "";
	const verb = event.name === "chooseToRespond" ? "打出" : "使用";
	const asCard = info.viewAs ? get.card() : null;

	const roles = targetRoles(event);
	const aim = steps.find(step => step.type === "target");
	if (Array.isArray(roles) && aim && (!next || next.type === "target")) {
		segs.push(...roleSegs(roles, aim, missing));
		return { segs, info: body };
	}

	if (!picked && next) {
		segs.push([!short ? askFor(next) : MENTIONS[next.type].test(short) ? short : `${short}，${askFor(next)}`]);
	} else if (next) {
		if (asCard && next.type === "target") segs.push(["当"], [`【${cardName(asCard)}】`, "card"], [`${verb}，${askFor(next)}`]);
		else segs.push([askFor(next)]);
	} else {
		const targets = steps.some(step => step.type === "target") ? ui.selected.targets : [];
		if (asCard) {
			if (targets.length) segs.push(["对"], [namesOf(targets), "player"], [verb]);
			else segs.push([`当作${verb}`]);
			segs.push([`【${cardName(asCard)}】`, "card"]);
		} else {
			const cards = ui.selected.cards.length;
			if (cards) segs.push([`已选 ${cards} 张牌`]);
			if (targets.length) segs.push([cards ? "，对" : "对"], [namesOf(targets), "player"]);
			else if (!cards && short) segs.push([short]);
		}
		const more = picked && steps.some(step => step.picked < step.max);
		const comma = segs.length > 1 ? "，" : "";
		segs.push([comma + (missing || (more ? "可继续选择，或点「确定」" : "点「确定」发动"))]);
	}
	return { segs, info: short ? "" : body };
}

/** 需要用什么牌响应：先读本体自己的提示（“请使用一张闪响应杀”），读不到再看对方出的是什么牌 */
function requiredCard(event, card) {
	const match = plain(typeof event.prompt === "string" ? event.prompt : "").match(/(使用|打出)[^张]{0,6}张【?([^】响，。]+?)】?(?:响应|，|。|$)/);
	const verb = match?.[1] || (event.name === "chooseToRespond" ? "打出" : "使用");
	if (match && match[2] !== "牌") return { verb, name: match[2] };
	const known = { sha: "闪", wanjian: "闪", nanman: "杀", juedou: "杀" }[card?.name];
	const rule = known ? null : plain(lib.translate[`${card?.name}_info`]).match(/[需须](?:使用|打出)[^张]{0,4}张【(.+?)】/);
	return { verb, name: known || rule?.[1] || "" };
}

function describeRespond(event) {
	const [source, card] = event.respondTo;
	if (get.itemtype(source) !== "player" || !card?.name || card.name === "jiedao") return null;
	const need = requiredCard(event, card);
	const use = event.getParent?.("useCard", true);
	const targets = use?.targets ?? [];
	const segs = [];
	let from = source;
	if (card.name === "juedou") {
		from = source === game.me ? (targets.find(target => target !== game.me) ?? null) : source;
		segs.push(["与"], [from ? nameOf(from) : "对方", "player"], ["决斗"]);
	} else {
		segs.push([nameOf(source), "player"], [targets.length === 1 && targets[0] === game.me ? "对你使用" : "使用"], [`【${cardName(card)}】`, "card"]);
	}
	const count = Math.max(event.shanRequired || 0, event.shaRequired || 0, get.select(event.selectCard)?.[0] || 1, 1);
	segs.push([`，请${need.verb} ${count} 张`], need.name ? [`【${need.name}】`, "card"] : ["牌"]);
	return { segs, info: plain(event.prompt2), from: from === game.me ? null : from };
}

/** 借刀杀人：先选借谁的刀，再选杀谁 */
function describeJiedao() {
	const [holder, victim] = ui.selected.targets;
	if (!holder) return { segs: [["【借刀杀人】", "card"], ["请选择 1 名装备着武器的角色，借刀"]] };
	if (!victim) return { segs: [["借"], [nameOf(holder), "player"], ["的刀，请再选择要杀的角色"]] };
	return { segs: [["令"], [nameOf(holder), "player"], ["对"], [nameOf(victim), "player"], ["使用"], ["【杀】", "card"], ["，不出杀则交出武器"]] };
}

/** 出牌阶段选好目标以后：把“选择1名角色”换成“对 某某 使用【某牌】” */
function describeAim(event) {
	const card = ui.selected.cards.length === 1 ? get.card() : null;
	if (!card?.name) return null;
	if (card.name === "jiedao") return describeJiedao();
	const targets = ui.selected.targets;
	const step = stepOf(event, "target");
	const roles = targetRoles(event);
	if (step && Array.isArray(roles)) return { segs: [[`【${cardName(card)}】`, "card"], ...roleSegs(roles, step)] };
	if (!targets.length || !step || get.info(card)?.singleCard) return null;
	const segs = [["对"], [namesOf(targets), "player"], ["使用"], [`【${cardName(card)}】`, "card"]];
	if (step.picked < step.min) segs.push([`，${askFor(step)}`]);
	else if (step.picked < step.max) segs.push([step.max - step.picked >= 20 ? "，还可以再选" : `，还可以再选 ${step.max - step.picked} 名`]);
	return { segs };
}

/** 技能自己写的那句话，和后面的说明。“###标题###说明”是本体把两段写在一起的记法（【平辽】） */
const ownPrompt = event => {
	const prompt = typeof event.prompt === "string" ? event.prompt : "";
	const parts = prompt.startsWith("###") ? prompt.slice(3).split("###") : [prompt];
	return [plain(parts[0]), [plain(parts[1]), plain(event.prompt2)].filter(Boolean).join("　")];
};

/** 那句话太长、提示条一行写不下时，挪到说明栏，提示条只写要做什么 */
const tooLong = text => text.length > LINE_TEXT || !tipFits(text);
const joined = (custom, more) => (more ? `${custom}　${more}` : custom);

/** 【火攻】：本体什么也不写，十周年UI 只写“是否弃置0/1张手牌” */
function describeHuogong(event, step) {
	const { target, cards2, filterDiscard } = event.getParent();
	const suit = cards2?.length ? get.suit(cards2[0]) : null;
	if (filterDiscard || !lib.suit.includes(suit) || get.itemtype(target) !== "player") return null;
	return { segs: [["弃置 1 张"], [plain(get.translation(suit)), "card"], ["手牌，对"], [nameOf(target), "player"], ["造成 1 点火焰伤害"], progressOf(step)] };
}

/** 弃牌：技能写了条件就保留条件，没写就说清是谁要你弃、弃几张什么牌；后面都跟上进度 */
function describeDiscard(event) {
	const step = stepOf(event, "card");
	if (!step) return null;
	const [custom, more] = ownPrompt(event);
	if (custom && tooLong(`${custom}（0/9）`)) return { segs: [["请弃置"], progressOf(step)], info: joined(custom, more) };
	if (custom) return { segs: [[custom], progressOf(step)], info: more };
	const from = event.getParent?.()?.name;
	const fire = from === "huogong" ? describeHuogong(event, step) : null;
	if (fire) return fire;
	const amount = amountOf(step, { h: "张手牌", e: "张装备牌" }[event.position || "h"] || "张牌");
	if (from === "phaseDiscard") return { segs: [["弃牌阶段", "phase"], [`，请弃置${amount}`], progressOf(step)] };
	const asker = askerOf(event);
	const segs = asker ? [[`【${asker}】`, "phase"]] : [];
	segs.push([event.forced ? `请弃置${amount}` : `是否弃置${amount}？`], progressOf(step));
	return { segs, info: more };
}

/** 技能要你打出牌（“是否替谋刘备打出一张杀？”）：十周年UI 会改写成“请使用1张牌响应护驾”，看不出在问什么，换回原话 */
function describeOwnRespond(event) {
	const step = stepOf(event, "card");
	const [custom, more] = ownPrompt(event);
	if (!step || !custom) return null;
	const long = tooLong(step.max > 1 ? `${custom}（0/9）` : custom);
	const segs = [[long ? `${event.forced ? "请" : "是否"}打出${amountOf(step)}${event.forced ? "" : "？"}` : custom]];
	if (step.max > 1) segs.push(progressOf(step));
	return { segs, info: long ? joined(custom, more) : more };
}

/** 问【无懈可击】：谁对谁出的什么牌，这张无懈会让它生效还是失效，并在座位上标出双方 */
function describeWuxie(event) {
	const map = event.info_map ?? event.getParent?.()?._info_map;
	const root = map?._source || map;
	const card = root?.card;
	if (!card) return null;
	const state = [`即将${(map.state || 1) > 0 ? "生效" : "失效"}，是否使用`];
	const wuxie = ["【无懈可击】", "card"];
	if (root.isJudge) {
		const name = [`【${cardName(card.viewAs || card)}】`, "card"];
		return { segs: [[nameOf(root.target), "player"], ["判定区的"], name, state, wuxie, ["？"]], from: root.target, fromTag: "判定" };
	}
	const targets = root.multitargets && root.targets?.length ? root.targets : [root.target];
	const self = targets.length === 1 && targets[0] === root.player;
	const segs = [[nameOf(root.player), "player"]];
	if (!self && targets[0])
		segs.push(
			["对"],
			[
				targets
					.map(target => (target === game.me ? "你" : nameOf(target)))
					.slice(0, 3)
					.join("、"),
				"player",
			]
		);
	segs.push(["使用的"], [`【${cardName(card)}】`, "card"], state, wuxie, ["？"]);
	return { segs, from: root.player, to: self ? null : root.target };
}

/** 濒死求桃：自己濒死与别人濒死分开说 */
function describeDying(event) {
	const dying = event.dying;
	if (get.itemtype(dying) !== "player") return null;
	const need = Math.max(1, 1 - dying.hp);
	if (dying === game.me) return { segs: [["你已濒死，需要 "], [String(need), "number"], [" 张"], ["【桃】", "card"], ["自救"]] };
	return { segs: [[nameOf(dying), "player"], ["濒死，需要 "], [String(need), "number"], [" 张"], ["【桃】", "card"], ["，是否救助？"]], from: dying, fromTag: "濒死" };
}

/** 拼点：本体只写“请选择拼点牌”，补上和谁拼。提示写在本体自己的弹窗里，改它的标题 */
function nameComparePrompt(event) {
	const title = event.dialog?.content?.firstElementChild;
	if (title?.textContent !== "请选择拼点牌") return;
	let root = event;
	while (root?.name && !root.name.startsWith("chooseToCompare")) root = root.getParent?.();
	const foes = [root?.player, root?.target, ...(root?.targets ?? [])].filter(player => get.itemtype(player) === "player" && player !== game.me);
	if (foes.length) title.textContent = `与 ${namesOf([...new Set(foes)])} 拼点，请选择 1 张牌`;
}

function describe(event) {
	if (event.type === "compare") nameComparePrompt(event);
	if (event.skill && event._backup) return describeSkill(event);
	if (event.name === "chooseToDiscard") return describeDiscard(event);
	if (event.name !== "chooseToUse" && event.name !== "chooseToRespond") return null;
	if (event.type === "wuxie") return describeWuxie(event);
	if (event.type === "dying") return describeDying(event);
	if (Array.isArray(event.respondTo)) return describeRespond(event);
	if (event.type === "phase") return describeAim(event);
	return event.name === "chooseToRespond" ? describeOwnRespond(event) : null;
}

/**
 * 没配一句话提示的牌（霹雳车、美人计这些武将专属牌），十周年UI 会把整段牌面说明写进提示条，一行放不下。
 * 全文放到说明栏，提示条只说这一步做什么；换过以后再来问时，按记下的原文判断。
 */
function describeOverflow(event) {
	const tip = ui.cardDialog;
	const card = event.type === "phase" && ui.selected.cards.length === 1 ? get.card() : null;
	if (!card?.name || !tip?.isConnected || tip.closed) return null;
	const whole = tip.dataset.plusGuide === tip.textContent ? tip._plusWhole : tip.textContent;
	if (!whole || !tooLong(whole)) return null;
	const step = stepOf(event, "target");
	return { segs: [[`【${cardName(card)}】`, "card"], [step && step.picked < step.min ? askFor(step) : "点「确定」使用"]], info: whole, whole };
}

/* ---------------- 本体提示框的最后一行 ---------------- */

/** 没有提示条、由本体提示框（“是否发动【掇月】？”加一段说明）来问的几种选择 */
const ASK_EVENTS = ["chooseCard", "chooseTarget", "chooseCardTarget", "chooseToGive", "chooseToUse", "chooseToRespond"];

/** 还要选什么；都选好了就说可以点「确定」。标题已经写明选一个什么的，返回空串 */
function askText(event, title) {
	const steps = STEP_TYPES.map(type => stepOf(event, type)).filter(Boolean);
	if (!steps.length || (steps.length === 1 && steps[0].max === 1 && !title.startsWith("是否"))) return "";
	const next = nextStep(event, steps);
	const picked = steps.filter(step => step.picked);
	if (next || !picked.length) return askFor(next ?? steps[0]);
	const done = picked.map(step => `${step.picked} ${UNIT[step.type]}`).join("、");
	return `已选 ${done}，${askMore(event, steps) || `${steps.some(step => step.picked < step.max) ? "可继续选择，或" : ""}点「确定」`}`;
}

/**
 * 弹窗里选的个数在范围内，却还没凑成技能要的样子（【姊希】牌名和牌要一样多）：试着再点一两项，看差的是什么。
 * 返回“还差 1 张牌”“还差 2 项”；不缺返回空串
 */
export function askLack(event) {
	const { buttons, targets } = ui.selected;
	if (typeof event.filterOk !== "function" || !buttons.length || !(selectRange(event.selectButton)[1] > 1)) return "";
	// 还没点人时先假设点了一个，免得把“还得点人”算到选项头上
	const seat = event.filterTarget && !targets.length ? game.players.find(({ classList }) => classList.contains("selectable")) : null;
	const works = more => supposing([...buttons, ...more], () => !!event.filterOk());
	if (seat) targets.push(seat);
	try {
		if (works([])) return "";
		const rest = event.dialog.buttons.filter(({ classList }) => classList.contains("selectable") && !classList.contains("selected"));
		const more = rest.map(node => [node]).find(works) ?? (rest.length <= PAIR_MAX ? rest.flatMap((a, i) => rest.slice(i + 1).map(b => [a, b])).find(works) : null);
		if (more) return `还差 ${more.length} ${more.every(node => node.classList.contains("card")) ? UNIT.card : UNIT.button}`;
		return rest.length ? "请继续选择" : event.filterTarget ? "" : "所选还不符合要求";
	} catch {
		return "";
	} finally {
		if (seat) targets.pop();
	}
}

/** 弹窗里选几项、再到牌桌上点人的（【姊希】【狂风】）：写在弹窗底部，选到哪一步就写哪一步 */
export function askBoth(event) {
	const steps = ["button", "target"].map(type => stepOf(event, type)).filter(Boolean);
	const next = nextStep(event, steps);
	const picked = steps.filter(step => step.picked).map(step => `${step.picked} ${UNIT[step.type]}`);
	const done = picked.length ? `已选 ${picked.join("、")}，` : "";
	const lack = next?.type === "button" ? "" : askLack(event);
	if (lack) return `${done}${lack}`;
	if (next) return `${done}${next.type === "target" && !next.picked ? `再点${amountOf(next, "名角色")}` : askFor(next)}`;
	return `${done}${askMore(event, steps) || `${steps.some(step => step.picked < step.max) ? "可继续选择，或" : ""}点「确定」`}`;
}

/**
 * 本体在提示框最后写一行“0/1”：看不出该点牌还是点人，系统替玩家先选好一个时它也不变；既要选牌又要选人时干脆不写。
 * 换成“请选择 1 名目标”“已选 1 名目标，点「确定」”，每次选择后跟着变。
 */
function syncAskLine(event) {
	const content = ASK_EVENTS.includes(event?.name) && event.type !== "phase" && event.promptbar !== "none" && event.dialog?.classList?.contains("prompt") ? event.dialog.content : null;
	if (!content) return;
	let text = "";
	try {
		text = askText(event, plain(content.firstElementChild?.innerHTML));
	} catch {
		// 个别技能的张数由函数算出，条件不全时会报错：这一行留空即可
	}
	let line = event.promptbar ?? content.querySelector(":scope > .plus-ask");
	if (!line) {
		if (!text) return;
		line = document.createElement("div");
		line.className = "caption";
		content.appendChild(line);
	}
	line.classList.add("plus-ask");
	if (line.textContent !== text) line.textContent = text;
}

/* ---------------- 显示 ---------------- */

function writeTip(segs, whole = "") {
	let tip = ui.cardDialog;
	if (!tip?.isConnected || tip.closed) {
		if (typeof window.decadeUI?.showHandTip !== "function") return;
		tip = ui.cardDialog = window.decadeUI.showHandTip();
	}
	if (tip._isLuckyCardTip || typeof tip.appendText !== "function") return;
	tip._plusWhole = whole;
	const text = segs.map(seg => seg[0]).join("");
	if (tip.dataset.plusGuide === text && tip.textContent === text) return;
	tip.clear();
	for (const [content, type] of segs) tip.appendText(content, type);
	tip.dataset.plusGuide = text;
	tip.strokeText?.();
	tip.show();
}

function setPanel(text) {
	if (text === panelText) return;
	panelText = text;
	if (!panel) {
		if (!text) return;
		panel = document.createElement("div");
		panel.className = "plus-guide";
		panel.appendChild(document.createElement("span"));
		ui.arena.appendChild(panel);
	}
	if (text) panel.firstChild.textContent = text;
	panel.classList.toggle("plus-guide-on", !!text);
}

/** 在座位上标出“谁出的牌 / 对谁出的”，牌子文字写在 HUD 的瞄准框（.plus-seat-aim）上 */
function markSeats(from, to, fromTag = "出牌") {
	const next = [];
	if (from && from !== game.me && from.classList) next.push([from, "plus-seat-from", fromTag]);
	if (to && to !== game.me && to !== from && to.classList) next.push([to, "plus-seat-to", "目标"]);
	for (const [node, cls] of marked) if (!next.some(item => item[0] === node && item[1] === cls)) node.classList.remove(cls);
	for (const [node, cls, tag] of next) {
		node.classList.add(cls);
		const aim = node.querySelector(":scope > .plus-seat-aim");
		if (aim) aim.dataset.plusTag = tag;
	}
	marked = next;
}

const isMyChoice = event => !!event?.isMine?.() && !_status.over;
/** 正等着我选 */
export const isAsking = event => isMyChoice(event) && !!_status.imchoosing;

function closeTip() {
	const tip = ui.cardDialog;
	if (!tip || tip._isLuckyCardTip) return;
	tip.close?.();
	delete ui.cardDialog;
}

function clearAll() {
	setPanel("");
	markSeats();
	markTags();
	closeTip();
}

/** 这一步是不是由提示条来问；别的询问（包括技能写了原话的“是否对某某使用一张杀”）都有自己的弹窗或文字框 */
const tipAsks = event => event.name === "chooseToRespond" || event.name === "chooseToDiscard" || (event.name === "chooseToUse" && !!(event.respondTo || event._backup || event.dying || event.type === "phase" || event.type === "wuxie"));

/**
 * 本体 chooseControl 不走 game.check，十周年UI 不会为它写提示条：
 * - 技能写了问题时，本体会建一个只有文字的提示框（“是否发动【保驾】？ 废除一个装备栏……”），收起旧提示条它就露出来；
 * - 选项在上方弹窗里、或技能什么也没写时，由这里补一句。
 */
function renderControl(event) {
	if (!event.controlbar && !event.controlbars && !event.dialogcontrol) return;
	if (event.dialog?.classList?.contains("prompt")) return closeTip();
	const asker = askerOf(event);
	writeTip([...(asker ? [[`【${asker}】`, "phase"]] : []), [event.dialog?.dataset?.plusChoice ? "请点选上方的一个选项" : "请选择一项"]]);
}

/**
 * 这一步不归提示条问，就收掉它（controls.js 在按钮进出时也会调用）。
 * 选完立刻就出（拖出手牌、自动确认）时，十周年UI 晚一拍才写提示条，写的还是“出牌阶段，请选择一张卡牌”，
 * 会把技能正在问的“是否发动”整个盖住
 */
export function syncTip() {
	const event = _status.event;
	const asking = isAsking(event);
	if (asking && event.name === "chooseControl") renderControl(event);
	else if (!asking || !tipAsks(event)) closeTip();
}

function render() {
	const event = _status.event;
	// 托管时轮不到我选：十周年UI 照样写出“请打出一张杀”，而且要到下次轮到我才收
	if (_status.auto) return clearAll();
	syncTip();
	if (!isAsking(event) || event.name === "chooseControl") return;
	let guide = null;
	try {
		guide = describe(event) ?? describeOverflow(event);
	} catch (e) {
		// 个别技能的条件函数依赖特殊状态：读不出来就保留十周年UI 原来的提示
		console.warn("[十周年UI·体验增强] 操作引导读取失败：", e);
	}
	if (guide?.segs) writeTip(guide.segs, guide.whole);
	setPanel(guide?.info || "");
	markSeats(guide?.from, guide?.to, guide?.fromTag);
	markTags(event);
}

const setFlag = (cls, on) => {
	if (ui.arena.classList.contains(cls) !== on) ui.arena.classList.toggle(cls, on);
};

/**
 * 只压暗“这一步本来要选、但不能选”的东西：
 * 没有任何人可以被点选、或只是问要不要救人时不压暗座位，自己的座位始终不压暗；这一步不选手牌时手牌保持原亮度，方便照着手牌做决定；
 * 弹窗里的牌只是给你看的（【火攻】展示的牌）时也保持原亮度。
 */
function keepTableLit(event) {
	const players = [...game.players, ...game.dead];
	event.player.classList.remove("un-selectable");
	if (event.type === "dying" || !players.some(player => player.classList.contains("selectable") || player.classList.contains("selected"))) {
		for (const player of players) player.classList.remove("un-selectable");
	}
	const usesHand = event.filterCard && (get.select(event.selectCard)?.[1] > 0 || ui.selected.cards.length > 0);
	setFlag("plus-hand-idle", !usesHand);
	setFlag("plus-dialog-idle", !event.filterButton);
}

/** 选择结束：说明栏、座位标记和提示条立即收起，不留到出牌动画里 */
function clearIfDone() {
	if (isAsking(_status.event)) return;
	if (_status.event?.name !== "chooseControl") return clearAll();
	setPanel("");
	markSeats();
	markTags();
}

export function setupGuide() {
	if (installed || !ui.arena || !lib.hooks?.checkEnd) return;
	installed = true;
	onTipWrite(render);
	lib.hooks.checkEnd.push(function plusGuide_checkEnd(event) {
		if (!isMyChoice(event)) return;
		keepTableLit(event);
		// 第一次检查时本体还没建好提示框，同一段同步代码跑完才有
		syncAskLine(event);
		queueMicrotask(() => syncAskLine(event));
		// 十周年UI 在 setTimeout(0) 里重写提示条；同时长的定时器按先后执行，排在它后面补上它没管的场合
		setTimeout(render, 0);
	});
	lib.hooks.uncheckEnd?.push(function plusGuide_uncheckEnd() {
		queueMicrotask(clearIfDone);
	});
}
