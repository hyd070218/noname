/**
 * 自创武将共用的几样东西
 *
 * 强度定位：比武诸葛亮略强的十周年顶级武将。没有无敌、没有直接获胜，标记都有上限，强力效果都限次数。
 */
import { game, get, lib, ui } from "noname";

export const EXT = "十周年神仙精选";
/** 技能语音：audio/skill/<技能名>1.mp3、2.mp3 */
export const SKILL_AUDIO = `ext:${EXT}/audio/skill:2`;

/** 选目标时排除自己 */
export const notSelf = player => target => target !== player;

/**
 * 【杀】或伤害类普通锦囊牌
 * @param {Player | false} [player] - 按谁的视角看牌名；不写就看牌面
 */
export function isDamageCard(card, player = false) {
	const name = get.name(card, player);
	return name === "sha" || (lib.card[name]?.type === "trick" && !!get.tag({ name }, "damage"));
}

/** source 可以对 target 使用一张【杀】，无距离限制 */
export function chasedBy(source, target, title) {
	return source
		.chooseToUse(
			function (card, player, event) {
				return get.name(card) === "sha" && lib.filter.filterCard.apply(this, arguments);
			},
			`${title}：可以对${get.translation(target)}使用一张【杀】`
		)
		.set("targetRequired", true)
		.set("complexSelect", true)
		.set("complexTarget", true)
		.set("filterTarget", function (card, player, current) {
			const { chased } = get.event();
			return (current === chased || ui.selected.targets.includes(chased)) && lib.filter.targetEnabled.apply(this, arguments);
		})
		.set("chased", target)
		.set("addCount", false);
}

/** 加标记，但不超过上限 */
export function addCapped(player, mark, num, max) {
	const real = Math.min(num, max - player.countMark(mark));
	if (real > 0) {
		player.addMark(mark, real);
	}
}

/** 真实伤害跳过的时机：防止、转移、增减伤都发生在这几步 */
const BEFORE_DAMAGE = /^damage(Before|Begin\d*)$/;

/**
 * 真实伤害：不能被防止、减少或转移，也不被护甲抵挡；受伤之后的技能照常发动
 * @param {Player} target
 * @param {number} num
 * @param {Player} source
 */
export async function trueDamage(target, num, source) {
	if (!target.isIn()) {
		return;
	}
	const next = target.damage({ num, source, nocard: true, nohujia: true });
	const { trigger } = next;
	next.trigger = function (name) {
		return BEFORE_DAMAGE.test(name) ? null : trigger.call(this, name);
	};
	delete next.filterStop;
	await next;
}

/**
 * 把一次还没造成的伤害原样转给另一名角色
 * @param {GameEvent} trigger - 原来的伤害
 * @param {Player} target
 */
export async function shiftDamage(trigger, target) {
	const { num, nature, source, card, cards } = trigger;
	trigger.cancel();
	await target.damage(source ? { num, nature, source, card, cards } : { num, nature, card, cards, nosource: true });
}

/**
 * 直接回复体力至 num 点（不超过体力上限）：不受别人“禁止回复体力”的影响
 * @param {Player} target
 * @param {number} num
 */
export async function restoreTo(target, num) {
	const goal = Math.min(num, target.maxHp);
	await target.recoverTo(goal);
	if (target.isIn() && target.hp < goal) {
		await target.changeHp(goal - target.hp, false);
	}
}

/** 扣减 num 点体力上限时实际能扣几点：至少给他留 1 点 */
export const cuttableMaxHp = (target, num) => Math.max(0, Math.min(num, target.maxHp - 1));

/**
 * 扣减体力上限，至少留 1 点，不会因此阵亡
 * @param {Player} target
 * @param {number} num
 */
export async function cutMaxHp(target, num) {
	const loss = cuttableMaxHp(target, num);
	if (loss) {
		await target.loseMaxHp(loss);
	}
}

/** 本次选择里，一名角色值不值得被转移伤害：敌人优先，能打死更好 */
export const shiftValue = (player, target, num) => -get.attitude(player, target) + (target.hp <= num ? 2 : 0);

/**
 * 能被【揽权】学走的武将技能：看得见、常驻，不含限定技、觉醒技这类用一次就没的
 * @param {Player} target
 */
export function learnableSkills(target) {
	return target.getSkills(null, false, false).filter(skill => {
		const info = lib.skill[skill];
		if (!info || info.charlotte || info.equipSkill || !lib.translate[`${skill}_info`]) {
			return false;
		}
		return !info.limited && !info.juexingji && !info.dutySkill && !info.hiddenSkill && !info.zhuSkill && !target.awakenedSkills.includes(skill);
	});
}

/** 技能描述的开头一段，选项里用 */
export function brief(skill, max = 42) {
	const text = String(lib.translate[`${skill}_info`] || "").replace(/<[^>]+>/g, "");
	return text.length > max ? `${text.slice(0, max)}……` : text;
}

export const sharedSkill = {
	// 使用的牌不能被响应：存的是剩余张数，本回合有效
	zc_unstoppable: {
		charlotte: true,
		onremove: true,
		forced: true,
		popup: false,
		firstDo: true,
		trigger: { player: "useCard" },
		async content(event, trigger, player) {
			trigger.directHit.addArray(game.players);
			game.log(trigger.card, "不能被响应");
			player.removeMark("zc_unstoppable", 1, false);
			if (!player.countMark("zc_unstoppable")) {
				player.removeSkill("zc_unstoppable");
			}
		},
		mod: {
			targetInRange() {
				return true;
			},
			cardUsable() {
				return Infinity;
			},
		},
		mark: true,
		marktext: "威",
		intro: {
			name: "不可响应",
			content: "本回合接下来使用的#张牌无距离和次数限制，且不能被响应",
		},
	},
};

/** 本回合接下来 num 张牌无距离次数限制、不能被响应 */
export function makeUnstoppable(player, num) {
	player.addTempSkill("zc_unstoppable");
	player.addMark("zc_unstoppable", num, false);
}
