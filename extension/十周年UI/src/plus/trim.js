/**
 * @fileoverview 精简：收走原版留在牌桌上的老入口，打牌时碰到只会添乱
 * @description
 * - 右键点空白处：原版整屏变灰、铺一屏战报文字写“已暂停”。改成只收起浮窗；暂停走顶栏「暂停」或 Esc。
 * - 触屏在牌桌上划一下：原版下滑弹出老菜单、上滑托管、左右滑露出老顶栏，很容易误触。一律不响应。
 * - Ctrl+Shift+R（浏览器的强制刷新）：原版会问“是否重置游戏？”，点了确定存档全清。改成只刷新。
 * - 其余还会叫出原版暂停页的地方，都换成我们自己的暂停面板。
 * 只改运行时的值，不写进存档。
 */
import { lib, game, ui } from "noname";
import { hudOn, openPauseOverlay } from "./hud.js";

let installed = false;

function onKeyDown(e) {
	if (!e.shiftKey || !(e.key === "F5" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r"))) return;
	e.preventDefault();
	e.stopImmediatePropagation();
	game.reload();
}

export function setupTrim() {
	if (installed) return;
	installed = true;
	lib.config.right_click = "off";
	lib.config.swipe = false;
	const nativePause = ui.click.pause;
	ui.click.pause = function (...args) {
		if (hudOn()) openPauseOverlay();
		else nativePause.apply(this, args);
	};
	window.addEventListener("keydown", onKeyDown, true);
}
