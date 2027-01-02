/**
 * 唐·武·李世民（自创）
 *
 * 打法是“以静制动，拖垮再打”：三面镜子一挡、一捡、一补，每轮各用一次；
 * 对手的手牌多于体力要上交，少于体力要翻船，只有不多不少才安稳；等对手露出破绽再破阵。
 */
import { game, ui, get } from "noname";
import { EXT, SKILL_AUDIO, isDamageCard } from "./shared.js";
import { chooseVictims } from "./allot.js";

/** 不能反照的：要指定第二个目标，或本来就不指定角色 */
const NO_REFLECT = ["jiedao", "wuxie"];

/** 照回去的那张牌 */
const mirrored = card => ({ name: card.name, nature: card.nature, isCard: true });

export const character = {
	zc_lishimin: {
		sex: "male",
		group: "datang",
		hp: 4,
		skills: ["zc_sanjing", "zc_zaizhou", "zc_pozhen", "zc_xuanwu"],
		img: `extension/${EXT}/image/character/zc_lishimin.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_lishimin.mp3`],
	},
};

export const characterTitle = {
	zc_lishimin: "天策上将",
};

export const characterIntro = {
	zc_lishimin: "唐太宗李世民，隋末从父起兵，浅水原坚壁挫锐，虎牢关以三千五百骑破窦建德十余万众，军中作《秦王破阵乐》。武德九年玄武门之变后即位，纳魏征之谏，常以“载舟覆舟”自警，开贞观之治，四夷尊为天可汗。（自创武将）",
};

export const skill = {
	// 三镜
	zc_sanjing: {
		audio: SKILL_AUDIO,
		// 铜镜，正衣冠
		trigger: { target: "useCardToTargeted" },
		round: 1,
		filter(event, player) {
			const { card, player: source } = event;
			if (source === player || !source.isIn() || NO_REFLECT.includes(card.name)) {
				return false;
			}
			return (card.name === "sha" || get.type(card) === "trick") && player.canUse(mirrored(card), source, false, false);
		},
		logTarget: "player",
		check(event, player) {
			return get.effect(player, event.card, event.player, player) < 0;
		},
		prompt2(event) {
			const card = get.translation({ name: event.card.name, nature: event.card.nature });
			return `铜镜·正衣冠：令此【${card}】对你无效，然后视为你对${get.translation(event.player)}使用一张【${card}】`;
		},
		async content(event, trigger, player) {
			player.popup("铜镜");
			trigger.getParent().excluded.add(player);
			const card = mirrored(trigger.card);
			if (player.canUse(card, trigger.player, false, false)) {
				await player.useCard(card, trigger.player, false);
			}
		},
		group: ["zc_sanjing_history", "zc_sanjing_people"],
		subSkill: {
			// 古镜，知兴替
			history: {
				audio: "zc_sanjing",
				trigger: { player: "phaseUseBegin" },
				round: 1,
				filter() {
					return ui.discardPile.childNodes.length > 0;
				},
				async cost(event, trigger, player) {
					const result = await player
						.chooseButton(["三镜：古镜·知兴替，获得弃牌堆顶三张牌中的一张", Array.from(ui.discardPile.childNodes).slice(-3).reverse()])
						.set("ai", button => get.player().getUseValue(button.link) + get.value(button.link))
						.forResult();
					event.result = { bool: result.bool, cost_data: result.links };
				},
				async content(event, trigger, player) {
					player.popup("古镜");
					await player.gain(event.cost_data, "gain2");
				},
			},
			// 人镜，明得失
			people: {
				audio: "zc_sanjing",
				trigger: { player: "phaseJieshuBegin" },
				round: 1,
				filter(event, player) {
					return game.hasPlayer(current => current.countCards("h") > player.countCards("h"));
				},
				async cost(event, trigger, player) {
					event.result = await player
						.chooseTarget({
							prompt: "三镜：人镜·明得失",
							prompt2: "将手牌摸至与一名其他角色相同（至多摸两张）",
							filterTarget(card, player, target) {
								return target.countCards("h") > player.countCards("h");
							},
						})
						.set("ai", target => target.countCards("h"))
						.forResult();
				},
				async content(event, trigger, player) {
					player.popup("人镜");
					const num = Math.min(2, event.targets[0].countCards("h") - player.countCards("h"));
					if (num > 0) {
						await player.draw(num);
					}
				},
			},
		},
		ai: { threaten: 1.5 },
	},

	// 载舟
	zc_zaizhou: {
		audio: SKILL_AUDIO,
		trigger: { global: "phaseEnd" },
		filter(event, player) {
			const target = event.player;
			return target.isIn() && target.countCards("h") !== target.hp && !player.isFriendOf(target);
		},
		logTarget: "player",
		check(event, player) {
			return get.attitude(player, event.player) < 0;
		},
		prompt2(event) {
			const target = event.player;
			return target.countCards("h") > target.hp ? "载舟：其手牌数大于体力值，你获得其一张手牌" : "覆舟：其手牌数小于体力值，其失去1点体力并摸一张牌";
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			if (target.countCards("h") > target.hp) {
				await player.gainPlayerCard({ target, position: "h", forced: true });
				return;
			}
			await target.loseHp();
			if (target.isIn()) {
				await target.draw();
			}
		},
	},

	// 破阵
	zc_pozhen: {
		audio: SKILL_AUDIO,
		trigger: { player: "useCardToPlayered" },
		forced: true,
		filter(event, player) {
			return event.target !== player && isDamageCard(event.card);
		},
		logTarget: "target",
		async content(event, trigger, player) {
			const { target } = trigger;
			const use = trigger.getParent();
			if (target.countCards("h") >= player.countCards("h")) {
				use.directHit.add(target);
				return;
			}
			const args = (use.customArgs[target.playerid] ??= {});
			args.extraDamage = (args.extraDamage ?? 0) + 1;
		},
	},

	// 玄武
	zc_xuanwu: {
		audio: SKILL_AUDIO,
		limited: true,
		skillAnimation: "epic",
		animationColor: "water",
		trigger: { global: "phaseBegin" },
		filter(event, player) {
			return event.player !== player;
		},
		logTarget: "player",
		check(event, player) {
			const target = event.player;
			return get.attitude(player, target) < 0 && (game.roundNumber > 1 || target.hp <= 1 || player.hp <= 2);
		},
		prompt2: "结束其此回合，对其和至多一名另外的角色各造成1点伤害，然后你执行一个额外的回合",
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			const target = trigger.player;
			trigger.phaseList = [];
			game.log(target, "的回合被", player, "截断");
			const [brother] = await chooseVictims(
				player,
				"玄武：再选择一名角色，对其造成1点伤害",
				1,
				current => current !== player && current !== target,
				current => get.damageEffect(current, player, player)
			);
			for (const current of [target, brother]) {
				if (current?.isIn()) {
					player.line(current, "fire");
					await current.damage({ num: 1, source: player });
				}
			}
			if (player.isIn()) {
				player.insertPhase("zc_xuanwu");
			}
		},
	},
};

export const translate = {
	zc_lishimin: "武李世民",
	zc_lishimin_prefix: "武",

	zc_sanjing: "三镜",
	zc_sanjing_info: "每轮各限一次。铜镜·正衣冠：当你成为其他角色使用【杀】或普通锦囊牌的目标后，你可以令此牌对你无效，然后视为对其使用一张同名牌；古镜·知兴替：出牌阶段开始时，你可以获得弃牌堆顶三张牌中的一张；人镜·明得失：结束阶段，你可以将手牌摸至与一名其他角色相同（至多摸两张）。",

	zc_zaizhou: "载舟",
	zc_zaizhou_info: "其他角色的回合结束时，若其手牌数大于体力值，你可以获得其一张手牌；若其手牌数小于体力值，你可以令其失去1点体力，然后其摸一张牌。",

	zc_pozhen: "破阵",
	zc_pozhen_info: "锁定技。当你使用【杀】或伤害类普通锦囊牌指定其他角色为目标后，若其手牌数不小于你，其不能响应此牌；若其手牌数小于你，此牌对其伤害+1。",

	zc_xuanwu: "玄武",
	zc_xuanwu_info: "限定技。其他角色的回合开始时，你可以结束其此回合，对其和至多一名另外的其他角色各造成1点伤害，然后你执行一个额外的回合。",

	[`#ext:${EXT}/audio/skill/zc_sanjing1`]: "以铜为镜，可以正衣冠；以古为镜，可以知兴替。",
	[`#ext:${EXT}/audio/skill/zc_sanjing2`]: "以人为镜，可以明得失。",
	[`#ext:${EXT}/audio/skill/zc_zaizhou1`]: "水能载舟，亦能覆舟。",
	[`#ext:${EXT}/audio/skill/zc_zaizhou2`]: "天下英雄，入吾彀中矣！",
	[`#ext:${EXT}/audio/skill/zc_pozhen1`]: "玄甲铁骑，随朕破阵！",
	[`#ext:${EXT}/audio/skill/zc_pozhen2`]: "雪耻酬百王，除凶报千古！",
	[`#ext:${EXT}/audio/skill/zc_xuanwu1`]: "玄武门前，今日不是你死，便是我亡！",
	[`#ext:${EXT}/audio/skill/zc_xuanwu2`]: "大哥，四弟，莫怪世民！",
	[`#ext:${EXT}/audio/die/zc_lishimin:die`]: "魏征……朕来寻你这面镜子了……",
};
