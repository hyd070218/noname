#!/usr/bin/env node
/**
 * 在安卓模拟器（或连着数据线、开了调试的手机）上把 sgs.apk 真装一遍、走一遍，截图放进 shots/。
 * 平时由 .github/workflows/android-app.yml 在 GitHub 上跑；本机跑：接好设备后 node scripts/custom/android/check.mjs
 * 会清掉设备上这个应用的存档，别拿自己正在玩的手机跑。需要 Node 22 以上和 adb。
 */
import { execFileSync } from "node:child_process";
import console from "node:console";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const shots = path.join(process.cwd(), "shots");
const APP = "io.github.hyd070218.sgs";
const PORT = 9333;
fs.mkdirSync(shots, { recursive: true });

const adb = (...args) => execFileSync("adb", args, { encoding: "utf8", maxBuffer: 1 << 26, timeout: 90e3 });
const shell = command => adb("shell", command);
const start = () => shell(`am start -W -n ${APP}/.MainActivity`);
const back = () => shell("input keyevent KEYCODE_BACK");
const network = on => shell(`svc wifi ${on ? "enable" : "disable"}; svc data ${on ? "enable" : "disable"}`);
const front = () => shell("dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity'").includes(APP);
let count = 0;
const shot = name => fs.writeFileSync(path.join(shots, `${String(++count).padStart(2, "0")}-${name}.png`), execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1 << 28, timeout: 90e3 }));

let bad = 0;
const begin = Date.now();
const check = (name, ok, detail = "") => {
	if (!ok) bad++;
	console.log(`${Math.round((Date.now() - begin) / 1000)}s ${ok ? "✔" : "✖"} ${name}${detail === "" ? "" : `　${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
	return ok;
};
async function until(test, seconds, step = 700) {
	for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(step)) {
		const value = await Promise.resolve()
			.then(test)
			.catch(() => null);
		if (value) return value;
	}
	return null;
}

/** 系统界面上带这几个字的按钮 */
function button(...labels) {
	shell("uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true");
	const xml = shell("cat /sdcard/ui.xml 2>/dev/null || true");
	for (const [node] of xml.matchAll(/<node [^>]*>/g)) {
		if (!labels.some(label => node.toLowerCase().includes(`text="${label.toLowerCase()}"`))) continue;
		const [, left, top, right, bottom] = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node).map(Number);
		return [(left + right) >> 1, (top + bottom) >> 1];
	}
	return null;
}
async function press(...labels) {
	const at = await until(() => button(...labels), 30);
	if (at) shell(`input tap ${at[0]} ${at[1]}`);
	return Boolean(at);
}

/** 在牌桌页面里执行一段脚本 */
async function page(expression, seconds = 20) {
	const pid = shell(`pidof ${APP}`).trim();
	adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
	const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
	const target = targets.find(item => item.type === "page" && item.webSocketDebuggerUrl);
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	try {
		return await Promise.race([
			new Promise((resolve, reject) => {
				socket.onerror = () => reject(new Error("连不上页面"));
				socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
				socket.onmessage = event => {
					const message = JSON.parse(event.data);
					if (message.id !== 1) return;
					if (message.result?.exceptionDetails) reject(new Error(message.result.exceptionDetails.exception?.description ?? "脚本出错"));
					else resolve(message.result?.result?.value);
				};
			}),
			sleep(seconds * 1000).then(() => Promise.reject(new Error("页面没有回答"))),
		]);
	} finally {
		socket.close();
	}
}
/** 网页在屏幕上的左、上、右（刘海那一侧有黑边，不从 0 开始）。没网的说明和网页一样大，从那里量：大厅一直在动，uiautomator 在那时取不到，还会拖慢页面 */
let frame = null;
function measure() {
	const node = /<node [^>]*class="android.widget.LinearLayout"[^>]*clickable="true"[^>]*>/.exec(shell("cat /sdcard/ui.xml"))?.[0] ?? "";
	frame = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node)?.slice(1, 4).map(Number);
	console.log("网页位置", frame);
}
/** 网页组件旧（Chromium 128 以前）、游戏又没换算过时，量出来的是缩放前的位置（见十周年UI 的 src/plus/rect.js） */
const OLD_RECT = "(()=>{const n=document.createElement('div');n.style.cssText='position:fixed;width:10px;zoom:2';document.documentElement.append(n);const w=n.getBoundingClientRect().width;n.remove();return w<15})()";
/** 用手指真点页面里的一个元素，点到 done 成立为止（模拟器忙的时候会漏掉点按） */
async function touch(expression, done, tries = 4) {
	const [left, top, right] = frame;
	await page("window.__taps=[];for(const type of ['pointerdown','click'])addEventListener(type,e=>__taps.push([type,Math.round(e.clientX),Math.round(e.clientY),e.target.className||e.target.nodeName]),true)");
	const over = () => page(done, 5);
	for (let i = 0; i < tries; i++) {
		const at = await page(`(()=>{const node=${expression},r=node?.getBoundingClientRect();if(!r?.width)return null;let k=1;if(${OLD_RECT})for(let n=node;n;n=n.parentElement)k*=parseFloat(getComputedStyle(n).zoom)||1;return [(r.left+r.width/2)*k,(r.top+r.height/2)*k,innerWidth]})()`);
		if (at) {
			const scale = (right - left) / at[2];
			shell(`input tap ${Math.round(left + at[0] * scale)} ${Math.round(top + at[1] * scale)}`);
		}
		if (await until(over, 12)) return true;
		console.log("没点开", at, JSON.stringify(await page("window.__taps").catch(() => null)));
	}
	return false;
}
/** 应用没了的时候，系统记下的原因：闪退的位置、卡死、内存不够被杀 */
const troubles = () => shell(`logcat -d -b crash | tail -60; logcat -d -b events | grep -E 'am_(crash|anr|kill|proc_died)' | grep ${APP} | tail -5 || true`);
process.on("uncaughtException", error => {
	console.log(`${Math.round((Date.now() - begin) / 1000)}s ✖ 走不下去了　${error.message}\n${troubles()}`);
	process.exit(1);
});
const LOBBY = "!!document.querySelector('.plus-lobby.shown')&&!document.querySelector('#web-splash')&&!document.querySelector('.plus-boot-cover')";
const inLobby = seconds => until(() => page(LOBBY, 5), seconds);

const SHIM = "window.__std=1;(()=>{const go=()=>{\nconst proto = Element.prototype;\nconst native = proto.getBoundingClientRect;\n\n/** html 那一层不算：游戏不缩放它，而有的旧版安卓网页组件会在那里报出屏幕的像素倍率 */\nfunction zoomOf(node) {\n\tlet zoom = 1;\n\tfor (let at = node; at && at !== document.documentElement; at = at.parentElement) zoom *= parseFloat(getComputedStyle(at).zoom) || 1;\n\treturn zoom;\n}\n\nfunction isOldEngine() {\n\tconst probe = document.createElement(\"div\");\n\tprobe.style.cssText = \"position:fixed;width:10px;height:10px;zoom:2;visibility:hidden\";\n\tdocument.documentElement.append(probe);\n\tconst old = native.call(probe).width < 15;\n\tprobe.remove();\n\treturn old;\n}\n\nconst old = isOldEngine();\n\nif (old) {\n\tproto.getBoundingClientRect = function () {\n\t\tconst rect = native.call(this);\n\t\tconst zoom = zoomOf(this);\n\t\treturn zoom === 1 ? rect : new DOMRect(rect.x * zoom, rect.y * zoom, rect.width * zoom, rect.height * zoom);\n\t};\n}\n\n/** 骨骼动画自己分了新旧两套算法，旧版那套要的正是原来的数 */\nfunction keepSpineRect() {\n\tconst spine = window.decadeUI?.APNode?.prototype;\n\tconst calc = spine?._calcReferBounds;\n\tif (!old || typeof calc !== \"function\" || spine._plusRect) return;\n\tspine._plusRect = true;\n\tspine._calcReferBounds = function (node) {\n\t\treturn calc.call(this, { getBoundingClientRect: () => native.call(node) });\n\t};\n}\n\nwindow.__old=old;const t=setInterval(()=>{if(window.decadeUI?.APNode){keepSpineRect();clearInterval(t)}},100)};if(document.documentElement)go();else{const o=new MutationObserver(()=>{if(document.documentElement){o.disconnect();go()}});o.observe(document,{childList:true})}})();";

/* 临时：看旧版网页组件怎么报尺寸，并试一试换算 */
const hold = async script => {
	const pid = shell(`pidof ${APP}`).trim();
	adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
	const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
	const socket = new WebSocket(targets.find(item => item.type === "page").webSocketDebuggerUrl);
	await new Promise(resolve => (socket.onopen = resolve));
	socket.send(JSON.stringify({ id: 1, method: "Page.enable" }));
	socket.send(JSON.stringify({ id: 2, method: "Page.addScriptToEvaluateOnNewDocument", params: { source: script } }));
	await sleep(1000);
	return socket;
};
shell("settings put global hide_error_dialogs 1; am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null");
await sleep(45000);
adb("install", "-r", path.join(here, "sgs.apk"));
shell("echo '_ --gpu-rasterization-msaa-sample-count=0' > /data/local/tmp/webview-command-line; chmod 644 /data/local/tmp/webview-command-line");
shell("settings put system accelerometer_rotation 0; settings put global window_animation_scale 0; settings put secure immersive_mode_confirmations confirmed");
start();
const alive = () => { if (!shell(`pidof ${APP} || true`).trim()) start(); };
console.log("协议", Boolean(await until(() => (alive(), button("确定")), 240)), await press("确定"));
console.log("大厅", Boolean(await inLobby(150)));
const look = "(()=>{const n=[...document.querySelectorAll('.plus-lobby *')].filter(e=>/武将图鉴/.test(e.textContent)&&e.textContent.trim().length<8).at(-1);const c=[];for(let a=n;a;a=a.parentElement)c.push([a.nodeName,getComputedStyle(a).zoom]);const r=n.getBoundingClientRect();const p=document.createElement('div');p.style.cssText='position:fixed;width:10px;height:10px;zoom:2';document.documentElement.append(p);const a=[p.getBoundingClientRect().width,p.offsetWidth,getComputedStyle(p).zoom];p.style.zoom='';a.push(p.getBoundingClientRect().width,p.offsetWidth,getComputedStyle(p).zoom);p.remove();return {ua:navigator.userAgent,c,r:[r.left,r.top,r.width],a,dpr:devicePixelRatio,iw:innerWidth,bz:document.body.style.zoom,old:window.__old,body:document.body.getBoundingClientRect().width,bow:document.body.offsetWidth,html:document.documentElement.getBoundingClientRect().width}})()";
console.log("量尺寸", JSON.stringify(await page(look)));
shot("原样大厅");
const go = "import('noname').then(({game,lib})=>{game.saveConfig('mode','identity');localStorage.setItem(lib.configprefix+'directstart','true');setTimeout(()=>game.reload(),200)})";
const ready = () => until(() => page("!!document.querySelector('.plus-choose-dialog .button.character')&&!document.querySelector('.plus-boot-cover')", 5), 90);
await page(go); await sleep(3000); console.log("选将", Boolean(await ready())); await sleep(6000); shot("原样选将");
const socket = await hold(SHIM);
await page(go); await sleep(3000); console.log("选将", Boolean(await ready())); await sleep(6000); shot("换算选将");
console.log("换算后", JSON.stringify(await page("(()=>{const f=n=>{const r=document.querySelector(n)?.getBoundingClientRect();return r&&[r.left,r.top,r.right,r.bottom].map(Math.round)};return {old:window.__old,iw:innerWidth,ih:innerHeight,body:f('body'),arena:f('#arena'),dialog:f('.plus-choose-dialog'),info:f('.plus-choose-scroll')}})()")));
socket.close();
