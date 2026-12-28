/**
 * 明·武·朱元璋（自创）、他的太子，与【遗诏】换上的朱允炆
 *
 * 唯一的破绽是太子：太子在，他打不动（规则在 shared.js 的 zc_shield）；太子死，storage.zc_taizi_dead 记下来，护身全部失效。
 */
import { lib, game, ui, get, _status } from "noname";
import { EXT, SHIELD, SKILL_AUDIO, canAffect, causerOf, clearMarks, declareVictory, discardAll, drawFromPile, realSkills, shieldOf, stripOneSkill, stripSkills, takeMarks, trueDamage, turnAndLink } from "./shared.js";
import { chooseAllotment, chooseVictims } from "./allot.js";

const HONGWU = "zc_hongwu";
const WIN_AT = 30;
const ALL_SKILLS = ["zc_qiwei", "zc_hongwu", "zc_lichu", "zc_qingsuan", "zc_ducai", "zc_yizhao", "zc_kaitian"];

/* ---------------- 洪武标记 ---------------- */

/** 太子头上显示的数字跟着走 */
function syncHeir(player) {
	const heir = player.storage.zc_taizi;
	if (heir?.isIn()) {
		heir.storage.zc_taizi_num = player.countMark(HONGWU);
		heir.markSkill("zc_taizi");
	}
}

function addHongwu(player, num, log) {
	if (num > 0) {
		player.addMark(HONGWU, num, log);
		syncHeir(player);
	}
}

/* ---------------- 洪武的八个效果 ---------------- */

const EFFECTS = [
	{ name: "屯田", text: x => `摸${x}张牌，回复${x}点体力，获得${x === "X" ? "2X" : `<em>${2 * parseInt(x.replace(/\D/g, ""), 10)}</em>`}枚“洪武”` },
	{ name: "北伐", text: x => `对至多${x}名角色各造成${x}点真实伤害` },
	{ name: "抄没", text: x => `剥夺至多${x}名角色的所有牌、标记和技能` },
	{ name: "揽权", text: x => `获得至多${x}名角色的所有武将技能` },
	{ name: "廷杖", text: x => `至多${x}名角色翻面并横置，然后弃置所有牌` },
	{ name: "圣断", max: 1, text: () => "本回合你使用的牌和技能不能被响应，且无距离和次数限制" },
	{ name: "空印", text: x => `所有其他角色依次弃置所有牌，然后失去1点体力和一个技能（执行${x}次）` },
	{ name: "临朝", text: x => `你执行${x}个额外的回合` },
];
/** 执行顺序：先立威、再拿技能，最后才夺走和清场，免得自己把自己要的东西先清掉 */
const ORDER = [0, 5, 3, 1, 2, 4, 6, 7];

const others = player => current => current !== player && canAffect(player, current);

/**
 * 执行一个效果
 * @param {Player} chooser - 挑目标的人（朱元璋自己，或替他发动的太子）
 * @param {Player} player - 朱元璋
 * @param {number} index
 * @param {number} num
 */
async function runEffect(chooser, player, index, num) {
	const word = get.cnNumber(num);
	const pick = (prompt, check) =>
		chooseVictims(
			chooser,
			prompt,
			num,
			others(player),
			check ??
				function (target) {
					return -get.attitude(player, target);
				}
		);
	switch (index) {
		case 0:
			await drawFromPile(player, num);
			await player.recover(num);
			addHongwu(player, 2 * num);
			break;
		case 1:
			for (const target of await pick(`北伐：选择至多${word}名角色，各造成${num}点真实伤害`)) {
				player.line(target, "fire");
				await trueDamage(target, { num, source: player });
			}
			break;
		case 2:
			for (const target of await pick(`抄没：剥夺至多${word}名角色的所有牌、标记和技能`)) {
				player.line(target, "fire");
				await discardAll(target, player, "hej");
				clearMarks(target);
				await stripSkills(target, player);
			}
			break;
		case 3:
			for (const target of await pick(`揽权：获得至多${word}名角色的所有武将技能`)) {
				player.line(target, "green");
				const skills = realSkills(target).filter(skill => !player.hasSkill(skill, null, null, false));
				if (skills.length) {
					await player.addSkills(skills);
				}
			}
			break;
		case 4:
			for (const target of await pick(`廷杖：选择至多${word}名角色，翻面、横置并弃置所有牌`)) {
				player.line(target, "fire");
				await turnAndLink(target, player);
				await discardAll(target, player);
			}
			break;
		case 5:
			player.addTempSkill("zc_hongwu_decree", { global: "phaseAfter" });
			break;
		case 6:
			for (let i = 0; i < num; i++) {
				for (const target of game.filterPlayer(others(player)).sortBySeat(player)) {
					player.line(target, "fire");
					await discardAll(target, player);
					if (target.isIn()) {
						const next = target.loseHp();
						next.zc_by = player;
						await next;
					}
					await stripOneSkill(target, target, player);
				}
			}
			break;
		case 7:
			for (let i = 0; i < num; i++) {
				player.insertPhase("zc_hongwu");
			}
			game.log(player, `将执行${word}个额外的回合`);
			break;
	}
}

/**
 * 电脑只要一手：标记全投屯田，投一得二，两三次就到三十。
 * 够三十了还没赢（开天被别的机制挡住）就收手，免得标记无限翻倍、把牌堆摸空。
 */
function allotForAi(chooser, player, marks) {
	if ((chooser !== player && get.attitude(chooser, player) <= 0) || marks >= WIN_AT) {
		return null;
	}
	return EFFECTS.map((_, index) => (index === 0 ? marks : 0));
}

/**
 * 发动一次【洪武】
 * @param {Player} chooser
 * @param {Player} player
 * @returns {Promise<boolean>} 有没有真的发动
 */
async function useHongwu(chooser, player) {
	const counts = await chooseAllotment(chooser, {
		effects: EFFECTS,
		marks: player.countMark(HONGWU),
		title: "洪武",
		hint: "投几枚“洪武”，这一项的 X 就是几；本回合结束时全部返还，还按发动次数多给",
		markName: "洪武",
		kind: "ming",
		ai: marks => allotForAi(chooser, player, marks),
	});
	if (!counts) {
		return false;
	}
	const cost = counts.reduce((sum, num) => sum + num, 0);
	player.removeMark(HONGWU, cost);
	player.markSkill(HONGWU);
	syncHeir(player);
	// 花掉的加上这一次的“1”，回合结束一起还
	player.storage.zc_hongwu_back = (player.storage.zc_hongwu_back || 0) + cost + 1;
	player.addSkill("zc_hongwu_back");
	for (const index of ORDER) {
		if (counts[index] && !_status.over) {
			game.log(player, "发动", `#y${EFFECTS[index].name}`);
			await runEffect(chooser, player, index, counts[index]);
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
	seal.title = "任何时候都可以发动【洪武】";
	seal.innerHTML = "<b>洪武</b><span></span>";
	ui.arena.appendChild(seal);
	ui.zcSeal = seal;
	window.addEventListener("resize", placeSeal);
	// 开局时座位还在滑到位，之后也会有人换座、阵亡：隔一会儿重新看一眼有没有挡住人
	sealTimer = setInterval(placeSeal, 400);
	seal.addEventListener("click", event => {
		event.stopPropagation();
		if (_status.over || !player.isIn() || !player.countMark(HONGWU)) {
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
		seal.hidden = !player.countMark(HONGWU) || !player.isIn();
		seal.classList.toggle("armed", armed);
		seal.lastElementChild.textContent = armed ? "即将发动" : `${player.countMark(HONGWU)}枚`;
		placeSeal();
	}
}

/** 点了玉玺之后，牌局走到下面任何一步就停下来让他发动 */
const ANY_MOMENT = ["phaseBefore", "phaseBegin", "phaseChange", "phaseZhunbeiBegin", "phaseJudgeBegin", "judge", "phaseDrawBegin1", "phaseDrawEnd", "phaseUseBegin", "phaseUseEnd", "phaseDiscardBegin", "phaseJieshuBegin", "phaseEnd", "useCard", "useCardAfter", "respondAfter", "useSkillAfter", "damageBegin1", "damageEnd", "loseHpEnd", "recoverEnd", "gainAfter", "loseAfter", "dying"];

/* ---------------- 独裁：想再来一次哪个阶段 ---------------- */

const PHASES = ["phaseZhunbei", "phaseJudge", "phaseDraw", "phaseUse", "phaseDiscard", "phaseJieshu"];

/** 电脑给自己的判定挑结果：把五十二种都试一遍，取最好的 */
function bestJudge(trigger) {
	let best = null;
	let top = -Infinity;
	const { name } = trigger.player.judging[0];
	for (const suit of ["heart", "diamond", "spade", "club"]) {
		for (let number = 1; number <= 13; number++) {
			const color = get.color({ suit });
			const value = trigger.judge({ name, suit, number, color }) || 0;
			if (value > top) {
				top = value;
				best = { suit, number };
			}
		}
	}
	return best;
}

export const character = {
	zc_zhuyuanzhang: {
		sex: "male",
		group: "daming",
		hp: 5,
		skills: ALL_SKILLS,
		img: `extension/${EXT}/image/character/zc_zhuyuanzhang.jpg`,
		dieAudios: [`ext:${EXT}/audio/die/zc_zhuyuanzhang.mp3`],
		// 一两个回合就能凑齐 30 枚“洪武”：只让玩家自己点，电脑不会随机到
		isAiForbidden: true,
	},
	zc_zhuyunwen: {
		sex: "male",
		group: "daming",
		hp: 4,
		skills: ALL_SKILLS,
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
		persevereSkill: true,
		trigger: { global: "phaseBefore", player: "enterGame" },
		forced: true,
		priority: 30,
		filter(event) {
			return event.name !== "phase" || game.phaseNumber === 0;
		},
		async content(event, trigger, player) {
			player.storage.zc_newborn = true;
			// 起始手牌本来就没发给他（见 zc_qiwei_bare），这里再兜一次底
			const cards = player.getCards("hej");
			if (cards.length) {
				await player.lose({ cards, position: ui.discardPile });
			}
			addHongwu(player, Math.max(2, 20 - 2 * (8 - game.countPlayer())));
		},
		group: [...SHIELD, "zc_qiwei_bare", "zc_qiwei_wait", "zc_qiwei_grow", "zc_qiwei_fall"],
		ai: {
			threaten: 6,
		},
		subSkill: {
			// 没有起始手牌
			bare: {
				persevereSkill: true,
				charlotte: true,
				trigger: { global: "gameDrawBegin" },
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const { num } = trigger;
					trigger.num = current => (current === player ? 0 : typeof num === "function" ? num(current) : num);
				},
			},
			// 第一个回合结束前拿不到牌
			wait: {
				persevereSkill: true,
				charlotte: true,
				trigger: { player: ["drawBefore", "gainBefore"] },
				forced: true,
				popup: false,
				filter(event, player) {
					return !!player.storage.zc_newborn;
				},
				async content(event, trigger, player) {
					trigger.cancel(true, null, "notrigger");
				},
			},
			grow: {
				persevereSkill: true,
				charlotte: true,
				trigger: { player: "phaseAfter" },
				forced: true,
				popup: false,
				filter(event, player) {
					return !!player.storage.zc_newborn;
				},
				async content(event, trigger, player) {
					delete player.storage.zc_newborn;
				},
			},
			// 太子死了，无敌到此为止（放在这里而不是【立储】里：限定技发动过之后，它名下的触发都会停用）
			fall: {
				persevereSkill: true,
				charlotte: true,
				trigger: { global: "dieAfter" },
				forced: true,
				popup: false,
				firstDo: true,
				filter(event, player) {
					return event.player === player.storage.zc_taizi && !player.storage.zc_taizi_dead;
				},
				async content(event, trigger, player) {
					player.storage.zc_taizi_dead = true;
					player.addTip("zc_qiwei", "太子已薨");
					game.log(player, "失去了所有无敌效果");
				},
			},
		},
	},

	// 洪武
	zc_hongwu: {
		audio: SKILL_AUDIO,
		persevereSkill: true,
		enable: "phaseUse",
		filter(event, player) {
			return player.countMark(HONGWU) > 0;
		},
		prompt: "把“洪武”分给要执行的效果，投几枚 X 就是几",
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
			content: `共有#枚“洪武”（自己的回合结束时达到${WIN_AT}枚，直接获得游戏胜利）`,
		},
		async content(event, trigger, player) {
			if (!(await useHongwu(player, player)) && !event.isMine()) {
				event.getParent("phaseUse").skipped = true;
			}
		},
		group: ["zc_hongwu_anytime", "zc_hongwu_seal"],
		ai: {
			order: 12,
			result: { player: 1 },
			threaten: 6,
		},
		subSkill: {
			// 任何时候
			anytime: {
				persevereSkill: true,
				trigger: { global: ANY_MOMENT },
				forced: true,
				popup: false,
				forceDie: true,
				priority: 40,
				filter(event, player, name) {
					if (!player.countMark(HONGWU)) {
						return false;
					}
					return _status.zcHongwuCall === player || (name === "dying" && event.player === player && player.hp <= 0);
				},
				async content(event, trigger, player) {
					const called = _status.zcHongwuCall === player;
					_status.zcHongwuCall = null;
					refreshSeal(player);
					if (!called) {
						const { bool } = await player.chooseBool("洪武：你即将阵亡，是否发动【洪武】？").set("choice", true).forResult();
						if (!bool) {
							return;
						}
					}
					if (await useHongwu(player, player)) {
						player.logSkill("zc_hongwu");
					}
				},
			},
			// 玉玺上的数字
			seal: {
				persevereSkill: true,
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
			// 本回合结束时返还
			back: {
				charlotte: true,
				persevereSkill: true,
				trigger: { global: "phaseEnd" },
				forced: true,
				popup: false,
				lastDo: true,
				async content(event, trigger, player) {
					const num = player.storage.zc_hongwu_back;
					delete player.storage.zc_hongwu_back;
					player.removeSkill("zc_hongwu_back");
					game.log(player, `返还并获得共${get.cnNumber(num)}枚“洪武”`);
					addHongwu(player, num);
				},
			},
			// 圣断
			decree: {
				charlotte: true,
				persevereSkill: true,
				init(player) {
					player.storage.zc_unstoppable_turn = true;
					player.addTip("zc_hongwu_decree", "圣断");
				},
				onremove(player) {
					delete player.storage.zc_unstoppable_turn;
					player.removeTip("zc_hongwu_decree");
				},
				group: "zc_unstoppable",
				mod: {
					targetInRange() {
						return true;
					},
					cardUsable() {
						return Infinity;
					},
				},
			},
		},
	},

	// 立储
	zc_lichu: {
		audio: SKILL_AUDIO,
		persevereSkill: true,
		limited: true,
		skillAnimation: true,
		animationColor: "gold",
		trigger: { global: "phaseBefore", player: "enterGame" },
		priority: 29,
		filter(event, player) {
			return (event.name !== "phase" || game.phaseNumber === 0) && !player.storage.zc_taizi && game.hasPlayer(current => current !== player);
		},
		async cost(event, trigger, player) {
			// 必须立一个，所以选择框没有“取消”（不能写 forced，写了就不走这一步）
			event.result = await player
				.chooseTarget({
					prompt: "立储：选择一名其他角色，将其立为太子",
					prompt2: "太子活着，你就不会受到伤害；太子一死，你的无敌效果全部失去",
					filterTarget: lib.filter.notMe,
					forced: true,
				})
				.set("ai", target => 20 * Math.sign(get.attitude(get.player(), target)) + target.hp + target.countCards("h") / 4)
				.forResult();
		},
		async content(event, trigger, player) {
			const [heir] = event.targets;
			player.awakenSkill("zc_lichu");
			player.storage.zc_taizi = heir;
			heir.addSkill("zc_taizi");
			heir.storage.zc_taizi = player;
			syncHeir(player);
			game.log(player, "将", heir, "立为太子");
		},
	},
	zc_taizi: {
		charlotte: true,
		persevereSkill: true,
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
			content(storage, player) {
				return `${get.translation(storage)}的太子，与其共享“洪武”（现有${player.storage.zc_taizi_num || 0}枚）。每回合首次受到的伤害或坏效果，由其替你承受`;
			},
			markcount(storage, player) {
				return player.storage.zc_taizi_num || 0;
			},
		},
		enable: "phaseUse",
		filter(event, player) {
			const lord = player.storage.zc_taizi;
			return !!lord?.isIn?.() && lord.countMark(HONGWU) > 0;
		},
		prompt: "替朱元璋发动〖洪武〗：摸牌、标记这些好处归他，目标由你来选",
		async content(event, trigger, player) {
			if (!(await useHongwu(player, player.storage.zc_taizi)) && !event.isMine()) {
				event.getParent("phaseUse").skipped = true;
			}
		},
		group: "zc_taizi_shift",
		ai: {
			order: 12,
			result: {
				player(player) {
					return get.attitude(player, player.storage.zc_taizi) > 0 ? 1 : 0;
				},
			},
		},
		subSkill: {
			shift: {
				charlotte: true,
				persevereSkill: true,
				trigger: { player: ["damageBefore", "loseHpBefore", "loseMaxHpBefore", "turnOverBefore", "linkBefore"] },
				forced: true,
				usable: 1,
				filter(event, player) {
					const lord = player.storage.zc_taizi;
					if (event.zc_true || event.zc_passed || !lord?.isIn?.() || shieldOf(lord) !== "ming") {
						return false;
					}
					// 翻回正面、重置不是坏事；自己付的代价也得自己付
					if ((event.name === "turnOver" && player.isTurnedOver()) || (event.name === "link" && player.isLinked())) {
						return false;
					}
					return event.name === "damage" || causerOf(event) !== player;
				},
				// 不写 logTarget：把朱元璋记成目标，会被他自己的护身当成“别人对他发动技能”拦掉
				async content(event, trigger, player) {
					player.line(player.storage.zc_taizi, "green");
					trigger.cancel(true, null, "notrigger");
					game.log(player.storage.zc_taizi, "替", player, "承受，对其无效");
				},
			},
		},
	},

	// 清算
	zc_qingsuan: {
		audio: SKILL_AUDIO,
		persevereSkill: true,
		locked: true,
		trigger: { global: ["logSkillBegin", "useSkill"] },
		filter(event, player) {
			if (event.player === player || !event.player?.isIn() || !event.targets?.includes?.(player)) {
				return false;
			}
			return realSkills(event.player).includes(get.sourceSkillFor(event.skill));
		},
		check(event, player) {
			return get.attitude(player, event.player) < 0;
		},
		prompt2(event) {
			return `永久剥夺其【${get.translation(event.skill)}】，并对其造成5点真实伤害`;
		},
		logTarget: "player",
		firstDo: true,
		async content(event, trigger, player) {
			const foe = trigger.player;
			await stripSkills(foe, player, [get.sourceSkillFor(trigger.skill)]);
			await trueDamage(foe, { num: 5, source: player });
		},
		group: ["zc_qingsuan_gain", "zc_qingsuan_avenge"],
		subSkill: {
			gain: {
				persevereSkill: true,
				trigger: { global: ["gainAfter", "loseAsyncAfter", "addMark", "logSkillBegin", "useSkill"] },
				forced: true,
				popup: false,
				filter(event, player) {
					// 【起微】写明开局没有标记：第一个回合开始之前，别人的开局技能不算
					if (!game.phaseNumber) {
						return false;
					}
					switch (event.name) {
						case "gain":
							return event.player !== player && event.cards?.length > 0;
						case "loseAsync":
							return game.hasPlayer(current => current !== player && event.getg?.(current)?.length > 0);
						case "addMark":
							// “洪武”不算：朱元璋与朱允炆同时在场时，会你一下我一下没完没了
							return event.player !== player && event.markName !== HONGWU && event.num > 0;
						default:
							return event.player !== player && realSkills(event.player).includes(get.sourceSkillFor(event.skill));
					}
				},
				async content(event, trigger, player) {
					addHongwu(player, 2, false);
				},
			},
			avenge: {
				audio: "zc_qingsuan",
				persevereSkill: true,
				trigger: { global: "dieAfter" },
				forced: true,
				skillAnimation: true,
				animationColor: "fire",
				filter(event, player) {
					return event.player === player.storage.zc_taizi && !!event.source && event.source !== player;
				},
				logTarget: "source",
				async content(event, trigger, player) {
					const killer = trigger.source;
					const rest = game.filterPlayer(current => current !== player && current !== killer && canAffect(player, current)).sortBySeat(player);
					await stripSkills(killer, player);
					await trueDamage(killer, { num: killer.maxHp, source: player });
					for (const target of rest) {
						if (!target.isIn()) {
							continue;
						}
						await stripSkills(target, player);
						const next = target.loseHp(3);
						next.zc_by = player;
						await next;
					}
				},
			},
		},
	},

	// 独裁
	zc_ducai: {
		audio: SKILL_AUDIO,
		persevereSkill: true,
		trigger: { player: PHASES.map(phase => `${phase}After`) },
		locked: true,
		filter(event, player) {
			return (event.name === "phaseUse" || event._extraPhaseReason === "zc_ducai") && !!event.getParent("phase", true)?.phaseList;
		},
		async cost(event, trigger, player) {
			const { control } = await player
				.chooseControl(PHASES, "cancel2")
				.set("prompt", "独裁：再执行一次哪个阶段？")
				.set("prompt2", "可以一直执行下去，点“取消”往下走")
				.set("ai", () => "cancel2")
				.forResult();
			event.result = { bool: PHASES.includes(control), cost_data: control };
		},
		async content(event, trigger, player) {
			const phase = trigger.getParent("phase");
			phase.phaseList.splice(phase.num + 1, 0, `${event.cost_data}|zc_ducai`);
		},
		group: ["zc_ducai_judge", "zc_ducai_all"],
		subSkill: {
			// 判定结果想要什么就是什么
			judge: {
				audio: "zc_ducai",
				persevereSkill: true,
				trigger: { player: "judge" },
				forced: true,
				priority: -10,
				async content(event, trigger, player) {
					const best = bestJudge(trigger);
					const suits = ["heart", "diamond", "spade", "club"];
					const result = await player
						.chooseButton([`独裁：将${trigger.judgestr || ""}判定结果视为`, [suits.map(suit => [suit, get.translation(suit)]), "tdnodes"], [Array.from({ length: 13 }, (_, i) => [i + 1, get.strNumber(i + 1)]), "tdnodes"]], 2, true)
						.set("filterButton", button => !ui.selected.buttons.some(chosen => typeof chosen.link === typeof button.link))
						.set("ai", button => (Object.values(get.event().best).includes(button.link) ? 1 : 0))
						.set("best", best)
						.forResult();
					const links = result.links?.length === 2 ? result.links : Object.values(best);
					const suit = links.find(link => typeof link === "string");
					const number = links.find(link => typeof link === "number");
					trigger.fixedResult = { ...trigger.fixedResult, suit, number, color: get.color({ suit }) };
					// 之后谁改判都没用
					trigger._notrigger.addArray(game.players.filter(current => current !== player));
					game.log(player, "将判定结果视为", `#y${get.translation(suit)}${get.strNumber(number)}`);
				},
			},
			// 被跳过的阶段照样执行
			all: {
				persevereSkill: true,
				trigger: { player: ["phaseAnySkipped", "phaseAnyCancelled"] },
				forced: true,
				popup: false,
				filter(event, player) {
					return !event._extraPhaseReason && PHASES.includes(event.name) && !!event.getParent("phase", true)?.phaseList;
				},
				async content(event, trigger, player) {
					const phase = trigger.getParent("phase");
					phase.phaseList.splice(phase.num + 1, 0, `${trigger.name}|zc_ducai_all`);
				},
			},
		},
	},

	// 遗诏
	zc_yizhao: {
		audio: SKILL_AUDIO,
		persevereSkill: true,
		trigger: { player: "dieBegin" },
		forced: true,
		forceDie: true,
		skillAnimation: "epic",
		animationColor: "gold",
		derivation: "zc_zhuyunwen",
		async content(event, trigger, player) {
			const killer = trigger.source;
			for (const target of game.filterPlayer(current => current !== player).sortBySeat(player)) {
				await stripSkills(target, player);
				await discardAll(target, player, "hej");
				clearMarks(target);
			}
			if (killer?.isIn() && killer !== player) {
				await killer.die();
			}
			if (_status.over || !player.storage.zc_taizi_dead) {
				return;
			}
			const friends = player.getFriends().filter(current => current.isIn());
			if (!friends.length) {
				return;
			}
			let [heir] = friends;
			if (friends.length > 1) {
				const result = await player
					.chooseTarget({
						prompt: "遗诏：选择一名队友继承大统",
						prompt2: "其武将牌替换为朱允炆，获得你的所有技能和“洪武”，体力为7",
						forced: true,
						filterTarget(card, player, target) {
							return get.event().friends.includes(target);
						},
					})
					.set("friends", friends)
					.set("forceDie", true)
					.set("ai", target => target.hp)
					.forResult();
				heir = result.targets?.[0] ?? heir;
			}
			player.line(heir, "fire");
			// 换上来之前先把“太子已死、开局已过”记好，免得他又从头无敌
			heir.storage.zc_taizi_dead = true;
			await heir.reinitCharacter(heir.name1, "zc_zhuyunwen");
			heir.awakenSkill("zc_lichu");
			heir.maxHp = 7;
			heir.hp = 7;
			heir.update();
			takeMarks(heir, player);
			addHongwu(heir, player.storage.zc_hongwu_back || 0);
		},
	},

	// 开天
	zc_kaitian: {
		audio: SKILL_AUDIO,
		persevereSkill: true,
		// 标记满了不会立刻获胜，要打完自己的回合（返还的标记也算在内）
		trigger: { player: "phaseAfter" },
		forced: true,
		priority: 100,
		filter(event, player) {
			return player.countMark(HONGWU) >= WIN_AT;
		},
		async content(event, trigger, player) {
			await declareVictory(player, "日月重开大明天");
		},
	},
};

export const translate = {
	zc_zhuyuanzhang: "武朱元璋",
	zc_zhuyuanzhang_prefix: "武",
	zc_zhuyunwen: "朱允炆",

	zc_shield: "无敌",

	zc_qiwei: "起微",
	zc_qiwei_info: "锁定技。①你没有起始手牌，且你的第一个回合结束前不能获得牌。②游戏开始时，你获得20枚“洪武”（场上每比八人少一人，少2枚）。③太子存活期间，你不能成为其他角色的牌和技能的目标，免疫所有伤害、体力流失、翻面、横置和延时锦囊等负面效果。",

	zc_hongwu: "洪武",
	zc_hongwu_info: "任何时候限任意次，你可以消耗任意枚“洪武”，执行等量的效果（可重复选择，X为此效果被选择的次数）：1.摸X张牌，回复X点体力，获得2X枚“洪武”；2.对至多X名角色各造成X点真实伤害；3.剥夺至多X名角色的所有牌、标记和武将技能；4.获得至多X名角色的所有武将技能；5.令至多X名角色翻面并横置，然后弃置所有牌；6.你本回合使用的牌和技能不能被响应，且无距离和次数限制；7.令所有其他角色依次弃置所有牌，然后失去1点体力和一个技能；8.你执行X个额外的回合。本回合结束时，你以此法消耗的“洪武”全部返还，且你额外获得等同于本回合发动次数的“洪武”。<br>（真实伤害：不能被防止、转移、减免和免疫）",
	zc_hongwu_decree: "圣断",

	zc_lichu: "立储",
	zc_lichu_info: "限定技。游戏开始时，你必须令一名其他角色成为“太子”。太子与你共享“洪武”，且可以在其出牌阶段替你发动〖洪武〗；你受到的伤害和负面效果转移给太子，太子每回合首次受到的伤害或负面效果由你承受。当太子死亡时，你失去〖起微〗和〖独裁〗中所有的无敌效果。",
	zc_taizi: "太子",
	zc_taizi_info: "你可以替朱元璋发动〖洪武〗。",
	zc_taizi_shift: "太子",

	zc_qingsuan: "清算",
	zc_qingsuan_info: "锁定技。①第一个回合开始后，当一名其他角色获得牌、获得标记或发动技能时，你获得2枚“洪武”。②当一名其他角色的技能指定你为目标时，你可以永久剥夺此技能，并对其造成5点真实伤害。③当一名其他角色杀死太子时，你剥夺其所有技能，并对其造成等同于其体力上限的真实伤害；除其以外的其他角色各失去所有技能和3点体力。",

	zc_ducai: "独裁",
	zc_ducai_info: "锁定技。①你不会跳过任何阶段。出牌阶段结束后，你可以再执行一次任意阶段（可以一直执行）。②你的判定结果视为你指定的花色和点数。③你的技能不能被无效或响应，且能对拥有〖受禅〗的角色生效。",

	zc_yizhao: "遗诏",
	zc_yizhao_info: "锁定技。当你死亡时，所有其他角色失去所有技能、标记和牌，杀死你的角色立即死亡。若太子已死，你选择一名队友，将其武将牌替换为朱允炆（体力上限为7，体力回满），其拥有你的所有技能，并获得你的所有“洪武”。",

	zc_kaitian: "开天",
	zc_kaitian_info: "锁定技。你的回合结束时，若你的“洪武”不少于30，你直接获得游戏胜利。",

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
