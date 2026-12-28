/**
 * 晋·威·司马炎（自创）与他死后换上的司马衷
 *
 * “晋”标记可以由几个人共享（【封王】之后藩王与他共用一份），所以增减都走 addJin / spendJin，两边的数字才对得上。
 */
import { lib, game, get, _status } from "noname";
import { EXT, SHIELD, SKILL_AUDIO, canAffect, declareVictory, discardAll, drawFromPile, owns, shieldOf, stripOneSkill, stripSkills, takeEverything, trueDamage, turnAndLink } from "./shared.js";
import { chooseAllotment, chooseVictims } from "./allot.js";

const JIN = "zc_jin";
const WIN_AT = 20;

/* ---------------- 晋标记 ---------------- */

/** 与 player 共用标记的人（含自己） */
function sharers(player) {
	const pool = player.storage.zc_jin_pool;
	return pool ? game.filterPlayer(current => current.storage.zc_jin_pool === pool) : [player];
}

function syncJin(player) {
	for (const current of sharers(player)) {
		if (current !== player) {
			current.storage[JIN] = player.countMark(JIN);
			current.markSkill(JIN);
		}
	}
}

function addJin(player, num) {
	if (num > 0) {
		player.addMark(JIN, num);
		syncJin(player);
	}
}

function spendJin(player, num) {
	player.removeMark(JIN, num);
	player.markSkill(JIN);
	syncJin(player);
}

/* ---------------- 受禅的全场规则 ---------------- */

/** 场上有【受禅】在，player 又没有无敌护身时，规则对他生效 */
const underRule = player => shieldOf(player) !== "ming" && game.hasPlayer(current => owns(current, "zc_shoushan"));
const isJin = player => player.group === "jin";

/* ---------------- 太康 ---------------- */

const EFFECTS = [
	{ name: "丰年", text: x => `摸${x}张牌，回复${x}点体力，获得${x}枚“晋”` },
	{ name: "平吴", text: x => `对至多${x}名角色各造成3点雷电伤害，不能防止或转移` },
	{ name: "占田", text: x => `获得至多${x}名角色的所有牌和标记` },
	{ name: "罢兵", text: x => `至多${x}名角色失去所有技能，直到你主动解除` },
	{ name: "削藩", text: x => `至多${x}名角色翻面并横置，然后弃置所有牌` },
	{ name: "巡狩", text: x => `移动至多${x}次，每次可以移动到任意位置` },
	{ name: "课调", text: x => `所有其他角色依次交给你一张牌，否则失去1点体力和一个技能（执行${x}次）` },
	{ name: "太平", text: x => `你使用的下${x}张牌不能被响应` },
];

/** 电脑的分法：先夺技能、夺牌、放雷，余下的全拿去滚标记 */
function allotForAi(player, marks) {
	const foes = game.countPlayer(current => get.attitude(player, current) < 0 && canAffect(player, current));
	const counts = EFFECTS.map(() => 0);
	const spend = (index, num) => {
		const real = Math.min(num, marks);
		counts[index] += real;
		marks -= real;
	};
	if (get.skillCount("zc_taikang", player) <= 1) {
		spend(3, foes);
		spend(2, foes);
		spend(1, foes);
	}
	spend(0, marks);
	return counts;
}

const others = player => current => current !== player && canAffect(player, current);

/** 依次执行选好的效果，num 是投进去的标记数 */
async function runEffect(player, index, num) {
	switch (index) {
		case 0:
			await drawFromPile(player, num);
			await player.recover(num);
			addJin(player, num);
			break;
		case 1:
			for (const target of await chooseVictims(player, `平吴：选择至多${get.cnNumber(num)}名角色，各造成3点雷电伤害`, num, others(player))) {
				player.line(target, "thunder");
				await trueDamage(target, { num: 3, source: player, nature: "thunder" });
			}
			break;
		case 2:
			for (const target of await chooseVictims(player, `占田：选择至多${get.cnNumber(num)}名角色，获得其所有牌和标记`, num, others(player))) {
				player.line(target, "green");
				await takeEverything(player, target);
				syncJin(player);
			}
			break;
		case 3:
			for (const target of await chooseVictims(player, `罢兵：选择至多${get.cnNumber(num)}名角色，失去所有技能`, num, current => others(player)(current) && !owns(current, "zc_taikang_ban"))) {
				player.line(target, "fire");
				target.addSkill("zc_taikang_ban");
				target.storage.zc_taikang_ban = player;
				game.log(target, "失去了所有技能，直到", player, "主动解除");
			}
			break;
		case 4:
			for (const target of await chooseVictims(player, `削藩：选择至多${get.cnNumber(num)}名角色，翻面、横置并弃置所有牌`, num, others(player))) {
				player.line(target, "fire");
				await turnAndLink(target, player);
				await discardAll(target, player);
			}
			break;
		case 5:
			for (let i = 0; i < num; i++) {
				const [target] = await chooseVictims(
					player,
					`巡狩：选择一名角色，与其交换座位（还可移动${num - i}次）`,
					1,
					current => current !== player,
					() => 0
				);
				if (!target) {
					break;
				}
				game.broadcastAll((a, b) => game.swapSeat(a, b), player, target);
				await game.delay();
			}
			break;
		case 6:
			for (let i = 0; i < num; i++) {
				for (const target of game.filterPlayer(others(player)).sortBySeat(player)) {
					const { bool, cards } = target.countCards("he")
						? await target
								.chooseCard({
									position: "he",
									prompt: `课调：交给${get.translation(player)}一张牌，否则失去1点体力和一个技能`,
								})
								.set("ai", card => 9 - get.value(card))
								.forResult()
						: { bool: false };
					if (bool) {
						await target.give(cards, player);
						continue;
					}
					const next = target.loseHp();
					next.zc_by = player;
					await next;
					await stripOneSkill(target, target, player);
				}
			}
			break;
		case 7:
			player.addSkill("zc_unstoppable");
			player.addMark("zc_unstoppable", num, false);
			break;
	}
}

export const character = {
	zc_simayan: {
		sex: "male",
		group: "jin",
		hp: 5,
		skills: ["zc_shoushan", "zc_taikang", "zc_fengwang", "zc_chuanzuo"],
		img: `extension/${EXT}/image/character/zc_simayan.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_simayan.mp3`],
		// 开局第五个回合就能凑齐 20 枚“晋”：只让玩家自己点，电脑不会随机到
		isAiForbidden: true,
	},
	zc_simazhong: {
		sex: "male",
		group: "jin",
		hp: 3,
		skills: ["zc_chiyu"],
		img: `extension/${EXT}/image/character/zc_simazhong.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_simazhong.mp3`],
		isUnseen: true,
	},
};

export const characterTitle = {
	zc_simayan: "太康定鼎",
	zc_simazhong: "何不食糜",
};

export const characterIntro = {
	zc_simayan: "晋武帝司马炎，字安世，河内温县人。受魏禅而立晋，平东吴而一天下，开太康之治；大封宗室为王，也为身后之乱埋下伏笔。（自创武将）",
	zc_simazhong: "晋惠帝司马衷，字正度，武帝次子。天下荒乱、百姓饿死，帝曰：“何不食肉糜？”（自创武将，由威司马炎的【传祚】换上）",
};

export const skill = {
	zc_jin: {
		charlotte: true,
		marktext: "晋",
		intro: {
			name: "晋",
			content: `共有#枚“晋”（自己的回合结束时达到${WIN_AT}枚，直接获得游戏胜利）`,
		},
	},

	// 受禅
	zc_shoushan: {
		audio: SKILL_AUDIO,
		persevereSkill: true,
		trigger: { global: "phaseBefore", player: "enterGame" },
		forced: true,
		priority: 20,
		filter(event) {
			return event.name !== "phase" || game.phaseNumber === 0;
		},
		async content(event, trigger, player) {
			addJin(player, 10);
		},
		global: "zc_shoushan_rule",
		group: [...SHIELD, "zc_shoushan_gain", "zc_shoushan_skip", "zc_shoushan_more", "zc_shoushan_win"],
		ai: {
			threaten: 5,
		},
		subSkill: {
			gain: {
				trigger: { global: "phaseEnd" },
				persevereSkill: true,
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					addJin(player, 2);
				},
			},
			skip: {
				trigger: { player: ["phaseJudgeBefore", "phaseDrawBefore", "phaseDiscardBefore"] },
				persevereSkill: true,
				forced: true,
				popup: false,
				filter(event, player) {
					return player.countMark(JIN) >= (event.name === "phaseDiscard" ? 5 : 10);
				},
				async content(event, trigger, player) {
					game.log(player, "跳过了", `#y${get.translation(trigger.name)}`);
					trigger.cancel();
				},
			},
			more: {
				trigger: { player: "phaseUseAfter" },
				persevereSkill: true,
				forced: true,
				filter(event, player) {
					return player.countMark(JIN) >= 15 && !event._extraPhaseReason && event.getParent("phase", true)?.phaseList;
				},
				async content(event, trigger, player) {
					const phase = trigger.getParent("phase");
					phase.phaseList.splice(phase.num + 1, 0, "phaseUse|zc_shoushan");
				},
			},
			// 标记满了不会立刻获胜，要打完自己的回合（返还的标记也算在内）
			win: {
				trigger: { player: "phaseAfter" },
				persevereSkill: true,
				charlotte: true,
				forced: true,
				popup: false,
				filter(event, player) {
					return player.countMark(JIN) >= WIN_AT;
				},
				async content(event, trigger, player) {
					await declareVictory(player, "天命归晋");
				},
			},
			rule: {
				persevereSkill: true,
				charlotte: true,
				mod: {
					maxHandcard(player, num) {
						if (underRule(player)) {
							return num + (isJin(player) ? 5 : -7);
						}
					},
					cardUsable(card, player) {
						if (isJin(player) && underRule(player)) {
							return Infinity;
						}
					},
					cardEnabled(card, player) {
						if (isJin(player) || _status.currentPhase !== player) {
							return;
						}
						const phase = get.event().getParent("phaseUse", true, true);
						if (phase?.player === player && underRule(player) && player.getHistory("useCard", evt => evt.getParent("phaseUse") === phase).length) {
							return false;
						}
					},
				},
				trigger: { player: "phaseDrawBegin2" },
				forced: true,
				popup: false,
				filter(event, player) {
					return !event.numFixed && underRule(player);
				},
				async content(event, trigger, player) {
					trigger.num = Math.max(0, trigger.num + (isJin(player) ? 2 : -2));
				},
			},
		},
	},

	// 太康
	zc_taikang: {
		audio: SKILL_AUDIO,
		persevereSkill: true,
		enable: "phaseUse",
		usable: 5,
		filter(event, player) {
			return player.countMark(JIN) > 0;
		},
		prompt: "把“晋”分给要执行的效果，投几枚 X 就是几",
		async content(event, trigger, player) {
			const counts = await chooseAllotment(player, {
				effects: EFFECTS,
				marks: player.countMark(JIN),
				title: "太康",
				hint: "投几枚“晋”，这一项的 X 就是几；本回合结束时全部返还",
				markName: "晋",
				kind: "jin",
				ai: marks => allotForAi(player, marks),
			});
			if (!counts) {
				// 没选就不算发动过
				const used = player.getStat().skill;
				used.zc_taikang = Math.max(0, (used.zc_taikang || 0) - 1);
				if (!event.isMine()) {
					event.getParent("phaseUse").skipped = true;
				}
				return;
			}
			const cost = counts.reduce((sum, num) => sum + num, 0);
			spendJin(player, cost);
			player.storage.zc_taikang_back = (player.storage.zc_taikang_back || 0) + cost;
			player.addSkill("zc_taikang_back");
			for (const [index, num] of counts.entries()) {
				if (num && player.isIn() && !_status.over) {
					game.log(player, "发动", `#y${EFFECTS[index].name}`);
					await runEffect(player, index, num);
				}
			}
		},
		group: "zc_taikang_release",
		ai: {
			order: 11,
			result: { player: 1 },
			threaten: 5,
		},
		subSkill: {
			back: {
				charlotte: true,
				trigger: { global: "phaseEnd" },
				forced: true,
				popup: false,
				lastDo: true,
				async content(event, trigger, player) {
					const num = player.storage.zc_taikang_back;
					delete player.storage.zc_taikang_back;
					player.removeSkill("zc_taikang_back");
					game.log(player, `返还了${get.cnNumber(num)}枚“晋”`);
					addJin(player, num);
				},
			},
			ban: {
				charlotte: true,
				init(player, skill) {
					player.addSkillBlocker(skill);
					player.addTip(skill, "技能失效");
				},
				onremove(player, skill) {
					player.removeSkillBlocker(skill);
					player.removeTip(skill);
					delete player.storage[skill];
				},
				skillBlocker(skill, player) {
					return lib.skill.zc_silence.skillBlocker(skill, player);
				},
				mark: true,
				marktext: "罢",
				intro: {
					name: "太康",
					content(storage) {
						return `失去所有技能，直到${get.translation(storage)}主动解除`;
					},
				},
			},
			release: {
				persevereSkill: true,
				enable: "phaseUse",
				filter(event, player) {
					return game.hasPlayer(current => current.storage.zc_taikang_ban === player);
				},
				filterTarget(card, player, target) {
					return target.storage.zc_taikang_ban === player;
				},
				selectTarget: [1, Infinity],
				multitarget: true,
				multiline: true,
				prompt: "选择任意名角色，恢复其因【太康】失去的技能",
				async content(event, trigger, player) {
					for (const target of event.targets) {
						target.removeSkill("zc_taikang_ban");
						game.log(target, "恢复了技能");
					}
				},
				ai: {
					order: 1,
					result: {
						target(player, target) {
							return get.attitude(player, target) > 0 ? 1 : 0;
						},
					},
				},
			},
		},
	},

	// 封王
	zc_fengwang: {
		audio: SKILL_AUDIO,
		persevereSkill: true,
		limited: true,
		skillAnimation: "epic",
		animationColor: "fire",
		trigger: { player: "dying" },
		forced: true,
		priority: 50,
		derivation: ["zc_shoushan", "zc_taikang"],
		filter(event, player) {
			return player.hp <= 0;
		},
		async content(event, trigger, player) {
			player.awakenSkill("zc_fengwang");
			await player.recoverTo(player.maxHp);
			await player.draw(20);
			// 藩王和技能都安排完，再一次给足标记
			const friends = player.getFriends();
			const foes = game.filterPlayer(current => current !== player && !friends.includes(current));
			player.storage.zc_jin_pool ??= get.id();
			for (const friend of friends.sortBySeat(player)) {
				friend.storage.zc_jin_pool = player.storage.zc_jin_pool;
				friend.addSkill("zc_fanwang");
				friend.storage.zc_fanwang = player;
				await friend.addSkills(["zc_shoushan", "zc_taikang"]);
			}
			for (const foe of foes.sortBySeat(player)) {
				await stripSkills(foe, player);
			}
			addJin(player, 20);
		},
	},
	zc_fanwang: {
		charlotte: true,
		mark: true,
		marktext: "藩",
		intro: {
			name: "藩王",
			content(storage) {
				return `${get.translation(storage)}的藩王，与其共享所有“晋”`;
			},
		},
	},

	// 传祚
	zc_chuanzuo: {
		audio: SKILL_AUDIO,
		persevereSkill: true,
		trigger: { player: "dieBefore" },
		forced: true,
		forceDie: true,
		derivation: "zc_chiyu",
		filter(event, player) {
			return !event.zc_passed_on;
		},
		async content(event, trigger, player) {
			trigger.zc_passed_on = true;
			const killer = trigger.source;
			const vassals = game.filterPlayer(current => current !== player && current.storage.zc_fanwang === player);
			if (killer?.isIn() && killer !== player && canAffect(player, killer)) {
				await stripSkills(killer, player);
				killer.addSkill("zc_chuanzuo_curse");
			}
			if (vassals.length) {
				// 各得一份，从此不再共用
				const total = player.countMark(JIN);
				const each = Math.floor(total / vassals.length);
				const extra = total % vassals.length;
				for (const [index, vassal] of vassals.sortBySeat(player).entries()) {
					delete vassal.storage.zc_jin_pool;
					vassal.storage[JIN] = each + (index < extra ? 1 : 0);
					vassal.markSkill(JIN);
					await vassal.addSkills("zc_fengwang");
				}
				return;
			}
			trigger.cancel(true, null, "notrigger");
			await player.reinitCharacter("zc_simayan", "zc_simazhong");
			player.maxHp = 3;
			player.hp = 3;
			_status.dying.remove(player);
			player.update();
			player.storage.zc_chiyu = killer !== player ? killer : undefined;
			player.setMark(JIN, 10);
		},
		subSkill: {
			curse: {
				charlotte: true,
				init(player, skill) {
					player.addTip(skill, "传祚");
				},
				onremove(player, skill) {
					player.removeTip(skill);
				},
				mark: true,
				marktext: "祚",
				intro: {
					name: "传祚",
					content: "不能使用、打出、弃置或获得任何牌，每回合开始时失去1点体力",
				},
				mod: {
					cardEnabled: () => false,
					cardRespondable: () => false,
					cardSavable: () => false,
					cardDiscardable: () => false,
				},
				trigger: { global: "phaseBegin", player: ["gainBefore", "drawBefore", "equipBefore"] },
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					if (event.triggername === "phaseBegin") {
						await player.loseHp();
					} else {
						trigger.cancel(true, null, "notrigger");
					}
				},
			},
		},
	},

	// 痴愚（司马衷）
	zc_chiyu: {
		audio: SKILL_AUDIO,
		locked: true,
		trigger: { player: "damageBefore" },
		forced: true,
		filter(event, player) {
			const foe = player.storage.zc_chiyu;
			return !event.zc_true && !!foe?.isIn?.() && foe !== player;
		},
		logTarget(event, player) {
			return player.storage.zc_chiyu;
		},
		async content(event, trigger, player) {
			const { num, nature, source, card, cards } = trigger;
			trigger.cancel(true, null, "notrigger");
			await player.storage.zc_chiyu.damage(source?.isIn() ? { num, nature, source, card, cards } : { num, nature, card, cards, nosource: true });
		},
		group: "zc_unstoppable",
		ai: {
			effect: {
				target(card, player, target) {
					if (get.tag(card, "damage") && player === target.storage.zc_chiyu) {
						return "zeroplayertarget";
					}
				},
			},
		},
	},
};

export const translate = {
	zc_simayan: "威司马炎",
	zc_simayan_prefix: "威",
	zc_simazhong: "司马衷",

	zc_jin: "晋",

	zc_shoushan: "受禅",
	zc_shoushan_info: "锁定技。①游戏开始时，你获得10枚“晋”；每名角色的回合结束时，你获得2枚“晋”。②你免疫所有伤害和体力流失，其他角色指定你为目标的牌和技能对你无效。③所有非晋势力角色手牌上限-7，摸牌阶段少摸两张牌，出牌阶段只能使用一张牌；所有晋势力角色手牌上限+5，摸牌阶段多摸两张牌，使用牌无次数限制。④你的“晋”不少于：5，跳过弃牌阶段；10，跳过判定和摸牌阶段；15，拥有两个出牌阶段。⑤你的回合结束时，若你的“晋”不少于20，你直接获得游戏胜利。",

	zc_taikang: "太康",
	zc_taikang_info: "出牌阶段限五次，你可以消耗任意枚“晋”，执行等量的效果（可重复选择，X为此效果被选择的次数）：1.摸X张牌，回复X点体力，获得X枚“晋”；2.对至多X名角色各造成3点雷电伤害，且不能被防止或转移；3.获得至多X名角色的所有牌和标记；4.令至多X名角色失去所有技能，直到你主动解除；5.令至多X名角色翻面并横置，然后弃置所有牌；6.你可以移动X次，每次可以移动到任意位置；7.令所有其他角色依次交给你一张牌，否则失去1点体力和一个技能；8.你使用的下X张牌不能被任何牌或技能响应。本回合结束时，你以此法消耗的“晋”全部返还。",
	zc_taikang_release: "解除",
	zc_taikang_ban: "太康",

	zc_fengwang: "封王",
	zc_fengwang_info: "限定技。当你进入濒死状态时，你回复体力至上限，摸二十张牌；所有队友成为“藩王”，与你共享所有“晋”，且获得〖受禅〗和〖太康〗；所有对手失去所有技能，直到游戏结束；然后你获得20枚“晋”。",
	zc_fanwang: "藩王",

	zc_chuanzuo: "传祚",
	zc_chuanzuo_info: "锁定技。当你死亡时，杀死你的角色失去所有技能，不能使用、打出、弃置或获得任何牌，且每回合开始时失去1点体力，直到游戏结束。然后若有“藩王”，你将所有“晋”平均分配给这些角色，其各获得〖封王〗；若没有，你不死亡，改为将武将牌替换为司马衷，并获得10枚“晋”。",
	zc_chuanzuo_curse: "传祚",

	zc_chiyu: "痴愚",
	zc_chiyu_info: "锁定技。对你造成的伤害转移给以〖传祚〗记录的杀死你的角色；你使用的牌不能被任何牌或技能响应。",

	[`#ext:${EXT}/audio/skill/zc_shoushan1`]: "天命在晋，魏祚已终！",
	[`#ext:${EXT}/audio/skill/zc_shoushan2`]: "受禅登坛，四海归心。",
	[`#ext:${EXT}/audio/skill/zc_taikang1`]: "太康之治，天下无穷人！",
	[`#ext:${EXT}/audio/skill/zc_taikang2`]: "一统三分，尽归大晋！",
	[`#ext:${EXT}/audio/skill/zc_fengwang1`]: "封建诸王，屏藩帝室！",
	[`#ext:${EXT}/audio/skill/zc_fengwang2`]: "诸王何在？随朕护国！",
	[`#ext:${EXT}/audio/skill/zc_chuanzuo1`]: "国祚绵长，自有后人！",
	[`#ext:${EXT}/audio/skill/zc_chuanzuo2`]: "弑君者，天下共诛之！",
	[`#ext:${EXT}/audio/skill/zc_chiyu1`]: "何不食肉糜？",
	[`#ext:${EXT}/audio/skill/zc_chiyu2`]: "此蛙鸣，为官乎？为私乎？",
	[`#ext:${EXT}/audio/die/zc_simayan:die`]: "朕……还没看够这太康盛世……",
	[`#ext:${EXT}/audio/die/zc_simazhong:die`]: "这饼……怎么是苦的……",
};
