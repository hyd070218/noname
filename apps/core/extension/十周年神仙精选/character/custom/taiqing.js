/**
 * 群·太清道德天尊（自创）
 *
 * 技能照设计者 Yidong 的手稿做，没有为强度删改，以后调整先问设计者。
 * 体力 1/3：靠【幻化】每轮猜两次点数回复体力，靠【玄道】濒死不倒，
 * 靠【混沌】让别人在他出基本牌时什么都发动不了，靠【三清】把一张伤害牌打成三张。
 * 【天慈】步骤多，单独放在 tianci.js。
 */
import { lib, game, ui, get, _status } from "noname";
import { EXT, SKILL_AUDIO, cutMaxHp, cuttableMaxHp, isDamageCard, restoreTo } from "./shared.js";
import { tianciSkill } from "./tianci.js";

/** 【三清】第一次拼点的收益，本回合每多拼一次减一 */
const SANQING_GAIN = 3;
/** 【三清】的手牌上限，也是回合外的手牌数，始终是这个数，体力和别的技能都改不了 */
const SANQING_HAND = 3;
/** 【玄道】令人弃牌的张数、比对的倍数、扣减的体力上限；每濒死几次，令人弃牌时还会扣减体力上限。都是三 */
const XUANDAO_CYCLE = 3;
/** 【玄道】经历过这么多次濒死之后，判定换一套，也不用谁点头 */
const XUANDAO_LIMIT = 9;
/** 体力上限，当地主、当主公也不加 */
const MAX_HP = 3;
/** 【幻化】每轮猜几次 */
const HUANHUA_GUESSES = 2;

/** 正在结算、让别人冻结的基本牌。基本牌会套着基本牌（【杀】里打【酒】【桃】），所以要记一组 */
const freezing = new Set();
const isFreezing = () => {
	for (const evt of freezing) {
		// 有的技能会“结束一切结算”，牌的事件停在半路、永远不会标成结束，所以还要看它是不是仍在进行
		if (evt.finished || !isUnderway(evt)) freezing.delete(evt);
	}
	return freezing.size > 0;
};
const isUnderway = evt => {
	for (let current = _status.event; current; current = current.parent) {
		if (current === evt) return true;
	}
	return false;
};
const thaw = () => {
	for (const current of game.players.concat(game.dead)) {
		if (current.skills.includes("zc_hundun_frozen")) current.removeSkill("zc_hundun_frozen");
	}
};
const anyFrozen = () => game.players.concat(game.dead).some(current => current.skills.includes("zc_hundun_frozen"));

/** 【三清】拼点时，点数是几的倍数视为 K */
const CLASH_MULTIPLE = 3;
const KING = 13;
/** 本体亮拼点牌时，对方那张晚 200 毫秒才摆上桌；等它摆好再写，这时牌还没翻过来 */
const CLASH_CARD_DELAY = 250;
const isKingly = point => point > 0 && point < KING && point % CLASH_MULTIPLE === 0;
const clashPoint = card => (isKingly(pointOf(card)) ? KING : pointOf(card));

/** 在拼点牌的牌面上把点数改写成 K，并注明原来是几 */
function crown(node, card) {
	if (!node || node.querySelector(".zc-king") || !isKingly(pointOf(card))) {
		return;
	}
	ui.create.div(".zc-king", "K", node);
	ui.create.div(".zc-king-note", `${get.strNumber(pointOf(card))}视为K`, node);
}

/** 拼点牌的按钮，牌面同样写明 */
function clashButton(card, type, ...rest) {
	const node = ui.create.buttonPresets.card(card, "card", ...rest);
	crown(node, card);
	return node;
}

/** 本回合用【三清】拼过点的角色 */
const comparedTargets = player => player.getStorage("zc_sanqing_used");

/** 也要把手牌固定在某个数的技能：回合外以【三清】的三张为准，它们先不动。经典神赵云、高达一号【绝境】是四张 */
const HAND_KEEPERS = ["boss_juejing2"];

/** player 的这个技能会不会和【三清】的回合外三张手牌对着干 */
function isHandClash(event, player, skill) {
	const filling = Boolean(event.getParent("zc_sanqing_hold", true));
	if (HAND_KEEPERS.includes(skill)) {
		return filling || isOffTurn(player);
	}
	// 神姜维【天任】弃牌攒标记、又摸两张，凑手牌的这一下只攒标记、不摸牌
	return skill === "tianren_maxHp" && filling;
}

/** 能不能和 target 拼点：自己的拼点牌取自牌堆底，所以自己没有手牌也行 */
const canDuel = (player, target) => target !== player && !comparedTargets(player).includes(target) && player.canCompare(target, true);

/** 【三清】现在是不是他的回合外。开局发牌到第一个回合之间不属于任何人的回合，不算；自己的回合一结束就算 */
const isOffTurn = (player, name) => name === "phaseAfter" || (!!_status.currentPhase && _status.currentPhase !== player);

/** 学来的技能不许弃手牌（李丰【屯储】），这样的牌凑手牌时照样拿得走；别人不许弃的（神庞统【乱锁】）还是听他的 */
const isSelfLocked = (card, player) => game.expandSkills(player.getSkills(null, false, false)).some(id => !lib.skill[id]?.charlotte && lib.skill[id]?.mod?.cardDiscardable?.(card, player) === false);

/** 【三清】把手牌凑成三张：少了摸，多了弃，别的技能照常响应 */
async function fillHand(player) {
	const extra = player.countCards("h") - SANQING_HAND;
	if (extra < 0) {
		await player.draw(-extra);
	}
	const num = Math.min(extra, player.countDiscardableCards(player, "h"));
	if (num > 0) {
		await player.chooseToDiscard("h", num, true).set("prompt", trimPrompt(num));
	}
}

/** 【三清】凑完又被别的技能改动时用：直接把牌搬成三张，不算摸牌、弃牌，谁的技能都不响应 */
async function forceHand(player) {
	const extra = player.countCards("h") - SANQING_HAND;
	let moving;
	if (extra < 0) {
		moving = player.gain(get.cards(-extra), "draw");
	} else {
		// 不许弃的牌先留着，等能弃了再弃
		const movable = player.getCards("h", card => lib.filter.cardDiscardable(card, player) || isSelfLocked(card, player));
		const num = Math.min(extra, movable.length);
		if (!num) {
			return;
		}
		const { cards } = await player
			.chooseCard("h", num, true, card => get.event().movable.includes(card))
			.set("movable", movable)
			.set("prompt", trimPrompt(num))
			.set("ai", get.unuseful)
			.forResult();
		if (!cards?.length) {
			return;
		}
		game.log(player, "将", cards, "置入了弃牌堆");
		moving = player.lose(cards, ui.discardPile, "visible");
		moving.type = "loseToDiscardpile";
		moving.getlx = false;
	}
	moving._triggered = null;
	await moving;
}

const trimPrompt = num => `三清：你的回合外，手牌数始终为${SANQING_HAND}，请弃置${get.cnNumber(num)}张手牌`;

/** 手里有没有能用在 target 身上的伤害牌，电脑靠它决定想赢还是想输 */
const hasDamageCardFor = (player, target) => player.hasCard(card => isDamageCard(card, player) && player.canUse(card, target) && get.effect(target, card, player, player) > 0, "hs");

/** 【三清】对方怎么挑拼点牌：向着太清的挑小的，不然挑大的，差不多时出不值钱的 */
const clashChoice = (player, target) => card => (get.attitude(target, player) > 0 ? -1 : 1) * clashPoint(card) - get.value(card, target) / 5;

/** 从牌堆中部随机挑一张还没亮过的牌（掐头去尾各四分之一），牌留在原处 */
function peekMiddle(seen) {
	const pile = Array.from(ui.cardPile.childNodes);
	const edge = Math.floor(pile.length / 4);
	const unseen = cards => cards.filter(card => !seen.includes(card));
	const middle = unseen(pile.slice(edge, pile.length - edge));
	return (middle.length ? middle : unseen(pile)).randomGet();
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

const sumOf = points => points.reduce((sum, point) => sum + point, 0);
const isTriple = point => point > 0 && point % XUANDAO_CYCLE === 0;

/**
 * 【玄道】令一名角色判定一次，判定被中止时没有结果。
 * 单独包成一个事件，是因为中止判定的技能（TW皇甫嵩【讨乱】）会把发起判定的整个事件一起停掉，包一层就只作废这一次
 */
async function judgeSign(target) {
	const next = game.createEvent("zc_xuandao_sign", false);
	next.player = target;
	next.setContent(async event => {
		event.result = await target.judge(() => 0).forResult();
	});
	return (await next.forResult()) ?? {};
}

/** 【玄道】弃牌的人要失去体力：点数加起来不是三的倍数。令他濒死的人、他选中的人都这么算 */
const failsToll = points => !isTriple(sumOf(points));

/**
 * 电脑挑哪几张弃：先躲开惩罚，再挑最不值钱的
 * @param {string} position 从哪些区域里挑，"h" 手牌、"he" 手牌和装备
 * @param {(points: number[]) => number} penaltyOf 弃这几张要受的惩罚相当于几分牌
 */
function cheapestDiscard(player, position, num, penaltyOf) {
	const options = player.getDiscardableCards(player, position).map(card => ({ card, cost: get.value(card, player), point: get.number(card, player) || 0 }));
	let best = { total: Infinity, picked: [] };
	const walk = (from, picked) => {
		if (picked.length === num) {
			const total = picked.reduce((sum, { cost }) => sum + cost, penaltyOf(picked.map(({ point }) => point)));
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

/**
 * 【玄道】弃置三张牌（不足则全弃）
 * @returns {Promise<number[]>} 弃掉的牌的点数，没牌可弃时是空的
 */
async function discardThree(target, position, warning, penaltyOf) {
	const num = Math.min(XUANDAO_CYCLE, target.countDiscardableCards(target, position));
	if (!num) {
		return [];
	}
	const { cards } = await target
		.chooseToDiscard(position, num, true)
		.set("prompt", `玄道：请弃置${get.cnNumber(num)}张${position === "h" ? "手牌" : "牌"}`)
		.set("prompt2", warning)
		.set("plan", cheapestDiscard(target, position, num, penaltyOf))
		.set("ai", card => (get.event().plan.includes(card) ? 20 : 1) - get.value(card) / 100)
		.forResult();
	return (cards ?? []).map(card => get.number(card, target) || 0);
}

/**
 * 【玄道】令他濒死的角色弃置三张手牌，点数不对便失去1点体力
 * @returns {Promise<boolean>} 有没有弃牌；一张手牌都没有的人，没法让他继续濒死
 */
async function payToll(source) {
	const points = await discardThree(source, "h", "若点数之和不为3的倍数，你失去1点体力", points => (failsToll(points) ? (source.hp > 1 ? 10 : 100) : 0));
	if (!points.length) {
		game.log(source, "没有手牌可弃");
		return false;
	}
	const failed = failsToll(points);
	game.log(source, "弃置牌的点数为", `#y${points.join("、")}`, "，合计", `#y${sumOf(points)}`, failed ? "，不是3的倍数" : "，躲过一劫");
	if (failed && source.isIn()) {
		await source.loseHp();
	}
	return true;
}

/** 体力上限至多为三 */
function capMaxHp(player) {
	if (player.maxHp > MAX_HP) {
		player.maxHp = MAX_HP;
		player.hp = Math.min(player.hp, MAX_HP);
		player.update();
	}
}

/** 【玄道】第几次濒死时，被令弃牌的人点数不对还要扣体力上限：三、六、九…… */
const isHeavy = count => count % XUANDAO_CYCLE === 0;

const pointOf = card => get.number(card, false);
const LESS = "小于";
const NOT_LESS = "大于等于";

export const character = {
	zc_taiqing: {
		sex: "male",
		group: "qun",
		hp: 1,
		maxHp: MAX_HP,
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
		// 结算到一半失去这个技能，也不能把别人一直冻着
		onremove: thaw,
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
				// global 那几个时机是保险：牌的结算被别的技能掐断时，前面几个都不会来
				trigger: { player: ["useCardAfter", "useCardCancelled", "respondAfter", "respondCancelled"], global: ["useCardBefore", "phaseBefore", "phaseAfter"] },
				forced: true,
				silent: true,
				popup: false,
				firstDo: true,
				priority: 100,
				forceDie: true,
				filter() {
					return !isFreezing() && anyFrozen();
				},
				content: async () => thaw(),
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
			return `与一名角色拼点（从牌堆底三张中选拼点牌）：若你赢，其下次成为伤害牌的目标时，此牌对其结算${get.cnNumber(num)}次；若你没赢，你摸${get.cnNumber(num)}张牌`;
		},
		async content(event, trigger, player) {
			const { target } = event;
			player.addTempSkill("zc_sanqing_used");
			player.markAuto("zc_sanqing_used", [target]);
			const num = SANQING_GAIN + 1 - comparedTargets(player).length;
			const wantWin = num > 1 && get.attitude(player, target) < 0 && hasDamageCardFor(player, target);
			const { links } = await player
				.chooseButton(["三清：选择你的拼点牌", [get.bottomCards(3, true), clashButton]], true)
				.set("wantWin", wantWin)
				.set("ai", button => (get.event().wantWin ? 1 : -1) * clashPoint(button.link) + 14)
				.forResult();
			await game.cardsGotoOrdering(links);
			const next = player.chooseToCompare(target, clashChoice(player, target));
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
		group: ["zc_sanqing_king", "zc_sanqing_edge", "zc_sanqing_hold"],
		subSkill: {
			used: { charlotte: true, onremove: true },
			// 回合外手牌数始终为 3：少了补上，多了弃掉
			hold: {
				trigger: {
					player: ["loseAfter", "phaseAfter"],
					global: ["gainAfter", "loseAsyncAfter", "equipAfter", "addJudgeAfter", "addToExpansionAfter", "phaseBeginStart"],
				},
				forced: true,
				silent: true,
				popup: false,
				filter(event, player, name) {
					// 换牌、拿牌做到一半（getlx 为 false）先不管，等整件事做完；正在凑的时候又变了，由外面那一层接着凑
					return event.getlx !== false && isOffTurn(player, name) && player.countCards("h") !== SANQING_HAND && !event.getParent("zc_sanqing_hold", true);
				},
				async content(event, trigger, player) {
					await fillHand(player);
					// 刚凑好又被响应的技能弄乱了（弃牌就摸牌、摸牌数减少……）：第二次谁也不惊动，不然会来回不停
					if (player.isIn()) {
						await forceHand(player);
					}
				},
				hookTrigger: {
					block: (event, player, name, skill) => isHandClash(event, player, skill),
				},
				ai: {
					// 拆他的手牌没有用，他自己出【杀】【闪】也不心疼
					noh: true,
					freeSha: true,
					freeShan: true,
					skillTagFilter: player => isOffTurn(player) && player.countCards("h") <= SANQING_HAND,
				},
			},
			// 太清参与的拼点，双方点数为 3 的倍数的牌都视为 K；要赶在别人“点数加几”之前
			king: {
				trigger: { global: "compare" },
				forced: true,
				silent: true,
				popup: false,
				firstDo: true,
				priority: 50,
				filter(event, player) {
					return [event.player, event.tempplayer, event.target, ...(event.targets ?? [])].includes(player);
				},
				async content(event, trigger) {
					for (const [num, side] of [
						["num1", "card1"],
						["num2", "card2"],
					]) {
						const card = trigger[side];
						if (isKingly(trigger[num])) {
							trigger[num] = KING;
							game.log(card, "视为", "#yK");
						}
						// 和好几个人依次拼点时，自己那张每次都重新亮出来，要重新写
						if (trigger[num] === KING && card) {
							setTimeout(() => crown(card.clone, card), CLASH_CARD_DELAY);
						}
					}
				},
			},
			// 点数相同也算太清赢
			edge: {
				trigger: { player: "compareFixing", target: "compareFixing" },
				forced: true,
				silent: true,
				popup: false,
				lastDo: true,
				filter(event, player) {
					if (event.forceWinner) {
						return false;
					}
					if (event.compareMeanwhile) {
						// 好几个人一起拼点：没人独占最大，而他正是最大之一
						return !event.winner && (event.player === player ? event.num1 : event.num2) === event.maxNum;
					}
					return event.num1 === event.num2;
				},
				async content(event, trigger, player) {
					trigger.forceWinner = player;
				},
			},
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
					player.addTempSkill("zc_sanqing_beat");
					use.zcBeats ??= new Map();
					use.zcBeats.set(player, 0);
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
			// 每次结算都报一下是第几次，不然被闪掉、无懈掉的那几次看不出来
			beat: {
				charlotte: true,
				trigger: { target: "useCardToBegin" },
				forced: true,
				silent: true,
				popup: false,
				firstDo: true,
				filter(event, player) {
					return !!event.getParent().zcBeats?.has(player);
				},
				async content(event, trigger, player) {
					const { zcBeats } = trigger.getParent();
					const count = zcBeats.get(player) + 1;
					zcBeats.set(player, count);
					player.popup(`三清·第${get.cnNumber(count, true)}次`, "metal");
					game.log(trigger.card, "对", player, `第${get.cnNumber(count, true)}次结算`);
				},
			},
		},
		mod: {
			maxHandcardFinal: () => SANQING_HAND,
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
			// 记在这次濒死上，脱离濒死后令人弃牌时要用
			const count = (trigger.zcDyingCount = player.countMark("zc_xuandao"));
			const waning = count > XUANDAO_LIMIT;
			if (waning) {
				game.log(player, "已历九次濒死，", "#g【玄道】", "改看判定牌是否每张都是3的倍数，或花色是否均相同");
			}
			const signs = [];
			for (const current of game.filterPlayer().sortBySeat(player)) {
				if (!current.isIn()) {
					continue;
				}
				const { card, color, number, suit } = await judgeSign(current);
				if (card) {
					signs.push({ color, number, suit, type: get.type2(card) });
				}
			}
			// 判定完先让令他濒死的角色弃牌，再看他倒不倒
			const { source } = trigger;
			const paid = Boolean(source && source !== player && source.isIn()) && (await payToll(source));
			const same = key => signs.every(sign => sign[key] === signs[0][key]);
			let spent;
			if (waning) {
				const numbers = signs.map(({ number }) => number);
				spent = signs.length > 0 && (numbers.every(isTriple) || same("suit"));
				game.log("判定牌的点数为", `#y${numbers.join("、")}`, spent ? "，判定对上，" : "，判定没对上，", player, spent ? "继续濒死" : "回复体力");
			} else {
				spent = signs.length > 0 && ((same("color") && same("type")) || same("number")) && paid && (await wantsDown(source, player));
			}
			if (spent) {
				player.popup("道尽");
				return;
			}
			await restoreTo(player, 1);
		},
		marktext: "道",
		intro: {
			name: "玄道",
			content(storage) {
				const left = XUANDAO_LIMIT - storage;
				return [`已经历${storage}次濒死`, `再濒死${XUANDAO_CYCLE - (storage % XUANDAO_CYCLE)}次，被你令弃牌的角色若点数之和不为3的倍数，还会扣减3点体力上限`, left > 0 ? `再经历${left}次后，判定改看是否每张都是3的倍数，或花色是否均相同` : "判定已改为：每张都是3的倍数，或花色均相同，便继续濒死"].join("<br>");
			},
		},
		group: "zc_xuandao_trial",
		subSkill: {
			trial: {
				audio: "zc_xuandao",
				trigger: { player: "dyingAfter" },
				filter(event, player) {
					return player.isIn() && event.zcDyingCount > 0 && game.hasPlayer(target => target !== player && target.countDiscardableCards(target, "he") > 0);
				},
				async cost(event, trigger, player) {
					const heavy = isHeavy(trigger.zcDyingCount);
					event.result = await player
						.chooseTarget("玄道：是否令一名其他角色弃置三张牌？", `这是你第${get.cnNumber(trigger.zcDyingCount)}次濒死，若其弃置牌的点数之和不为3的倍数，其失去1点体力${heavy ? "并扣减3点体力上限（至少留1点）" : ""}`, (card, player, target) => target !== player && target.countDiscardableCards(target, "he") > 0)
						.set("heavy", heavy)
						.set("ai", target => {
							const player = get.player();
							const num = target.countDiscardableCards(target, "he");
							// 牌越少越凑不出 3 的倍数；体力越少，掉一点越疼；体力上限至少留 1 点，扣得多才值
							const hurt = 3 / Math.max(1, target.hp) + (get.event().heavy ? cuttableMaxHp(target, XUANDAO_CYCLE) : 0);
							return -get.attitude(player, target) * (Math.min(num, XUANDAO_CYCLE) + hurt * (num > XUANDAO_CYCLE ? 0.3 : 0.7));
						})
						.forResult();
				},
				async content(event, trigger, player) {
					const [target] = event.targets;
					const heavy = isHeavy(trigger.zcDyingCount);
					const penalty = target.hp > 1 && !(heavy && cuttableMaxHp(target, XUANDAO_CYCLE)) ? 10 : 100;
					const points = await discardThree(target, "he", `若点数之和不为3的倍数，你失去1点体力${heavy ? "并扣减3点体力上限（至少留1点）" : ""}`, points => (failsToll(points) ? penalty : 0));
					if (!points.length) {
						return;
					}
					const failed = failsToll(points);
					game.log(target, "弃置牌的点数为", `#y${points.join("、")}`, "，合计", `#y${sumOf(points)}`, failed ? "，不是3的倍数" : "，躲过一劫");
					if (!failed) {
						return;
					}
					// 先掉体力、再扣上限：反过来的话，上限压到 1 之后再掉 1 点就直接濒死了
					if (target.isIn()) {
						await target.loseHp();
					}
					if (heavy && target.isIn()) {
						await cutMaxHp(target, XUANDAO_CYCLE);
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
		init: capMaxHp,
		async content(event, trigger, player) {
			// 体力每轮重新猜：先回到 1，不算失去体力
			player.hp = 1;
			player.update();
			// 本体等到摸牌时才洗牌，牌堆剩得太少就先洗，不然没有牌可猜
			if (ui.cardPile.childNodes.length <= HUANHUA_GUESSES && ui.discardPile.hasChildNodes()) {
				await game.washCard();
			}
			const seen = [peekMiddle([])];
			if (!seen[0]) {
				return;
			}
			await player.showCards(seen, "幻化：第一张牌");
			let hits = 0;
			for (let turn = 1; turn <= HUANHUA_GUESSES; turn++) {
				const last = seen.at(-1);
				const point = get.strNumber(pointOf(last));
				const { control } = await player
					.chooseControl(LESS, NOT_LESS)
					.set("dialog", [`幻化：第${get.cnNumber(turn, true)}次猜，下一张牌的点数与${point}相比？（已猜对${hits}次）`, seen.slice()])
					.set("choice", pointOf(last) > 7 ? LESS : NOT_LESS)
					.set("ai", () => get.event().choice)
					.forResult();
				const card = peekMiddle(seen);
				if (!card) {
					break;
				}
				seen.push(card);
				const right = pointOf(card) < pointOf(last) === (control === LESS);
				hits += right ? 1 : 0;
				game.log(player, "猜下一张牌的点数", `#y${control}${point}`, right ? "，猜对了" : "，猜错了");
				await player.showCards(card, `幻化：猜${control}${point}，${right ? "猜对" : "猜错"}（共猜对${hits}次）`);
			}
			if (hits) {
				await restoreTo(player, 1 + hits);
			}
		},
		group: "zc_huanhua_cap",
		subSkill: {
			// 地主、主公的体力上限是本体在开局时直接加的，不走“加体力上限”的事件，所以开局时再压一次
			cap: {
				trigger: { global: "gameStart", player: "gainMaxHpAfter" },
				forced: true,
				silent: true,
				popup: false,
				firstDo: true,
				filter: (event, player) => player.maxHp > MAX_HP,
				async content(event, trigger, player) {
					capMaxHp(player);
				},
			},
		},
	},
};

/** 【玄道】判定全都对上时，问令他濒死的角色愿不愿意让他继续濒死 */
async function wantsDown(source, player) {
	if (!source.isIn()) {
		return false;
	}
	const { bool } = await source
		.chooseBool(`玄道：判定已对上，是否令${get.translation(player)}继续濒死？`)
		.set("choice", get.attitude(source, player) < 0)
		.set("ai", () => get.event().choice)
		.forResult();
	if (bool) {
		player.line(source, "black");
	}
	return bool;
}

export const translate = {
	zc_taiqing: "太清道德天尊",

	zc_hundun: "混沌",
	zc_hundun_info: "锁定技。你使用牌无距离限制；你的伤害牌均为无色；你使用或打出基本牌时，其他角色的技能和装备均被冻结，直到此牌结算完。",

	zc_sanqing: "三清",
	zc_sanqing_info: "出牌阶段限三次，每名角色每回合限一次，你可以与一名其他角色拼点（你从牌堆底三张牌中选择拼点牌）：若你赢，其下次成为伤害牌的目标时，此牌对其结算三次；若你没赢，你摸三张牌。本回合每发动过一次，结算次数和摸牌数减一。锁定技，你拼点时，双方点数为3的倍数的牌均视为K，点数相同算你赢；你的手牌上限始终为3；你的回合外，你的手牌数始终为3（不足则摸牌，超出则弃牌）。",

	zc_xuandao: "玄道",
	zc_xuandao_sign: "玄道",
	zc_xuandao_info: "锁定技。你每次进入濒死状态时，依次执行：①所有角色各判定一次；②令你濒死的其他角色弃置三张手牌（不足则全弃），若点数之和不为3的倍数，其失去1点体力；③若判定结果的颜色和类型均相同，或点数均相同，且该角色以此法弃过牌并愿意，你继续濒死，否则你回复体力至1点；④你脱离濒死后，可以令一名其他角色弃置三张牌（不足则全弃），若点数之和不为3的倍数，其失去1点体力，且若这是你第3、6、9……次濒死，其再扣减3点体力上限（若体力上限小于等于3，则扣减至1）。从你第十次濒死起，③中继续濒死的条件改为：判定结果的点数均为3的倍数，或花色均相同。",

	zc_tianci: "天慈",
	zc_tianci_info: "锁定技。其他角色首次将要被你击杀时（濒死后无法救回），改为获得“慈”：其回复体力至1点，扣减3点体力上限（若体力上限小于等于3，则扣减至1），永久失去你选择的三个技能，摸三张牌，手牌上限和攻击范围+3；你立即获得其原有的所有技能（含此次失去的）；若在你的回合，你本回合不能再对其使用伤害牌。其此后每次濒死时只能自救，并随机废除一个装备栏（首次不废除宝物栏，且手牌上限不再+3）；装备栏全部废除时，其直接阵亡。",
	zc_tianci_reap: "天慈",
	zc_tianci_mercy: "慈",

	zc_xuanzu: "玄祖",
	zc_xuanzu_info: "锁定技。其他角色对你使用的牌被你使用或打出牌抵消后（含【南蛮入侵】【万箭齐发】【决斗】），其弃置一张牌并失去1点体力，且本回合不能再对你使用同名牌。",

	zc_huanhua: "幻化",
	zc_huanhua_info: "锁定技。你的体力上限至多为3。每轮开始时，你的体力变为1点，然后从牌堆中部随机亮出一张牌，你猜下一张亮出的牌点数小于它，还是大于等于它，连猜两次，每猜对一次回复1点体力。",

	[`#ext:${EXT}/audio/skill/zc_hundun1`]: "天地未分，大道独存。",
	[`#ext:${EXT}/audio/skill/zc_hundun2`]: "大音希声，大象无形。",
	[`#ext:${EXT}/audio/skill/zc_sanqing1`]: "玄元一气，化作三清！",
	[`#ext:${EXT}/audio/skill/zc_sanqing2`]: "道生一，一生二，二生三，三生万物。",
	[`#ext:${EXT}/audio/skill/zc_xuandao1`]: "八卦炉中，九转丹成。",
	[`#ext:${EXT}/audio/skill/zc_xuandao2`]: "天道承负，因果不虚。",
	[`#ext:${EXT}/audio/skill/zc_tianci1`]: "上天有好生之德。",
	[`#ext:${EXT}/audio/skill/zc_tianci2`]: "吾有三宝，一曰慈。",
	[`#ext:${EXT}/audio/skill/zc_tianci_reap1`]: "来于道者，复归于道。",
	[`#ext:${EXT}/audio/skill/zc_xuanzu1`]: "天下之至柔，驰骋天下之至坚。",
	[`#ext:${EXT}/audio/skill/zc_xuanzu2`]: "金刚琢出，万法皆收！",
	[`#ext:${EXT}/audio/skill/zc_huanhua1`]: "祸兮，福之所倚；福兮，祸之所伏。",
	[`#ext:${EXT}/audio/skill/zc_huanhua2`]: "千变万化，终归于道。",
	[`#ext:${EXT}/audio/die/zc_taiqing:die`]: "函关已远，青牛西去……五千真言，留与人间……",
};
