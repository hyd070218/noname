/**
 * @fileoverview 牌局护航：报错不停局、乱点不串味、长结算不卡死、真停住了自动接上
 */
import { setupFaults } from "./faults.js";
import { setupClickGuard } from "./clicks.js";
import { setupPace } from "./pace.js";
import { setupWatchdog } from "./watchdog.js";

export { rescue } from "./watchdog.js";

let installed = false;

export function setupGuard() {
	if (installed) return;
	installed = true;
	setupFaults();
	setupClickGuard();
	setupPace();
	setupWatchdog();
}
