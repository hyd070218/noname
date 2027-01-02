/**
 * 汉·武·汉武帝（自创）
 *
 * 打法是“花祖宗的钱打仗，花完了花命，最后认错”：文景留下的府库一张张当【杀】打出去，
 * 库空了改花体力；起疑心可以杀太子、卫后换一波伤害；濒死时下罪己诏，错得越多、悔得越深。
 */
import { lib, game, ui, get } from "noname";
import { EXT, SKILL_AUDIO, notSelf } from "./shared.js";
import { chooseVictims } from "./allot.js";

const FUKU = "zc_wenjing";
const FUKU_START = 6;

/** 每回合出征两次，三场仗依次轮着打：元朔二年漠南、元狩二年河西、元狩四年漠北 */
const CAMPAIGNS = [
	{ name: "漠南", text: "此【杀】不能被响应" },
	{ name: "河西", text: "此【杀】造成伤害后，你获得目标一张牌" },
	{ name: "漠北", text: "此【杀】伤害+1" },
];

/** 下一场打哪里 */
const nextCampaign = player => (player.storage.zc_qiongbing ?? 0) % CAMPAIGNS.length;

const treasury = player => player.getExpansions(FUKU);

/** 巫蛊里能杀的两个人，对应他们在世时给的技能 */
const KIN = {
	zc_jianguo: "太子刘据",
	zc_jiaofang: "皇后卫子夫",
};
const livingKin = player => Object.keys(KIN).filter(skill => player.hasSkill(skill, null, null, false));

/** 犯过几桩错：府库耗尽、诛太子、废卫后 */
function sinsOf(player) {
	const sins = Object.keys(KIN)
		.filter(skill => player.storage.zc_wugu_dead?.includes(skill))
		.map(skill => `诛${KIN[skill]}`);
	if (!treasury(player).length) {
		sins.unshift("耗尽府库");
	}
	return sins;
}

const canRepent = player => player.hasSkill("zc_zuiji", null, null, false) && !player.awakenedSkills.includes("zc_zuiji");

export const character = {
	zc_hanwudi: {
		sex: "male",
		group: "dahan",
		hp: 4,
		skills: ["zc_wenjing", "zc_qiongbing", "zc_tuien", "zc_wugu", "zc_zuiji"],
		img: `extension/${EXT}/image/character/zc_hanwudi.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_hanwudi.mp3`],
	},
};

export const characterTitle = {
	zc_hanwudi: "雄才大略",
};

export const characterIntro = {
	zc_hanwudi: "汉武帝刘彻，承文景之积蓄，行推恩以弱诸侯，遣卫青、霍去病北击匈奴，拓地万里，而天下户口减半。晚年巫蛊之祸，太子刘据与皇后卫子夫皆死；征和四年下轮台诏，深陈既往之悔，罢兵息民。（自创武将）",
};

export const skill = {
	// 文景
	zc_wenjing: {
		audio: SKILL_AUDIO,
		trigger: { global: "phaseBefore", player: "enterGame" },
		forced: true,
		priority: 10,
		filter(event) {
			return event.name !== "phase" || game.phaseNumber === 0;
		},
		async content(event, trigger, player) {
			await store(player, FUKU_START);
		},
		marktext: "库",
		intro: {
			name: "府库",
			content: "expansion",
			markcount: "expansion",
		},
		onremove(player, skill) {
			const cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
	},

	// 穷兵
	zc_qiongbing: {
		audio: SKILL_AUDIO,
		enable: "phaseUse",
		usable: 2,
		filter(event, player) {
			return game.hasPlayer(current => player.canUse({ name: "sha" }, current, false, false));
		},
		filterTarget(card, player, target) {
			return player.canUse({ name: "sha" }, target, false, false);
		},
		prompt() {
			const player = get.player();
			const { name, text } = CAMPAIGNS[nextCampaign(player)];
			return `出征${name}：${treasury(player).length ? "将一张“府库”当【杀】使用" : "“府库”已空，失去1点体力，视为使用一张【杀】"}，${text}`;
		},
		async content(event, trigger, player) {
			const { target } = event;
			const index = nextCampaign(player);
			player.storage.zc_qiongbing = index + 1;
			const cards = treasury(player).slice(0, 1);
			player.popup(CAMPAIGNS[index].name);
			game.log(player, "出征", `#y${CAMPAIGNS[index].name}`);
			if (!cards.length) {
				await player.loseHp();
				if (!player.isIn() || !target.isIn()) {
					return;
				}
			}
			const card = get.autoViewAs({ name: "sha", isCard: !cards.length }, cards);
			const next = player.useCard(card, cards, target, false);
			next.oncard = function () {
				if (index === 0) {
					this.directHit.addArray(game.players);
				} else if (index === 2) {
					this.baseDamage++;
				}
			};
			await next;
			if (index === 1 && target.isIn() && player.isIn() && target.countGainableCards(player, "he") && target.hasHistory("damage", evt => evt.card === next.card)) {
				await player.gainPlayerCard({ target, position: "he", forced: true });
			}
		},
		ai: {
			order(item, player) {
				return get.order({ name: "sha" }) + 0.3;
			},
			result: {
				player(player, target) {
					if (treasury(player).length) {
						return 0;
					}
					// 库空了要拿命打：能收尾、血还厚，或者反正有罪己诏兜底时才打
					const heavy = nextCampaign(player) === 2 ? 2 : 1;
					if (target.hp <= heavy || player.hp > 2) {
						return -0.5;
					}
					return canRepent(player) && sinsOf(player).length === 3 ? -0.5 : -10;
				},
				target(player, target) {
					return get.effect(target, { name: "sha" }, player, target) > 0 ? 1 : -1.5;
				},
			},
		},
	},

	// 推恩
	zc_tuien: {
		audio: SKILL_AUDIO,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return game.hasPlayer(current => current !== player && current.countCards("h") > 0);
		},
		filterTarget(card, player, target) {
			return target !== player && target.countCards("h") > 0;
		},
		async content(event, trigger, player) {
			const { target } = event;
			const num = Math.ceil(target.countCards("h") / 2);
			const heirs = game.filterPlayer(notSelf(target)).sortBySeat(player);
			const order = Array.from({ length: num }, (_, index) => heirs[index % heirs.length]);
			const { links } = await player
				.chooseButton([`推恩：选择${get.translation(target)}的${get.cnNumber(num)}张手牌，按点选次序分给${order.map(heir => (heir === player ? "你" : get.translation(heir))).join("、")}`, target.getCards("h")], true, num)
				.set("order", order)
				.set("ai", button => {
					const { player, order } = get.event();
					const value = get.value(button.link);
					return get.attitude(player, order[ui.selected.buttons.length]) > 0 ? value : 20 - value;
				})
				.forResult();
			if (!links?.length) {
				return;
			}
			const gain_list = heirs.map(heir => [heir, links.filter((_, index) => order[index] === heir)]).filter(([, cards]) => cards.length);
			for (const [heir] of gain_list) {
				target.line(heir, "green");
			}
			await game.loseAsync({ gain_list, player: target, cards: links, giver: target, animate: "giveAuto" }).setContent("gaincardMultiple");
		},
		ai: {
			order: 9,
			result: {
				player: 1,
				target(player, target) {
					return -Math.ceil(target.countCards("h") / 2);
				},
			},
		},
	},

	// 巫蛊
	zc_wugu: {
		audio: SKILL_AUDIO,
		trigger: { global: "phaseBefore", player: "enterGame" },
		forced: true,
		popup: false,
		filter(event) {
			return event.name !== "phase" || game.phaseNumber === 0;
		},
		async content(event, trigger, player) {
			player.storage.zc_wugu_dead = [];
			await player.addSkills(Object.keys(KIN));
		},
		derivation: ["zc_jianguo", "zc_jiaofang"],
		group: "zc_wugu_purge",
		subSkill: {
			purge: {
				audio: "zc_wugu",
				trigger: { player: "damageEnd" },
				filter(event, player) {
					return livingKin(player).length > 0 && game.hasPlayer(notSelf(player));
				},
				async cost(event, trigger, player) {
					const kin = livingKin(player);
					const foes = game.filterPlayer(current => get.attitude(player, current) < 0);
					const worth = player.hp <= 2 || foes.some(current => current.hp <= 1) || foes.length > 1;
					const { control } = await player
						.chooseControl(...kin, "cancel2")
						.set(
							"choiceList",
							kin.map(skill => `诛${KIN[skill]}，失去〖${get.translation(skill)}〗`)
						)
						.set("displayIndex", false)
						.set("prompt", "巫蛊：是否诛杀至亲？令至多两名其他角色依次弃置所有黑色手牌，并受到你造成的1点伤害")
						.set("ai", () => get.event().choice)
						.set("choice", worth ? kin[0] : "cancel2")
						.forResult();
					event.result = { bool: control !== "cancel2", cost_data: control };
				},
				async content(event, trigger, player) {
					const kin = event.cost_data;
					// 中途学到【巫蛊】的人（太清道德天尊的【天慈】）没有经过开局，名单还没建
					(player.storage.zc_wugu_dead ??= []).add(kin);
					game.log(player, "诛杀了", `#y${KIN[kin]}`);
					await player.removeSkills(kin);
					const targets = await chooseVictims(player, "巫蛊：令至多两名其他角色依次弃置所有黑色手牌，并受到1点伤害", 2, notSelf(player), target => get.damageEffect(target, player, player));
					for (const target of targets) {
						if (!target.isIn()) {
							continue;
						}
						player.line(target, "black");
						const cards = target.getCards("h", card => get.color(card, target) === "black" && lib.filter.cardDiscardable(card, target, "zc_wugu"));
						if (cards.length) {
							await target.discard(cards);
						}
						await target.damage({ num: 1, source: player });
					}
				},
			},
		},
	},
	zc_jianguo: {
		trigger: { player: "phaseZhunbeiBegin" },
		forced: true,
		async content(event, trigger, player) {
			await store(player, 1);
		},
		init(player, skill) {
			player.addTip(skill, "太子");
		},
		onremove(player, skill) {
			player.removeTip(skill);
		},
	},
	zc_jiaofang: {
		trigger: { player: "damageEnd" },
		forced: true,
		// 先摸牌再问要不要诛杀，免得每次受伤都弹“选择下一个触发的技能”
		priority: 1,
		usable: 1,
		async content(event, trigger, player) {
			await player.draw();
		},
		init(player, skill) {
			player.addTip(skill, "卫后");
		},
		onremove(player, skill) {
			player.removeTip(skill);
		},
	},

	// 罪己
	zc_zuiji: {
		audio: SKILL_AUDIO,
		limited: true,
		skillAnimation: "epic",
		animationColor: "fire",
		trigger: { player: "dying" },
		filter(event, player) {
			return player.hp <= 0;
		},
		check: () => true,
		prompt2(event, player) {
			const sins = sinsOf(player);
			return `回复体力至${1 + sins.length}点${sins.length ? `并摸${get.cnNumber(sins.length)}张牌（悔：${sins.join("、")}）` : ""}，然后失去〖穷兵〗〖推恩〗〖巫蛊〗，获得〖富民〗`;
		},
		derivation: "zc_fumin",
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			const sins = sinsOf(player);
			if (sins.length) {
				game.log(player, "深陈既往之悔：", `#y${sins.join("、")}`);
			}
			await player.recoverTo(1 + sins.length);
			if (sins.length) {
				await player.draw(sins.length);
			}
			await player.changeSkills(["zc_fumin"], ["zc_qiongbing", "zc_tuien", "zc_wugu"]);
		},
	},
	zc_fumin: {
		audio: SKILL_AUDIO,
		trigger: { player: "phaseJieshuBegin" },
		forced: true,
		filter(event, player) {
			return !player.getHistory("sourceDamage").length;
		},
		async content(event, trigger, player) {
			await player.recover();
			await player.draw();
		},
	},
};

/** 往府库里存牌堆顶的 num 张 */
async function store(player, num) {
	const next = player.addToExpansion(get.cards(num), "draw");
	next.gaintag.add(FUKU);
	await next;
}

export const translate = {
	zc_hanwudi: "武汉武帝",
	zc_hanwudi_prefix: "武",

	zc_wenjing: "文景",
	zc_wenjing_info: `锁定技。游戏开始时，你将牌堆顶的${get.cnNumber(FUKU_START)}张牌置于武将牌上，称为“府库”。`,

	zc_qiongbing: "穷兵",
	zc_qiongbing_info: `出牌阶段限两次，你可以将一张“府库”当【杀】使用（无距离限制且不计入次数；若没有“府库”，改为失去1点体力并视为使用一张【杀】）。你以此法依次出征，三场一循环：${CAMPAIGNS.map(({ name, text }) => `${name}，${text}`).join("；")}。`,

	zc_tuien: "推恩",
	zc_tuien_info: "出牌阶段限一次，你可以观看一名其他角色的手牌，将其中一半（向上取整）从你开始按座次依次分给除其外的角色，每次一张。",

	zc_wugu: "巫蛊",
	zc_wugu_info: "①游戏开始时，你获得〖监国〗（太子刘据）和〖椒房〗（皇后卫子夫）。②当你受到伤害后，你可以诛杀其中一人并失去对应的技能，令至多两名其他角色依次弃置所有黑色手牌并受到你造成的1点伤害。",
	zc_jianguo: "监国",
	zc_jianguo_info: "锁定技。准备阶段，你将牌堆顶一张牌置入“府库”。",
	zc_jiaofang: "椒房",
	zc_jiaofang_info: "锁定技。每回合限一次，当你受到伤害后，你摸一张牌。",

	zc_zuiji: "罪己",
	zc_zuiji_info: "限定技。当你进入濒死状态时，你可以下诏罪己：回复体力至1点，此前每犯过一桩错（耗尽“府库”、诛太子、诛卫后），便多回复1点体力并摸一张牌；然后你失去〖穷兵〗〖推恩〗〖巫蛊〗，获得〖富民〗。",
	zc_fumin: "富民",
	zc_fumin_info: "锁定技。结束阶段，若你本回合没有造成过伤害，你回复1点体力并摸一张牌。",

	[`#ext:${EXT}/audio/skill/zc_wenjing1`]: "京师之钱，累巨万，贯朽而不可校！",
	[`#ext:${EXT}/audio/skill/zc_wenjing2`]: "太仓之粟，陈陈相因，正可用兵！",
	[`#ext:${EXT}/audio/skill/zc_qiongbing1`]: "寇可往，我亦可往！",
	[`#ext:${EXT}/audio/skill/zc_qiongbing2`]: "封狼居胥，饮马瀚海！",
	[`#ext:${EXT}/audio/skill/zc_tuien1`]: "推恩分子弟，以地侯之。",
	[`#ext:${EXT}/audio/skill/zc_tuien2`]: "诸侯自分其国，朕何曾削之？",
	[`#ext:${EXT}/audio/skill/zc_wugu1`]: "宫中巫蛊之气，给朕查到底！",
	[`#ext:${EXT}/audio/skill/zc_wugu2`]: "太子？太子也不行！",
	[`#ext:${EXT}/audio/skill/zc_zuiji1`]: "朕即位以来，所为狂悖，使天下愁苦，不可追悔！",
	[`#ext:${EXT}/audio/skill/zc_zuiji2`]: "当今务在禁苛暴，止擅赋，力本农。",
	[`#ext:${EXT}/audio/skill/zc_fumin1`]: "自今事有伤害百姓者，悉罢之。",
	[`#ext:${EXT}/audio/skill/zc_fumin2`]: "与民休息，思富养民。",
	[`#ext:${EXT}/audio/die/zc_hanwudi:die`]: "少壮几时兮……奈老何……",
};
