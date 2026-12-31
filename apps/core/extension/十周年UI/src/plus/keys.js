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
	/** 已经进过一次大厅 */
	lobbySeen: "extension_十周年UI_plusLobbySeen",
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
	/** 涟漪手牌：悬停让位、点击提牌、拖拽整理（src/plus/hand/） */
	hand: "extension_十周年UI_plusHand",
	/** 响应、单选一张牌时由系统先提起一张（十周年UI「自动选择」的选牌部分）；默认关，只有点击才提牌 */
	autoLift: "extension_十周年UI_plusAutoLift",
	/** 手牌上停留片刻显示大牌与说明 */
	cardPreview: "extension_十周年UI_plusCardPreview",
	/** 空格确定、Esc / 右键取消、数字键选牌 */
	shortcuts: "extension_十周年UI_plusShortcuts",
	/** 摸牌后自动整理手牌 */
	autoSort: "extension_十周年UI_plusAutoSort",
	/** 在菜单里亲手选了「流沙」卡背（它也是 config.json 的预置值，要分开） */
	ownCardBack: "extension_十周年UI_plusOwnCardBack",
	/** 开倍速之前的节奏，关掉时恢复 */
	usualSpeed: "extension_十周年UI_plusUsualSpeed",
	/** 关闭背景音乐前记住的曲目，重新打开时恢复 */
	lastMusic: "extension_十周年UI_plusLastMusic",
	/** 单挑的对手怎么来：random 系统抽 / pick 自己指定 */
	duelFoe: "extension_十周年UI_plusDuelFoe",
	duelOrder: "extension_十周年UI_plusDuelOrder",
	/** 一打七：身份局按一打七开；开着时存的是进来之前经典场几个人（"8" / "5"），没开是 false */
	siege: "extension_十周年UI_plusSiege",
	/** 一打七的七名对手怎么来：random 系统抽 / pick 自己指定 */
	siegeFoe: "extension_十周年UI_plusSiegeFoe",
	/** 上次指定的七名对手，下次打开时先摆好 */
	siegeTeam: "extension_十周年UI_plusSiegeTeam",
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
