/**
 * 明·武·朱元璋（自创）、他的太子，与【遗诏】换上的朱允炆
 *
 * 打法是“从一无所有到登基”：开局没有手牌，靠“洪武”起家；攒到 8 枚【开天】觉醒，拿到【独裁】。
 */
import { lib, game, ui, get, _status } from "noname";
import { EXT, SKILL_AUDIO, addCapped, brief, learnableSkills, makeUnstoppable, notSelf, shiftDamage, trueDamage } from "./shared.js";
import { chooseAllotment, chooseVictims, costOf } from "./allot.js";

const HONGWU = "zc_hongwu";
const HONGWU_MAX = 12;
const AWAKEN_AT = 8;

const addHongwu = (player, num) => addCapped(player, HONGWU, num, HONGWU_MAX);

/** 这个回合还能不能发动【洪武】（每回合限一次） */
const canUse = player => player.isIn() && player.countMark(HONGWU) > 0 && player.hasSkill("zc_hongwu") && !player.hasSkill("zc_hongwu_used", null, null, false);

/* ---------------- 洪武的六个效果 ---------------- */

/** @param {Player} player */
function effectsOf(player) {
	const max = game.countPlayer(notSelf(player));
	return [
		{ name: "屯田", cost: 1, text: x => `摸${x}张牌` },
		{ name: "圣断", cost: 1, text: x => `本回合你使用的下${x}张牌无距离和次数限制，且不能被响应` },
		{ name: "北伐", cost: 2, max, text: x => `对至多${x}名角色各造成1点真实伤害` },
		{ name: "揽权", cost: 3, max: 1, text: () => "获得一名其他角色的一个技能，直到你的下个回合开始" },
		{ name: "廷杖", cost: 5, max: 1, text: () => "令一名角色翻面" },
		{ name: "临朝", cost: 6, max: 1, text: () => "本回合结束后，你执行一个额外的回合" },
	];
}

/** 选一名角色，再从他的技能里挑一个学来 */
async function learnSkill(player) {
	const usable = target => learnableSkills(target).filter(skill => !player.hasSkill(skill, null, null, false));
	const [target] = await chooseVictims(player, "揽权：获得一名其他角色的一个技能", 1, current => current !== player && usable(current).length > 0);
	if (!target) {
		return;
	}
	const skills = usable(target);
	let [skill] = skills;
	if (skills.length > 1) {
		const result = await player
			.chooseButton([`揽权：选择${get.translation(target)}的一个技能`, [skills.map(id => [id, `<b>${get.translation(id)}</b>　${brief(id)}`]), "textbutton"]], true)
			.set("ai", button => 1 + get.skillRank(button.link, "inout"))
			.forResult();
		skill = result.links?.[0] ?? skill;
	}
	player.line(target, "green");
	await player.addTempSkills([skill], { player: "phaseBegin" });
}

/** 执行一个效果，num 是选了几次 */
async function runEffect(player, index, num) {
	switch (index) {
		case 0:
			await player.draw(num);
			break;
		case 1:
			makeUnstoppable(player, num);
			break;
		case 2:
			for (const target of await chooseVictims(player, `北伐：对至多${get.cnNumber(num)}名角色各造成1点真实伤害`, num, notSelf(player), target => get.damageEffect(target, player, player))) {
				player.line(target, "fire");
				await trueDamage(target, 1, player);
			}
			break;
		case 3:
			await learnSkill(player);
			break;
		case 4: {
			const [target] = await chooseVictims(
				player,
				"廷杖：令一名角色翻面",
				1,
				() => true,
				current => get.attitude(player, current) * (current.isTurnedOver() ? 1 : -1)
			);
			if (target) {
				player.line(target, "fire");
				await target.turnOver();
			}
			break;
		}
		case 5:
			player.insertPhase("zc_hongwu");
			game.log(player, "将执行一个额外的回合");
			break;
	}
}

/** 电脑的分法：没觉醒先攒着；能收尾就北伐，富余就再来一回合或罚人翻面，剩下的摸牌 */
function allotForAi(player, effects, marks) {
	const foes = game.filterPlayer(current => get.attitude(player, current) < 0);
	const counts = effects.map(() => 0);
	const saving = player.hp > 0 && player.hasSkill("zc_kaitian", null, null, false) && !player.awakenedSkills.includes("zc_kaitian");
	let rest = saving ? marks - AWAKEN_AT : marks;
	const spend = (index, num) => {
		const real = Math.max(0, Math.min(num, effects[index].max ?? Infinity, Math.floor(rest / effects[index].cost)));
		counts[index] += real;
		rest -= real * effects[index].cost;
	};
	if (player.hp > 0) {
		spend(2, foes.filter(target => target.hp <= 1).length);
		if (rest >= AWAKEN_AT) {
			spend(5, 1);
		}
		if (foes.some(target => !target.isTurnedOver())) {
			spend(4, 1);
		}
		spend(2, rest > 3 ? 1 : 0);
	}
	spend(0, rest);
	return costOf(effects, counts) ? counts : null;
}

/**
 * 发动一次【洪武】
 * @param {Player} player
 * @returns {Promise<boolean>} 有没有真的发动
 */
async function useHongwu(player) {
	const effects = effectsOf(player);
	const counts = await chooseAllotment(player, {
		effects,
		marks: player.countMark(HONGWU),
		title: "洪武",
		hint: "同一项可以选多次，选几次 X 就是几；每回合限一次",
		markName: "洪武",
		kind: "ming",
		ai: marks => allotForAi(player, effects, marks),
	});
	if (!counts) {
		return false;
	}
	player.addTempSkill("zc_hongwu_used");
	player.removeMark(HONGWU, costOf(effects, counts));
	refreshSeal(player);
	for (const [index, num] of counts.entries()) {
		if (num && !_status.over) {
			game.log(player, "发动", `#y${effects[index].name}`);
			await runEffect(player, index, num);
		}
	}
	return true;
}

/* ---------------- “任何时候”：牌桌上的洪武玉玺 ---------------- */

const SEAL_CSS = `
.zc-seal { position: absolute; z-index: 5; left: 15px; top: 452px; width: 146px; height: 44px; border-radius: 8px; display: flex; align-items: center; justify-content: center; gap: 10px; cursor: pointer; color: #ffe9b8; text-shadow: 0 1px 3px #300; border: 2px solid #e9bf62; outline: 1px solid rgba(90, 20, 8, .9); outline-offset: -5px; background: radial-gradient(ellipse at 30% 20%, #d5462c, #8d1b10 62%, #5a0d08); box-shadow: 0 3px 10px rgba(0, 0, 0, .6), inset 0 0 12px rgba(0, 0, 0, .45); font-family: var(--plus-brush, var(--plus-serif, serif)); touch-action: manipulation; user-select: none; transition: none; }
.zc-seal[hidden] { display: none; }
.zc-seal * { position: static; pointer-events: none; }
.zc-seal b { font-size: 24px; line-height: 28px; font-weight: normal; letter-spacing: 2px; }
.zc-seal span { font-size: 15px; line-height: 20px; font-family: var(--plus-serif, serif); }
.zc-seal.aside { flex-direction: column; gap: 0; }
.zc-seal.aside b { font-size: 19px; line-height: 20px; }
.zc-seal.aside span { font-size: 13px; line-height: 15px; }
.zc-seal:hover { filter: brightness(1.15); }
.zc-seal:active { transform: scale(.96); }
.zc-seal.spent { filter: grayscale(.75) brightness(.8); cursor: default; }
.zc-seal.armed { box-shadow: 0 0 18px #ffc648, inset 0 0 14px rgba(255, 190, 70, .6); }
`;

/** 摆在自己装备栏的正上方；手机上八人局那里坐着人，就挪到右边的空处 */
function placeSeal() {
	const slot = ui.equipSolts?.back?.firstElementChild;
	const seal = ui.zcSeal;
	if (!slot || !seal) {
		return;
	}
	const arena = ui.arena.getBoundingClientRect();
	const rect = slot.getBoundingClientRect();
	const scale = arena.width / ui.arena.offsetWidth;
	if (!rect.width || !scale) {
		return;
	}
	const top = rect.top - (seal.offsetHeight + 8) * scale;
	const crowded = game.players.some(current => {
		const seat = current.getBoundingClientRect();
		return current !== game.me && seat.left < rect.right && seat.right > rect.left && seat.bottom > top && seat.top < rect.top;
	});
	seal.classList.toggle("aside", crowded);
	seal.style.left = `${((crowded ? rect.right : rect.left) - arena.left) / scale + (crowded ? 8 : 0)}px`;
	seal.style.width = crowded ? "88px" : `${rect.width / scale}px`;
	seal.style.top = `${(top - arena.top) / scale}px`;
}

let sealTimer;

function removeSeal() {
	ui.zcSeal?.remove();
	delete ui.zcSeal;
	window.removeEventListener("resize", placeSeal);
	clearInterval(sealTimer);
}

/** 只给正在操作的玩家看；再点一次收回 */
function installSeal(player) {
	if (player !== game.me || ui.zcSeal || !ui.arena) {
		return;
	}
	if (!document.getElementById("zc-seal-style")) {
		const style = document.createElement("style");
		style.id = "zc-seal-style";
		style.textContent = SEAL_CSS;
		document.head.appendChild(style);
	}
	const seal = document.createElement("div");
	seal.className = "zc-seal";
	seal.title = "任何时候都可以发动【洪武】，每回合限一次";
	seal.innerHTML = "<b>洪武</b><span></span>";
	ui.arena.appendChild(seal);
	ui.zcSeal = seal;
	window.addEventListener("resize", placeSeal);
	// 开局时座位还在滑到位，之后也会有人换座、阵亡：隔一会儿重新看一眼有没有挡住人
	sealTimer = setInterval(() => refreshSeal(player), 400);
	seal.addEventListener("click", event => {
		event.stopPropagation();
		if (_status.over || !canUse(player)) {
			return;
		}
		const now = _status.event;
		if (now?.name === "chooseToUse" && now.type === "phase" && now.isMine() && !now.skill) {
			ui.click.skill("zc_hongwu");
			ui.click.ok();
			return;
		}
		_status.zcHongwuCall = _status.zcHongwuCall ? null : player;
		refreshSeal(player);
	});
	refreshSeal(player);
}

function refreshSeal(player) {
	const seal = ui.zcSeal;
	if (seal && player === game.me) {
		const armed = _status.zcHongwuCall === player;
		seal.hidden = !player.countMark(HONGWU) || !player.isIn() || !player.hasSkill("zc_hongwu", null, null, false);
		seal.classList.toggle("spent", !canUse(player));
		seal.classList.toggle("armed", armed);
		seal.lastElementChild.textContent = armed ? "即将发动" : `${player.countMark(HONGWU)}枚`;
		placeSeal();
	}
}

/** 点了玉玺之后，牌局走到下面任何一步就停下来让他发动 */
const ANY_MOMENT = ["phaseBefore", "phaseBegin", "phaseChange", "phaseZhunbeiBegin", "phaseJudgeBegin", "judge", "phaseDrawBegin1", "phaseDrawEnd", "phaseUseBegin", "phaseUseEnd", "phaseDiscardBegin", "phaseJieshuBegin", "phaseEnd", "useCard", "useCardAfter", "respondAfter", "useSkillAfter", "damageBegin1", "damageEnd", "loseHpEnd", "recoverEnd", "gainAfter", "loseAfter", "dying"];

export const character = {
	zc_zhuyuanzhang: {
		sex: "male",
		group: "daming",
		hp: 4,
		skills: ["zc_qiwei", "zc_hongwu", "zc_lichu", "zc_qingsuan", "zc_kaitian", "zc_yizhao"],
		img: `extension/${EXT}/image/character/zc_zhuyuanzhang.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_zhuyuanzhang.mp3`],
	},
	zc_zhuyunwen: {
		sex: "male",
		group: "daming",
		hp: 3,
		skills: ["zc_hongwu", "zc_ducai"],
		img: `extension/${EXT}/image/character/zc_zhuyunwen.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_zhuyunwen.mp3`],
		isUnseen: true,
	},
};

export const characterTitle = {
	zc_zhuyuanzhang: "洪武开天",
	zc_zhuyunwen: "建文承祧",
};

export const characterIntro = {
	zc_zhuyuanzhang: "明太祖朱元璋，字国瑞，濠州钟离人。起于布衣，淮右一剑荡平群雄，定鼎应天，国号大明，年号洪武。立朱标为太子，废丞相、设三司，权归一人。（自创武将）",
	zc_zhuyunwen: "明惠宗朱允炆，太祖之孙，懿文太子朱标次子。洪武三十一年奉遗诏即位，改元建文。（自创武将，由武朱元璋的【遗诏】换上）",
};

export const skill = {
	// 起微
	zc_qiwei: {
		audio: SKILL_AUDIO,
		trigger: { global: "phaseBefore", player: "enterGame" },
		forced: true,
		// 与【立储】同一时机，排在前面，免得开局先弹出来问顺序
		priority: 10,
		filter(event) {
			return event.name !== "phase" || game.phaseNumber === 0;
		},
		async content(event, trigger, player) {
			addHongwu(player, 5);
		},
		mod: {
			targetEnabled(card, player, target) {
				if (["sha", "juedou"].includes(card.name) && !target.countCards("h")) {
					return false;
				}
			},
		},
		group: ["zc_qiwei_bare", "zc_qiwei_fall"],
		ai: {
			threaten: 2,
		},
		subSkill: {
			// 没有起始手牌
			bare: {
				charlotte: true,
				trigger: { global: "gameDrawBegin" },
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const { num } = trigger;
					trigger.num = current => (current === player ? 0 : typeof num === "function" ? num(current) : num);
				},
			},
			// 太子死了，这层保护就没了（放在这里而不是【立储】里：限定技发动过之后，它名下的触发都会停用）
			fall: {
				charlotte: true,
				trigger: { global: "dieAfter" },
				forced: true,
				popup: false,
				filter(event, player) {
					return event.player === player.storage.zc_lichu_heir;
				},
				async content(event, trigger, player) {
					await player.removeSkills("zc_qiwei");
				},
			},
		},
	},

	// 洪武
	zc_hongwu: {
		audio: SKILL_AUDIO,
		enable: "phaseUse",
		filter(event, player) {
			return canUse(player);
		},
		prompt: "消耗任意枚“洪武”，选择任意项效果",
		init(player) {
			installSeal(player);
		},
		onremove(player) {
			if (player === game.me) {
				removeSeal();
			}
		},
		marktext: "武",
		intro: {
			name: "洪武",
			content: `共有#枚“洪武”（至多${HONGWU_MAX}枚；准备阶段达到${AWAKEN_AT}枚时【开天】觉醒）`,
		},
		async content(event, trigger, player) {
			if (!(await useHongwu(player)) && !event.isMine()) {
				event.getParent("phaseUse").skipped = true;
			}
		},
		group: ["zc_hongwu_gain", "zc_hongwu_anytime", "zc_hongwu_seal"],
		ai: {
			order: 12,
			result: {
				player(player) {
					return allotForAi(player, effectsOf(player), player.countMark(HONGWU)) ? 1 : 0;
				},
			},
			threaten: 2,
		},
		subSkill: {
			used: { charlotte: true },
			gain: {
				trigger: { player: "phaseZhunbeiBegin" },
				forced: true,
				locked: false,
				popup: false,
				firstDo: true,
				filter(event, player) {
					return player.countMark(HONGWU) < HONGWU_MAX;
				},
				async content(event, trigger, player) {
					addHongwu(player, 2);
				},
			},
			// 任何时候
			anytime: {
				trigger: { global: ANY_MOMENT },
				forced: true,
				locked: false,
				popup: false,
				priority: 40,
				filter(event, player, name) {
					return canUse(player) && (_status.zcHongwuCall === player || (name === "dying" && event.player === player && player.hp <= 0));
				},
				async content(event, trigger, player) {
					const called = _status.zcHongwuCall === player;
					_status.zcHongwuCall = null;
					refreshSeal(player);
					if (!called) {
						const { bool } = await player.chooseBool("洪武：你进入濒死状态，是否发动【洪武】？").set("choice", true).forResult();
						if (!bool) {
							return;
						}
					}
					if (await useHongwu(player)) {
						player.logSkill("zc_hongwu");
					}
				},
			},
			// 玉玺上的数字
			seal: {
				charlotte: true,
				trigger: { player: ["addMark", "removeMark"], global: "phaseBefore" },
				forced: true,
				popup: false,
				silent: true,
				filter(event, player) {
					return player === game.me && (event.name === "phase" || event.markName === HONGWU);
				},
				async content(event, trigger, player) {
					installSeal(player);
					refreshSeal(player);
				},
			},
		},
	},

	// 立储
	zc_lichu: {
		audio: SKILL_AUDIO,
		limited: true,
		skillAnimation: true,
		animationColor: "gold",
		trigger: { global: "phaseBefore", player: "enterGame" },
		filter(event, player) {
			return (event.name !== "phase" || game.phaseNumber === 0) && game.hasPlayer(notSelf(player));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: "立储：令一名其他角色成为“太子”？",
					prompt2: "每轮一次，你可以把受到的伤害转移给太子，然后其摸两张牌",
					filterTarget: lib.filter.notMe,
				})
				.set("ai", target => {
					const att = get.attitude(get.player(), target);
					// 有队友就立队友里最壮的；一个队友都没有，立血最厚的对手来挡刀
					return att > 0 ? 20 + target.hp : target.hp;
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const [heir] = event.targets;
			player.awakenSkill(event.name);
			player.storage.zc_lichu_heir = heir;
			player.addSkill("zc_lichu_shift");
			heir.addSkill("zc_taizi");
			heir.storage.zc_taizi = player;
			heir.markSkill("zc_taizi");
			game.log(player, "将", heir, "立为太子");
		},
		subSkill: {
			shift: {
				audio: "zc_lichu",
				charlotte: true,
				round: 1,
				trigger: { player: "damageBegin3" },
				filter(event, player) {
					return !!player.storage.zc_lichu_heir?.isIn();
				},
				check(event, player) {
					const heir = player.storage.zc_lichu_heir;
					return get.attitude(player, heir) <= 0 || player.hp <= event.num || (heir.hp > event.num && heir.hp >= player.hp);
				},
				prompt2(event, player) {
					return `将${event.num}点伤害转移给太子${get.translation(player.storage.zc_lichu_heir)}，然后其摸两张牌`;
				},
				async content(event, trigger, player) {
					const heir = player.storage.zc_lichu_heir;
					player.line(heir, "green");
					await shiftDamage(trigger, heir);
					if (heir.isIn()) {
						await heir.draw(2);
					}
				},
			},
		},
	},
	zc_taizi: {
		charlotte: true,
		init(player, skill) {
			player.addTip(skill, "太子");
		},
		onremove(player, skill) {
			player.removeTip(skill);
		},
		mark: true,
		marktext: "储",
		intro: {
			name: "太子",
			content(storage) {
				return `${get.translation(storage)}的太子。每轮限一次，其可以将受到的伤害转移给你，然后你摸两张牌`;
			},
		},
	},

	// 清算
	zc_qingsuan: {
		audio: SKILL_AUDIO,
		trigger: { global: ["gainAfter", "loseAsyncAfter"], player: "damageEnd" },
		forced: true,
		popup: false,
		usable: 1,
		filter(event, player) {
			if (!game.phaseNumber || player.countMark(HONGWU) >= HONGWU_MAX) {
				return false;
			}
			if (event.name === "damage") {
				return !!event.source && event.source !== player;
			}
			return game.hasPlayer(current => current !== player && event.getg?.(current)?.length > 0 && event.getParent("phaseDraw", true)?.player !== current);
		},
		async content(event, trigger, player) {
			addHongwu(player, 1);
		},
		group: "zc_qingsuan_avenge",
		subSkill: {
			avenge: {
				audio: "zc_qingsuan",
				trigger: { global: "dieAfter" },
				forced: true,
				filter(event, player) {
					return event.player === player.storage.zc_lichu_heir && event.source !== player && !!event.source?.isIn();
				},
				logTarget: "source",
				async content(event, trigger, player) {
					await trueDamage(trigger.source, 2, player);
				},
			},
		},
	},

	// 开天
	zc_kaitian: {
		audio: SKILL_AUDIO,
		juexingji: true,
		skillAnimation: "epic",
		animationColor: "gold",
		trigger: { player: "phaseZhunbeiBegin" },
		forced: true,
		derivation: "zc_ducai",
		filter(event, player) {
			return player.countMark(HONGWU) >= AWAKEN_AT;
		},
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			await player.gainMaxHp();
			await player.recover();
			await player.addSkills("zc_ducai");
		},
	},

	// 独裁
	zc_ducai: {
		audio: SKILL_AUDIO,
		trigger: { player: "phaseUseAfter" },
		filter(event, player) {
			return event._extraPhaseReason !== "zc_ducai" && !!event.getParent("phase", true)?.phaseList && player.countDiscardableCards(player, "he") > 0;
		},
		async cost(event, trigger, player) {
			const result = await player
				.chooseToDiscard({
					position: "he",
					chooseonly: true,
					prompt: "独裁：弃置一张牌，额外执行一个摸牌阶段或出牌阶段？",
				})
				.set("ai", card => 7 - get.value(card))
				.forResult();
			if (!result.bool) {
				event.result = { bool: false };
				return;
			}
			const { control } = await player
				.chooseControl(["phaseDraw", "phaseUse"])
				.set("prompt", "独裁：额外执行哪个阶段？")
				.set("ai", () => "phaseDraw")
				.forResult();
			event.result = { bool: true, cards: result.cards, cost_data: control };
		},
		async content(event, trigger, player) {
			await player.discard({ cards: event.cards });
			const phase = trigger.getParent("phase");
			phase.phaseList.splice(phase.num + 1, 0, `${event.cost_data}|zc_ducai`);
		},
	},

	// 遗诏
	zc_yizhao: {
		audio: SKILL_AUDIO,
		trigger: { player: "die" },
		forceDie: true,
		skillAnimation: "epic",
		animationColor: "gold",
		derivation: "zc_zhuyunwen",
		filter(event, player) {
			return game.hasPlayer(notSelf(player));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: "遗诏：选择一名其他角色继承大统？",
					prompt2: "其选择摸三张牌，或者将武将牌替换为朱允炆并获得你的所有“洪武”",
					filterTarget: lib.filter.notMe,
				})
				.set("forceDie", true)
				.set("ai", target => get.attitude(get.player(), target))
				.forResult();
		},
		async content(event, trigger, player) {
			const [heir] = event.targets;
			const marks = player.countMark(HONGWU);
			const { index } = await heir
				.chooseControl("摸三张牌", "成为朱允炆")
				.set("choiceList", ["摸三张牌", `将武将牌替换为朱允炆（体力和体力上限为3，拥有【洪武】【独裁】），并获得${get.cnNumber(marks)}枚“洪武”`])
				.set("prompt", "遗诏：选择一项")
				.set("ai", () => get.event().choice)
				.set("choice", heir.hp <= 1 || (heir.hp === 2 && marks > 3) ? 1 : 0)
				.forResult();
			if (index !== 1) {
				await heir.draw(3);
				return;
			}
			await heir.reinitCharacter(heir.name1, "zc_zhuyunwen");
			heir.maxHp = 3;
			heir.hp = 3;
			heir.update();
			addHongwu(heir, marks);
		},
	},
};

export const translate = {
	zc_zhuyuanzhang: "武朱元璋",
	zc_zhuyuanzhang_prefix: "武",
	zc_zhuyunwen: "朱允炆",

	zc_qiwei: "起微",
	zc_qiwei_info: "锁定技。①你没有起始手牌；游戏开始时，你获得5枚“洪武”。②若你没有手牌，你不能成为【杀】和【决斗】的目标。",

	zc_hongwu: "洪武",
	zc_hongwu_info: "①准备阶段，你获得2枚“洪武”（至多拥有12枚）。②每回合限一次，你可以在任何时候消耗任意枚“洪武”，选择任意项（可重复选择，X为此项被选择的次数）：消耗1枚，1.摸X张牌，2.本回合你使用的下X张牌无距离和次数限制且不能被响应；消耗2枚，3.对至多X名其他角色各造成1点真实伤害（不能被防止、减少或转移）；消耗3枚，4.获得一名其他角色的一个技能，直到你的下个回合开始（限一次）；消耗5枚，5.令一名角色翻面（限一次）；消耗6枚，6.本回合结束后，你执行一个额外的回合（限一次）。",
	zc_hongwu_used: "洪武",

	zc_lichu: "立储",
	zc_lichu_info: "限定技。游戏开始时，你可以令一名其他角色成为“太子”。每轮限一次，当你受到伤害时，你可以将此伤害转移给“太子”，然后其摸两张牌。当“太子”死亡后，你失去〖起微〗。",
	zc_lichu_shift: "立储",
	zc_taizi: "太子",

	zc_qingsuan: "清算",
	zc_qingsuan_info: "锁定技。①每回合限一次，当其他角色于其摸牌阶段外获得牌后，或当其他角色对你造成伤害后，你获得1枚“洪武”。②当其他角色杀死“太子”后，你对其造成2点真实伤害。",

	zc_kaitian: "开天",
	zc_kaitian_info: "觉醒技。准备阶段，若你的“洪武”不少于8枚，你加1点体力上限并回复1点体力，然后获得〖独裁〗。",

	zc_ducai: "独裁",
	zc_ducai_info: "出牌阶段结束时，你可以弃置一张牌，额外执行一个摸牌阶段或出牌阶段（每回合限一次）。",

	zc_yizhao: "遗诏",
	zc_yizhao_info: "当你死亡时，你可以令一名其他角色选择一项：1.摸三张牌；2.将武将牌替换为朱允炆（体力和体力上限为3，拥有〖洪武〗和〖独裁〗），并获得你的所有“洪武”。",

	[`#ext:${EXT}/audio/skill/zc_qiwei1`]: "朕本淮右布衣！",
	[`#ext:${EXT}/audio/skill/zc_qiwei2`]: "天下于我何加焉！",
	[`#ext:${EXT}/audio/skill/zc_hongwu1`]: "朕即天下，令出必行！",
	[`#ext:${EXT}/audio/skill/zc_hongwu2`]: "朕意已决，谁敢不从！",
	[`#ext:${EXT}/audio/skill/zc_lichu1`]: "标儿，这江山早晚是你的。",
	[`#ext:${EXT}/audio/skill/zc_lichu2`]: "太子仁厚，可承大统。",
	[`#ext:${EXT}/audio/skill/zc_qingsuan1`]: "棘杖上的刺，朕替你一根根拔掉！",
	[`#ext:${EXT}/audio/skill/zc_qingsuan2`]: "有功必赏，有罪必诛！",
	[`#ext:${EXT}/audio/skill/zc_ducai1`]: "从今往后，再无丞相！",
	[`#ext:${EXT}/audio/skill/zc_ducai2`]: "天下事，朕一人决之！",
	[`#ext:${EXT}/audio/skill/zc_yizhao1`]: "皇太孙允炆，仁明孝友，可登大位！",
	[`#ext:${EXT}/audio/skill/zc_yizhao2`]: "朕虽去，大明犹在！",
	[`#ext:${EXT}/audio/skill/zc_kaitian1`]: "驱除胡虏，恢复中华！",
	[`#ext:${EXT}/audio/skill/zc_kaitian2`]: "山河奄有中华地，日月重开大统天！",
	[`#ext:${EXT}/audio/die/zc_zhuyuanzhang:die`]: "朕……膺天命三十一年……",
	[`#ext:${EXT}/audio/die/zc_zhuyunwen:die`]: "四叔……这江山……给你罢……",
};
