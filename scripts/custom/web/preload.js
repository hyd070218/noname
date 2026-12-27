/**
 * 本体启动时会先找 /preload.js（公开的接入点），由它准备读写文件的能力。
 * 网页版直接用本体自己的浏览器实现，文件接口由 boot.js 按清单回答。
 */
import browserReady from "./noname/init/browser.js";

export default async function preload(context) {
	await browserReady(context);
	// 网页版写不了文件：本体看到没有 writeFile，就会把自选背景、音乐存进浏览器自己的数据库
	context.game.writeFile = undefined;
}
