/**
 * 群·太清道德天尊（自创）
 *
 * 技能照设计者 Yidong 的手稿做，没有为强度删改，以后调整先问设计者。
 * 体力只有 1，上限无穷：靠【幻化】每轮猜点数攒体力，靠【玄道】濒死不倒，
 * 靠【混沌】让别人在他出基本牌时什么都发动不了，靠【三清】把一张伤害牌打成三张。
 * 【天慈】步骤多，单独放在 tianci.js。
 */
import { lib, game, ui, get } from "noname";
import { EXT, SKILL_AUDIO, isDamageCard, restoreToOne } from "./shared.js";
import { tianciSkill } from "./tianci.js";

/** 【三清】第一次拼点的收益，本回合每多拼一次减一 */
const SANQING_GAIN = 3;
/** 体力上限无穷，别人“把手牌补至体力上限”之类的效果最多给几张 */
const MAX_ENDLESS_DRAW = 5;
/** 【三清】的手牌上限加成 */
const SANQING_HAND = 3;
/** 【玄道】每濒死几次，便能令人弃牌；弃的张数、比对的倍数、扣减的体力上限也都是三 */
const XUANDAO_CYCLE = 3;

/** 正在结算、让别人冻结的基本牌。基本牌会套着基本牌（【杀】里打【酒】【桃】），所以要记一组 */
const freezing = new Set();
const isFreezing = () => {
	for (const evt of freezing) {
		if (evt.finished) freezing.delete(evt);
	}
	return freezing.size > 0;
};
const frozenPlayers = () => game.players.concat(game.dead).filter(current => current.skills.includes("zc_hundun_frozen"));

/** 本回合用【三清】拼过点的角色 */
const comparedTargets = player => player.getStorage("zc_sanqing_used");

/** 能不能和 target 拼点：自己的拼点牌取自牌堆底，所以自己没有手牌也行 */
const canDuel = (player, target) => target !== player && !comparedTargets(player).includes(target) && player.canCompare(target, true);

/** 手里有没有能用在 target 身上的伤害牌，电脑靠它决定想赢还是想输 */
const hasDamageCardFor = (player, target) => player.hasCard(card => isDamageCard(card, player) && player.canUse(card, target) && get.effect(target, card, player, player) > 0, "hs");

/** 从牌堆中部随机挑一张还没亮过的牌（掐头去尾各四分之一），牌留在原处 */
function peekMiddle(seen) {
	const pile = Array.from(ui.cardPile.childNodes);
	const edge = Math.floor(pile.length / 4);
	const unseen = cards => cards.filter(card => !seen.includes(card));
	const middle = unseen(pile.slice(edge, pile.length - edge));
	return (middle.length ? middle : unseen(pile)).randomGet();
}

/**
 * 体力上限无穷，收走别人的技能后，“亮出体力上限张牌”会把牌堆抽干判平局，这里一并夹住。
 * 开局后由 extension.js 调用一次。
 */
export function capEndlessDeal() {
	for (const deal of ["cards", "bottomCards"]) {
		const origin = get[deal];
		if (!origin._zcCapped) {
			get[deal] = function (num, ...args) {
				return origin.call(this, num === Infinity ? MAX_ENDLESS_DRAW : num, ...args);
			};
			get[deal]._zcCapped = true;
		}
	}
}

/** 【乐不思蜀】【兵粮寸断】进了 player 的判定区，找当初是谁对他用的 */
function placedBy(judge, player) {
	const { card } = judge;
	const cards = [card, ...(card[card.cardSymbol]?.cards ?? [])];
	return game.getAllGlobalHistory("useCard", evt => evt.targets.includes(player) && evt.cards.some(current => cards.includes(current))).at(-1);
}

/**
 * 【玄祖】别人对 player 使用的牌，是不是被他自己出牌化解了
 * @returns {{ source: Player, card: Card } | undefined} 谁的什么牌
 */
function counteredCard(event, player, name) {
	let use = event;
	if (name === "useCardAfter") {
		// 判定阶段用【无懈可击】抵消延时锦囊
		const judge = event.card.name === "wuxie" && event.getParent()._trigger;
		if (judge?.name !== "phaseJudge" || judge.player !== player || !judge.cancelled) {
			return;
		}
		use = placedBy(judge, player);
	} else if (event.type !== "card" || event.target !== player) {
		return;
	} else if (name === "eventNeutralized" && event._neutralize_event?.player !== player) {
		return;
	} else if (name === "useCardToEnd") {
		// 【南蛮入侵】【万箭齐发】【决斗】：打出过牌，并且撑到了最后
		const failed = event.name === "juedou" ? event.turn === player : event.shaRequired > 0 || event.shanRequired > 0;
		if (failed || !player.hasHistory("respond", evt => evt.getParent(parent => parent === event, true))) {
			return;
		}
	}
	if (use && use.player !== player && use.player.isIn()) {
		return { source: use.player, card: use.card };
	}
}

/** 判定牌刚从牌堆翻出来，还不算“你的伤害牌”，颜色照牌面，不然【玄道】永远对不上 */
const isJudging = card => game.players.some(current => current.judging.includes(card));

/** 【玄道】要扣体力上限：点数之和、各自的点数，没有一个是三的倍数 */
const missesThree = points => points.length > 0 && [...points, points.reduce((sum, point) => sum + point, 0)].every(point => point % XUANDAO_CYCLE !== 0);

/** 电脑挑哪几张弃：先躲开扣体力上限，再挑最不值钱的 */
function cheapestDiscard(player, num) {
	const options = player.getDiscardableCards(player, "he").map(card => ({ card, cost: get.value(card, player), point: get.number(card, player) || 0 }));
	let best = { total: Infinity, picked: [] };
	const walk = (from, picked) => {
		if (picked.length === num) {
			const total = picked.reduce((sum, { cost }) => sum + cost, missesThree(picked.map(({ point }) => point)) ? 100 : 0);
			if (total < best.total) {
				best = { total, picked };
			}
			return;
		}
		for (let i = from; i < options.length; i++) {
			walk(i + 1, [...picked, options[i]]);
		}
	};
	walk(0, []);
	return best.picked.map(({ card }) => card);
}

const pointOf = card => get.number(card, false);
const LESS = "小于";
const NOT_LESS = "大于等于";

export const character = {
	zc_taiqing: {
		sex: "male",
		group: "qun",
		hp: 1,
		maxHp: Infinity,
		skills: ["zc_hundun", "zc_sanqing", "zc_xuandao", "zc_tianci", "zc_xuanzu", "zc_huanhua"],
		img: `extension/${EXT}/image/character/zc_taiqing.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_taiqing.mp3`],
	},
};

export const characterTitle = {
	zc_taiqing: "太上老君",
};

export const characterIntro = {
	zc_taiqing: "太清道德天尊，即太上老君，道教三清之一，居太清境大赤天。道教以其为“道”之化身，历劫传经，老子即其降世之身，著《道德经》五千言。曰“道生一，一生二，二生三，三生万物”。（自创武将）",
};

export const skill = {
	...tianciSkill,

	// 混沌
	zc_hundun: {
		audio: SKILL_AUDIO,
		trigger: { player: ["useCardBegin", "respondBegin"] },
		forced: true,
		popup: false,
		// 抢在所有人的技能之前冻结
		firstDo: true,
		priority: 100,
		filter(event) {
			return get.type(event.card) === "basic";
		},
		async content(event, trigger, player) {
			freezing.add(trigger);
			const others = game.filterPlayer(current => current !== player);
			// 每张基本牌都会触发，语音和播报一回合只来一次
			if (!player.hasSkill("zc_hundun_told", null, false, false)) {
				player.addTempSkill("zc_hundun_told");
				player.logSkill("zc_hundun", others);
			}
			for (const current of others) {
				current.addSkill("zc_hundun_frozen");
			}
		},
		mod: {
			targetInRange: () => true,
			suit(card) {
				if (isDamageCard(card) && !isJudging(card)) {
					return "none";
				}
			},
		},
		group: ["zc_hundun_thaw", "zc_hundun_plain"],
		subSkill: {
			// 转化来的伤害牌（两张牌当【杀】之类）颜色在转化时就定了，用出来时再抹掉
			plain: {
				trigger: { player: ["useCardBegin", "respondBegin"] },
				forced: true,
				silent: true,
				popup: false,
				firstDo: true,
				priority: 101,
				filter(event) {
					return isDamageCard(event.card);
				},
				async content(event, trigger) {
					trigger.card.suit = "none";
					trigger.card.color = "none";
				},
			},
			thaw: {
				trigger: { player: ["useCardAfter", "useCardCancelled", "respondAfter", "respondCancelled"] },
				forced: true,
				silent: true,
				popup: false,
				firstDo: true,
				priority: 100,
				forceDie: true,
				filter() {
					return !isFreezing() && frozenPlayers().length > 0;
				},
				async content() {
					for (const current of frozenPlayers()) {
						current.removeSkill("zc_hundun_frozen");
					}
				},
			},
			told: { charlotte: true },
			frozen: {
				charlotte: true,
				init(player, skill) {
					player.addSkillBlocker(skill);
					// 引擎的 skillBlocker 不管装备带来的技能，装备（含宝物）要另外停用
					player.disableSkill(skill, get.skillsFromEquips(player.getVCards("e")));
					player.node.zcFrost ??= ui.create.div(".zc-frost", "冻结", player);
				},
				onremove(player, skill) {
					player.removeSkillBlocker(skill);
					player.enableSkill(skill);
					player.node.zcFrost?.remove();
					delete player.node.zcFrost;
				},
				skillBlocker(skill) {
					return isFreezing() && !lib.skill[skill]?.charlotte;
				},
				mod: {
					// 【木牛流马】里的牌也拿不出来
					cardEnabled2(card) {
						if (isFreezing() && get.itemtype(card) === "card" && card.hasGaintag("muniu")) {
							return false;
						}
					},
				},
			},
		},
		ai: { threaten: 2 },
	},

	// 三清
	zc_sanqing: {
		audio: SKILL_AUDIO,
		enable: "phaseUse",
		usable: SANQING_GAIN,
		filter(event, player) {
			return game.hasPlayer(target => canDuel(player, target));
		},
		filterTarget(card, player, target) {
			return canDuel(player, target);
		},
		prompt() {
			const num = SANQING_GAIN - comparedTargets(get.player()).length;
			return `与一名角色拼点，你的拼点牌从牌堆底三张中挑选。若你赢，其下一次被伤害牌指定时，此牌对其结算${get.cnNumber(num)}次；若你没赢，你摸${get.cnNumber(num)}张牌`;
		},
		async content(event, trigger, player) {
			const { target } = event;
			player.addTempSkill("zc_sanqing_used");
			player.markAuto("zc_sanqing_used", [target]);
			const num = SANQING_GAIN + 1 - comparedTargets(player).length;
			const wantWin = num > 1 && get.attitude(player, target) < 0 && hasDamageCardFor(player, target);
			const { links } = await player
				.chooseButton(["三清：从牌堆底三张牌中选择你的拼点牌", get.bottomCards(3, true)], true)
				.set("wantWin", wantWin)
				.set("ai", button => (get.event().wantWin ? 1 : -1) * pointOf(button.link) + 14)
				.forResult();
			await game.cardsGotoOrdering(links);
			const next = player.chooseToCompare(target);
			next.fixedResult = { ...next.fixedResult, [player.playerid]: links[0] };
			const { bool, cancelled } = await next.forResult();
			if (cancelled) {
				return;
			}
			if (!bool) {
				await player.draw(num);
				return;
			}
			if (num > 1 && target.isIn()) {
				// 上一次赢来的还没用掉时，取多的那个
				const storage = Math.max(num, target.storage.zc_sanqing_echo ?? 0);
				target.addSkill("zc_sanqing_echo");
				target.storage.zc_sanqing_echo = storage;
				target.markSkill("zc_sanqing_echo");
				game.log(target, "下一次被伤害牌指定时，此牌对其结算", `#y${get.cnNumber(storage)}次`);
			}
		},
		subSkill: {
			used: { charlotte: true, onremove: true },
			echo: {
				charlotte: true,
				trigger: { target: "useCardToTargeted" },
				forced: true,
				popup: false,
				filter(event) {
					return isDamageCard(event.card);
				},
				async content(event, trigger, player) {
					const extra = player.storage.zc_sanqing_echo - 1;
					const use = trigger.getParent();
					player.removeSkill("zc_sanqing_echo");
					player.popup("三清", "metal");
					game.log(trigger.card, "对", player, "结算", `#y${get.cnNumber(extra + 1)}次`);
					if (use.targets.length === 1 || get.info(trigger.card, false).multitarget) {
						use.effectCount += extra;
						return;
					}
					// 群体牌只对这一名角色多结算：把他在目标里多排几位，并记成“已经指定过”
					const again = Array(extra).fill(player);
					use.targets.splice(use.targets.indexOf(player), 0, ...again);
					use.triggeredTargets4.push(...again);
				},
				onremove: true,
				mark: true,
				marktext: "清",
				intro: {
					name: "三清",
					content: "下一次被伤害牌指定时，此牌对你结算#次",
				},
				ai: {
					effect: {
						target(card, player, target) {
							if (isDamageCard(card)) {
								return target.storage.zc_sanqing_echo;
							}
						},
					},
				},
			},
		},
		mod: {
			maxHandcard: (player, num) => num + SANQING_HAND,
		},
		ai: {
			order: 11,
			result: {
				player(player) {
					return SANQING_GAIN - comparedTargets(player).length;
				},
				target: -1.2,
			},
		},
	},

	// 玄道
	zc_xuandao: {
		audio: SKILL_AUDIO,
		trigger: { player: "dying" },
		forced: true,
		// 别人的救人技能都排在后面：不倒就用不着救
		priority: 20,
		filter(event, player) {
			return player.hp <= 0;
		},
		logTarget: () => game.filterPlayer(),
		async content(event, trigger, player) {
			player.addMark("zc_xuandao", 1, false);
			const signs = [];
			for (const current of game.filterPlayer().sortBySeat(player)) {
				if (!current.isIn()) {
					continue;
				}
				const { card, color, number } = await current.judge(() => 0).forResult();
				if (card) {
					signs.push({ color, number, type: get.type2(card) });
				}
			}
			const same = key => signs.every(sign => sign[key] === signs[0][key]);
			const aligned = signs.length > 0 && ((same("color") && same("type")) || same("number"));
			if (aligned && (await paysForKill(trigger.source, player))) {
				player.popup("道尽");
				return;
			}
			await restoreToOne(player);
		},
		marktext: "道",
		intro: {
			name: "玄道",
			content: "已经历#次濒死，每满三次便可令一名角色弃置三张牌",
		},
		group: "zc_xuandao_trial",
		subSkill: {
			trial: {
				audio: "zc_xuandao",
				trigger: { player: "dyingAfter" },
				filter(event, player) {
					return player.isIn() && player.countMark("zc_xuandao") >= XUANDAO_CYCLE && game.hasPlayer(target => target.countDiscardableCards(target, "he") > 0);
				},
				async cost(event, trigger, player) {
					player.removeMark("zc_xuandao", XUANDAO_CYCLE, false);
					event.result = await player
						.chooseTarget("玄道：是否令一名角色弃置三张牌？", "若弃置牌的点数之和与各自的点数都不是3的倍数，其扣减3点体力上限", (card, player, target) => target.countDiscardableCards(target, "he") > 0)
						.set("ai", target => {
							const player = get.player();
							const att = get.attitude(player, target);
							// 牌越少越难躲；体力上限不多于三的，躲不开就是死
							return -att * ((target.countCards("he") > XUANDAO_CYCLE ? 1 : 1.6) + (target.maxHp <= XUANDAO_CYCLE ? 0.8 : 0));
						})
						.forResult();
				},
				async content(event, trigger, player) {
					const [target] = event.targets;
					const num = Math.min(XUANDAO_CYCLE, target.countDiscardableCards(target, "he"));
					const { cards } = await target
						.chooseToDiscard("he", num, true)
						.set("prompt", `玄道：请弃置${get.cnNumber(num)}张牌`)
						.set("prompt2", "若点数之和与各自的点数都不是3的倍数，你扣减3点体力上限")
						.set("plan", cheapestDiscard(target, num))
						.set("ai", card => (get.event().plan.includes(card) ? 20 : 1) - get.value(card) / 100)
						.forResult();
					const points = (cards ?? []).map(card => get.number(card, target) || 0);
					if (!points.length) {
						return;
					}
					const missed = missesThree(points);
					game.log(target, "弃置牌的点数为", `#y${points.join("、")}`, "，合计", `#y${points.reduce((sum, point) => sum + point, 0)}`, missed ? "，没有一个是3的倍数" : "，躲过一劫");
					if (missed) {
						await target.loseMaxHp(XUANDAO_CYCLE);
					}
				},
			},
		},
		ai: { threaten: 0.6 },
	},

	// 玄祖
	zc_xuanzu: {
		audio: SKILL_AUDIO,
		trigger: { target: ["shaMiss", "useCardToEnd"], global: "eventNeutralized", player: "useCardAfter" },
		forced: true,
		filter: (event, player, name) => !!counteredCard(event, player, name),
		logTarget: (event, player, name) => counteredCard(event, player, name).source,
		async content(event, trigger, player) {
			const { source, card } = counteredCard(trigger, player, event.triggername);
			source.addTempSkill("zc_xuanzu_ban");
			source.markAuto("zc_xuanzu_ban", [[player, card.name]]);
			await source.chooseToDiscard("玄祖：请弃置一张牌", "he", true);
			if (source.isIn()) {
				await source.loseHp();
			}
		},
		subSkill: {
			ban: {
				charlotte: true,
				onremove: true,
				mark: true,
				marktext: "祖",
				intro: {
					name: "玄祖",
					content(storage) {
						return storage.map(([target, name]) => `本回合不能再对${get.translation(target)}使用【${get.translation(name)}】`).join("<br>");
					},
				},
				mod: {
					playerEnabled(card, player, target) {
						if (player.getStorage("zc_xuanzu_ban").some(([current, name]) => current === target && name === get.name(card, player))) {
							return false;
						}
					},
				},
			},
		},
	},

	// 幻化
	zc_huanhua: {
		audio: SKILL_AUDIO,
		trigger: { global: "roundStart" },
		forced: true,
		async content(event, trigger, player) {
			// 体力每轮重新猜：先回到 1，不算失去体力
			player.hp = 1;
			player.update();
			const seen = [peekMiddle([])];
			if (!seen[0]) {
				return;
			}
			await player.showCards(seen, "幻化：第一张牌");
			for (;;) {
				const last = seen.at(-1);
				const point = get.strNumber(pointOf(last));
				const { control } = await player
					.chooseControl(LESS, NOT_LESS)
					.set("dialog", [`幻化：下一张牌的点数与${point}相比？（已猜对${seen.length - 1}次，体力${player.hp}）`, seen.slice(-7)])
					.set("choice", pointOf(last) > 7 ? LESS : NOT_LESS)
					.set("ai", () => get.event().choice)
					.forResult();
				const card = peekMiddle(seen);
				if (!card) {
					return;
				}
				seen.push(card);
				const right = pointOf(card) < pointOf(last) === (control === LESS);
				game.log(player, "猜下一张牌的点数", `#y${control}${point}`, right ? "，猜对了" : "，猜错了");
				await player.showCards(card, `幻化：猜${control}${point}，${right ? "猜对，体力+1" : "猜错"}`);
				if (!right) {
					return;
				}
				await player.changeHp(1);
			}
		},
		group: "zc_huanhua_endless",
		subSkill: {
			// 体力上限无穷，“将手牌补至体力上限”会把牌堆抽干、直接判平局
			endless: {
				trigger: { player: "drawBegin" },
				forced: true,
				silent: true,
				popup: false,
				filter(event) {
					return event.num === Infinity;
				},
				async content(event, trigger) {
					trigger.num = MAX_ENDLESS_DRAW;
				},
			},
		},
	},
};

/**
 * 【玄道】判定全都对上时，问令他濒死的角色愿不愿意真的失去1点体力
 * @returns {Promise<boolean>} 体力确实少了才算
 */
async function paysForKill(source, player) {
	if (!source?.isIn() || source === player) {
		return false;
	}
	const { bool } = await source
		.chooseBool(`玄道：判定已对上，是否失去1点体力，令${get.translation(player)}无法回复体力、继续濒死？`)
		.set("choice", get.attitude(source, player) < 0 && source.hp > 1)
		.set("ai", () => get.event().choice)
		.forResult();
	if (!bool) {
		return false;
	}
	player.line(source, "black");
	const { hp } = source;
	await source.loseHp();
	return source.hp < hp || !source.isIn();
}

export const translate = {
	zc_taiqing: "太清道德天尊",

	zc_hundun: "混沌",
	zc_hundun_info: "锁定技。你使用牌无距离限制，你的伤害牌均为无色。当你使用或打出基本牌时，其他角色的所有技能与装备（包括宝物）均被冻结，直到此牌结算完成。",

	zc_sanqing: "三清",
	zc_sanqing_info: "出牌阶段限三次，每名角色每回合限一次，你可以与一名其他角色拼点，你的拼点牌改为从牌堆底三张牌中选择一张。若你赢，其下一次成为伤害牌的目标时，此牌对其结算三次；若你没赢，你摸三张牌。本回合每发动过一次，结算次数与摸牌数便减一。锁定技，你的手牌上限始终+3。",

	zc_xuandao: "玄道",
	zc_xuandao_info: "锁定技。当你进入濒死状态时，所有角色依次判定：若这些判定牌颜色与类型均相同，或点数均相同，且令你濒死的角色愿意失去1点体力，则你继续濒死；否则你回复体力至1点。你每经历三次濒死，便可以令一名角色弃置三张牌（不足则全弃），若这些牌的点数之和与各自的点数都不是3的倍数，其扣减3点体力上限。",

	zc_tianci: "天慈",
	zc_tianci_info: "锁定技。你第一次将要击杀一名其他角色时（救治都已无效），改为令其获得“慈”标记：其回复体力至1点，扣减3点体力上限（至少保留1点），永久失去三个武将技能（不足则全部失去），摸三张牌，手牌上限与攻击范围永久+3；若此时是你的回合，你本回合不能再对其使用伤害牌。其此后每次濒死时，只能自救，并随机废除一个装备栏（头一次不废除宝物栏，且失去“慈”增加的手牌上限）。其装备栏全部废除时，其直接阵亡，你获得其全部技能，直到游戏结束。",
	zc_tianci_reap: "天慈",
	zc_tianci_mercy: "慈",

	zc_xuanzu: "玄祖",
	zc_xuanzu_info: "锁定技。其他角色对你使用的牌（包括【南蛮入侵】【万箭齐发】【决斗】与延时锦囊牌）被你使用或打出牌抵消后，其本回合不能再对你使用同名牌，且需弃置一张牌并失去1点体力。",

	zc_huanhua: "幻化",
	zc_huanhua_info: "锁定技。每轮开始时，你的体力值变为1，然后从牌堆中部随机亮出一张牌，你猜测下一张随机亮出的牌点数小于它，还是大于或等于它：若猜对，你体力值+1（不封顶）并继续猜；若猜错，结束此流程。",

	[`#ext:${EXT}/audio/skill/zc_hundun1`]: "有物混成，先天地生。",
	[`#ext:${EXT}/audio/skill/zc_hundun2`]: "混沌未分，万法皆寂。",
	[`#ext:${EXT}/audio/skill/zc_sanqing1`]: "老君一炁，化三清！",
	[`#ext:${EXT}/audio/skill/zc_sanqing2`]: "道生一，一生二，二生三，三生万物。",
	[`#ext:${EXT}/audio/skill/zc_xuandao1`]: "玄之又玄，众妙之门。",
	[`#ext:${EXT}/audio/skill/zc_xuandao2`]: "谷神不死，绵绵若存。",
	[`#ext:${EXT}/audio/skill/zc_tianci1`]: "我有三宝，一曰慈。",
	[`#ext:${EXT}/audio/skill/zc_tianci2`]: "天将救之，以慈卫之。",
	[`#ext:${EXT}/audio/skill/zc_tianci_reap1`]: "天网恢恢，疏而不失。",
	[`#ext:${EXT}/audio/skill/zc_xuanzu1`]: "飘风不终朝，骤雨不终日。",
	[`#ext:${EXT}/audio/skill/zc_xuanzu2`]: "天下之至柔，驰骋天下之至坚。",
	[`#ext:${EXT}/audio/skill/zc_huanhua1`]: "祸兮，福之所倚；福兮，祸之所伏。",
	[`#ext:${EXT}/audio/skill/zc_huanhua2`]: "有无相生，难易相成。",
	[`#ext:${EXT}/audio/die/zc_taiqing:die`]: "功遂身退……天之道也……",
};
