#!/usr/bin/env node
/**
 * 在安卓模拟器（或连着数据线、开了调试的手机）上把 sgs.apk 真装一遍、走一遍，截图放进 shots/。
 * 平时由 .github/workflows/android-app.yml 在 GitHub 上跑；本机跑：接好设备后 node scripts/custom/android/check.mjs
 * 平常检查的是已经上线的网页版。加 --apk <文件> --port <端口> 就改装试装包（build.mjs --site http://localhost:<端口>/noname/），
 * 它打开的是电脑这个端口上的网页版，还没上线的改动也能查。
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
const option = name => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : "");
const apk = option("--apk") || path.join(here, "sgs.apk");
const sitePort = option("--port");
const network = on => {
	shell(`svc wifi ${on ? "enable" : "disable"}; svc data ${on ? "enable" : "disable"}`);
	// 试装包的网页版在电脑上，经数据线转过去，断网时也要一起断
	if (sitePort) adb("reverse", ...(on ? [`tcp:${sitePort}`, `tcp:${sitePort}`] : ["--remove-all"]));
};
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

/** 给网页组件发一条调试指令 */
async function command(method, params = {}, seconds = 20) {
	const pid = shell(`pidof ${APP}`).trim();
	adb("forward", `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
	const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
	const target = targets.find(item => item.type === "page" && item.webSocketDebuggerUrl);
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	try {
		return await Promise.race([
			new Promise((resolve, reject) => {
				socket.onerror = () => reject(new Error("连不上页面"));
				socket.onopen = () => socket.send(JSON.stringify({ id: 1, method, params }));
				socket.onmessage = event => {
					const message = JSON.parse(event.data);
					if (message.id !== 1) return;
					if (message.error) reject(new Error(message.error.message));
					else resolve(message.result);
				};
			}),
			sleep(seconds * 1000).then(() => Promise.reject(new Error("页面没有回答"))),
		]);
	} finally {
		socket.close();
	}
}
/** 在牌桌页面里执行一段脚本 */
async function page(expression, seconds) {
	const { result, exceptionDetails } = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, seconds);
	if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? "脚本出错");
	return result?.value;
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
		const at = await page(`(()=>{const node=${expression},r=node?.getBoundingClientRect();if(!r?.width)return null;let k=1;if(${OLD_RECT})for(let n=node;n&&n!==document.documentElement;n=n.parentElement)k*=parseFloat(getComputedStyle(n).zoom)||1;return [(r.left+r.width/2)*k,(r.top+r.height/2)*k,innerWidth]})()`);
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

/* ---------------- 走一遍 ---------------- */

// 模拟器刚开机时很忙，桌面自己会弹“没有响应”挡在前面
shell("settings put global hide_error_dialogs 1; am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null");
await sleep(20000);
adb("install", "-r", apk);
shell(`pm clear ${APP}`);
// 模拟器的显卡在多重采样时会把画过的东西弄丢，选将画面中间缺一条；真手机没有这个毛病，只在这里关掉
shell("echo '_ --gpu-rasterization-msaa-sample-count=0' > /data/local/tmp/webview-command-line; chmod 644 /data/local/tmp/webview-command-line");
shell("settings put system accelerometer_rotation 0; settings put global window_animation_scale 0; settings put secure immersive_mode_confirmations confirmed");
console.log("设备：安卓", shell("getprop ro.build.version.release").trim(), "，网页组件", shell("dumpsys webviewupdate | grep -i 'current webview package' || true").trim());

if (process.argv.includes("--old-engine")) {
	start();
	check("网页组件太旧时有说明", Boolean(await until(() => button("去更新"), 60)));
	shot("组件太旧");
	process.exit(bad ? 1 : 0);
}

network(false);
await sleep(3000);
start();
check("第一次打开就没网：有说明和重试键", Boolean(await until(() => button("重试"), 40)));
measure();
shot("没网");
network(true);
await until(() => shell("ping -c 1 -W 2 8.8.8.8 >/dev/null 2>&1 && echo ok || true").includes("ok"), 40);
await sleep(3000);
await press("重试");
let since = Date.now();
/** 模拟器刚开机时谷歌服务自己会重启，系统会顺带关掉用过它字体的应用；像玩家一样再点开就好 */
const reopen = () => {
	if (shell(`pidof ${APP} || true`).trim()) return;
	console.log(`应用被系统关掉了，重新打开　${troubles()}`);
	start();
};
await until(async () => (await page("document.querySelector('.web-status')?.textContent", 5))?.includes("%"), 30, 200);
shot("首次下载");
check("下载完成，出现协议确认窗", Boolean(await until(() => (reopen(), button("确定")), 180)), `${Math.round((Date.now() - since) / 1000)} 秒`);
shot("协议");
await press("确定");
since = Date.now();
check("进入大厅", Boolean(await inLobby(150)), `${Math.round((Date.now() - since) / 1000)} 秒`);
await sleep(3000);
shot("大厅");
const facts = await page("(async()=>({ua:navigator.userAgent,size:[innerWidth,innerHeight,devicePixelRatio,screen.width,screen.height],sw:!!navigator.serviceWorker?.controller,files:(await(await caches.open('sgs-files')).keys()).length,full:document.fullscreenEnabled,app:typeof SgsApp?.save,hint:document.documentElement.dataset.hint??'',touch:matchMedia('(pointer: coarse)').matches,quota:Math.round((await navigator.storage.estimate()).quota/1e6)}))()");
check("缓存可用", facts.sw && facts.files > 1000, facts);

back();
await sleep(600);
shot("大厅返回");
check("大厅按一次返回：不退出", front());
await sleep(3000);
check("手指点开图鉴", await touch("[...document.querySelectorAll('.plus-lobby *')].filter(e=>/武将图鉴/.test(e.textContent)&&e.textContent.trim().length<8).at(-1)", "!!document.querySelector('.plus-panel-codex .plus-nm')"));
await sleep(6000);
shot("图鉴");
back();
check("图鉴里按返回：回到大厅", Boolean(await until(() => page("!document.querySelector('.plus-panel-codex')", 5), 8)) && front());

await page("import('noname').then(({game,lib})=>{game.saveConfig('mode','identity');localStorage.setItem(lib.configprefix+'directstart','true');setTimeout(()=>game.reload(),200)})");
await sleep(3000);
check("进入牌桌", Boolean(await until(() => page("!!document.querySelector('.plus-choose-dialog .button.character')&&!document.querySelector('.plus-boot-cover')", 5), 90)));
await sleep(6000);
shot("选将");
// 不挑神将：选了神将还要多答一个“选势力”
await touch("[...document.querySelectorAll('.plus-choose-dialog .button.character')].find((node,i,all)=>!/shen_/.test(node.link)||i===all.length-1)", "!!document.querySelector('.plus-choose-dialog .button.character.selected')");
check("手指选将开局", await touch("[...document.querySelectorAll('#dui-controls .control, #dui-controls .control > div')].filter(e=>/^确定/.test(e.textContent.trim())).at(-1)", "!document.querySelector('.plus-choose-dialog')&&import('noname').then(({ui})=>ui.handcards1.childElementCount>0)"));
await sleep(6000);
shot("牌桌");
// 有事要答时（换不换手气卡、发不发动技能）返回键先当“取消”，没有可取消的了才开暂停面板
const paused = () => page("!!document.querySelector('.plus-pause-card')", 5);
let presses = 0;
do back();
while (!(await until(paused, 6)) && ++presses < 6);
check("牌桌里按返回：打开暂停面板", (await paused()) && front(), `先取消了 ${presses} 次`);
await sleep(2000);
shot("暂停");
back();
await sleep(3000);

shell("input keyevent KEYCODE_HOME");
await sleep(5000);
start();
await sleep(2500);
check("切出去再回来：牌局还在", (await page("!!document.querySelector('#arena .player')")) && front());

await page("SgsApp.save('存档测试.txt','text/plain','5a2Y5qGj')");
await sleep(4000);
shot("另存");
check("导出：系统另存窗", await press("Save", "保存"));
check("导出：文件存下来了", Boolean(await until(() => shell("cat /sdcard/Download/存档测试.txt 2>/dev/null || true").includes("存档"), 15)));

// 浏览器自己会把文件临时留 10 分钟，会盖住“本机缓存里其实缺文件”的毛病；清掉它，等于隔了很久才断网打开
await command("Network.clearBrowserCache");
await sleep(1000);
shell(`am force-stop ${APP}`);
network(false);
await sleep(3000);
since = Date.now();
start();
check("断网打开：照样进大厅", Boolean(await inLobby(120)), `${Math.round((Date.now() - since) / 1000)} 秒`);
await sleep(1500);
shot("断网大厅");
network(true);

// 两下在设备上一口气按完，免得模拟器忙时隔太久不算数
shell("input keyevent KEYCODE_BACK; sleep 0.5; input keyevent KEYCODE_BACK");
check("连按两次返回：退出", Boolean(await until(() => !front(), 10)));

const crash = troubles();
const crashed = [`Process: ${APP}`, `>>> ${APP}`, "am_crash", "am_anr"].some(sign => crash.includes(sign));
check("没有闪退记录", !crashed, crashed ? crash : "");
process.exit(bad ? 1 : 0);
