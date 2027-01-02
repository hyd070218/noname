/**
 * @fileoverview 倍速：一键切到极速节奏，再点一下回到原来的节奏
 */
import { lib, game } from "noname";
import { PLUS_KEYS } from "./keys.js";

const FAST = "vvfast";
const USUAL = "fast";

export const isFast = () => lib.config.game_speed === FAST;

/**
 * 切换倍速，返回切换后是不是开着
 * @param {{ keep?: boolean }} [options] - keep 为 false 时只管这一局（阵亡后快进观战），不写进存档
 */
export function toggleFast({ keep = true } = {}) {
	const put = (key, value) => (keep ? game.saveConfig(key, value) : (lib.config[key] = value));
	if (isFast()) {
		const last = lib.config[PLUS_KEYS.usualSpeed];
		put("game_speed", last && last !== FAST ? last : USUAL);
		return false;
	}
	put(PLUS_KEYS.usualSpeed, lib.config.game_speed || USUAL);
	put("game_speed", FAST);
	return true;
}
