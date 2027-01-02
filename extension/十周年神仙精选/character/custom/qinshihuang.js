/**
 * 秦·武·秦始皇（自创）
 *
 * 打法是“由弱到极强，再一夜崩塌”：每次打出伤害灭一国、学一样本事；六国皆灭就称帝，
 * 称帝只有两个出牌阶段，头一回被打死也能“秘不发丧”再撑两轮，打不完就二世而亡。
 */
import { game, ui, get } from "noname";
import { EXT, SKILL_AUDIO, chasedBy, isDamageCard, notSelf } from "./shared.js";

const LIUHE = "zc_liuhe";

/** 六国按史书上被灭的次序：前230韩、前228赵、前225魏、前223楚、前222燕、前221齐 */
const STATES = [
	{ state: "韩", name: "劲弩", text: "使用【杀】无次数限制" },
	{ state: "赵", name: "胡服", text: "使用牌无距离限制" },
	{ state: "魏", name: "武卒", text: "每回合首次受到的伤害-1" },
	{ state: "楚", name: "云梦", text: "摸牌阶段多摸两张牌" },
	{ state: "燕", name: "图穷", text: "使用最后一张手牌时，若为伤害牌，则不能被响应且伤害+1" },
	{ state: "齐", name: "不战", text: "使用的【杀】不能被响应" },
];

/** 灭没灭到第几国：1 韩、2 赵、3 魏、4 楚、5 燕、6 齐 */
const conquered = (player, num) => player.countMark(LIUHE) >= num;

/** 【同文】能声明的牌名：【杀】，或手里有的伤害类锦囊牌 */
function writings(player) {
	const names = player.getCards("h", card => isDamageCard(card, player)).map(card => get.name(card, player));
	return ["sha", ...names].unique();
}

/** 电脑：把手牌都变成 name 之后，大约能多打几点伤害 */
function unifyValue(player, name) {
	const hand = player.getCards("h");
	const others = hand.filter(card => get.name(card, player) !== name);
	const foes = game.filterPlayer(current => get.attitude(player, current) < 0);
	let each;
	if (["nanman", "wanjian"].includes(name)) {
		each = 0.6 * (foes.length - game.countPlayer(current => current !== player && get.attitude(player, current) > 0));
	} else if (name === "sha") {
		const reach = foes.some(current => player.canUse({ name, isCard: true }, current, true, false));
		each = reach ? (conquered(player, 6) ? 1 : 0.65) : 0;
	} else {
		each = name === "juedou" ? 0.55 : 0.4;
	}
	// 变掉的牌本来也有用处：能救命的桃最贵
	const loss = others.reduce((sum, card) => sum + Math.max(0, get.value(card, player) - 4.5) / 7, 0);
	// 头一张必中，只为这一下也值得
	return each * others.length + (each > 0 ? 0.4 : 0) - loss;
}

export const character = {
	zc_qinshihuang: {
		sex: "male",
		group: "daqin",
		hp: 5,
		skills: ["zc_liuhe", "zc_tongwen", "zc_fenkeng", "zc_shihuang", "zc_ershi"],
		img: `extension/${EXT}/image/character/zc_qinshihuang.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_qinshihuang.mp3`],
	},
};

export const characterTitle = {
	zc_qinshihuang: "千古一帝",
};

export const characterIntro = {
	zc_qinshihuang: "秦始皇嬴政，奋六世之余烈，十年间次第灭韩、赵、魏、楚、燕、齐，一统天下，自号始皇帝，欲传之二世、三世以至万世。书同文，车同轨，收天下之兵铸十二金人；又焚诗书、坑术士，民不堪命。身死沙丘三年，秦亡。（自创武将）",
};

export const skill = {
	// 六合
	zc_liuhe: {
		audio: SKILL_AUDIO,
		trigger: { source: "damageSource" },
		forced: true,
		// 与〖焚坑〗同一时机，先灭国再问焚坑
		priority: 1,
		filter(event, player) {
			return event.player !== player && !conquered(player, STATES.length);
		},
		logTarget: "player",
		async content(event, trigger, player) {
			const { state, name, text } = STATES[player.countMark(LIUHE)];
			player.addMark(LIUHE, 1, false);
			player.addTempSkill("zc_liuhe_spoils");
			player.addMark("zc_liuhe_spoils", 1, false);
			const fallen = STATES.slice(0, player.countMark(LIUHE)).map(item => item.state);
			player.addTip(LIUHE, `灭${fallen.join("")}`);
			player.popup(`灭${state}`);
			game.log(player, "灭", `#y${state}`, "，得", `#g${name}`, `：${text}`);
		},
		onremove(player, skill) {
			player.clearMark(skill, false);
			player.removeTip(skill);
		},
		mark: true,
		marktext: "六",
		intro: {
			name: "六合",
			content(storage, player) {
				return STATES.map(({ state, name, text }, index) => (conquered(player, index + 1) ? `<b>已灭${state}·${name}</b>：${text}` : `<span style="opacity:.5">未灭${state}·${name}：${text}</span>`)).join("<br>");
			},
		},
		mod: {
			cardUsable(card, player) {
				if (card.name === "sha" && conquered(player, 1)) {
					return Infinity;
				}
			},
			targetInRange(card, player) {
				if (conquered(player, 2)) {
					return true;
				}
			},
		},
		group: ["zc_liuhe_start", "zc_liuhe_spoil", "zc_liuhe_wei", "zc_liuhe_chu", "zc_liuhe_yan", "zc_liuhe_qi"],
		ai: { threaten: 2.5 },
		subSkill: {
			// 奋六世之余烈
			start: {
				charlotte: true,
				trigger: { global: "gameDrawBegin" },
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const { num } = trigger;
					trigger.num = current => (current === player ? 6 : typeof num === "function" ? num(current) : num);
				},
			},
			spoils: { charlotte: true, onremove: true },
			// 六国的珍宝尽入咸阳：打完仗再补牌，不让他一回合无限滚下去
			spoil: {
				trigger: { player: "phaseJieshuBegin" },
				forced: true,
				popup: false,
				filter(event, player) {
					return player.countMark("zc_liuhe_spoils") > 0;
				},
				async content(event, trigger, player) {
					await player.draw(player.countMark("zc_liuhe_spoils"));
				},
			},
			wei: {
				trigger: { player: "damageBegin3" },
				forced: true,
				popup: false,
				usable: 1,
				filter(event, player) {
					return conquered(player, 3);
				},
				async content(event, trigger, player) {
					game.log(player, "的武卒挡下了1点伤害");
					trigger.num--;
				},
			},
			chu: {
				trigger: { player: "phaseDrawBegin2" },
				forced: true,
				popup: false,
				filter(event, player) {
					return !event.numFixed && conquered(player, 4);
				},
				async content(event, trigger, player) {
					trigger.num += 2;
				},
			},
			yan: {
				trigger: { player: "useCard" },
				forced: true,
				popup: false,
				filter(event, player) {
					return conquered(player, 5) && isDamageCard(event.card) && !player.countCards("h") && player.hasHistory("lose", evt => evt.getParent() === event && evt.hs.length > 0);
				},
				async content(event, trigger, player) {
					player.popup("图穷匕见");
					game.log(player, "图穷匕见，", trigger.card, "不能被响应且伤害+1");
					trigger.baseDamage++;
					trigger.directHit.addArray(game.players);
				},
			},
			qi: {
				trigger: { player: "useCard" },
				forced: true,
				popup: false,
				filter(event, player) {
					return conquered(player, 6) && event.card.name === "sha";
				},
				async content(event, trigger, player) {
					trigger.directHit.addArray(game.players);
				},
			},
		},
	},

	// 同文
	zc_tongwen: {
		audio: SKILL_AUDIO,
		trigger: { player: "phaseUseBegin" },
		filter(event, player) {
			return player.countCards("h") > 0;
		},
		async cost(event, trigger, player) {
			const { bool, links } = await player
				.chooseButton([`${get.prompt(event.skill)}<br><span class="text center">此阶段你的手牌均视为所选的牌，且使用的首张不能被响应</span>`, [writings(player).map(name => [get.type(name), "", name]), "vcard"]])
				.set("ai", button => unifyValue(get.player(), button.link[2]))
				.forResult();
			event.result = { bool, cost_data: links?.[0][2] };
		},
		async content(event, trigger, player) {
			const name = event.cost_data;
			player.storage.zc_tongwen_rule = { name };
			player.addTempSkill("zc_tongwen_rule", "phaseUseAfter");
			game.log(player, "的手牌均视为", `#y【${get.translation(name)}】`);
		},
		subSkill: {
			rule: {
				charlotte: true,
				onremove: true,
				// 车同轨：头一张牌长驱直入
				trigger: { player: "useCard" },
				forced: true,
				popup: false,
				filter(event, player) {
					return !player.storage.zc_tongwen_rule.ridden && isDamageCard(event.card);
				},
				async content(event, trigger, player) {
					player.storage.zc_tongwen_rule.ridden = true;
					trigger.directHit.addArray(game.players);
				},
				mark: true,
				marktext: "文",
				intro: {
					name: "同文",
					content: storage => `此阶段你的手牌均视为【${get.translation(storage.name)}】`,
				},
				mod: {
					cardname(card, player) {
						if (get.itemtype(card) === "card") {
							return player.storage.zc_tongwen_rule?.name;
						}
					},
					cardnature(card, player) {
						if (get.itemtype(card) === "card" && player.storage.zc_tongwen_rule) {
							return false;
						}
					},
				},
			},
		},
	},

	// 焚坑
	zc_fenkeng: {
		audio: SKILL_AUDIO,
		trigger: { source: "damageSource" },
		usable: 3,
		filter(event, player) {
			return event.player !== player && event.player.isIn();
		},
		logTarget: "player",
		check(event, player) {
			return get.attitude(player, event.player) < 0;
		},
		prompt2(event) {
			return event.player.countCards("h") ? "焚书：将其一张随机手牌移出游戏" : "坑儒：其没有手牌，失去1点体力";
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			const cards = target.getCards("h").randomGets(1);
			if (!cards.length) {
				await target.loseHp();
				return;
			}
			target.$throw(cards, 1000);
			game.log(player, "焚毁了", target, "的", cards);
			await target.lose(cards, ui.special);
		},
	},

	// 始皇
	zc_shihuang: {
		audio: SKILL_AUDIO,
		juexingji: true,
		skillAnimation: "epic",
		animationColor: "metal",
		trigger: { player: "zc_liuheAfter" },
		forced: true,
		filter(event, player) {
			return conquered(player, STATES.length);
		},
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			await player.gainMaxHp();
			await player.recover();
			for (const target of game.filterPlayer(notSelf(player)).sortBySeat(player)) {
				const cards = target.getCards("he", card => get.name(card, target) === "sha" || get.subtype(card, target) === "equip1");
				if (cards.length) {
					player.line(target, "metal");
					await player.gain(cards, target, "giveAuto", "bySelf");
				}
			}
			if (!player.storage.zc_ershi) {
				reign(player, 2);
			}
		},
	},

	// 二世
	zc_ershi: {
		audio: SKILL_AUDIO,
		// 数的是出牌阶段：被【乐不思蜀】跳过的不算
		trigger: { player: "phaseUseAfter" },
		forced: true,
		filter(event, player) {
			return player.storage.zc_ershi > 0;
		},
		onremove(player, skill) {
			delete player.storage[skill];
			player.removeTip(skill);
		},
		marktext: "世",
		intro: {
			name: "二世",
			content: left => (left > 1 ? "一世：你的第二个出牌阶段结束时，秦亡" : "二世：你的出牌阶段结束时，秦亡"),
		},
		async content(event, trigger, player) {
			const left = player.storage.zc_ershi - 1;
			if (left) {
				reign(player, left);
				return;
			}
			game.log(player, "二世而亡，", "#y天下皆反");
			player.popup("秦亡");
			player.removeSkill("zc_tongwen_rule");
			// 汉承秦制：国亡了，书同文、车同轨留了下来
			await player.removeSkills(["zc_liuhe", "zc_fenkeng", "zc_shihuang", "zc_ershi"]);
			await player.loseMaxHp();
			for (const target of game.filterPlayer(notSelf(player)).sortBySeat(player)) {
				if (player.isIn() && target.isIn()) {
					await chasedBy(target, player, "揭竿而起");
				}
			}
		},
		group: "zc_ershi_secret",
		subSkill: {
			// 沙丘之谋，秘不发丧
			secret: {
				audio: "zc_ershi",
				trigger: { player: "dying" },
				forced: true,
				skillAnimation: true,
				animationColor: "metal",
				filter(event, player) {
					return player.hp <= 0 && !player.storage.zc_ershi_secret;
				},
				async content(event, trigger, player) {
					player.storage.zc_ershi_secret = true;
					game.log(player, "崩于沙丘，", "#y秘不发丧");
					await player.recoverTo(3);
					if (!player.storage.zc_ershi) {
						reign(player, 2);
					}
				},
			},
		},
	},
};

/** 还剩几个自己的出牌阶段：2 是一世，1 是二世，0 就亡了 */
function reign(player, left) {
	player.storage.zc_ershi = left;
	player.markSkill("zc_ershi");
	player.addTip("zc_ershi", left > 1 ? "秦一世" : "秦二世");
}

const states = STATES.map(({ state, name, text }) => `${state}·${name}，${text}`).join("；");

export const translate = {
	zc_qinshihuang: "武秦始皇",
	zc_qinshihuang_prefix: "武",

	zc_liuhe: "六合",
	zc_liuhe_info: `锁定技。①你奋六世之余烈，起始手牌数为六。②当你对其他角色造成伤害后，你依次灭一国，得其所长：${states}。③结束阶段，你摸X张牌（X为你本回合灭国的数量）。`,

	zc_tongwen: "同文",
	zc_tongwen_info: "出牌阶段开始时，你可以声明【杀】或你手牌中的一种伤害类普通锦囊牌，此阶段你的手牌均视为此牌，且你使用的首张伤害牌不能被响应。",
	zc_tongwen_rule: "同文",

	zc_fenkeng: "焚坑",
	zc_fenkeng_info: "每回合限三次，当你对其他角色造成伤害后，你可以焚其书：将其一张随机手牌移出游戏；若其没有手牌，则坑之：其失去1点体力。",

	zc_shihuang: "始皇",
	zc_shihuang_info: "觉醒技。当六国皆灭后，你称始皇帝：加1点体力上限并回复1点体力，然后收天下之兵，获得其他角色的所有【杀】和武器牌。",

	zc_ershi: "二世",
	zc_ershi_info: "锁定技。①当你首次进入濒死状态时，秘不发丧，回复体力至3点。②你称始皇帝或秘不发丧后，至你的第二个出牌阶段结束时，秦亡：你失去〖六合〗〖焚坑〗〖始皇〗并减1点体力上限（唯有〖同文〗传之万世），然后其他角色依次可以对你使用一张【杀】（无距离限制）。",

	[`#ext:${EXT}/audio/skill/zc_liuhe1`]: "六合之内，皇帝之土！",
	[`#ext:${EXT}/audio/skill/zc_liuhe2`]: "秦王扫六合，虎视何雄哉！",
	[`#ext:${EXT}/audio/skill/zc_tongwen1`]: "车同轨，书同文，行同伦！",
	[`#ext:${EXT}/audio/skill/zc_tongwen2`]: "天下文字，只许有一种写法！",
	[`#ext:${EXT}/audio/skill/zc_fenkeng1`]: "以古非今者，族！",
	[`#ext:${EXT}/audio/skill/zc_fenkeng2`]: "书，焚之！人，坑之！",
	[`#ext:${EXT}/audio/skill/zc_shihuang1`]: "朕为始皇帝，传之二世三世，以至万世！",
	[`#ext:${EXT}/audio/skill/zc_shihuang2`]: "受命于天，既寿永昌！",
	[`#ext:${EXT}/audio/skill/zc_ershi1`]: "戍卒叫，函谷举……",
	[`#ext:${EXT}/audio/skill/zc_ershi2`]: "朕的万世江山，竟只二世！",
	[`#ext:${EXT}/audio/die/zc_qinshihuang:die`]: "今年……祖龙死……",
};
