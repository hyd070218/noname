/**
 * 晋·威·司马炎（自创）与他死后换上的司马衷
 *
 * “晋”是一份资源、三种用处：存着过门槛（受禅②）、挨打时花掉减伤（受禅③）、出牌阶段换效果（太康）。
 */
import { lib, game, get, _status } from "noname";
import { EXT, SKILL_AUDIO, addCapped, makeUnstoppable, notSelf, shiftDamage } from "./shared.js";
import { chooseAllotment, chooseVictims, costOf } from "./allot.js";

const JIN = "zc_jin";
const JIN_MAX = 10;

const addJin = (player, num) => addCapped(player, JIN, num, JIN_MAX);

/* ---------------- 太康 ---------------- */

/** @param {Player} player */
function effectsOf(player) {
	const max = game.countPlayer(notSelf(player));
	return [
		{ name: "丰年", cost: 1, text: x => `摸${x}张牌` },
		{ name: "占田", cost: 1, max, text: x => `获得至多${x}名角色各一张牌` },
		{ name: "太平", cost: 1, text: x => `本回合你使用的下${x}张牌无距离和次数限制，且不能被响应` },
		{ name: "平吴", cost: 2, max, text: x => `对至多${x}名角色各造成1点雷电伤害` },
		{ name: "罢兵", cost: 2, max, text: x => `令至多${x}名角色非锁定技失效，直到其下个回合结束` },
		{ name: "课调", cost: 3, max: 1, text: () => "手牌数不小于你的其他角色依次交给你一张牌，否则失去1点体力" },
	];
}

const RICH = player => target => target !== player && target.countCards("h") >= player.countCards("h");

/** 电脑的分法：能收尾就放雷，再从敌人手里拿牌，余下的摸牌；残血时留两枚挡刀 */
function allotForAi(player, effects, marks) {
	const foes = game.filterPlayer(current => get.attitude(player, current) < 0);
	const counts = effects.map(() => 0);
	let rest = marks - (player.hp <= 2 && marks > 3 ? 2 : 0);
	const spend = (index, num) => {
		const real = Math.min(num, effects[index].max ?? Infinity, Math.floor(rest / effects[index].cost));
		counts[index] += real;
		rest -= real * effects[index].cost;
	};
	spend(3, foes.filter(target => target.hp <= 1).length);
	const rich = game.filterPlayer(RICH(player));
	if (rich.length > 2 && rich.every(target => get.attitude(player, target) <= 0)) {
		spend(5, 1);
	}
	spend(1, foes.filter(target => target.countGainableCards(player, "he")).length);
	spend(3, foes.length);
	spend(0, rest);
	return costOf(effects, counts) ? counts : null;
}

/** 依次执行选好的效果，num 是选了几次 */
async function runEffect(player, index, num) {
	const word = get.cnNumber(num);
	const others = notSelf(player);
	switch (index) {
		case 0:
			await player.draw(num);
			break;
		case 1:
			for (const target of await chooseVictims(player, `占田：获得至多${word}名角色各一张牌`, num, target => others(target) && target.countGainableCards(player, "he") > 0)) {
				player.line(target, "green");
				await player.gainPlayerCard({ target, position: "he", forced: true });
			}
			break;
		case 2:
			makeUnstoppable(player, num);
			break;
		case 3:
			for (const target of await chooseVictims(player, `平吴：对至多${word}名角色各造成1点雷电伤害`, num, others, target => get.damageEffect(target, player, player, "thunder"))) {
				player.line(target, "thunder");
				await target.damage({ num: 1, source: player, nature: "thunder" });
			}
			break;
		case 4:
			for (const target of await chooseVictims(player, `罢兵：令至多${word}名角色非锁定技失效`, num, others)) {
				player.line(target, "fire");
				target.addTempSkill("fengyin", { player: "phaseAfter" });
			}
			break;
		case 5:
			for (const target of game.filterPlayer(RICH(player)).sortBySeat(player)) {
				if (!target.isIn()) {
					continue;
				}
				player.line(target, "green");
				const { bool, cards } = target.countCards("he")
					? await target
							.chooseCard({
								position: "he",
								prompt: `课调：交给${get.translation(player)}一张牌，否则失去1点体力`,
							})
							.set("ai", card => 9 - get.value(card))
							.forResult()
					: { bool: false };
				if (bool) {
					await target.give(cards, player);
				} else {
					await target.loseHp();
				}
			}
			break;
	}
}

export const character = {
	zc_simayan: {
		sex: "male",
		group: "jin",
		hp: 4,
		skills: ["zc_shoushan", "zc_taikang", "zc_fengwang", "zc_chuanzuo"],
		img: `extension/${EXT}/image/character/zc_simayan.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_simayan.mp3`],
	},
	zc_simazhong: {
		sex: "male",
		group: "jin",
		hp: 2,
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
			content: `共有#枚“晋”（至多${JIN_MAX}枚）`,
		},
	},

	// 受禅
	zc_shoushan: {
		audio: SKILL_AUDIO,
		trigger: { global: "phaseBefore", player: ["enterGame", "phaseZhunbeiBegin"] },
		forced: true,
		locked: false,
		filter(event, player) {
			return player.countMark(JIN) < JIN_MAX && (event.name !== "phase" || game.phaseNumber === 0);
		},
		async content(event, trigger, player) {
			addJin(player, event.triggername === "phaseZhunbeiBegin" ? 2 : 3);
		},
		mod: {
			maxHandcard(player, num) {
				if (player.countMark(JIN) >= 3) {
					return num + 3;
				}
			},
			cardUsable(card, player, num) {
				if (card.name === "sha" && player.countMark(JIN) >= 8) {
					return num + 1;
				}
			},
		},
		group: ["zc_shoushan_draw", "zc_shoushan_guard"],
		ai: {
			threaten: 2,
		},
		subSkill: {
			draw: {
				trigger: { player: "phaseDrawBegin2" },
				forced: true,
				locked: false,
				popup: false,
				filter(event, player) {
					return !event.numFixed && player.countMark(JIN) >= 5;
				},
				async content(event, trigger, player) {
					trigger.num++;
				},
			},
			guard: {
				audio: "zc_shoushan",
				trigger: { player: "damageBegin4" },
				usable: 1,
				filter(event, player) {
					return event.num > 0 && player.countMark(JIN) > 1;
				},
				check: () => true,
				prompt2(event, player) {
					return `移去2枚“晋”，令此伤害-1（现有${player.countMark(JIN)}枚）`;
				},
				async content(event, trigger, player) {
					player.removeMark(JIN, 2);
					trigger.num--;
				},
			},
		},
	},

	// 太康
	zc_taikang: {
		audio: SKILL_AUDIO,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return player.countMark(JIN) > 0;
		},
		prompt: "消耗任意枚“晋”，选择任意项效果",
		async content(event, trigger, player) {
			const effects = effectsOf(player);
			const counts = await chooseAllotment(player, {
				effects,
				marks: player.countMark(JIN),
				title: "太康",
				hint: "同一项可以选多次，选几次 X 就是几；每回合限一次",
				markName: "晋",
				kind: "jin",
				ai: marks => allotForAi(player, effects, marks),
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
			player.removeMark(JIN, costOf(effects, counts));
			for (const [index, num] of counts.entries()) {
				if (num && player.isIn() && !_status.over) {
					game.log(player, "发动", `#y${effects[index].name}`);
					await runEffect(player, index, num);
				}
			}
		},
		ai: {
			order: 11,
			result: { player: 1 },
			threaten: 2,
		},
	},

	// 封王
	zc_fengwang: {
		audio: SKILL_AUDIO,
		limited: true,
		skillAnimation: "epic",
		animationColor: "fire",
		trigger: { player: "dying" },
		filter(event, player) {
			return player.hp <= 0;
		},
		check: () => true,
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			await player.recoverTo(2);
			const result = await player
				.chooseTarget({
					prompt: "封王：令至多两名其他角色成为“藩王”",
					prompt2: "藩王摸牌阶段多摸一张牌；其回合结束时，你获得1枚“晋”",
					selectTarget: [1, 2],
					filterTarget: lib.filter.notMe,
				})
				.set("ai", target => get.attitude(get.player(), target))
				.forResult();
			if (!result.bool) {
				return;
			}
			player.line(result.targets, "fire");
			for (const target of result.targets.sortBySeat(player)) {
				target.addSkill("zc_fanwang");
				target.storage.zc_fanwang = player;
				target.markSkill("zc_fanwang");
				game.log(target, "成为", player, "的藩王");
			}
		},
	},
	zc_fanwang: {
		charlotte: true,
		mark: true,
		marktext: "藩",
		intro: {
			name: "藩王",
			content(storage) {
				return `摸牌阶段多摸一张牌；回合结束时，${get.translation(storage)}获得1枚“晋”`;
			},
		},
		trigger: { player: ["phaseDrawBegin2", "phaseEnd"] },
		forced: true,
		popup: false,
		filter(event, player) {
			return event.name === "phaseDraw" ? !event.numFixed : !!player.storage.zc_fanwang?.isIn?.() && player.storage.zc_fanwang.countMark(JIN) < JIN_MAX;
		},
		async content(event, trigger, player) {
			if (trigger.name === "phaseDraw") {
				trigger.num++;
			} else {
				addJin(player.storage.zc_fanwang, 1);
			}
		},
	},

	// 传祚
	zc_chuanzuo: {
		audio: SKILL_AUDIO,
		trigger: { player: "dieBefore" },
		forced: true,
		forceDie: true,
		derivation: "zc_chiyu",
		filter(event, player) {
			return !event.zc_chuanzuo;
		},
		async content(event, trigger, player) {
			trigger.zc_chuanzuo = true;
			const killer = trigger.source;
			if (killer?.isIn() && killer !== player && killer.countDiscardableCards(killer, "he")) {
				player.line(killer, "fire");
				await killer.chooseToDiscard({ selectCard: 2, position: "he", forced: true, prompt: "传祚：弃置两张牌" });
			}
			const vassals = game.filterPlayer(current => current !== player && current.storage.zc_fanwang === player);
			if (vassals.length) {
				for (const vassal of vassals.sortBySeat(player)) {
					await vassal.draw(2);
				}
				return;
			}
			trigger.cancel(true, null, "notrigger");
			await player.discard({ cards: player.getCards("hej") });
			await player.reinitCharacter("zc_simayan", "zc_simazhong");
			player.maxHp = 2;
			player.hp = 2;
			_status.dying.remove(player);
			player.clearMark(JIN, false);
			player.update();
			player.storage.zc_chiyu = killer !== player ? killer : undefined;
			await player.draw(2);
		},
	},

	// 痴愚（司马衷）
	zc_chiyu: {
		audio: SKILL_AUDIO,
		trigger: { player: "useCard" },
		forced: true,
		popup: false,
		async content(event, trigger, player) {
			trigger.directHit.addArray(game.players);
		},
		group: "zc_chiyu_shift",
		subSkill: {
			shift: {
				audio: "zc_chiyu",
				round: 1,
				trigger: { player: "damageBegin3" },
				forced: true,
				filter(event, player) {
					return !!player.storage.zc_chiyu?.isIn?.();
				},
				logTarget(event, player) {
					return player.storage.zc_chiyu;
				},
				async content(event, trigger, player) {
					await shiftDamage(trigger, player.storage.zc_chiyu);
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
	zc_shoushan_info: "①游戏开始时，你获得3枚“晋”；准备阶段，你获得2枚“晋”（至多拥有10枚）。②若你的“晋”不少于：3，你的手牌上限+3；5，你于摸牌阶段多摸一张牌；8，你使用【杀】的次数上限+1。③每回合限一次，当你受到伤害时，你可以移去2枚“晋”，令此伤害-1。",

	zc_taikang: "太康",
	zc_taikang_info: "出牌阶段限一次，你可以消耗任意枚“晋”，选择任意项（可重复选择，X为此项被选择的次数）：消耗1枚，1.摸X张牌，2.获得至多X名其他角色各一张牌，3.本回合你使用的下X张牌无距离和次数限制且不能被响应；消耗2枚，4.对至多X名其他角色各造成1点雷电伤害，5.令至多X名其他角色非锁定技失效，直到其下个回合结束；消耗3枚，6.令手牌数不小于你的其他角色依次交给你一张牌，否则失去1点体力（限一次）。",

	zc_fengwang: "封王",
	zc_fengwang_info: "限定技。当你进入濒死状态时，你可以将体力回复至2点，然后令至多两名其他角色成为“藩王”：其于摸牌阶段多摸一张牌；其回合结束时，你获得1枚“晋”。",
	zc_fanwang: "藩王",

	zc_chuanzuo: "传祚",
	zc_chuanzuo_info: "锁定技。当你死亡时，杀死你的角色弃置两张牌。然后若有存活的“藩王”，这些角色各摸两张牌；若没有，你弃置所有牌，将武将牌替换为司马衷（体力为2），然后摸两张牌。",

	zc_chiyu: "痴愚",
	zc_chiyu_info: "锁定技。①你使用的牌不能被响应。②每轮限一次，当你受到伤害时，将此伤害转移给以〖传祚〗记录的杀死你的角色。",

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
