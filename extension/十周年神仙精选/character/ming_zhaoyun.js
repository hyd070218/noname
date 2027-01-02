import { lib, game, ui, get, ai, _status } from "noname";

const EXT = "十周年神仙精选";
const SKILL_AUDIO = `ext:${EXT}/audio/skill:2`;

/** 领域半径：以座次距离计算，不受坐骑等距离修正影响 */
const DOMAIN_RANGE = 3;

/**
 * 判断 target 是否处于 player 的【惩魄】领域内
 * @param {Player} player
 * @param {Player} target
 */
function inDomain(player, target) {
	if (player === target || !target.isIn()) {
		return false;
	}
	return get.distance(player, target, "absolute") <= DOMAIN_RANGE;
}

/**
 * 找到事件所在的阶段事件（准备/判定/摸牌/出牌/弃牌/结束），不在任何阶段内时返回 null
 * @param {GameEvent} evt
 */
function getPhaseEvent(evt) {
	for (const name of lib.phaseName) {
		const parent = evt.getParent(name);
		if (parent && parent.name === name) {
			return parent;
		}
	}
	return null;
}

/**
 * 本阶段内 target 已获得牌的次数（含正在结算的这一次）
 * @param {Player} target
 * @param {GameEvent} trigger
 */
function countGainsThisPhase(target, trigger) {
	const phase = getPhaseEvent(trigger);
	return target.getHistory("gain", evt => evt.cards?.length > 0 && getPhaseEvent(evt) === phase).length;
}

/**
 * 【黯击】本阶段的 Y 值（本次发动计入在内）
 * @param {Player} player
 */
function getAnjiCost(player) {
	const phaseUse = get.event()?.getParent?.("phaseUse");
	const used = player.getHistory("useCard", evt => evt.card?.storage?.mzy_anji && (!phaseUse?.name || evt.getParent("phaseUse") === phaseUse)).length;
	return used + 1;
}

export const character = {
	ming_zhaoyun: {
		sex: "male",
		group: "ming",
		hp: 5,
		skills: ["mzy_chengpo", "mzy_mingxi", "mzy_anji"],
		img: `extension/${EXT}/image/character/ming_zhaoyun.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/ming_zhaoyun.mp3`],
	},
};

export const characterTitle = {
	ming_zhaoyun: "幽冥龙胆",
};

export const characterIntro = {
	ming_zhaoyun: "赵云，字子龙，常山真定人。2026 周年庆「冥」系列首发武将：常山之魂坠入幽冥，以领域镇魄、借冥途再临战场。",
};

export const skill = {
	// 惩魄：领域3
	mzy_chengpo: {
		audio: SKILL_AUDIO,
		trigger: { global: "gainAfter" },
		forced: true,
		mark: true,
		marktext: "域",
		intro: {
			name: "惩魄·领域3",
			markcount(storage, player) {
				return game.countPlayer(current => inDomain(player, current));
			},
			content(storage, player) {
				const list = game.filterPlayer(current => inDomain(player, current));
				if (!list.length) {
					return "领域内暂无其他角色";
				}
				return `领域内角色：${get.translation(list)}`;
			},
		},
		filter(event, player) {
			const target = event.player;
			if (!event.cards?.length || !inDomain(player, target)) {
				return false;
			}
			if (!target.countCards("he")) {
				return false;
			}
			const times = countGainsThisPhase(target, event);
			if (times === 0 || times % 2 !== 0) {
				return false;
			}
			return !target.hasHistory("sourceDamage", evt => evt.player === player && evt.card?.name === "sha");
		},
		logTarget: "player",
		async content(event, trigger, player) {
			const target = trigger.player;
			if (!target.countCards("he")) {
				return;
			}
			await target.randomDiscard({ num: 1, position: "he" });
			if (target.isIn()) {
				target.addMark("mzy_chengpo_x", 1);
			}
		},
		group: "mzy_chengpo_damage",
		ai: {
			threaten: 1.6,
		},
		subSkill: {
			damage: {
				audio: "mzy_chengpo",
				trigger: { global: "phaseEnd" },
				filter(event, player) {
					return game.hasPlayer(current => {
						const x = current.countMark("mzy_chengpo_x");
						return x > 0 && x >= current.hp;
					});
				},
				async cost(event, trigger, player) {
					event.result = await player
						.chooseTarget({
							prompt: get.prompt("mzy_chengpo"),
							prompt2: "对任意名“魄”数 X ≥ 体力值的角色各造成 X 点伤害，然后清空其“魄”",
							selectTarget: [1, Infinity],
							filterTarget(card, player, target) {
								const x = target.countMark("mzy_chengpo_x");
								return x > 0 && x >= target.hp;
							},
						})
						.set("ai", target => {
							const player = get.player();
							return get.damageEffect(target, player, player) * target.countMark("mzy_chengpo_x");
						})
						.forResult();
				},
				async content(event, trigger, player) {
					const targets = event.targets.slice().sortBySeat();
					for (const target of targets) {
						const num = target.countMark("mzy_chengpo_x");
						target.clearMark("mzy_chengpo_x");
						if (num > 0 && target.isIn()) {
							await target.damage({ num, source: player });
						}
					}
				},
			},
		},
	},
	mzy_chengpo_x: {
		charlotte: true,
		marktext: "魄",
		intro: {
			name: "惩魄",
			content: "已累计#个“魄”（X）：回合结束时若 X ≥ 体力值，冥赵云可对其造成 X 点伤害",
		},
	},

	// 冥袭：每局限一次（击杀可增加次数）
	mzy_mingxi: {
		audio: SKILL_AUDIO,
		trigger: { global: "phaseEnd" },
		skillAnimation: true,
		animationColor: "thunder",
		init(player, skill) {
			if (typeof player.storage[skill] !== "number") {
				player.storage[skill] = 1;
			}
			player.markSkill(skill);
		},
		mark: true,
		marktext: "袭",
		intro: {
			content: "剩余可发动 # 次",
		},
		filter(event, player) {
			return player.isDamaged() && player.storage.mzy_mingxi > 0;
		},
		check(event, player) {
			// 只要场上还有敌人，额外的出牌阶段就是纯收益；残血时更要抓紧收割
			return game.hasPlayer(current => get.attitude(player, current) < 0);
		},
		async content(event, trigger, player) {
			player.storage.mzy_mingxi--;
			player.markSkill("mzy_mingxi");
			const limit = player.getHandcardLimit();
			const count = player.countCards("h");
			if (count < limit) {
				await player.drawTo(limit);
			} else if (count > limit) {
				await player.chooseToDiscard({ selectCard: count - limit, position: "h", forced: true });
			}
			const next = player.insertPhase();
			next.set("phaseList", ["phaseUse"]);
			player
				.when({ player: "phaseBegin" }, false)
				.assign({ firstDo: true })
				.filter(evt => evt.skill === "mzy_mingxi")
				.step(async () => {
					player.addTempSkill("mzy_mingxi_buff", "phaseAfter");
				})
				.finish();
		},
		ai: {
			threaten: 1.4,
		},
		subSkill: {
			buff: {
				charlotte: true,
				mark: true,
				marktext: "冥",
				intro: {
					content: "冥袭额外回合：使用牌无距离限制；本阶段杀死角色后冥袭可发动次数+1",
				},
				mod: {
					targetInRange() {
						return true;
					},
				},
				trigger: { global: "dieAfter" },
				filter(event, player) {
					return event.source === player;
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					player.storage.mzy_mingxi = (player.storage.mzy_mingxi || 0) + 1;
					player.markSkill("mzy_mingxi");
					game.log(player, "的", "#g【冥袭】", "可发动次数+1");
				},
			},
		},
	},

	// 黯击
	mzy_anji: {
		audio: SKILL_AUDIO,
		enable: "phaseUse",
		viewAs: {
			name: "sha",
			isCard: true,
			storage: { mzy_anji: true },
		},
		filterCard(card) {
			return get.color(card) === "black";
		},
		position: "h",
		selectCard() {
			const num = getAnjiCost(get.player());
			return [num, num];
		},
		viewAsFilter(player) {
			return player.countCards("h", card => get.color(card) === "black" && lib.filter.cardDiscardable(card, player, "mzy_anji")) >= getAnjiCost(player);
		},
		prompt() {
			return `弃置${get.cnNumber(getAnjiCost(get.player()))}张黑色手牌，视为使用一张【杀】`;
		},
		check(card) {
			const player = get.player();
			const cost = getAnjiCost(player);
			// 弃牌越多越要只弃低价值牌，避免把桃/无懈换成一张杀
			if (cost >= 3 && player.countCards("h") <= cost + 1) {
				return 0;
			}
			return 7 - cost - get.value(card);
		},
		log: false,
		async precontent(event, trigger, player) {
			player.logSkill("mzy_anji");
			const cards = event.result.cards;
			await player.discard({ cards });
			event.result.cards = [];
		},
		locked: false,
		mod: {
			cardUsable(card) {
				if (card?.storage?.mzy_anji) {
					return Infinity;
				}
			},
		},
		group: ["mzy_anji_count", "mzy_anji_prevent"],
		ai: {
			order() {
				return get.order({ name: "sha" }) - 0.2;
			},
			skillTagFilter(player) {
				return player.countCards("h", { color: "black" }) >= getAnjiCost(player);
			},
			threaten: 1.5,
		},
		subSkill: {
			count: {
				charlotte: true,
				trigger: { player: "useCard1" },
				filter(event) {
					return event.card?.storage?.mzy_anji && event.addCount !== false;
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					// 黯击的杀不占用出杀次数
					trigger.addCount = false;
					const stat = player.getStat().card;
					if (typeof stat.sha === "number" && stat.sha > 0) {
						stat.sha--;
					}
				},
			},
			prevent: {
				audio: "mzy_anji",
				trigger: { source: "damageBegin2" },
				filter(event, player) {
					return event.card?.storage?.mzy_anji && event.player !== player && event.player.isIn();
				},
				logTarget: "player",
				prompt2(event) {
					return `防止对${get.translation(event.player)}造成的伤害，改为令其摸一张牌，然后你获得其一张牌`;
				},
				check(event, player) {
					const target = event.player;
					if (get.attitude(player, target) > 0) {
						return true;
					}
					// 敌人体力充足、牌多且本可被惩魄压制时，换牌比打一点伤害更赚
					return target.hp > event.num + 2 && target.countCards("he") >= 3 && player.countCards("h") <= 1;
				},
				async content(event, trigger, player) {
					trigger.cancel();
					const target = trigger.player;
					await target.draw(1);
					if (target.countGainableCards(player, "he")) {
						await player.gainPlayerCard({ target, position: "he", forced: true });
					}
				},
			},
		},
	},
};

export const translate = {
	ming: "冥",
	ming2: "冥",
	ming_zhaoyun: "冥赵云",
	ming_zhaoyun_prefix: "冥",
	mzy_chengpo: "惩魄",
	mzy_chengpo_info: "锁定技，领域3（座次距离不大于3的其他角色）。领域内的角色每阶段每获得两次牌后，若其本回合未使用【杀】对你造成过伤害，其随机弃置一张牌并获得1枚“魄”（数量记为X）。每回合结束时，你可以选择任意名X不小于其体力值的角色，对其造成X点伤害并移去其所有“魄”。",
	mzy_chengpo_x: "魄",
	mzy_chengpo_damage: "惩魄",
	mzy_mingxi: "冥袭",
	mzy_mingxi_info: "每局游戏限一次。一名角色的回合结束时，若你已受伤，你可以将手牌数调整至手牌上限，然后执行一个仅有出牌阶段的额外回合。此额外回合内你使用牌无距离限制，且你于此阶段内杀死角色后，此技能可发动次数+1。",
	mzy_mingxi_buff: "冥袭",
	mzy_anji: "黯击",
	mzy_anji_info: "出牌阶段，你可以弃置Y张黑色手牌（Y为本阶段你发动此技能的次数，含本次），视为使用一张不计入次数的【杀】。你使用此【杀】造成伤害时，你可以防止此伤害，改为令目标摸一张牌，然后你获得其一张牌。",
	mzy_anji_prevent: "黯击",
	mzy_anji_count: "黯击",

	// 台词（音频暂用神赵云语音占位，替换方法见扩展 README）
	[`#ext:${EXT}/audio/skill/mzy_chengpo1`]: "幽冥之下，魂魄难逃！",
	[`#ext:${EXT}/audio/skill/mzy_chengpo2`]: "入我域中，皆受其惩！",
	[`#ext:${EXT}/audio/skill/mzy_mingxi1`]: "冥途未尽，子龙再临！",
	[`#ext:${EXT}/audio/skill/mzy_mingxi2`]: "纵堕幽冥，亦当破阵！",
	[`#ext:${EXT}/audio/skill/mzy_anji1`]: "暗枪无影，一击夺魄！",
	[`#ext:${EXT}/audio/skill/mzy_anji2`]: "龙胆在手，冥火随行！",
	[`#ext:${EXT}/audio/die/ming_zhaoyun:die`]: "这幽冥……终究留不住我……",
};
