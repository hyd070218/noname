/**
 * 魏·师祭酒·师勖（自创）：雅律控全场每个回合，直谏废牌攒怨，绝响死后清算
 */
import { lib, game, ui, get } from "noname";
import { EXT, SKILL_AUDIO, canAffect, stripOneSkill } from "./shared.js";

/** 【雅律】四个选项 */
const TUNES = {
	zheng: { name: "正声", info: "其本回合只能使用或打出一种颜色的牌，且摸牌阶段少摸一张牌" },
	luan: { name: "乱音", info: "其本回合所有技能失效，且不能响应任何牌" },
	ai: { name: "哀调", info: "你获得其所有手牌和装备区的牌，其本回合不能弃牌" },
	ji: { name: "吉乐", info: "其回复2点体力，摸三张牌，且本回合使用牌无次数限制" },
};
const TUNE_KEYS = Object.keys(TUNES);

/** 电脑替师勖挑曲子 */
function pickTune(player, target) {
	if (target === player || get.attitude(player, target) > 0) {
		return "ji";
	}
	const cards = target.countCards("he");
	if (cards >= 3 || (cards && player.countCards("h") < 2)) {
		return "ai";
	}
	return target.hp <= 2 ? "luan" : "zheng";
}

/** 使用者在自己的出牌阶段主动用牌，不算响应 */
function isResponding(player) {
	const evt = get.event();
	const ask = evt.name === "chooseToUse" ? evt : evt.getParent("chooseToUse", true);
	return ask?.player === player && ask.type !== "phase";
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
		forced: true,
		filter(event, player) {
			return player.countMark("zc_yalv") > 0 && event.player.isIn();
		},
		logTarget: "player",
		mark: true,
		marktext: "音",
		intro: {
			name: "音",
			content: "共有#枚“音”",
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			player.removeMark("zc_yalv", 1);
			const { index } = await player
				.chooseControl(TUNE_KEYS.map(key => TUNES[key].name))
				.set(
					"choiceList",
					TUNE_KEYS.map(key => `${TUNES[key].name}：${TUNES[key].info}`)
				)
				.set("prompt", `雅律：${target === player ? "你" : get.translation(target)}的回合，奏哪一曲？`)
				.set("ai", () => get.event().tune)
				.set("tune", TUNE_KEYS.indexOf(pickTune(player, target)))
				.forResult();
			const tune = TUNE_KEYS[index] ?? "zheng";
			player.popup(TUNES[tune].name);
			game.log(player, "对", target === player ? "自己" : target, "奏响了", `#y${TUNES[tune].name}`);
			if (!canAffect(player, target)) {
				return;
			}
			switch (tune) {
				case "zheng": {
					const { control } = await player
						.chooseControl(["red", "black"])
						.set("prompt", `正声：${get.translation(target)}本回合只能使用或打出哪种颜色的牌？`)
						.set("ai", () => "red")
						.forResult();
					target.storage.zc_yalv_zheng = control === "black" ? "black" : "red";
					target.addTempSkill("zc_yalv_zheng");
					break;
				}
				case "luan":
					target.addTempSkill("zc_yalv_luan");
					break;
				case "ai": {
					const cards = target.getCards("he");
					if (target !== player && cards.length) {
						await player.gain({ cards, source: target, animate: "giveAuto", bySelf: true });
					}
					target.addTempSkill("zc_yalv_ai");
					break;
				}
				case "ji":
					target.addTempSkill("zc_yalv_ji");
					await target.recover({ num: 2, source: player });
					await target.draw(3);
					break;
			}
		},
		group: ["zc_yalv_start", "zc_yalv_hurt", "zc_yalv_death"],
		ai: {
			threaten: 3,
			maixie: true,
		},
		subSkill: {
			start: {
				audio: "zc_yalv",
				trigger: { global: "phaseBefore", player: "enterGame" },
				forced: true,
				locked: true,
				filter(event) {
					return event.name !== "phase" || game.phaseNumber === 0;
				},
				async content(event, trigger, player) {
					player.addMark("zc_yalv", 3);
				},
			},
			hurt: {
				trigger: { player: "changeHpAfter" },
				forced: true,
				popup: false,
				filter(event) {
					return event.num < 0;
				},
				async content(event, trigger, player) {
					player.addMark("zc_yalv", -2 * trigger.num);
				},
			},
			death: {
				trigger: { global: "dieAfter" },
				forced: true,
				popup: false,
				filter(event, player) {
					return event.player !== player;
				},
				async content(event, trigger, player) {
					player.addMark("zc_yalv", 3);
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
						return `本回合只能使用或打出${get.translation(storage)}牌，摸牌阶段少摸一张牌`;
					},
				},
				mod: {
					cardEnabled: onlyOneColor,
					cardRespondable: onlyOneColor,
					cardSavable: onlyOneColor,
				},
				trigger: { player: "phaseDrawBegin2" },
				forced: true,
				popup: false,
				filter(event) {
					return !event.numFixed && event.num > 0;
				},
				async content(event, trigger, player) {
					trigger.num--;
				},
			},
			luan: {
				charlotte: true,
				init(player, skill) {
					player.addSkillBlocker(skill);
					player.addTip(skill, "乱音");
				},
				onremove(player, skill) {
					player.removeSkillBlocker(skill);
					player.removeTip(skill);
				},
				skillBlocker(skill) {
					const info = lib.skill[skill];
					return !!info && !info.charlotte && !info.persevereSkill;
				},
				mark: true,
				marktext: "乱",
				intro: {
					name: "乱音",
					content: "本回合所有技能失效，且不能响应任何牌",
				},
				mod: {
					cardEnabled(card, player) {
						if (isResponding(player)) {
							return false;
						}
					},
					cardRespondable() {
						return false;
					},
				},
				trigger: { global: "useCard" },
				forced: true,
				popup: false,
				firstDo: true,
				async content(event, trigger, player) {
					trigger.directHit.add(player);
				},
			},
			ai: {
				charlotte: true,
				mark: true,
				marktext: "哀",
				intro: {
					name: "哀调",
					content: "本回合不能弃牌",
				},
				mod: {
					cardDiscardable() {
						return false;
					},
					maxHandcardFinal() {
						return Infinity;
					},
				},
			},
			ji: {
				charlotte: true,
				mark: true,
				marktext: "吉",
				intro: {
					name: "吉乐",
					content: "本回合使用牌无次数限制",
				},
				mod: {
					cardUsable() {
						return Infinity;
					},
				},
			},
		},
	},

	// 直谏
	zc_zhijian: {
		audio: SKILL_AUDIO,
		trigger: { global: "useCardToPlayered" },
		filter(event, player) {
			return event.isFirstTarget && event.player !== player && event.targets.length > 0 && !event.getParent().all_excluded && player.countDiscardableCards(player, "he") > 0;
		},
		async cost(event, trigger, player) {
			const { card, targets } = trigger;
			// 只在这张牌对自己这边不利时才拦，越疼越舍得
			const harm = -targets.reduce((sum, target) => sum + get.effect(target, card, trigger.player, player), 0);
			event.result = await player
				.chooseToDiscard({
					selectCard: [1, Infinity],
					position: "he",
					chooseonly: true,
					allowChooseAll: true,
					prompt: `直谏：弃置任意张牌，令${get.translation(trigger.player)}的【${get.translation(card)}】无效？`,
					prompt2: `目标是${get.translation(targets)}。弃几张，就获得几枚“怨”`,
				})
				.set("harm", harm)
				.set("ai", choice => {
					const { harm } = get.event();
					if (ui.selected.cards.length || harm <= 1 || get.attitude(get.player(), get.event().getTrigger().player) > 0) {
						return 0;
					}
					return Math.min(8, 3 + harm) - get.value(choice);
				})
				.forResult();
			event.result.targets = [trigger.player];
		},
		async content(event, trigger, player) {
			const { cards } = event;
			await player.discard({ cards });
			const use = trigger.getParent();
			use.all_excluded = true;
			use.targets.length = 0;
			game.log(trigger.card, "对所有目标无效");
			player.addMark("zc_yuan", cards.length);
			player.addTempSkill("zc_zhijian_shift");
		},
		ai: {
			threaten: 2,
		},
		subSkill: {
			// 本回合发动过直谏，受到的伤害可以转给别人
			shift: {
				audio: "zc_zhijian",
				charlotte: true,
				mark: true,
				marktext: "谏",
				intro: {
					name: "直谏",
					content: "本回合受到伤害时，可以转移给一名其他角色，并令其失去一个技能",
				},
				trigger: { player: "damageBegin3" },
				filter(event, player) {
					return game.hasPlayer(target => target !== player && canAffect(player, target));
				},
				async cost(event, trigger, player) {
					event.result = await player
						.chooseTarget({
							prompt: `直谏：将${trigger.num}点伤害转移给一名其他角色？`,
							prompt2: "其还会失去一个技能，直到游戏结束",
							filterTarget(card, player, target) {
								return target !== player && canAffect(player, target);
							},
						})
						.set("ai", target => -get.attitude(get.player(), target) + (target.hp <= get.event().getTrigger().num ? 2 : 0))
						.forResult();
				},
				async content(event, trigger, player) {
					const [target] = event.targets;
					const { num, nature, source, card, cards } = trigger;
					trigger.cancel();
					await target.damage(source ? { num, nature, source, card, cards } : { num, nature, card, cards, nosource: true });
					await stripOneSkill(player, target, player);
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
		trigger: { player: "dieBegin" },
		forced: true,
		forceDie: true,
		skillAnimation: true,
		animationColor: "gray",
		filter(event, player) {
			return player.countMark("zc_yuan") > 0 || !!event.source;
		},
		logTarget(event, player) {
			return game.filterPlayer(current => current !== player && canAffect(player, current)).sortBySeat(player);
		},
		async content(event, trigger, player) {
			const num = player.countMark("zc_yuan");
			const killer = trigger.source;
			const targets = game.filterPlayer(current => current !== player && canAffect(player, current)).sortBySeat(player);
			for (const target of targets) {
				const got = num + (target === killer ? 3 : 0);
				if (got > 0) {
					target.addMark("zc_yuan", got);
				}
			}
			if (killer && targets.includes(killer)) {
				killer.addSkill("zc_juexiang_ban");
			}
			await game.delay();
			for (const target of targets) {
				const hate = target.countMark("zc_yuan");
				if (!target.isIn() || !hate) {
					continue;
				}
				if (hate >= 3) {
					target.addSkill("zc_silence");
				}
				// 五枚以上直接濒死：体力再高也一次扣到底
				const next = target.loseHp(hate >= 5 ? Math.max(hate, target.hp) : hate);
				next.zc_by = player;
				await next;
			}
		},
		ai: {
			threaten: 0.6,
		},
		subSkill: {
			ban: {
				charlotte: true,
				mark: true,
				marktext: "绝",
				intro: {
					name: "绝响",
					content: "不能使用【桃】和【酒】自救",
				},
				mod: {
					cardSavable(card, player, target) {
						if (target === player && ["tao", "jiu"].includes(get.name(card, player))) {
							return false;
						}
					},
				},
			},
		},
	},
};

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
	zc_yalv_info: "锁定技。①游戏开始时，你获得3枚“音”。②每名角色的回合开始时，你移去1枚“音”，选择一项：1.正声：其本回合只能使用或打出一种颜色的牌，且摸牌阶段少摸一张牌；2.乱音：其本回合所有技能失效，且不能响应任何牌；3.哀调：你获得其所有手牌和装备区的牌，然后其本回合不能弃牌；4.吉乐：其回复2点体力，摸三张牌，且本回合使用牌无次数限制。③当你失去1点体力时，你获得2枚“音”；当一名角色死亡时，你获得3枚“音”。",
	zc_yalv_zheng: "正声",
	zc_yalv_luan: "乱音",
	zc_yalv_ai: "哀调",
	zc_yalv_ji: "吉乐",

	zc_zhijian: "直谏",
	zc_zhijian_info: "当一名其他角色使用牌指定目标后，你可以弃置任意张牌，令此牌对所有目标无效，然后你获得等量的“怨”。你发动过〖直谏〗的回合内，当你受到伤害时，你可以将此伤害转移给一名其他角色，并令其失去一个技能直到游戏结束。",
	zc_zhijian_shift: "直谏",
	zc_yuan: "怨",

	zc_juexiang: "绝响",
	zc_juexiang_info: "锁定技。当你死亡时，你令所有其他角色获得与你等量的“怨”，杀死你的角色额外获得3枚“怨”，且不能使用【桃】和【酒】自救。然后这些角色依次：每有1枚“怨”，失去1点体力；“怨”不少于3，所有武将技能永久失效；“怨”不少于5，直接进入濒死状态。",
	zc_juexiang_ban: "绝响",
	zc_silence: "技能失效",
	zc_unstoppable: "不可响应",

	[`#ext:${EXT}/audio/skill/zc_yalv1`]: "宫商既定，进退由我！",
	[`#ext:${EXT}/audio/skill/zc_yalv2`]: "此曲一起，满座皆听。",
	[`#ext:${EXT}/audio/skill/zc_zhijian1`]: "此令不可行！",
	[`#ext:${EXT}/audio/skill/zc_zhijian2`]: "臣，冒死直谏！",
	[`#ext:${EXT}/audio/skill/zc_juexiang1`]: "弦断之日，便是诸君绝命之时！",
	[`#ext:${EXT}/audio/skill/zc_juexiang2`]: "广陵已散，绝响犹存！",
	[`#ext:${EXT}/audio/die/zc_shixu:die`]: "曲终……人散……",
};
