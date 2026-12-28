/**
 * 自创三将（师勖、威司马炎、武朱元璋）共用的规则：真实伤害、无敌、剥夺技能、直接获胜……
 *
 * 这些效果本体没有现成的写法，集中放在这里，三个武将的技能文件只管照着描述调用。
 */
import { lib, game, ui, get, _status } from "noname";

export const EXT = "十周年神仙精选";
/** 技能语音：audio/skill/<技能名>1.mp3、2.mp3 */
export const SKILL_AUDIO = `ext:${EXT}/audio/skill:2`;

/* ---------------- 谁打不动 ---------------- */

/**
 * 有没有某个技能（主技能名），不看它是不是被封住
 * 不用 player.hasSkill：它要展开全部子技能、还会反过来问“是否被封”，放在每次选目标都会跑的判断里太重，也会绕圈
 * @param {Player} player
 * @param {string} skill
 */
export function owns(player, skill) {
	return !!player?.skills && (player.skills.includes(skill) || Object.values(player.additionalSkills).some(list => list?.includes?.(skill)));
}

/**
 * 当前的无敌来源
 * @param {Player} target
 * @returns {"ming" | "jin" | null} ming：太子还在的朱元璋；jin：有【受禅】的司马炎与藩王
 */
export function shieldOf(target) {
	if (owns(target, "zc_qiwei") && !target.storage.zc_taizi_dead) {
		return "ming";
	}
	if (owns(target, "zc_shoushan")) {
		return "jin";
	}
	return null;
}

/**
 * source 的牌和技能能不能作用到 target 身上
 * 【独裁】写明朱元璋的技能优先级最高、不能被无效，所以他能越过【受禅】。
 * @param {Player | undefined} source
 * @param {Player} target
 */
export function canAffect(source, target) {
	if (!source || source === target) {
		return true;
	}
	const shield = shieldOf(target);
	if (!shield) {
		return true;
	}
	return shield === "jin" && owns(source, "zc_ducai");
}

/**
 * 顺着事件往上找：这件事是谁弄出来的
 * @param {GameEvent} event
 * @returns {Player | undefined}
 */
export function causerOf(event) {
	if (event.zc_by) {
		return event.zc_by;
	}
	for (let evt = event.getParent(1, true); evt; evt = evt.getParent(1, true)) {
		const player = evt.zc_by ?? evt.player;
		if (get.itemtype(player) === "player") {
			return player;
		}
	}
}

/* ---------------- 伤害与技能 ---------------- */

/** 真实伤害跳过的时机：防止、转移、增减伤都发生在这几步 */
const BEFORE_DAMAGE = /^damage(Before|Begin\d*)$/;

/**
 * 真实伤害：不能被防止、转移、减免、免疫，也不被护甲抵挡；受伤之后的技能照常发动
 * @param {Player} target
 * @param {{ num: number, source: Player, nature?: string }} options
 */
export async function trueDamage(target, { num, source, nature }) {
	if (!target.isIn() || num <= 0) {
		return;
	}
	const next = target.damage({ num, source, nature, nocard: true, nohujia: true });
	next.zc_true = true;
	next.zc_by = source;
	const trigger = next.trigger;
	next.trigger = function (name) {
		return BEFORE_DAMAGE.test(name) ? null : trigger.call(this, name);
	};
	delete next.filterStop;
	await next;
}

/**
 * 一名角色的武将技能（不含装备技能和辅助用的隐藏技能），被封住的也算
 * @param {Player} target
 */
export function realSkills(target) {
	return target.getSkills(null, false, false).filter(skill => {
		const info = lib.skill[skill];
		return info && !info.charlotte && !info.superCharlotte && !info.equipSkill && lib.translate[skill] && lib.translate[`${skill}_info`];
	});
}

/**
 * 永久失去技能
 * @param {Player} target
 * @param {Player} source - 谁剥夺的
 * @param {string[]} [skills] - 不写就是全部
 */
export async function stripSkills(target, source, skills = realSkills(target)) {
	if (!target.isIn() || !skills.length || !canAffect(source, target)) {
		return;
	}
	await target.removeSkills(skills).set("zc_by", source);
}

/**
 * 让 chooser 从 target 的技能里挑一个失去；没有技能就什么也不做
 * @param {Player} chooser
 * @param {Player} target
 * @param {Player} source
 */
export async function stripOneSkill(chooser, target, source) {
	const skills = realSkills(target);
	if (!target.isIn() || !skills.length || !canAffect(source, target)) {
		return;
	}
	let skill = skills[0];
	if (skills.length > 1) {
		const result = await chooser
			.chooseButton([`选择${chooser === target ? "你" : get.translation(target)}要失去的一个技能`, [skills.map(id => [id, `<b>${get.translation(id)}</b>　${brief(id)}`]), "textbutton"]], true)
			.set("ai", button => {
				const rank = get.skillRank(button.link, "inout");
				return get.attitude(get.player(), get.event().stripTarget) > 0 ? 100 - rank : 1 + rank;
			})
			.set("stripTarget", target)
			.forResult();
		skill = result.links?.[0] ?? skill;
	}
	await stripSkills(target, source, [skill]);
}

/** 技能描述的头一句，选项里用 */
export function brief(skill) {
	const text = String(lib.translate[`${skill}_info`] || "").replace(/<[^>]+>/g, "");
	return text.length > 42 ? `${text.slice(0, 42)}……` : text;
}

/** 可以整堆拿走或清掉的标记：数值型、看得见的 */
function countedMarks(target) {
	return Object.keys(target.marks).filter(name => typeof target.storage[name] === "number" && target.storage[name] > 0);
}

/** 失去所有标记 */
export function clearMarks(target) {
	for (const name of countedMarks(target)) {
		target.clearMark(name, false);
	}
}

/** 把 target 的标记全部拿过来（与原来同名） */
export function takeMarks(player, target) {
	for (const name of countedMarks(target)) {
		const num = target.countMark(name);
		target.clearMark(name, false);
		player.addMark(name, num, false);
	}
}

/** 弃置所有牌 */
export async function discardAll(target, source, position = "he") {
	const cards = target.getCards(position);
	if (cards.length && target.isIn()) {
		const next = target.discard({ cards, discarder: source });
		next.zc_by = source;
		await next;
	}
}

/** 翻面并横置（已经翻面、横置的保持原样，不会反而翻回来） */
export async function turnAndLink(target, source) {
	if (!target.isTurnedOver()) {
		const next = target.turnOver();
		next.zc_by = source;
		await next;
	}
	if (target.isIn() && !target.isLinked()) {
		const next = target.link(true);
		next.zc_by = source;
		await next;
	}
}

/** 获得 target 的手牌、装备、判定区的牌和标记 */
export async function takeEverything(player, target) {
	const cards = target.getCards("hej");
	if (cards.length) {
		const next = player.gain({ cards, source: target, animate: "giveAuto", bySelf: true });
		next.zc_by = player;
		await next;
	}
	takeMarks(player, target);
}

/* ---------------- 胜负 ---------------- */

/**
 * 摸牌，但给后面的人留几张：本体把牌堆摸空会直接判平局，而【太康】【洪武】一次能摸上百张
 * @param {Player} player
 * @param {number} num
 */
export async function drawFromPile(player, num) {
	const rest = ui.cardPile.childElementCount + ui.discardPile.childElementCount - 4 * game.countPlayer();
	const real = Math.min(num, Math.max(0, rest));
	if (real < num) {
		game.log("牌堆快见底了，", player, `只摸${get.cnNumber(real)}张`);
	}
	if (real) {
		await player.draw(real);
	}
}

/**
 * 直接获得游戏胜利（同阵营一起赢）
 * @param {Player} player
 * @param {string} words - 全屏大字
 */
export async function declareVictory(player, words) {
	if (_status.over || _status.zcVictory) {
		return;
	}
	_status.zcVictory = true;
	const winners = player.getFriends(true, true);
	game.log(player, `#y${words}`, "，直接获得游戏胜利！");
	player.$fullscreenpop(words, "fire");
	await game.delay(3);
	// 结算页按这个判定谁赢了，本体的写法只认阵亡情况，这里换成实际的赢家
	game.checkOnlineResult = current => winners.includes(current);
	game.over(winners.includes(game.me._trueMe || game.me));
}

/* ---------------- 无敌：两名武将共用的一组触发 ---------------- */

/** 装不进别人手里的结果，被拦下的选择事件都回这个 */
const NOTHING = () => ({ bool: false, cards: [], links: [], targets: [] });

/** 朱元璋永远不会遇上的坏事，自己弄的也算 */
const MING_BAD = ["loseMaxHp", "turnOver", "link", "addJudge", "disableEquip", "disableJudge"];

/**
 * 朱元璋与太子之间：伤害和坏效果转给对方承受
 * @param {Player} target - 替着承受的人
 * @param {GameEvent} trigger - 原来那件事
 */
async function passOn(target, trigger) {
	const { name, num, source, nature, card, cards } = trigger;
	let next;
	switch (name) {
		case "damage":
			next = source ? target.damage({ num, source, nature, card, cards }) : target.damage({ num, nature, card, cards, nosource: true });
			break;
		case "loseHp":
			next = target.loseHp(num);
			break;
		case "loseMaxHp":
			next = target.loseMaxHp(num);
			break;
		case "turnOver":
			next = target.turnOver();
			break;
		case "link":
			next = target.link(true);
			break;
		default:
			return;
	}
	next.zc_passed = true;
	next.zc_by = causerOf(trigger);
	await next;
}

/** 这一步是不是对 player 不利、该拦下来 */
function shouldBlock(event, player, name) {
	if (event.zc_true || event.zc_passed) {
		return false;
	}
	const shield = shieldOf(player);
	if (!shield) {
		return false;
	}
	const kind = event.name;
	if (name === "gainBefore") {
		// 别人把他的牌拿走
		return event.player !== player && !canAffect(causerOf(event), player);
	}
	if (event.target === player && event.player !== player) {
		return !canAffect(event.player, player);
	}
	if (event.player !== player) {
		return false;
	}
	// 伤害一律免疫，能打进去的只有真实伤害
	if (kind === "damage") {
		return true;
	}
	const causer = causerOf(event);
	const byOther = causer && causer !== player;
	if (kind === "loseHp") {
		return !byOther || !canAffect(causer, player);
	}
	if (kind === "turnOver" && player.isTurnedOver()) {
		return false;
	}
	if (kind === "link" && player.isLinked()) {
		return false;
	}
	if (MING_BAD.includes(kind)) {
		return shield === "ming" || !canAffect(causer, player);
	}
	// 剩下的是弃牌：自己弃自己的照常，别人逼着弃的不算数
	return !canAffect(causer, player);
}

/** 别人的牌指定了他：这张牌对他无效 */
function voidCard(event, player) {
	return event.player !== player && !canAffect(event.player, player);
}

/** 有无敌的技能把这一组写进 group；本体只展开一层 group，所以四个都要列出来 */
export const SHIELD = ["zc_shield", "zc_shield_card", "zc_shield_skill", "zc_shield_keep"];

export const sharedSkill = {
	// 无敌：拦下伤害、体力流失、翻面横置、拆牌顺牌、判定牌、剥夺技能
	zc_shield: {
		charlotte: true,
		persevereSkill: true,
		superCharlotte: true,
		forced: true,
		popup: false,
		firstDo: true,
		priority: 1000,
		trigger: {
			player: ["damageBefore", "loseHpBefore", "loseMaxHpBefore", "turnOverBefore", "linkBefore", "addJudgeBefore", "disableEquipBefore", "disableJudgeBefore", "discardBefore", "chooseToDiscardBefore"],
			target: ["discardPlayerCardBefore", "gainPlayerCardBefore", "choosePlayerCardBefore"],
			source: ["gainBefore"],
		},
		filter: shouldBlock,
		async content(event, trigger, player) {
			if (/^(choose|discardPlayer|gainPlayer)/.test(trigger.name)) {
				trigger.result = NOTHING();
			}
			trigger.cancel(true, null, "notrigger");
			const heir = player.storage.zc_taizi;
			if (shieldOf(player) === "ming" && heir?.isIn() && !player.storage.zc_newborn) {
				await passOn(heir, trigger);
			}
		},
		mod: {
			targetEnabled(card, player, target) {
				if (shieldOf(target) === "ming" && !canAffect(player, target)) {
					return false;
				}
			},
			canBeDiscarded(card, player, target) {
				if (!canAffect(player, target)) {
					return false;
				}
			},
			canBeGained(card, player, target) {
				if (!canAffect(player, target)) {
					return false;
				}
			},
		},
		ai: {
			effect: {
				target(card, player, target) {
					if (player && player !== target && !canAffect(player, target)) {
						return "zeroplayertarget";
					}
				},
			},
		},
		subSkill: {
			// 指定他为目标的牌直接无效
			card: {
				charlotte: true,
				persevereSkill: true,
				forced: true,
				popup: false,
				firstDo: true,
				priority: 1000,
				trigger: { target: "useCardToTarget" },
				filter: voidCard,
				async content(event, trigger, player) {
					trigger.getParent().excluded.add(player);
					game.log(trigger.card, "对", player, "无效");
				},
			},
			// 指定他为目标的技能：把他从目标里去掉，没有别的目标就整个作废
			skill: {
				charlotte: true,
				persevereSkill: true,
				forced: true,
				popup: false,
				lastDo: true,
				trigger: { global: ["logSkillBegin", "useSkill"] },
				filter(event, player) {
					return event.player !== player && event.targets?.includes?.(player) && !canAffect(event.player, player);
				},
				async content(event, trigger, player) {
					voidSkill(trigger, player);
				},
			},
			// 别人不能让他失去技能
			keep: {
				charlotte: true,
				persevereSkill: true,
				forced: true,
				popup: false,
				firstDo: true,
				priority: 1000,
				trigger: { player: "changeSkillsBefore" },
				filter(event, player) {
					return event.removeSkill.length > 0 && !canAffect(causerOf(event), player);
				},
				async content(event, trigger, player) {
					trigger.removeSkill = [];
				},
			},
		},
	},

	// 所有武将技能失效（永久）
	zc_silence: {
		charlotte: true,
		init(player, skill) {
			player.addSkillBlocker(skill);
			player.addTip(skill, "技能失效");
		},
		onremove(player, skill) {
			player.removeSkillBlocker(skill);
			player.removeTip(skill);
		},
		skillBlocker: blocksSkill,
		mark: true,
		marktext: "封",
		intro: {
			name: "技能失效",
			content: "所有武将技能失效",
		},
	},

	// 使用的牌不能被任何牌或技能响应：zc_unstoppable_turn 管本回合，zc_unstoppable 是剩余张数
	zc_unstoppable: {
		charlotte: true,
		forced: true,
		popup: false,
		firstDo: true,
		priority: 900,
		trigger: { player: ["useCard", "useCardToPlayer", "useCardToTarget", "useCardToPlayered", "useCardToTargeted"] },
		filter(event, player, name) {
			return name === "useCard" ? player.storage.zc_unstoppable_turn || player.storage.zc_unstoppable > 0 || owns(player, "zc_chiyu") : !!event.getParent().zc_unstoppable;
		},
		async content(event, trigger, player) {
			const others = game.players.filter(current => current !== player);
			if (event.triggername !== "useCard") {
				// 别人在这一步能发动的技能也算“响应”
				trigger._notrigger.addArray(others);
				return;
			}
			trigger.directHit.addArray(game.players).addArray(game.dead);
			trigger._notrigger.addArray(others);
			trigger.zc_unstoppable = true;
			if (!player.storage.zc_unstoppable_turn && player.storage.zc_unstoppable > 0) {
				player.removeMark("zc_unstoppable", 1, false);
			}
			game.log(trigger.card, "不能被响应");
		},
		marktext: "威",
		intro: {
			name: "不可响应",
			content: "接下来使用的#张牌不能被任何牌或技能响应",
		},
	},
};

/** 封技能时哪些会被封住；正处于无敌的人封不住 */
export function blocksSkill(skill, player) {
	const info = lib.skill[skill];
	return !!info && !info.charlotte && !info.superCharlotte && !shieldOf(player);
}

/** 让一个技能对 player 无效 */
export function voidSkill(trigger, player) {
	const { targets } = trigger;
	targets.remove(player);
	if (trigger.name === "useSkill") {
		if (!targets.length) {
			trigger.finish();
		}
		return;
	}
	// 触发技：记录在前、效果在后，效果事件这时还没开始
	const content = trigger.parent?.next.find(evt => evt.name === trigger.skill && evt !== trigger && !evt.finished);
	if (!content) {
		return;
	}
	content.targets?.remove(player);
	if (!content.targets?.length) {
		content.cancel(true, null, "notrigger");
		game.log(player, "不受", `#g【${get.translation(trigger.skill)}】`, "影响");
	}
}

/**
 * 选目标时就把打不动的人排除掉：别人的技能、牌点不到朱元璋；电脑也不会去点司马炎白费力气
 * （自己动手时可以点司马炎，结果是无效，与描述一致）
 */
export function installTargetGuard() {
	const original = game.Check?.target;
	if (typeof original !== "function" || original._zcGuard) {
		return;
	}
	const guarded = function (event, useCache) {
		const { player, filterTarget } = event;
		const shielded = typeof filterTarget === "function" && player && game.players.some(target => target !== player && shieldOf(target) && !canAffect(player, target));
		if (!shielded) {
			return original.call(this, event, useCache);
		}
		event.filterTarget = function (card, source, target) {
			if (target !== player && !canAffect(player, target) && (shieldOf(target) === "ming" || !event.isMine())) {
				return false;
			}
			return filterTarget.apply(this, arguments);
		};
		try {
			return original.call(this, event, useCache);
		} finally {
			event.filterTarget = filterTarget;
		}
	};
	guarded._zcGuard = true;
	game.Check.target = guarded;
}
