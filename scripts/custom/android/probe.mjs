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
/** 网页在屏幕上的左、上、右（刘海那一侧有黑边，不从 0 开始）。画面一直在动时 uiautomator 会取不到，多试几次，取到就记住 */
let frame = null;
async function webFrame() {
	frame ??= await until(() => {
		shell("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true");
		const node = /<node [^>]*class="android.webkit.WebView"[^>]*>/.exec(shell("cat /sdcard/ui.xml 2>/dev/null || true"))?.[0];
		return node && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node).slice(1, 4).map(Number);
	}, 90);
	return frame;
}
/** 用手指真点页面里的一个元素 */
async function touch(expression) {
	const [left, top, right] = await webFrame();
	const [x, y, width] = await page(`(()=>{const r=(${expression}).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,innerWidth]})()`);
	const scale = (right - left) / width;
	shell(`input tap ${Math.round(left + x * scale)} ${Math.round(top + y * scale)}`);
}
const LOBBY = "!!document.querySelector('.plus-lobby.shown')&&!document.querySelector('#web-splash')&&!document.querySelector('.plus-boot-cover')";
const inLobby = seconds => until(() => page(LOBBY, 5), seconds);


/* 临时：查选将画面缺一条 */
const cdp = async (calls, seconds = 20) => {
	const pid = shell(`pidof ${APP}`).trim();
	adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
	const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
	const socket = new WebSocket(targets.find(item => item.type === "page").webSocketDebuggerUrl);
	const waits = new Map(), events = [];
	let id = 0;
	socket.onmessage = event => { const m = JSON.parse(event.data); if (m.id) { waits.get(m.id)?.(m.result ?? m.error); } else events.push(m); };
	await new Promise(resolve => (socket.onopen = resolve));
	const send = (method, params = {}) => new Promise(resolve => { waits.set(++id, resolve); socket.send(JSON.stringify({ id, method, params })); });
	try { return await Promise.race([calls(send, events), sleep(seconds * 1000)]); } finally { socket.close(); }
};
const layers = () => cdp(async (send, events) => {
	await send("DOM.enable"); await send("LayerTree.enable"); await sleep(2000);
	const list = events.filter(e => e.method === "LayerTree.layerTreeDidChange" && e.params.layers).at(-1)?.params.layers ?? [];
	for (const l of list) {
		if (!l.drawsContent) continue;
		let who = "?";
		if (l.backendNodeId) { const r = await send("DOM.describeNode", { backendNodeId: l.backendNodeId }); const a = r.node?.attributes ?? []; who = `${r.node?.nodeName}#${a[a.indexOf("id") + 1]}.${a[a.indexOf("class") + 1]}`; }
		const why = await send("LayerTree.compositingReasons", { layerId: l.layerId });
		console.log("  层", l.width, "x", l.height, "@", l.offsetX, l.offsetY, who.slice(0, 90), JSON.stringify(why.compositingReasonIds ?? why.compositingReasons));
	}
});
shell("settings put global hide_error_dialogs 1; am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null");
await sleep(15000);
adb("install", "-r", path.join(here, "sgs.apk"));
shell("settings put system accelerometer_rotation 0; settings put global window_animation_scale 0; settings put secure immersive_mode_confirmations confirmed; setprop debug.hwui.renderer skiagl || true");
const flags = text => shell(`echo '_ ${text}' > /data/local/tmp/webview-command-line; chmod 644 /data/local/tmp/webview-command-line`);
const enter = async () => {
	await page("import('noname').then(({game,lib})=>{game.saveConfig('mode','identity');localStorage.setItem(lib.configprefix+'directstart','true');setTimeout(()=>game.reload(),200)})");
	await sleep(3000);
	return Boolean(await until(() => page("!!document.querySelector('.plus-choose-dialog .button.character')&&!document.querySelector('.plus-boot-cover')", 5), 90));
};
const logs = () => { console.log(shell("logcat -d -s chromium cr_AwContents cr_media | grep -v CONSOLE | tail -25 || true")); shell("logcat -c"); };
flags("");
start();
console.log("协议", await press("确定"));
console.log("大厅", Boolean(await inLobby(150)));
console.log("选将", await enter());
await sleep(5000); shot("原样5秒"); await sleep(8000); shot("原样13秒"); logs();
await layers(); await sleep(1000); shot("看过图层后");
await page("document.querySelector('.plus-choose-dialog').style.outline='1px solid red'"); await sleep(1500); shot("重画弹窗后");
await page("document.body.style.opacity='.999'"); await sleep(1500); shot("整页动一下后");
for (const [name, text] of [["内存1024", "--force-gpu-mem-available-mb=1024"], ["关部分重画", "--disable-partial-raster"], ["不延后解码", "--disable-checker-imaging"], ["关GPU光栅", "--disable-gpu-rasterization"]]) {
	shell(`am force-stop ${APP}`);
	flags(text);
	await sleep(1500);
	start();
	console.log(name, "大厅", Boolean(await inLobby(90)), "选将", await enter().catch(e => e.message));
	await sleep(6000); shot(name); logs();
}
