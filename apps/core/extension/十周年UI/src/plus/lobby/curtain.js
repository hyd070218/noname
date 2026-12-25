/**
 * @fileoverview 过场遮罩：换模式、再来一局、返回大厅时，两张页面之间不闪
 * @description
 * 本体换模式要整页刷新，刷新后最先画出来的总是空牌桌，随后还会闪一下灰底。这里让前后两页接在同一张空牌桌上：
 * - 离开：先用一张一模一样的空牌桌盖上来（大厅或座位渐隐），盖严了才刷新；
 * - 进牌局：扩展一导入就再盖上同一张牌桌并亮出模式名，等选将框摆好才揭开；
 * - 进大厅：同一时刻盖上宫殿画面，等大厅画好才揭开。
 * 遮罩挂在 documentElement 下（不受 body 的界面缩放影响）；此时定制层样式表还没载入，所以样式写在行内。只动 opacity。
 */
import { lib, ui } from "noname";

const FONT = "'PlusBeiWei','Kaiti SC','STKaiti','KaiTi',serif";
const LAYER = "position:fixed;inset:0;width:100vw;height:100vh;z-index:100000;margin:0;padding:0;overflow:hidden;display:block;transform:none;transition:none;";
const FILL = "position:absolute;inset:0;width:auto;height:auto;display:block;transform:none;transition:none;background-size:cover;background-position:center;";
const TITLE = `position:absolute;left:50%;top:50%;width:640px;margin:-110px 0 0 -320px;padding:58px 0;box-sizing:border-box;background:radial-gradient(closest-side,rgba(24,14,8,.72),rgba(24,14,8,.4) 55%,transparent);height:auto;display:block;transform:none;transition:none;text-align:center;font-family:${FONT};font-size:52px;line-height:1.25;letter-spacing:12px;text-indent:12px;color:#ffe08a;text-shadow:0 2px 0 #6d3f0d,0 5px 14px rgba(0,0,0,.75);`;
const SMALL = "display:block;margin-top:12px;font-size:16px;line-height:1.4;letter-spacing:4px;text-indent:4px;color:#f3e2b8;text-shadow:0 1px 3px #000;";

const LEAVE_MS = 240;
const REVEAL_MS = 360;
/** 字体从缓存里取通常几十毫秒；等不到就先用系统楷体 */
const FONT_WAIT_MS = 600;
/** 牌桌建好后最多再等这么久；有的模式不弹选将框 */
const TABLE_WAIT_MS = 1600;
/** 兜底：无论如何 20 秒后撤掉 */
const MAX_MS = 20000;

let cover = null;

const fadeIn = (node, duration, delay = 0) => node.animate({ opacity: [0, 1] }, { duration, delay, easing: "ease-out", fill: "backwards" });

/** 界面主字体提前载入：样式表要到牌桌建好才加载，等它来取就会先闪一下系统字体 */
async function loadFont() {
	try {
		const face = new FontFace("PlusBeiWei", `url("${lib.assetURL}extension/十周年UI/src/styles/plus-fonts/FZBeiWeiKai.woff2") format("woff2")`, { weight: "100 900" });
		document.fonts.add(await face.load());
	} catch {
		/* 取不到就用系统楷体 */
	}
}

/** 正在用的牌桌背景；自选图片只有本体那一层上才有 */
function tableImage() {
	const image = document.querySelector("body > .background")?.style.backgroundImage;
	if (image) return image;
	const key = lib.config.image_background;
	return key && key !== "default" && !key.startsWith("custom_") ? `url("${lib.assetURL}image/background/${key}.jpg")` : "";
}

function build(kind, title, note) {
	const node = document.createElement("div");
	node.className = "plus-boot-cover";
	node.style.cssText = `${LAYER}background:${kind === "lobby" ? "#0b0705" : "#5b5046"};`;
	const back = document.createElement("div");
	back.style.cssText = FILL;
	back.style.backgroundImage = kind === "lobby" ? `url("${lib.assetURL}image/background/xinsha_bg.jpg")` : tableImage();
	if (kind === "lobby") back.style.opacity = "0.55";
	node.append(back);
	if (title) {
		const text = document.createElement("div");
		text.style.cssText = TITLE;
		text.textContent = title;
		const small = document.createElement("small");
		small.style.cssText = SMALL;
		small.textContent = note;
		text.append(small);
		node.append(text);
		text.style.opacity = "0";
		// 载入很快时别让字一闪而过；字体到了再亮，免得中途换字形
		Promise.race([loadFont(), new Promise(resolve => setTimeout(resolve, FONT_WAIT_MS))]).then(() => {
			text.style.opacity = "";
			fadeIn(text, 300, 120);
		});
	}
	return node;
}

/**
 * 刷新后盖上遮罩
 * @param {"lobby"|"table"} kind
 * @param {string} title
 * @param {string} note
 */
export function showCover(kind, title, note) {
	if (cover) return;
	cover = build(kind, title, note);
	document.documentElement.append(cover);
	// 牌桌那张和页面上已有的画面一模一样，直接盖；宫殿要渐显
	if (kind === "lobby") fadeIn(cover, 260);
	setTimeout(hideCover, MAX_MS);
}

export function hideCover() {
	const node = cover;
	if (!node) return;
	cover = null;
	node.style.pointerEvents = "none";
	node.animate({ opacity: [1, 0] }, { duration: REVEAL_MS, easing: "ease-in-out", fill: "forwards" }).onfinish = () => node.remove();
}

/** 牌桌建好了：等选将框摆出来再揭开 */
export function revealTable() {
	if (!cover) return;
	const find = () => ui.arena?.querySelector(":scope > .dialog:not(.hidden)");
	let timer = 0;
	const watcher = new MutationObserver(() => find() && done());
	const done = () => {
		clearTimeout(timer);
		watcher.disconnect();
		// 弹窗刚插进来还没排好版，隔两帧再揭
		requestAnimationFrame(() => requestAnimationFrame(hideCover));
	};
	timer = setTimeout(done, TABLE_WAIT_MS);
	if (find()) done();
	else if (ui.arena) watcher.observe(ui.arena, { childList: true });
}

/** 离开这一页：空牌桌盖严了再执行 go（刷新） */
export function leaveThen(go) {
	if (cover) return;
	cover = build("table");
	document.documentElement.append(cover);
	let gone = false;
	const next = () => {
		if (gone) return;
		gone = true;
		// 隔两帧：盖严的那一帧画出来以后再刷新，浏览器会把它一直留到新页面画出第一帧
		requestAnimationFrame(() => requestAnimationFrame(go));
	};
	fadeIn(cover, LEAVE_MS).onfinish = next;
	setTimeout(next, LEAVE_MS + 200);
}
