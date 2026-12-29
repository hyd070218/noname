/**
 * 十周年 T0 神仙将池
 *
 * 所有 ID 均取自本仓库 apps/core/character/ 下真实存在的武将（冥赵云与自创武将由本扩展提供）。
 * 想增删武将时直接改下面的数组即可，改完刷新页面生效。
 */

/** 武庙系列（xianding / sp2_wumiao） */
export const WUMIAO = ["wu_zhugeliang", "wu_luxun", "wu_guanyu", "wu_huangfusong", "wu_lukang", "wu_zhangfei"];

/** 冥系列（本扩展提供） */
export const MING = ["ming_zhaoyun"];

/** 十周年谋系列（xianding 的 dc_sb_* 等 + newjiang 的谋郭嘉） */
export const DC_MOU = [
	// 谋定天下
	"dc_sb_luxun",
	"dc_sb_jiangwei",
	"dc_sb_jiaxu",
	"dc_sb_lusu",
	"dc_sb_zhouyu",
	"dc_sb_simayi",
	"dc_sb_xunyu",
	"dc_sb_pangtong",
	"dc_sb_zhugeliang",
	// 冢虎
	"dc_jiangji",
	"dc_wangling",
	"dc_simashi",
	"dc_caoshuang",
	// 子敬
	"dc_sb_zhugejin",
	"dc_sb_guanping",
	"dc_sb_lvmeng",
	"dc_sb_guanyu",
	// 毒士
	"dc_sb_caoang",
	"dc_sb_zhangxiu",
	"dc_sb_dianwei",
	"dc_sb_hucheer",
	// 周郎
	"dc_sb_chengyu",
	"dc_sb_huanggai",
	"dc_sb_jianggan",
	"dc_sb_chengpu",
	// 奇佐
	"dc_sb_xuyou",
	"dc_sb_jushou",
	"dc_sb_chenlin",
	"dc_sb_chunyuqiong",
	// 王佐
	"dc_sb_liuxie",
	"dc_sb_dongcheng",
	"dc_sb_caohong",
	"dc_sb_yangfeng",
	// 幽林（谋卫瓘暂不收录：本体 1.11.7 中其【慑道】全局效果会对虚拟牌调用 hasGaintag 而报错，待本体修复后再加回）
	"dc_sb_hulie",
	"dc_sb_dengai",
	"dc_sb_zhonghui",
	// 伯言
	"dc_sb_huangquan",
	"dc_sb_luotong",
	"dc_sb_xusheng",
	"dc_sb_zhuran",
	// 凤雏
	"dc_sb_zhangren",
	"dc_sb_liuzhang",
	"dc_sb_wuyi",
	"dc_sb_fazheng",
	// 武侯
	"dc_sb_masu",
	"dc_sb_wangping",
	// 新将包
	"yj_sb_guojia",
];

/** 威系列 */
export const WEI = ["v_caocao", "v_sunquan", "v_liubei", "v_caopi", "v_zhangliao", "v_lvbu", "v_machao", "v_mateng", "v_dongzhuo", "v_gongsunzan", "v_sunshangxiang", "v_zhangxingcai", "v_guanyinping", "v_sunce"];

/** 乐系列（十周年「乐」，huicui / sp_zhengyin） */
export const YUE = ["yue_caiwenji", "yue_zhouyu", "yue_miheng", "yue_caozhi", "yue_xiaoqiao", "yue_daqiao", "yue_diaochan", "yue_zoushi", "yue_caiyong", "yue_zhoufei", "yue_zhugeguo"];

/** 自创武将（本扩展提供） */
export const CUSTOM = ["zc_shixu", "zc_simayan", "zc_zhuyuanzhang", "zc_hanwudi", "zc_lishimin", "zc_qinshihuang", "zc_taiqing"];

/** 标杆神将 / 界将 */
export const BENCHMARK = [
	// 十周年神将
	"dc_shen_guanyu",
	"dc_shen_zhangliao",
	"dc_shen_caopi",
	"dc_shen_sunquan",
	"dc_shen_huatuo",
	"shen_zhonghui",
	"shen_huangzhong",
	"shen_jiangwei",
	"shen_machao",
	"shen_zhangfei",
	"shen_zhangjiao",
	"shen_dengai",
	"shen_xuzhu",
	"shen_pangtong",
	// 始计篇 / 一将神将
	"shen_guojia",
	"shen_xunyu",
	"shen_sunce",
	"shen_taishici",
	"shen_lusu",
	// 经典神将
	"shen_ganning",
	"shen_caocao",
	"shen_simayi",
	"shen_lvbu",
	"shen_zhaoyun",
	"shen_zhugeliang",
	"shen_zhouyu",
	"shen_guanyu",
	"shen_lvmeng",
	"shen_liubei",
	"shen_luxun",
	"shen_zhangliao",
	"shen_sunquan",
	"shen_caopi",
	"shen_dianwei",
	"shen_zhenji",
	"shen_diaochan",
	// 界将标杆
	"xin_xusheng",
	"xin_zhonghui",
];

export const SERIES = {
	武庙: WUMIAO,
	冥: MING,
	十周年谋: DC_MOU,
	威: WEI,
	乐: YUE,
	标杆神将: BENCHMARK,
	自创: CUSTOM,
};

export const POOL = new Set(Object.values(SERIES).flat());
