/**
 * @fileoverview 十周年体验增强 - 配置键名
 * @description 统一使用 plus 前缀，避免与上游以后新增的配置项撞名。
 */
export const PLUS_KEYS = {
	polish: "extension_十周年UI_plusPolish",
	fps: "extension_十周年UI_plusFps",
	presetVersion: "extension_十周年UI_plusPresetVersion",
	/** 主大厅（启动页 + 返回大厅） */
	lobby: "extension_十周年UI_plusLobby",
	/** 局内 HUD：收纳原版顶栏、座次卡与手牌精修 */
	hud: "extension_十周年UI_plusHud",
	/** 龙纹选将弹窗 */
	choose: "extension_十周年UI_plusChoose",
	/** 战绩结算大屏 */
	results: "extension_十周年UI_plusResults",
	/** 打击特效强度：off / low / mid / high */
	fx: "extension_十周年UI_plusFx",
	/** 官方牌桌风格：米黄桌面、提示条、六角按钮、技能名弹字、开源字体 */
	theme: "extension_十周年UI_plusTheme",
	/** 大厅与特效的合成音效 */
	sound: "extension_十周年UI_plusSound",
	/** 牌桌武将 0.5 秒悬停查看技能 */
	seatHover: "extension_十周年UI_plusSeatHover",
	/** 单选场景直接点另一张牌 / 另一个目标即可切换 */
	switchPick: "extension_十周年UI_plusSwitchPick",
	/** 双击手牌直接出牌（无需再选目标时） */
	dblPlay: "extension_十周年UI_plusDblPlay",
	/** 摸牌后自动整理手牌 */
	autoSort: "extension_十周年UI_plusAutoSort",
	/** 关闭背景音乐前记住的曲目，重新打开时恢复 */
	lastMusic: "extension_十周年UI_plusLastMusic",
	/** 本地战绩、欢乐豆、段位、战功等档案（一个对象整体存取） */
	profile: "extension_十周年UI_plusProfile",
};

/** 启动页（大厅）在本体 lib.onloadSplashes 中的 id */
export const LOBBY_SPLASH_ID = "dui_plus_lobby";

/** 读取 plus 开关，未设置时按默认值处理 */
export const plusOn = (lib, key, fallback = true) => {
	const value = lib.config[PLUS_KEYS[key]];
	return value === undefined ? fallback : value !== false;
};
