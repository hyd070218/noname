#!/usr/bin/env node
/**
 * 把这个目录打成安卓安装包 sgs.apk（几十 KB 的外壳，游戏内容打开时从网页版取）。
 *
 * 用法（在仓库根目录执行）：
 *   ANDROID_HOME=<安卓 SDK 目录> SGS_KEYSTORE=<签名钥匙.jks> SGS_KEYSTORE_PASS=<密码> node scripts/custom/android/build.mjs
 *
 * 需要 JDK 17 以上，SDK 里要有 platforms/android-34 和 build-tools（35 以上，更旧的配 JDK 21 会报错）。不用 Gradle，也没有别的依赖。
 * 加 --site <网址> --out <文件> 打一个打开别的网址的试装包（检查安卓应用时用来打开还没上线的网页版），不动 sgs.apk。
 * 没给签名钥匙时用临时钥匙，只能自己试装：签名不同的安装包装不进已经装过的手机，会要求先卸载，存档就没了。
 */
import { execFileSync } from "node:child_process";
import console from "node:console";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const windows = process.platform === "win32";
const fail = message => {
	console.error(`✖ ${message}`);
	process.exit(1);
};
const run = (command, args, options) => execFileSync(command, args, { stdio: "inherit", shell: windows && /\.bat$/.test(command), ...options });
const option = name => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : "");
const site = option("--site");
const output = site ? path.resolve(option("--out") || "sgs-test.apk") : path.join(here, "sgs.apk");

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || fail("没有设置 ANDROID_HOME（安卓 SDK 所在目录）");
const platform = path.join(sdk, "platforms/android-34/android.jar");
if (!fs.existsSync(platform)) fail("安卓 SDK 里缺 platforms/android-34");
const versions = path.join(sdk, "build-tools");
const newest = (fs.existsSync(versions) ? fs.readdirSync(versions) : []).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1) ?? fail("安卓 SDK 里缺 build-tools");
const tool = (name, script) => path.join(versions, newest, windows ? `${name}.${script ? "bat" : "exe"}` : name);

const work = fs.mkdtempSync(path.join(os.tmpdir(), "sgs-apk-"));
const at = name => path.join(work, name);
/** 复制一份外壳的文件并替换其中一处，原来那处必须正好有一个 */
const variant = (name, from, to) => {
	const text = fs.readFileSync(path.join(here, name), "utf8");
	if (text.split(from).length !== 2) fail(`${name} 里没有找到 ${from}`);
	fs.mkdirSync(path.dirname(at(name)), { recursive: true });
	fs.writeFileSync(
		at(name),
		text.replace(from, () => to)
	);
};
try {
	let shell = here;
	if (site) {
		shell = work;
		variant("AndroidManifest.xml", 'usesCleartextTraffic="false"', 'usesCleartextTraffic="true"');
		variant("src/io/github/hyd070218/sgs/MainActivity.java", '"https://hyd070218.github.io/noname/"', JSON.stringify(site));
	}
	run(tool("aapt2"), ["compile", "--dir", path.join(here, "res"), "-o", at("res.zip")]);
	run(tool("aapt2"), ["link", "-o", at("base.apk"), "-I", platform, "--manifest", path.join(shell, "AndroidManifest.xml"), "--java", at("gen"), "--auto-add-overlay", at("res.zip")]);

	const sources = [path.join(shell, "src"), at("gen")].flatMap(dir =>
		fs
			.readdirSync(dir, { recursive: true })
			.filter(name => name.endsWith(".java"))
			.map(name => path.join(dir, name))
	);
	run("javac", ["-encoding", "UTF-8", "--release", "11", "-Xlint:-options", "-classpath", platform, "-d", at("classes"), ...sources]);
	const classes = fs
		.readdirSync(at("classes"), { recursive: true })
		.filter(name => name.endsWith(".class"))
		.map(name => path.join(at("classes"), name));
	run(tool("d8", true), ["--release", "--min-api", "24", "--lib", platform, "--output", work, ...classes]);
	run(tool("aapt"), ["add", at("base.apk"), "classes.dex"], { cwd: work, stdio: ["ignore", "ignore", "inherit"] });
	run(tool("zipalign"), ["-f", "4", at("base.apk"), at("aligned.apk")]);

	let keystore = process.env.SGS_KEYSTORE;
	let password = process.env.SGS_KEYSTORE_PASS;
	if (!keystore) {
		console.warn("! 没有给签名钥匙，用临时钥匙签名：只能自己试装，别发给玩家，也别提交");
		keystore = at("temp.jks");
		password = "temporary";
		run("keytool", ["-genkeypair", "-keystore", keystore, "-storepass", password, "-alias", "sgs", "-keyalg", "RSA", "-keysize", "2048", "-validity", "365", "-dname", "CN=temp"], { stdio: "ignore" });
	}
	run(tool("apksigner", true), ["sign", "--ks", keystore, "--ks-pass", "env:SGS_PASS", "--v1-signing-enabled", "true", "--out", output, at("aligned.apk")], { env: { ...process.env, SGS_PASS: password } });
	fs.rmSync(`${output}.idsig`, { force: true });
	console.log(`✔ ${path.relative(process.cwd(), output)} ${(fs.statSync(output).size / 1024).toFixed(0)} KB`);
} finally {
	fs.rmSync(work, { recursive: true, force: true });
}
