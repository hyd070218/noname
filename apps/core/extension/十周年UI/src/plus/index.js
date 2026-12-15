/**
 * @fileoverview 十周年体验增强（定制层）入口
 * @description
 * 这是独立于上游的定制模块，全部代码都在 src/plus/ 和 src/styles/plus.css 两处新增文件里，
 * 只靠 extension.js 中的一行 `import "./src/plus/index.js";` 挂载。
 * 这样从原作者仓库拉取更新时，冲突面只有那一行 import。
 *
 * 挂载方式不改上游任何导出：
 * - 菜单配置：往 config 对象里追加本模块的配置项（同一个对象引用会被扩展入口返回给本体）。
 * - 启动时机：推入 lib.arenaReady，本体会在所有扩展 content 执行完、牌桌创建后调用，
 *   此时 window.decadeUI 已就绪。
 */
import { lib, ui } from "noname";
import { config } from "../config/index.js";
import { plusConfigs } from "./config.js";
import { PLUS_KEYS } from "./keys.js";
import { applyPresets } from "./presets.js";
import { setFpsMeterEnabled } from "./fpsMeter.js";

const EXTENSION_NAME = "十周年UI";

let started = false;

/**
 * 加载定制层样式表（追加在十周年UI自身样式之后，保证覆盖顺序）
 */
const loadStyles = () => {
	const basePath = window.decadeUIPath || `${lib.assetURL}extension/${EXTENSION_NAME}/`;
	lib.init.css(`${basePath}src/styles`, "plus");
};

/**
 * 牌桌创建完成后启动定制层
 */
const start = () => {
	// 十周年UI 在战棋、塔防等模式不生效，此时定制层也不启用
	if (started || !window.decadeUI || !ui.arena) return;
	started = true;

	loadStyles();
	document.body.classList.toggle("dui-plus", lib.config[PLUS_KEYS.polish] !== false);

	try {
		applyPresets();
	} catch (e) {
		console.error("[十周年UI·体验增强] 预设应用失败：", e);
	}

	setFpsMeterEnabled(lib.config[PLUS_KEYS.fps] === true);
};

Object.assign(config, plusConfigs);

if (Array.isArray(lib.arenaReady)) {
	lib.arenaReady.push(start);
} else if (ui.arena) {
	// 牌桌已经建好（例如游戏内重新导入扩展），直接启动
	setTimeout(start, 0);
}

export { start as startPlus };
