#!/usr/bin/env node
/**
 * 把本地的 decadeUI 仓库（hyd070218/decadeUI）同步到 apps/core/extension/十周年UI/。
 *
 * 用法（在 noname 仓库根目录执行）：
 *   node scripts/custom/sync-decadeui.mjs                # 默认读取同级目录 ../decadeUI
 *   node scripts/custom/sync-decadeui.mjs D:\code\decadeUI
 *   node scripts/custom/sync-decadeui.mjs ../decadeUI --dry-run   # 只列出变化，不写文件
 *
 * 规则：
 * - 以 decadeUI 为准做镜像：新增、更新、删除扩展目录里的文件。
 * - 跳过只属于 decadeUI 独立打包的文件（package.json、vite.config.ts、.github、AGENTS.md 等），
 *   以及 noname 侧自己维护的 .gitignore。
 * - 玩家自行放入的露头、立绘、动皮素材目录只增不删。
 *
 * 只依赖 Node 内置模块，Windows / macOS / Linux 通用。
 */
import console from "node:console";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const EXTENSION_NAME = "十周年UI";

/** 不从 decadeUI 复制、也不在目标里删除的路径（相对扩展根目录，使用 / 分隔） */
const SKIP = new Set([".git", ".github", "node_modules", "dist", "package.json", "pnpm-lock.yaml", "vite.config.ts", ".gitignore", "build.bat", "AGENTS.md"]);

/** 玩家素材目录：允许新增，但目标里多出来的文件不删 */
const KEEP_EXTRA = ["image/character/dcloutou", "image/character/ssloutou", "image/character/lihui", "assets/dynamic"];

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const sourceArg = args.find(a => !a.startsWith("--")) ?? path.join(repoRoot, "..", "decadeUI");
const source = path.resolve(sourceArg);
const target = path.join(repoRoot, "apps", "core", "extension", EXTENSION_NAME);

const fail = message => {
	console.error(`✖ ${message}`);
	process.exit(1);
};

const infoPath = path.join(source, "info.json");
if (!fs.existsSync(infoPath)) fail(`找不到 ${infoPath}，请确认第一个参数是 decadeUI 仓库目录`);
const info = JSON.parse(fs.readFileSync(infoPath, "utf8"));
if (info.name !== EXTENSION_NAME) fail(`info.json 的 name 是「${info.name}」，不是「${EXTENSION_NAME}」`);
if (!fs.existsSync(target)) fail(`目标目录不存在：${target}`);

const toPosix = p => p.split(path.sep).join("/");
const isSkipped = rel => SKIP.has(rel.split("/")[0]);
const isKeepExtra = rel => KEEP_EXTRA.some(dir => rel === dir || rel.startsWith(`${dir}/`));

/** 列出目录下所有文件的相对路径 */
const listFiles = root => {
	const files = new Set();
	const walk = dir => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const abs = path.join(dir, entry.name);
			const rel = toPosix(path.relative(root, abs));
			if (isSkipped(rel)) continue;
			if (entry.isDirectory()) walk(abs);
			else if (entry.isFile()) files.add(rel);
		}
	};
	walk(root);
	return files;
};

const sameContent = (a, b) => {
	const sa = fs.statSync(a);
	const sb = fs.statSync(b);
	return sa.size === sb.size && fs.readFileSync(a).equals(fs.readFileSync(b));
};

const sourceFiles = listFiles(source);
const targetFiles = listFiles(target);
const added = [];
const updated = [];
const removed = [];

for (const rel of sourceFiles) {
	const from = path.join(source, rel);
	const to = path.join(target, rel);
	if (!targetFiles.has(rel)) added.push(rel);
	else if (!sameContent(from, to)) updated.push(rel);
	else continue;
	if (!dryRun) {
		fs.mkdirSync(path.dirname(to), { recursive: true });
		fs.copyFileSync(from, to);
	}
}

for (const rel of targetFiles) {
	if (sourceFiles.has(rel) || isKeepExtra(rel)) continue;
	removed.push(rel);
	if (!dryRun) fs.rmSync(path.join(target, rel));
}

// 清理删除文件后留下的空目录
const pruneEmptyDirs = dir => {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		if (entry.isDirectory()) pruneEmptyDirs(path.join(dir, entry.name));
	}
	if (dir !== target && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
};
if (!dryRun && removed.length) pruneEmptyDirs(target);

const show = (label, list) => {
	console.log(`${label} ${list.length} 个文件`);
	for (const rel of list.slice(0, 30)) console.log(`    ${rel}`);
	if (list.length > 30) console.log(`    …其余 ${list.length - 30} 个省略`);
};

console.log(`${dryRun ? "[预演] " : ""}十周年UI ${info.version}：${source} → ${toPosix(path.relative(repoRoot, target))}`);
show("  新增", added);
show("  更新", updated);
show("  删除", removed);
if (!added.length && !updated.length && !removed.length) console.log("  已是最新，无需同步。");
