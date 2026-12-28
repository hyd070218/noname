#!/usr/bin/env node
/**
 * 把 pnpm build 的产物（dist/）加工成能放到任意静态网页托管上的网页版（dist-web/）。
 *
 * 用法（在仓库根目录执行，先跑 pnpm build）：
 *   node scripts/custom/web/build.mjs              # 完整加工，需要系统里有 jpegoptim、ffmpeg 和 pyftsubset
 *   node scripts/custom/web/build.mjs --no-media   # 不压缩图片、语音和字体，本机试跑用
 *
 * 做的事：
 * - 挑出游戏运行要用的文件，图片和语音压小（全量约 1.5 GB → 800 MB 以内，GitHub Pages 上限 1 GB）；
 * - 字体只留游戏里用得到的字和常用字（24 MB → 7 MB），手机第一次打开少下一大截；
 * - 生成文件清单 web/files.json（每个文件一个内容哈希，只更新变过的）和首次下载用的整包 web/core.pack.0、.1……；
 * - 沙盒脚本换成从本机缓存载入（见 boot.js 的 webRealmScript），断网才打得开；
 * - 写入启动壳：index.html（含 boot.js、sound.js）、sw.js、preload.js、图标。
 *
 * 只依赖 Node 内置模块；不改动 dist/ 和任何源码。
 */
import { execFile } from "node:child_process";
import console from "node:console";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import zlib from "node:zlib";

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");
const source = path.join(repoRoot, "dist");
const target = path.join(repoRoot, "dist-web");
/** 压缩过的素材按原文件哈希存在这里，下次直接用（GitHub 上由 actions/cache 保留） */
const mediaCache = path.join(repoRoot, "node_modules/.cache/web-media");
const compress = !process.argv.includes("--no-media");

/** GitHub Pages 的站点上限是 1 GB，留点余量，超了就停下来别发布 */
const MAX_SITE_BYTES = 950e6;
/** Cloudflare Pages 免费版一个站点最多 20000 个文件 */
const MAX_SITE_FILES = 19900;
const PACK_PART_BYTES = 20e6;
/** 压缩参数写进缓存文件名，改参数会自动重压 */
const JPEG_QUALITY = 85;
const VOICE_KBPS = 56;
const MUSIC_KBPS = 128;

const fail = message => {
	console.error(`✖ ${message}`);
	process.exit(1);
};
const toPosix = p => p.split(path.sep).join("/");
const hashOf = data => createHash("sha256").update(data).digest("base64url").slice(0, 10);
const mb = bytes => `${(bytes / 1e6).toFixed(1)} MB`;

if (!fs.existsSync(path.join(source, "index.html"))) fail("没有找到 dist/，请先运行 pnpm build");

/* ---------------- 1. 挑文件 ---------------- */

/** 运行时用不到的：源码副本、说明文档、开发用的即时编译 */
const isUnused = (rel, siblings) =>
	/^(src|docs)\//.test(rel) ||
	["index.html", "service-worker.js", "jit-test.ts", "game/game.js"].includes(rel) ||
	/(^|\/)(\.[^/]+|Thumbs\.db)$/.test(rel) ||
	/\.(md|map|mjs|d\.ts|TXT)$/.test(rel) ||
	// 有 woff2 就用不到同名的 ttf
	(rel.endsWith(".ttf") && siblings.has(rel.replace(/\.ttf$/, ".woff2")));

function listFiles(root) {
	const files = [];
	const walk = dir => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const abs = path.join(dir, entry.name);
			if (entry.isDirectory()) walk(abs);
			else if (entry.isFile()) files.push(toPosix(path.relative(root, abs)));
		}
	};
	walk(root);
	return files.sort();
}

const all = listFiles(source);
const siblings = new Set(all);
const files = all.filter(rel => !isUnused(rel, siblings));
/** 有的托管（例如 Cloudflare Pages）不收名叫 node_modules 的文件夹，发布时改叫 vendor；只改名、不改层数，文件之间的相对路径才对得上 */
const webPath = rel => rel.replaceAll("node_modules/.pnpm/", "vendor/pnpm/").replaceAll("node_modules/", "vendor/");

/* ---------------- 2. 压缩图片、语音和字体 ---------------- */

async function hasTool(name, flag) {
	try {
		await run(name, [flag]);
		return true;
	} catch {
		return false;
	}
}

async function shrinkJpeg(input, output) {
	fs.copyFileSync(input, output);
	await run("jpegoptim", ["-q", `-m${JPEG_QUALITY}`, "-s", "--all-progressive", output]);
}

async function shrinkMp3(input, output, music) {
	const quality = music ? ["-b:a", `${MUSIC_KBPS}k`] : ["-ac", "1", "-b:a", `${VOICE_KBPS}k`];
	await run("ffmpeg", ["-v", "error", "-y", "-i", input, "-map", "0:a:0", "-map_metadata", "-1", "-c:a", "libmp3lame", ...quality, output]);
}

/** 字体里要留哪些字：游戏文字里出现过的，加上 GB2312 全部汉字和符号（玩家自己起名也够用） */
const glyphs = { file: "", hash: "" };
function collectGlyphs() {
	const chars = new Set();
	const decoder = new TextDecoder("gb2312");
	for (let high = 0xa1; high <= 0xf7; high++) for (let low = 0xa1; low <= 0xfe; low++) chars.add(decoder.decode(Uint8Array.of(high, low)).charAt(0));
	for (let code = 0x20; code < 0x180; code++) chars.add(String.fromCodePoint(code));
	for (const rel of files) {
		if (!/\.(js|json|css|vue)$/.test(rel) || rel.startsWith("node_modules/")) continue;
		for (const char of fs.readFileSync(path.join(source, rel), "utf8")) chars.add(char);
	}
	const text = [...chars].sort().join("");
	glyphs.hash = hashOf(text);
	glyphs.file = path.join(mediaCache, `glyphs-${glyphs.hash}.txt`);
	fs.writeFileSync(glyphs.file, text);
}

async function shrinkFont(input, output) {
	await run("pyftsubset", [input, `--text-file=${glyphs.file}`, `--output-file=${output}`, "--layout-features=*", "--no-hinting", ...(/\.woff2$/.test(input) ? ["--flavor=woff2"] : [])], { maxBuffer: 1 << 26 });
}

/** 这个文件怎么压；不用压的返回 null */
function recipeOf(rel) {
	if (/\.jpe?g$/i.test(rel)) return { tag: `q${JPEG_QUALITY}`, work: shrinkJpeg };
	if (/\.mp3$/i.test(rel)) {
		const music = /(^|\/)audio\/background\//.test(rel);
		return { tag: `k${music ? MUSIC_KBPS : VOICE_KBPS}`, work: (input, output) => shrinkMp3(input, output, music) };
	}
	if (/\.(woff2|ttf)$/i.test(rel)) return { tag: `g${glyphs.hash}`, work: shrinkFont };
	return null;
}

/** 压缩一个文件，返回该用哪一份；压完反而更大、或文件本身有毛病，就用原件 */
async function shrink(rel) {
	const input = path.join(source, rel);
	const recipe = compress ? recipeOf(rel) : null;
	if (!recipe) return input;
	const cached = path.join(mediaCache, `${hashOf(fs.readFileSync(input))}-${recipe.tag}${path.extname(rel).toLowerCase()}`);
	if (!fs.existsSync(cached)) {
		const draft = `${cached}.${process.pid}.${Math.random().toString(36).slice(2)}${path.extname(cached)}`;
		try {
			await recipe.work(input, draft);
			if (!fs.statSync(draft).size || fs.statSync(draft).size >= fs.statSync(input).size) fs.copyFileSync(input, draft);
		} catch {
			// 多半是扩展名和内容对不上（例如 .jpg 里其实是 PNG），浏览器照样认得，原样放上去就行
			untouched.push(rel);
			fs.copyFileSync(input, draft);
		}
		fs.renameSync(draft, cached);
	}
	return cached;
}

/** 限量并发地处理一批 */
async function pool(items, size, task) {
	const results = new Array(items.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: size }, async () => {
			while (next < items.length) {
				const index = next++;
				results[index] = await task(items[index], index);
			}
		})
	);
	return results;
}

if (compress) {
	const tools = { jpegoptim: "--version", ffmpeg: "-version", pyftsubset: "--help" };
	for (const [name, flag] of Object.entries(tools)) if (!(await hasTool(name, flag))) fail(`需要 ${name}（Ubuntu：sudo apt install jpegoptim ffmpeg fonttools python3-brotli）；只想本机试跑可以加 --no-media`);
	fs.mkdirSync(mediaCache, { recursive: true });
	collectGlyphs();
}
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(path.join(target, "web"), { recursive: true });
// 产物不入库；写在产物目录里，就不用去改上游的 .gitignore
fs.writeFileSync(path.join(target, ".gitignore"), "*\n");
console.log(`整理 ${files.length} 个文件${compress ? "，压缩图片、语音和字体" : ""}……`);
const untouched = [];
const usedMedia = new Set([path.basename(glyphs.file)]);
await pool(files, os.availableParallelism(), async rel => {
	const from = await shrink(rel);
	if (from.startsWith(mediaCache)) usedMedia.add(path.basename(from));
	const to = path.join(target, webPath(rel));
	fs.mkdirSync(path.dirname(to), { recursive: true });
	const code = rel.endsWith(".js") ? fs.readFileSync(from, "utf8") : "";
	if (code.includes("node_modules/")) fs.writeFileSync(to, code.replace(/(["'])[^"'\s]*node_modules\/[^"'\s]*\1/g, webPath));
	else fs.copyFileSync(from, to);
});
if (untouched.length) console.log(`  ${untouched.length} 个素材压不了，用了原件，例如 ${untouched[0]}`);
// 素材换过以后，旧的压缩结果不再留着，免得缓存越滚越大
if (compress) for (const name of fs.readdirSync(mediaCache)) if (!usedMedia.has(name)) fs.rmSync(path.join(mediaCache, name));

/* ---------------- 3. 从 dist/index.html 取出启动信息 ---------------- */

const html = webPath(fs.readFileSync(path.join(source, "index.html"), "utf8"));
const importmap = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? fail("dist/index.html 里没有 importmap，本体的打包方式变了"));
const errorScript = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(([, body]) => body.includes("window.onerror"))?.[0] ?? "";
const exists = href => fs.existsSync(path.join(target, href));
const modules = [...html.matchAll(/<script type="module"[^>]*\ssrc="\.\/([^"]+)"/g)].map(([, src]) => src).filter(exists);
const styles = [...html.matchAll(/<link rel="stylesheet"[^>]*\shref="\.\/([^"]+)"/g)].map(([, href]) => href).filter(exists);
if (!modules.some(src => /noname\/entry\.js$/.test(src))) fail("dist/index.html 里没有 noname/entry.js，本体的打包方式变了");

// 本体按“网站就在根目录”写死了这些绝对路径；用 importmap 改成相对路径，放在任何子目录下都能跑
const imports = Object.fromEntries(Object.entries(importmap.imports).map(([name, url]) => [name, url.replace(/^\//, "./")]));
for (const dir of ["card", "character", "mode", "extension"]) imports[`/${dir}/`] = `./${dir}/`;
imports["/preload.js"] = "./preload.js";
fs.writeFileSync(path.join(target, "web/engine.json"), JSON.stringify({ importmap: { imports }, modules, styles }));

for (const name of ["preload.js", "sw.js"]) fs.copyFileSync(path.join(here, name), path.join(target, name));
fs.copyFileSync(path.join(here, "app.webmanifest"), path.join(target, "web/app.webmanifest"));
for (const name of fs.readdirSync(path.join(here, "icons"))) fs.copyFileSync(path.join(here, "icons", name), path.join(target, "web", name));
// 安卓应用外壳：几十 KB，打好了放在仓库里，跟着网页一起发布，手机浏览器打开 /sgs.apk 就能下载
fs.copyFileSync(path.join(here, "../android/sgs.apk"), path.join(target, "sgs.apk"));

// 本体在空白 iframe 里载入的沙盒脚本不经过 sw.js，断网就取不到；改成由 boot.js 从本机缓存取好再给它
const realms = path.join(target, "noname/util/sandbox/initRealms.js");
const realmsCode = fs.existsSync(realms) ? fs.readFileSync(realms, "utf8") : "";
if (realmsCode.split("script.src = TARGET_URL;").length !== 2) fail("noname/util/sandbox/initRealms.js 里没有 script.src = TARGET_URL，本体换了载入沙盒的办法；对照 boot.js 的 webRealmScript 改，不改断网时会打不开");
fs.writeFileSync(realms, realmsCode.replace("script.src = TARGET_URL;", "script.src = await window.webRealmScript(TARGET_URL);"));

/* ---------------- 4. 清单与整包 ---------------- */

/** 精选将池里的武将：立绘跟着整包一起下，选将和图鉴一打开就有图 */
const poolFile = path.join(source, "extension/十周年神仙精选/main/pool.js");
const pooled = new Set(fs.existsSync(poolFile) ? [...fs.readFileSync(poolFile, "utf8").matchAll(/"([a-z][a-z0-9_]+)"/g)].map(([, id]) => id) : []);

/** 首次打开就要下完的素材，按实际打几局用到的目录定；其余图片和语音用到时再取，取过就留在本机 */
const DECADE = "extension/十周年UI/";
const CORE_DIRS = ["theme/style/hp/image/", "extension/十周年神仙精选/", ...["src/", "audio/", "assets/animation/", "image/ui/", "image/styles/decade/", "image/styles/online/", "image/card-skins/online/", "ui/assets/lbtn/", "ui/assets/skill/shizhounian/"].map(dir => DECADE + dir)];
/** 上面这些目录里也有个别大图平时用不到，超过这个大小的不进整包（动画贴图和字体除外） */
const CORE_IMAGE_BYTES = 120e3;
// 开屏上的图标也要在本机：它没取到之前页面算没载完，本体会一直等
const CORE_FILES = /^(web\/icon-192\.png|font\/(xinwei|yuanli|xingkai|huangcao|suits)\.woff2|image\/background\/(xinsha_bg|ol_bg)\.jpg|image\/character\/default_silhouette_\w+\.jpg|audio\/card\/(fe)?male\/[a-z]+\.mp3)$/;
/** 只有打开代码编辑器、调试台时才用的大块脚本 */
const RARE_SCRIPTS = /eslint-linter-browserify|@codemirror|@lezer|codemirror@|\/eruda\.js$|noname\/init\/(node|cordova)\.js$/;

function isCore(rel, bytes) {
	if (/\.(js|css|json|vue|html)$/.test(rel)) return !RARE_SCRIPTS.test(rel);
	if (CORE_FILES.test(rel) || (/^image\/character\//.test(rel) && pooled.has(path.basename(rel, ".jpg")))) return true;
	if (!CORE_DIRS.some(dir => rel.startsWith(dir)) || rel.startsWith(`${DECADE}audio/caidan/`)) return false;
	return bytes <= CORE_IMAGE_BYTES || /\/assets\/animation\/|\.woff2$/.test(rel);
}

const published = [...files.map(webPath), "preload.js", "web/engine.json", "web/icon-192.png"].sort();
const dirs = {};
const core = [];
let siteBytes = 0;
for (const rel of published) {
	const data = fs.readFileSync(path.join(target, rel));
	siteBytes += data.length;
	const hash = hashOf(data);
	const essential = isCore(rel, data.length);
	const dir = path.posix.dirname(rel);
	(dirs[dir === "." ? "" : dir] ??= {})[path.posix.basename(rel)] = (essential ? "*" : "") + hash;
	if (essential) core.push([rel, hash, data]);
}
// 构建信息每次都变，它不算新版本
const version = hashOf(JSON.stringify(dirs, (key, value) => (key === "build-info.json" ? undefined : value)));
const manifest = JSON.stringify({ version, dirs });
fs.writeFileSync(path.join(target, "web/files.json"), manifest);

const header = Buffer.from(JSON.stringify(core.map(([rel, hash, data]) => [rel, hash, data.length])));
const size = Buffer.alloc(4);
size.writeUInt32BE(header.length);
const pack = zlib.gzipSync(Buffer.concat([size, header, ...core.map(item => item[2])]), { level: 9 });
// 分成几段放：Cloudflare Pages 单个文件不能超过 25 MB
const parts = Math.ceil(pack.length / PACK_PART_BYTES);
for (let i = 0; i < parts; i++) fs.writeFileSync(path.join(target, `web/core.pack.${i}`), pack.subarray(i * PACK_PART_BYTES, (i + 1) * PACK_PART_BYTES));

/* ---------------- 5. 首页 ---------------- */

const built = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
const release = JSON.stringify({ version, pack: pack.length, parts });
const boot = fs.readFileSync(path.join(here, "boot.js"), "utf8").replace("__RELEASE__", () => release);
const page = fs
	.readFileSync(path.join(here, "index.html"), "utf8")
	.replace("__ERROR_SCRIPT__", () => errorScript)
	.replace("__BUILT__", () => `${built} 更新 · ${version.slice(0, 6)}`)
	.replace("__SOUND__;", () => fs.readFileSync(path.join(here, "sound.js"), "utf8"))
	.replace("__BOOT__;", () => boot);
fs.writeFileSync(path.join(target, "index.html"), page);
// 没有这一页的话，有的托管会拿首页顶替不存在的文件，还说一切正常
fs.writeFileSync(path.join(target, "404.html"), '<!doctype html><meta charset="utf-8"><title>没有这一页</title><p>没有这一页，<a href="./">回到游戏</a></p>\n');

siteBytes += pack.length + manifest.length;
console.log(`✔ dist-web/ 共 ${published.length} 个文件，${mb(siteBytes)}；首次下载 ${mb(pack.length)}（${core.length} 个文件，解开 ${mb(core.reduce((sum, item) => sum + item[2].length, 0))}）；版本 ${version}`);
const siteFiles = listFiles(target).length;
if (siteFiles > MAX_SITE_FILES) fail(`网页版有 ${siteFiles} 个文件，超过 Cloudflare Pages 的 20000 个上限，需要删减素材`);
if (siteBytes > MAX_SITE_BYTES && compress) fail(`网页版有 ${mb(siteBytes)}，超过 GitHub Pages 的 1 GB 上限，需要删减素材`);
