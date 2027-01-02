/**
 * 太清道德天尊【天慈】
 *
 * 分两段：太清第一次将要击杀某人时饶他一命（zc_tianci），之后的事都记在那人的“慈”标记上（zc_tianci_mercy）。
 * “将要击杀”取 dieBefore：濒死求救的一圈已经走完、谁都没救回来，马上判阵亡的那一刻。
 */
import { lib, game, ui, get, _status } from "noname";
import { SKILL_AUDIO, brief, cutMaxHp, isDamageCard, restoreTo } from "./shared.js";

const MERCY = "zc_tianci_mercy";
/** 扣减的体力上限、失去的技能、摸的牌、加的手牌上限与攻击范围，手稿里都是三 */
const THREE = 3;
const SLOTS = ["equip1", "equip2", "equip3", "equip4", "equip5"];
const TREASURE = "equip5";

/** 学来的技能绕成圈时，同一个技能由自己引出来的发动最多几次。有的技能本来就会连着触发（摸到红牌再摸一张），所以留点余地 */
const LOOP_LIMIT = 5;

/** 看得见的武将技能，不含装备和标记带来的 */
function isHeroSkill(id) {
	const info = lib.skill[id];
	return info && !info.charlotte && !info.equipSkill && !info.sub && lib.translate[id] && lib.translate[`${id}_info`];
}

/** 一名角色现有的武将技能，不含“本回合拥有”的 */
const skillsOf = target => target.getSkills(null, false, false).filter(id => isHeroSkill(id) && !(id in target.tempSkills));

/** 他原来的全部技能：眼下有的，加上武将牌上写着、但先前因为别的缘故没了的（没当主公时，主公技不算） */
const originalsOf = target =>
	skillsOf(target)
		.concat(target.getStockSkills(true, true).filter(id => isHeroSkill(id) && !lib.skill[id].zhuSkill))
		.unique();

/** “慈”之后已经濒死过：这个人只能自救 */
const isAlone = target => target.storage[MERCY]?.dyings > 0;

/** 是不是学来的技能：不是规则，也不是他武将牌上的 */
const isLearned = (player, skill) => !lib.skill.global.includes(skill) && !game.expandSkills(player.getStockSkills(true, true)).includes(skill);

/**
 * 学来的技能是不是绕成了圈。它们来自好几个人，凑到一起会互相引发（一个“弃牌就摸牌”，一个“摸牌就弃牌”），
 * 原主身上碰不到，本体也就没有防着
 */
function isLooping(event, player, skill) {
	const isSame = evt => evt.name === skill && evt.player === player;
	let first;
	// 一直找到最外面那一次
	const seek = evt => {
		first = isSame(evt) ? evt : first;
		return false;
	};
	event.getParent(seek, true, true);
	return !!first && game.getGlobalHistory("everything", evt => evt !== first && isSame(evt) && evt.getParent(parent => parent === first, true)).length >= LOOP_LIMIT;
}

/**
 * 学来的技能会不会一问“能不能发动”就报错。有的技能认定自己开局就有、标记早就给出去了（TW灵雎【焚心】），
 * 半路学来时没有这些东西，一报错牌局就停住；这样的当它发动不了
 */
function isBroken(event, player, name, skill) {
	const { filter, getIndex } = lib.skill[skill] ?? {};
	if (!filter || getIndex) {
		return false;
	}
	try {
		filter(event, player, name);
		return false;
	} catch (error) {
		console.warn(`【天慈】学来的技能 ${skill} 判断时机时报错，这次不发动`, error);
		return true;
	}
}

/** 立绘上闪一个金字 */
function flash(target, text) {
	const halo = ui.create.div(".zc-mercy", text, target);
	setTimeout(() => halo.remove(), 1800);
}

/** 不超过三个就全部失去，多于三个由太清挑 */
async function chooseLost(player, target) {
	const skills = skillsOf(target);
	if (skills.length <= THREE) {
		return skills;
	}
	const { links } = await player
		.chooseButton([`天慈：选择${get.translation(target)}永久失去的三个技能`, [skills.map(id => [id, `<b>${get.translation(id)}</b>　${brief(id, 24)}`]), "textbutton"]], THREE, true)
		.set("sign", get.attitude(player, target) > 0 ? -1 : 1)
		.set("ai", button => 10 + get.event().sign * get.skillRank(button.link, "inout"))
		.forResult();
	return links;
}

/** 装备栏全部废除：对方直接阵亡，凶手算太清 */
async function reap(target) {
	const { source } = target.storage[MERCY];
	game.log(target, "的装备栏已全部废除");
	flash(target, "收");
	const next = target.die();
	if (source.isIn()) {
		next.source = source;
		source.logSkill("zc_tianci_reap", target);
	}
	await next;
}

export const tianciSkill = {
	zc_tianci: {
		audio: SKILL_AUDIO,
		trigger: { source: "dieBefore" },
		forced: true,
		// 对方自己有免死的技能时先用他自己的，都不灵才轮到天慈
		lastDo: true,
		filter(event, player) {
			return event.player !== player && !event.finished && !event.reserveOut && !event.player.storage[MERCY];
		},
		logTarget: "player",
		hookTrigger: {
			block: (event, player, name, skill) => isLearned(player, skill) && (isLooping(event, player, skill) || isBroken(event, player, name, skill)),
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			trigger.cancel();
			if (_status.currentPhase === player) {
				player.addTempSkill("zc_tianci_ban");
				player.markAuto("zc_tianci_ban", [target]);
				// 正在结算的伤害牌（【三清】的第二、第三次）也到此为止
				for (let evt = trigger.parent; evt; evt = evt.parent) {
					if (evt.name === "useCard" && evt.player === player) {
						evt.excluded?.add(target);
						if (evt.zcBeats?.has(target)) {
							game.log("#g【天慈】", "：", evt.card, "对", target, "余下的结算停止");
							target.popup("天慈·余下的结算停止", "metal");
						}
					}
				}
			}
			// 归太清的是他失去技能之前原有的那些，所以先记下来
			const originals = originalsOf(target);
			target.storage[MERCY] = { source: player, lost: [], dyings: 0 };
			target.addSkill(MERCY);
			flash(target, "慈");
			await restoreTo(target, 1);
			await cutMaxHp(target, THREE);
			const lost = await chooseLost(player, target);
			if (lost.length) {
				target.storage[MERCY].lost = lost;
				await target.removeSkills(lost);
				// 有的技能会拦下“失去技能”，天慈是“永久失去”
				target.removeSkill(lost.filter(id => target.hasSkill(id, null, false, false)));
			}
			target.markSkill(MERCY);
			const gained = originals.filter(id => !player.hasSkill(id, null, false, false));
			if (gained.length && player.isIn()) {
				await player.addSkills(gained);
			}
			await target.draw(THREE);
		},
		subSkill: {
			ban: {
				charlotte: true,
				onremove: true,
				mark: true,
				marktext: "止",
				intro: {
					name: "天慈",
					content: "本回合不能再对$使用伤害牌",
				},
				mod: {
					playerEnabled(card, player, target) {
						if (isDamageCard(card, player) && player.getStorage("zc_tianci_ban").includes(target)) {
							return false;
						}
					},
				},
			},
			mercy: {
				charlotte: true,
				trigger: { player: ["dyingBegin", "disableEquipAfter"] },
				forced: true,
				popup: false,
				firstDo: true,
				priority: 90,
				filter(event, player, name) {
					if (name === "dyingBegin") {
						return player.hp <= 0 && !player.isDying();
					}
					// 别人的技能废掉最后一个装备栏，也算全部废除
					return event.getParent().name !== MERCY && !player.hasEnabledSlot();
				},
				async content(event, trigger, player) {
					const storage = player.storage[MERCY];
					if (trigger.name === "dying") {
						storage.dyings++;
						const first = storage.dyings === 1;
						game.log(player, "身负“慈”而再次濒死，只能自救", first ? "，并失去“慈”增加的手牌上限" : "");
						for (const current of game.filterPlayer(other => other !== player)) {
							current.addTempSkill("zc_tianci_aside", { global: "dyingAfter" });
						}
						const slot = SLOTS.filter(id => player.hasEnabledSlot(id) && !(first && id === TREASURE)).randomGet();
						if (slot) {
							flash(player, "废");
							await player.disableEquip(slot);
						}
						player.markSkill(MERCY);
					}
					if (player.isIn() && !player.hasEnabledSlot()) {
						await reap(player);
						if (trigger.name === "dying" && player.isDead()) {
							trigger.finish();
						}
					}
				},
				group: "zc_tianci_alone",
				mod: {
					maxHandcard(player, num) {
						if (!isAlone(player)) {
							return num + THREE;
						}
					},
					attackRange(player, num) {
						return num + THREE;
					},
				},
				mark: true,
				marktext: "慈",
				intro: {
					name: "慈",
					content(storage, player) {
						const { lost, dyings } = storage;
						return [dyings ? "手牌上限加成已失去" : "手牌上限+3", "攻击范围+3", lost.length ? `永久失去：${lost.map(id => `【${get.translation(id)}】`).join("")}` : "", dyings ? `此后已濒死${get.cnNumber(dyings)}次` : "", dyings ? "再濒死时只能自救，并随机废除一个装备栏" : "再濒死时只能自救，失去手牌上限加成，并随机废除一个装备栏（宝物栏除外）", "装备栏全部废除时直接阵亡"].filter(Boolean).join("<br>");
					},
				},
			},
			// 只能自救：别人的技能给他回血也不算数
			alone: {
				charlotte: true,
				trigger: { player: "recoverBefore" },
				forced: true,
				silent: true,
				popup: false,
				firstDo: true,
				filter(event, player) {
					return isAlone(player) && player.hp <= 0 && !!event.source && event.source !== player;
				},
				async content(event, trigger, player) {
					game.log(player, "只能自救，", trigger.source, "无法令其回复体力");
					trigger.cancel();
				},
			},
			// 只能自救：别人不能对他用【桃】，救人的技能也不必来问
			aside: {
				charlotte: true,
				init(player, skill) {
					player.addSkillBlocker(skill);
				},
				onremove(player, skill) {
					player.removeSkillBlocker(skill);
				},
				skillBlocker(skill) {
					const info = lib.skill[skill];
					return !info?.charlotte && !!info?.ai?.save && !!_status.dying[0] && isAlone(_status.dying[0]);
				},
				mod: {
					cardSavable(card, player, target) {
						if (target && target !== player && isAlone(target)) {
							return false;
						}
					},
				},
			},
			// 只用来播报和配音
			reap: { audio: SKILL_AUDIO.replace(/\d$/, "1"), charlotte: true },
		},
	},
};
