import { lib, game, ui, get, ai, _status } from "noname";
import { CUSTOM, POOL, SERIES } from "./main/pool.js";
import * as mingZhaoyun from "./character/ming_zhaoyun.js";
import * as shixu from "./character/custom/shixu.js";
import * as simayan from "./character/custom/simayan.js";
import * as zhuyuanzhang from "./character/custom/zhuyuanzhang.js";
import * as hanwudi from "./character/custom/hanwudi.js";
import * as lishimin from "./character/custom/lishimin.js";
import * as qinshihuang from "./character/custom/qinshihuang.js";
import * as taiqing from "./character/custom/taiqing.js";
import { sharedSkill } from "./character/custom/shared.js";

const EXT = "十周年神仙精选";

/** 本扩展提供的武将 */
const HEROES = [mingZhaoyun, shixu, simayan, zhuyuanzhang, hanwudi, lishimin, qinshihuang, taiqing];
const collect = key => Object.assign({}, ...HEROES.map(hero => hero[key]));

/** 将池在这些模式下生效 */
const POOL_MODES = {
	doudizhu: "斗地主",
	versus: "欢乐成双(2v2)",
	identity: "身份局",
	single: "单挑",
};

/** 将池中实际可用的武将少于该数量时不做过滤，避免选将框卡死 */
const MIN_POOL_SIZE = 24;

function poolEnabled() {
	return lib.config[`extension_${EXT}_pool`] !== false;
}

function poolAppliesToCurrentGame() {
	if (!poolEnabled() || _status.connectMode) {
		return false;
	}
	const mode = get.mode();
	if (!(mode in POOL_MODES)) {
		return false;
	}
	if (lib.config[`extension_${EXT}_pool_${mode}`] === false) {
		return false;
	}
	if (mode === "versus") {
		return (_status.mode || get.config("versus_mode")) === "two";
	}
	// 新1v1、血战长坂坡、无限火力各有自己的名单，只管「点将单挑」
	if (mode === "single") {
		return (_status.mode || get.config("single_mode")) === "dianjiang";
	}
	return true;
}

let availableCount = null;
function poolLargeEnough() {
	if (availableCount === null) {
		availableCount = [...POOL].filter(name => lib.character[name]).length;
	}
	return availableCount >= MIN_POOL_SIZE;
}

/**
 * 包装 lib.filter.characterDisabled：各模式选将都会经过这里，
 * 因此只需在原判定之后追加“不在将池内即禁用”，不改动任何模式代码。
 */
function installPoolFilter() {
	const original = lib.filter.characterDisabled;
	if (original._shenxianWrapped) {
		return;
	}
	const wrapped = function (name, ...args) {
		if (original.call(this, name, ...args)) {
			return true;
		}
		if (poolAppliesToCurrentGame() && !POOL.has(name) && poolLargeEnough()) {
			return true;
		}
		return false;
	};
	wrapped._shenxianWrapped = true;
	lib.filter.characterDisabled = wrapped;
}

/** 智斗三国：每人分到的一个势力至少要有这么多可选武将（本体每人随机给 4 个） */
const ZHIDOU_GROUP_MIN = 4;

/**
 * 把精选将池按势力分组，作为智斗三国的选将来源。
 * 本体 chooseCharacterZhidou 只从 lib.characterOnline（魏/蜀/吴/群/key 固定名单）里给每人随机一个势力，
 * 而且只有 key 组经过 characterDisabled，所以将池过滤对智斗不起作用。这里在选将前把 lib.characterOnline
 * 换成“将池按势力分组”的新对象（本局有效，下次进模式重新计算）；不够 3 个势力时保持本体原样。
 * 玩家在模式设置里自定义了 character_online 时也不覆盖。
 */
function zhidouPoolGroups() {
	const groups = {};
	for (const name of POOL) {
		const info = lib.character[name];
		if (!info || lib.filter.characterDisabled(name)) {
			continue;
		}
		const group = info.group ?? info[1];
		(groups[group] ??= []).push(name);
	}
	// 人数太少的势力（如只有冥赵云的冥势力）并进神将组，保证每组都能随机出 4 个
	const result = {};
	const leftover = [];
	for (const [group, list] of Object.entries(groups)) {
		if (list.length >= ZHIDOU_GROUP_MIN) {
			result[group] = list;
		} else {
			leftover.push(...list);
		}
	}
	if (leftover.length) {
		const target = result.shen ? "shen" : Object.keys(result).sort((a, b) => result[a].length - result[b].length)[0];
		if (target) {
			result[target].push(...leftover);
		} else if (leftover.length >= ZHIDOU_GROUP_MIN) {
			result.shen = leftover;
		}
	}
	return Object.keys(result).length >= 3 ? result : null;
}

function installZhidouPool() {
	const original = game.chooseCharacterZhidou;
	if (typeof original !== "function" || original._shenxianWrapped) {
		return;
	}
	const wrapped = function (...args) {
		if (poolAppliesToCurrentGame() && poolLargeEnough() && !get.config("character_online")) {
			const groups = zhidouPoolGroups();
			if (groups) {
				lib.characterOnline = groups;
			}
		}
		return original.apply(this, args);
	};
	wrapped._shenxianWrapped = true;
	game.chooseCharacterZhidou = wrapped;
}

/** 本体没有的势力：四个颜色依次是势力字从亮到暗的光晕 */
const GROUPS = {
	ming: {
		name: "冥",
		color: [
			[160, 90, 255, 1],
			[120, 50, 220, 1],
			[90, 30, 180, 1],
			[60, 10, 140, 1],
		],
	},
	// 大明。“ming”已经给了冥势力，这里另起一个 ID
	daming: {
		name: "明",
		color: [
			[255, 190, 60, 1],
			[230, 120, 30, 1],
			[190, 60, 20, 1],
			[130, 20, 10, 1],
		],
	},
	daqin: {
		name: "秦",
		color: [
			[205, 214, 196, 1],
			[120, 140, 120, 1],
			[62, 80, 70, 1],
			[22, 30, 28, 1],
		],
	},
	dahan: {
		name: "汉",
		color: [
			[255, 120, 90, 1],
			[214, 48, 38, 1],
			[150, 20, 24, 1],
			[90, 6, 14, 1],
		],
	},
	datang: {
		name: "唐",
		color: [
			[255, 236, 150, 1],
			[222, 172, 50, 1],
			[160, 110, 20, 1],
			[96, 60, 8, 1],
		],
	},
};

/** 本扩展给自创武将加的朝代，局内势力字的图在 image/group/<ID>.png */
const DYNASTIES = ["daming", "daqin", "dahan", "datang"];

function registerGroups() {
	for (const [id, { name, color }] of Object.entries(GROUPS)) {
		if (!lib.group.includes(id)) {
			game.addGroup(id, name, name, { color });
			lib.translate[`group_${id}`] = `${name}势力`;
		}
	}
	// 局内武将牌左上角的势力字，十周年UI 按“势力牌”的图来找
	for (const id of DYNASTIES) {
		lib.card[`group_${id}`] ??= { fullimage: true, image: `ext:${EXT}/image/group/${id}.png` };
	}
	lib.characterTitle ??= {};
	Object.assign(lib.characterTitle, collect("characterTitle"));
	lib.characterIntro ??= {};
	Object.assign(lib.characterIntro, collect("characterIntro"));
}

/** 自创武将的品质按最高一档算（图鉴、资料卡上的 SSS）。content 先于本扩展的武将包执行，这时还查不到 lib.character */
function rateCustomHeroes() {
	lib.rank?.rarity?.legend?.addArray(CUSTOM);
}

/**
 * 十周年UI 开着「势力优化」时，把 lib.group 锁成魏蜀吴群晋，别的势力开局会被要求改选一个。
 * 秦始皇、汉武帝、李世民、朱元璋各有各的朝代，不改投别家。
 */
function keepOwnGroup() {
	const skill = lib.skill._slyh;
	if (skill?.filter && !skill._zcKept) {
		const { filter } = skill;
		skill._zcKept = true;
		skill.filter = (event, player, ...args) => !DYNASTIES.includes(player.group) && filter(event, player, ...args);
	}
}

/**
 * 本体谋卫瓘的【慑道】会对没有实体的牌调用 hasGaintag 而报错，谁学到这个技能，牌局就可能卡在半路。
 * 没有实体的牌不会带标签，直接跳过它的判断。
 */
function mendShedao() {
	// 这时子技能还没有拆成 lib.skill.dcsbshedao_global，要从主技能里找；拆的时候沿用同一个 mod 对象
	for (const { mod } of Object.values(lib.skill.dcsbshedao?.subSkill ?? {})) {
		for (const [key, check] of Object.entries(mod ?? {})) {
			if (!check._zcMended) {
				mod[key] = (card, ...args) => (typeof card?.hasGaintag === "function" ? check(card, ...args) : undefined);
				mod[key]._zcMended = true;
			}
		}
	}
}

function poolHelp() {
	return Object.entries(SERIES)
		.map(([series, list]) => `<li><b>${series}</b>（${list.length}）：${list.map(name => lib.translate[name] || name).join("、")}`)
		.join("");
}

/**
 * 把将池名单登记到十周年UI「体验增强」的武将图鉴（武庙/冥/谋/威/乐/神将/自创标签）。
 * 十周年UI 在本扩展之前加载时直接登记；否则放进队列，由十周年UI 加载后读取。
 */
function registerCodexRoster() {
	const entry = { series: SERIES, options: { source: EXT } };
	if (typeof window.decadePlus?.registerRoster === "function") {
		window.decadePlus.registerRoster(entry.series, entry.options);
	} else {
		(window.decadePlusQueue ??= []).push(entry);
	}
}

export const type = "extension";

export default async function () {
	// 在导入阶段登记，保证启动页大厅里的武将图鉴也能用上完整名单
	registerCodexRoster();
	const info = await lib.init.promises.json(`${lib.assetURL}extension/${EXT}/info.json`);
	const { name, ...otherInfo } = info;
	return {
		name,
		editable: false,
		connect: false,
		precontent() {
			registerGroups();
			lib.init.css(`${lib.assetURL}extension/${EXT}`, "style");
			installPoolFilter();
		},
		content() {
			// 十周年UI 的前缀角标：让“冥”沿用神将角标样式
			window.decadeModule?.prefixMark?.registerPrefix?.("冥", "shen");
			// 模式已加载：斗地主「智斗三国」的选将也走精选将池
			installZhidouPool();
			// 选目标时排除打不动的人
			lib.arenaReady.push(keepOwnGroup, mendShedao, taiqing.capEndlessDeal);
			rateCustomHeroes();
		},
		config: {
			pool: {
				name: "十周年 T0 神仙将池",
				intro: "开启后，在斗地主、欢乐成双(2v2)、身份局、单挑的选将框中只保留武庙/冥/十周年谋/威/乐系列与标杆神将；关闭即恢复全部武将。下一局生效。",
				init: true,
			},
			pool_doudizhu: {
				name: "　├ 斗地主生效",
				intro: "包括休闲、欢乐与「智斗三国」（智斗按势力分组从将池里发 4 选 1）。",
				init: true,
			},
			pool_versus: {
				name: "　├ 欢乐成双(2v2)生效",
				init: true,
			},
			pool_identity: {
				name: "　├ 身份局生效（推荐八人军争）",
				init: true,
			},
			pool_single: {
				name: "　└ 单挑生效",
				intro: "只管大厅里的一对一单挑（本体叫「点将单挑」）；随机对手也从将池里抽。",
				init: true,
			},
			pool_list: {
				name: "查看将池名单",
				clear: true,
				onclick() {
					if (this.innerHTML.includes("<ul")) {
						this.innerHTML = "查看将池名单";
						return;
					}
					this.innerHTML = `<ul style="margin-top:0;text-align:left;font-size:13px">${poolHelp()}</ul>`;
				},
			},
		},
		help: {
			[EXT]: `<ul>
				<li>【T0 神仙将池】默认开启，可在本扩展菜单中关闭，或分别关闭斗地主/2v2/身份局/单挑的生效范围。
				<li>名单在 extension/${EXT}/main/pool.js，改完刷新即可。
				<li>【自创武将】师勖（魏）、威司马炎（晋）、武秦始皇（秦）、武汉武帝（汉）、武李世民（唐）、武朱元璋（明）、太清道德天尊（群）。强度按十周年顶级武将设计，都会随机发到。
				<li>【冥赵云】冥势力，5 体力：惩魄（领域3）、冥袭、黯击。立绘与语音目前为神赵云占位，替换方法见 extension/${EXT}/README.md。
			</ul>`,
		},
		package: {
			...otherInfo,
			character: {
				character: collect("character"),
				translate: Object.fromEntries(Object.entries(collect("translate")).filter(([key]) => key.replace(/_prefix$/, "") in collect("character"))),
			},
			skill: {
				skill: { ...sharedSkill, ...collect("skill") },
				translate: collect("translate"),
			},
		},
		files: { character: [], card: [], skill: [], audio: [] },
	};
}
