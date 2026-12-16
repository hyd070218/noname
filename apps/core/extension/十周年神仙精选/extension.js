import { lib, game, ui, get, ai, _status } from "noname";
import { POOL, SERIES } from "./main/pool.js";
import * as mingZhaoyun from "./character/ming_zhaoyun.js";

const EXT = "十周年神仙精选";

/** 将池在这些模式下生效 */
const POOL_MODES = {
	doudizhu: "斗地主",
	versus: "欢乐成双(2v2)",
	identity: "身份局",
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

function registerMingGroup() {
	if (lib.group.includes("ming")) {
		return;
	}
	// 暗紫色势力光晕
	game.addGroup("ming", "冥", "冥", {
		color: [
			[160, 90, 255, 1],
			[120, 50, 220, 1],
			[90, 30, 180, 1],
			[60, 10, 140, 1],
		],
	});
	lib.translate.group_ming = "冥势力";
	lib.characterTitle ??= {};
	Object.assign(lib.characterTitle, mingZhaoyun.characterTitle);
	lib.characterIntro ??= {};
	Object.assign(lib.characterIntro, mingZhaoyun.characterIntro);
}

function poolHelp() {
	return Object.entries(SERIES)
		.map(([series, list]) => `<li><b>${series}</b>（${list.length}）：${list.map(name => lib.translate[name] || name).join("、")}`)
		.join("");
}

/**
 * 把将池名单登记到十周年UI「体验增强」的武将图鉴（武庙/冥/谋/威/乐/神将标签）。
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
			registerMingGroup();
			installPoolFilter();
		},
		content() {
			// 十周年UI 的前缀角标：让“冥”沿用神将角标样式
			window.decadeModule?.prefixMark?.registerPrefix?.("冥", "shen");
			// 模式已加载：斗地主「智斗三国」的选将也走精选将池
			installZhidouPool();
		},
		config: {
			pool: {
				name: "十周年 T0 神仙将池",
				intro: "开启后，在斗地主、欢乐成双(2v2)、身份局的选将框中只保留武庙/冥/十周年谋/威/乐系列与标杆神将；关闭即恢复全部武将。下一局生效。",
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
				name: "　└ 身份局生效（推荐八人军争）",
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
				<li>【T0 神仙将池】默认开启，可在本扩展菜单中关闭，或分别关闭斗地主/2v2/身份局的生效范围。
				<li>名单在 extension/${EXT}/main/pool.js，改完刷新即可。
				<li>【冥赵云】冥势力，5 体力：惩魄（领域3）、冥袭、黯击。立绘与语音目前为神赵云占位，替换方法见 extension/${EXT}/README.md。
			</ul>`,
		},
		package: {
			...otherInfo,
			character: {
				character: mingZhaoyun.character,
				translate: {
					ming_zhaoyun: mingZhaoyun.translate.ming_zhaoyun,
					ming_zhaoyun_prefix: mingZhaoyun.translate.ming_zhaoyun_prefix,
				},
			},
			skill: {
				skill: mingZhaoyun.skill,
				translate: mingZhaoyun.translate,
			},
		},
		files: { character: [], card: [], skill: [], audio: [] },
	};
}
