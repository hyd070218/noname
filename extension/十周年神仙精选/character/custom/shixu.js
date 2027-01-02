/**
 * 魏·师祭酒·师勖（自创）：雅律在每个人的回合开始时奏曲，直谏废牌攒怨，绝响死后清算
 */
import { lib, game, get } from "noname";
import { EXT, SKILL_AUDIO, addCapped, shiftDamage, shiftValue } from "./shared.js";

const YIN = "zc_yalv";
const YIN_MAX = 4;

/** 【雅律】四个选项 */
const TUNES = {
	zheng: { name: "正声", info: "其本回合只能使用或打出你指定颜色的牌" },
	luan: { name: "乱音", info: "其本回合非锁定技失效" },
	ai: { name: "哀调", info: "你获得其一张牌" },
	ji: { name: "吉乐", info: "其摸一张牌、可多用一张【杀】，体力为全场最低则回复1点" },
};
const TUNE_KEYS = Object.keys(TUNES);

/**
 * 电脑替师勖挑曲子；不值得花“音”就返回 null
 * @param {Player} player
 * @param {Player} target
 */
function pickTune(player, target) {
	const marks = player.countMark(YIN);
	if (target === player) {
		return (player.isDamaged() && player.isMinHp()) || marks > 2 ? "ji" : null;
	}
	const att = get.attitude(player, target);
	if (att > 0) {
		return target.isDamaged() && target.isMinHp() && marks > 1 ? "ji" : null;
	}
	if (att === 0) {
		return null;
	}
	const hand = target.countCards("h");
	if (hand >= 4) {
		return "zheng";
	}
	const active = target.getSkills(null, false, false).filter(skill => lib.skill.fengyin.skillBlocker(skill, target) && lib.translate[`${skill}_info`]);
	if (hand && active.length > 1) {
		return "luan";
	}
	return target.countGainableCards(player, "he") ? "ai" : null;
}

export const character = {
	zc_shixu: {
		sex: "male",
		group: "wei",
		hp: 3,
		skills: ["zc_yalv", "zc_zhijian", "zc_juexiang"],
		img: `extension/${EXT}/image/character/zc_shixu.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_shixu.mp3`],
	},
};

export const characterTitle = {
	zc_shixu: "横槊绝音",
};

export const characterIntro = {
	zc_shixu: "师勖，魏国师祭酒，掌雅乐、正音律。一曲可定三军进退，一谏可止千钧之令；弦断之日，满座皆闻绝响。（自创武将）",
};

export const skill = {
	// 雅律
	zc_yalv: {
		audio: SKILL_AUDIO,
		trigger: { global: "phaseBegin" },
		filter(event, player) {
			return player.countMark(YIN) > 0 && event.player.isIn();
		},
		async cost(event, trigger, player) {
			const target = trigger.player;
			const tune = pickTune(player, target);
			const usable = TUNE_KEYS.filter(key => key !== "ai" || (target !== player && target.countGainableCards(player, "he") > 0));
			const { control } = await player
				.chooseControl(
					usable.map(key => TUNES[key].name),
					"cancel2"
				)
				.set(
					"choiceList",
					usable.map(key => `${TUNES[key].name}：${TUNES[key].info}`)
				)
				.set("prompt", `雅律：${target === player ? "你" : get.translation(target)}的回合，移去1枚“音”奏一曲？（现有${player.countMark(YIN)}枚）`)
				.set("ai", () => get.event().tune)
				.set("tune", tune ? TUNES[tune].name : "cancel2")
				.forResult();
			const key = TUNE_KEYS.find(id => TUNES[id].name === control);
			event.result = { bool: !!key, cost_data: key, targets: [target] };
		},
		mark: true,
		marktext: "音",
		intro: {
			name: "音",
			content: `共有#枚“音”（至多${YIN_MAX}枚）`,
		},
		async content(event, trigger, player) {
			const [target] = event.targets;
			const tune = event.cost_data;
			player.removeMark(YIN, 1);
			player.popup(TUNES[tune].name);
			game.log(player, "对", target === player ? "自己" : target, "奏响了", `#y${TUNES[tune].name}`);
			switch (tune) {
				case "zheng": {
					const { control } = await player
						.chooseControl(["red", "black"])
						.set("prompt", `正声：${get.translation(target)}本回合只能使用或打出哪种颜色的牌？`)
						.set("ai", () => (get.attitude(get.player(), get.event().target) > 0 ? "black" : "red"))
						.set("target", target)
						.forResult();
					target.storage.zc_yalv_zheng = control === "black" ? "black" : "red";
					target.addTempSkill("zc_yalv_zheng");
					break;
				}
				case "luan":
					target.addTempSkill("fengyin");
					break;
				case "ai":
					await player.gainPlayerCard({ target, position: "he", forced: true });
					break;
				case "ji":
					target.addTempSkill("zc_yalv_ji");
					await target.draw();
					if (target.isMinHp()) {
						await target.recover({ num: 1, source: player });
					}
					break;
			}
		},
		group: ["zc_yalv_start", "zc_yalv_hurt"],
		ai: {
			threaten: 2,
			maixie: true,
		},
		subSkill: {
			start: {
				audio: "zc_yalv",
				trigger: { global: "phaseBefore", player: ["enterGame", "phaseZhunbeiBegin"] },
				forced: true,
				locked: false,
				filter(event, player) {
					return player.countMark(YIN) < YIN_MAX && (event.name !== "phase" || game.phaseNumber === 0);
				},
				async content(event, trigger, player) {
					addCapped(player, YIN, event.triggername === "phaseZhunbeiBegin" ? 1 : 2, YIN_MAX);
				},
			},
			hurt: {
				trigger: { player: "damageEnd" },
				forced: true,
				locked: false,
				popup: false,
				async content(event, trigger, player) {
					addCapped(player, YIN, trigger.num, YIN_MAX);
				},
			},
			zheng: {
				charlotte: true,
				onremove: true,
				mark: true,
				marktext: "正",
				intro: {
					name: "正声",
					content(storage) {
						return `本回合只能使用或打出${get.translation(storage)}牌`;
					},
				},
				mod: {
					cardEnabled: onlyOneColor,
					cardRespondable: onlyOneColor,
					cardSavable: onlyOneColor,
				},
			},
			ji: {
				charlotte: true,
				mark: true,
				marktext: "吉",
				intro: {
					name: "吉乐",
					content: "本回合使用【杀】的次数上限+1",
				},
				mod: {
					cardUsable(card, player, num) {
						if (card.name === "sha") {
							return num + 1;
						}
					},
				},
			},
		},
	},

	// 直谏
	zc_zhijian: {
		audio: SKILL_AUDIO,
		usable: 1,
		trigger: { global: "useCardToPlayered" },
		filter(event, player) {
			return event.isFirstTarget && event.player !== player && ["basic", "trick"].includes(get.type(event.card)) && event.targets.length > 0 && !event.getParent().all_excluded && player.hasCard(card => sameColor(card, event.card, player), "he");
		},
		async cost(event, trigger, player) {
			const { card, targets } = trigger;
			// 只在这张牌对自己这边不利时才拦，越疼越舍得
			const harm = -targets.reduce((sum, target) => sum + get.effect(target, card, trigger.player, player), 0);
			event.result = await player
				.chooseToDiscard({
					position: "he",
					chooseonly: true,
					filterCard(discard, player) {
						return sameColor(discard, get.event().getTrigger().card, player);
					},
					prompt: `直谏：弃置一张${get.translation(get.color(card))}牌，令${get.translation(trigger.player)}的${get.translation(card)}无效？`,
					prompt2: `目标是${get.translation(targets)}。成功后你获得1枚“怨”，每回合限一次`,
				})
				.set("harm", harm)
				.set("ai", choice => {
					const { harm } = get.event();
					if (harm <= 1 || get.attitude(get.player(), get.event().getTrigger().player) > 0) {
						return 0;
					}
					return Math.min(8, 3 + harm) - get.value(choice);
				})
				.forResult();
			event.result.targets = [trigger.player];
		},
		async content(event, trigger, player) {
			await player.discard({ cards: event.cards });
			const use = trigger.getParent();
			use.all_excluded = true;
			use.targets.length = 0;
			game.log(trigger.card, "对所有目标无效");
			player.addMark("zc_yuan", 1);
		},
		group: "zc_zhijian_shift",
		ai: {
			threaten: 1.5,
		},
		subSkill: {
			shift: {
				audio: "zc_zhijian",
				trigger: { player: "damageBegin3" },
				filter(event, player) {
					return player.countMark("zc_yuan") > 2 && game.hasPlayer(target => target !== player);
				},
				async cost(event, trigger, player) {
					event.result = await player
						.chooseTarget({
							prompt: `直谏：移去3枚“怨”，将${trigger.num}点伤害转移给一名其他角色？`,
							filterTarget: lib.filter.notMe,
						})
						.set("ai", target => shiftValue(get.player(), target, get.event().getTrigger().num))
						.forResult();
				},
				async content(event, trigger, player) {
					player.removeMark("zc_yuan", 3);
					await shiftDamage(trigger, event.targets[0]);
				},
			},
		},
	},
	zc_yuan: {
		charlotte: true,
		marktext: "怨",
		intro: {
			name: "怨",
			content: "共有#枚“怨”",
		},
	},

	// 绝响
	zc_juexiang: {
		audio: SKILL_AUDIO,
		trigger: { player: "die" },
		forced: true,
		forceDie: true,
		skillAnimation: true,
		animationColor: "gray",
		filter(event, player) {
			return player.countMark("zc_yuan") > 0 || !!event.source?.isIn();
		},
		async content(event, trigger, player) {
			const killer = trigger.source;
			if (killer?.isIn() && killer !== player) {
				player.line(killer, "thunder");
				killer.addTempSkill("fengyin", { player: "phaseAfter" });
				await killer.loseHp();
			}
			const num = Math.min(
				player.countMark("zc_yuan"),
				game.countPlayer(target => target !== player)
			);
			if (!num) {
				return;
			}
			const result = await player
				.chooseTarget({
					prompt: `绝响：令至多${get.cnNumber(num)}名其他角色各失去1点体力`,
					selectTarget: [1, num],
					filterTarget: lib.filter.notMe,
				})
				.set("forceDie", true)
				.set("ai", target => -get.attitude(get.player(), target))
				.forResult();
			if (!result.bool) {
				return;
			}
			player.line(result.targets, "thunder");
			for (const target of result.targets.sortBySeat(player)) {
				await target.loseHp();
			}
		},
		ai: {
			threaten: 0.8,
		},
	},
};

/** 【直谏】要弃的牌：与被拦的牌颜色相同 */
function sameColor(discard, card, player) {
	return lib.filter.cardDiscardable(discard, player) && get.color(discard, player) === get.color(card);
}

/** 【正声】只留一种颜色：无色牌、另一种颜色的牌都不能用 */
function onlyOneColor(card, player) {
	const color = get.color(card, player);
	if (color !== "unsure" && color !== player.storage.zc_yalv_zheng) {
		return false;
	}
}

export const translate = {
	zc_shixu: "师勖",

	zc_yalv: "雅律",
	zc_yalv_info: "①游戏开始时，你获得2枚“音”；准备阶段或当你受到1点伤害后，你获得1枚“音”（至多拥有4枚）。②一名角色的回合开始时，你可以移去1枚“音”，选择一项：1.正声，其本回合只能使用或打出你指定颜色的牌；2.乱音，其本回合非锁定技失效；3.哀调，你获得其一张牌；4.吉乐，其摸一张牌，本回合使用【杀】的次数上限+1，若其体力值为全场最低，其回复1点体力。",
	zc_yalv_zheng: "正声",
	zc_yalv_ji: "吉乐",

	zc_zhijian: "直谏",
	zc_zhijian_info: "①每回合限一次，当其他角色使用基本牌或普通锦囊牌指定目标后，你可以弃置一张与之颜色相同的牌，令此牌无效，然后你获得1枚“怨”。②当你受到伤害时，你可以移去3枚“怨”，将此伤害转移给一名其他角色。",
	zc_zhijian_shift: "直谏",
	zc_yuan: "怨",

	zc_juexiang: "绝响",
	zc_juexiang_info: "锁定技。当你死亡时，杀死你的角色失去1点体力，且非锁定技失效直到其下个回合结束；然后你可以令至多X名其他角色各失去1点体力（X为你的“怨”数）。",
	zc_unstoppable: "不可响应",

	[`#ext:${EXT}/audio/skill/zc_yalv1`]: "宫商既定，进退由我！",
	[`#ext:${EXT}/audio/skill/zc_yalv2`]: "此曲一起，满座皆听。",
	[`#ext:${EXT}/audio/skill/zc_zhijian1`]: "此令不可行！",
	[`#ext:${EXT}/audio/skill/zc_zhijian2`]: "臣，冒死直谏！",
	[`#ext:${EXT}/audio/skill/zc_juexiang1`]: "弦断之日，便是诸君绝命之时！",
	[`#ext:${EXT}/audio/skill/zc_juexiang2`]: "广陵已散，绝响犹存！",
	[`#ext:${EXT}/audio/die/zc_shixu:die`]: "曲终……人散……",
};
