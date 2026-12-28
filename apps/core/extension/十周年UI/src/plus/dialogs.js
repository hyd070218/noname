/**
 * @fileoverview 牌桌弹窗：大小跟着内容走，文字 / 数字 / 花色选项画成看得清、好点的样子
 * @description
 * 本体把弹窗宽度定死（630 或 400），十周年UI 又把高度限在屏高的 45%：牌一多，写在牌下面的选项就整个被裁掉，
 * 玩家不知道要往下滚；牌只有两三张时又空着一大片。这里在弹窗打开的同一帧里：
 * - 宽度跟着内容收放，最宽到两侧座位为止；牌放不下一排时，几排的张数尽量相近；
 * - 高度跟着内容撑开，最高到牌桌顶；还放不下就把牌缩小几档，实在放不下才滚动；
 * - 文字选项（textbutton）画成带序号的鎏金选项行，花色、类别这类小牌（tdnodes）放大；
 * - 数字选择（chooseNumbers）的白色下拉框换成一排数字牌；要选两项以上时写明已选几项；
 * - 观星、分牌（chooseToMove）给每个区域画出边框，空着的区域也看得出能放牌；
 * - 选完牌还得点一个人的（【姊希】【狂风】），弹窗不盖住上排武将：放宽、压矮，几组选项并排；
 * - 有牌的弹窗底部留一栏写说明（infoBar.js）；
 * - 按住空白处能把弹窗拖开（本体功能），但拖不出牌桌。
 * 只加类名、样式变量和说明用的小节点；点选、拖牌、AI 逻辑都是本体的。弹窗与按钮的距离由 controls.js 负责。
 */
import { lib, game, ui, _status } from "noname";
import { dressBody } from "./bodyMap.js";
import { deck } from "./deck.js";
import { askBoth, askLack } from "./guide.js";
import { dressInfo, settleInfo, trimInfo } from "./infoBar.js";
import { plusOn } from "./keys.js";
import { buttonFits, selectRange, supposing } from "./selection.js";

/** 自己有一套排法的弹窗不碰：纯文字提示框、选将、分区、小游戏、技能自绘的大窗口 */
const SKIP = ["prompt", "fixed", "noupdate", "popped", "slim", "character", "halfleft", "halfright", "plus-choose-dialog", "plus-group-dialog", "plus-zone-dialog"];
/** 牌缩小的档位 */
const DENSITY = [1, 0.9, 0.82, 0.75, 0.68, 0.62, 0.56];
/** 给要点的武将让地方时，先保证牌不小于这一档，不够就由说明栏少写几行 */
const LEAST = 0.75;
/**
 * 手机横屏：十周年UI 按窗口高度算出来的牌只有 0.6 倍，挤一挤就看不清。改成从接近手牌的大小起步，档位分细一点，
 * 缩到 LEAST_SHORT 还放不下时，先让说明栏少写几行，再往下缩
 */
export const SHORT_CARD = 0.8;
const DENSITY_SHORT = [1, 0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 0.58, 0.52, 0.46, 0.4];
const LEAST_SHORT = 0.76;
/** 弹窗左右内边距与边框 */
const PAD = 46;
/** 观星类弹窗里，区域左边的名牌（连同间距、边框）和右边的「全选」各占多宽 */
const NAME_SIDE = 56;
const ALL_SIDE = 74;
/** 上沿比这高的是上排座位 */
const TOP_ROW = 60;
/** 只有标题和一排牌时，弹窗大约这么高 */
const ROW_REACH = 216;
/** 上排武将实在露不全时，至少露出上面这么多：名字和脸都看得见，点得到 */
const FACE = 0.65;
/** 按行列排的弹窗里，牌与牌的间距 */
const ROW_GAP = 4;
/** 一排数字牌最多几个，再多就留着下拉框 */
const MAX_CHIPS = 14;
/** 拖开弹窗时，四周至少留这么宽 */
const EDGE = 6;
/** 每组牌前面的小标题不超过这么多字时，可以竖写在牌的左边；连同间距占多宽 */
const CAP_TEXT = 5;
const CAP_SIDE = 32;

/** 牌和选项要分先后点的弹窗，先说清从哪种点起 */
const FIRST = { word: "先点一个选项，再选牌", card: "先选牌，再点选项" };

/** 观星类弹窗底部的说明：能多选、有几个区域、只有一排，操作各不相同 */
const HINTS = {
	batch: "拖动牌换位置；也可以点选几张，再点另一个区域一起移过去",
	areas: "拖动牌换位置；也可以先点一张，再点另一张牌或另一个区域",
	single: "拖动牌换位置；也可以先点一张，再点另一张交换",
};

const toggle = (node, cls, on) => {
	if (node.classList.contains(cls) !== on) node.classList.toggle(cls, on);
};

const setVar = (node, name, value) => {
	if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
};

const isShort = () => !!deck()?.short;
const steps = () => (isShort() ? DENSITY_SHORT : DENSITY);
/** 牌最好不小于第几档 */
const leastStep = () => (isShort() ? DENSITY_SHORT.indexOf(LEAST_SHORT) : DENSITY.indexOf(LEAST));

const enabled = () => plusOn(lib, "theme") && !game.chess;

/**
 * 本体把没有按钮的弹窗一律当成“一句话的文字框”（prompt）：按行列摆着牌的弹窗（【孤熠】分牌）也中招，
 * 落得没有底板、又宽又高，盖住两侧的武将。告诉本体这是一块正经弹窗
 */
function claimRows(dialog) {
	if (!dialog.classList.contains("prompt") || !dialog.content.querySelector(".item-container > .button")) return;
	dialog.forcebutton = true;
	dialog.classList.remove("prompt");
}

/** "fit" 普通弹窗；"move" 观星、分牌；"rows" 本体按行列排的弹窗（addNewRow）；"body"【裂穹】选部位；空字符串表示不处理 */
function kindOf(dialog) {
	if (!enabled() || !dialog.content) return "";
	if (dressBody(dialog)) return "body";
	const rows = dialog.classList.contains("addNewRow");
	if (rows) claimRows(dialog);
	if (SKIP.some(cls => dialog.classList.contains(cls))) return "";
	if (rows) return "rows";
	return dialog.content.querySelector(":scope > .buttons.guanxing") ? "move" : "fit";
}

/* ---------------- 选项 ---------------- */

const isTextOption = node => node.classList.contains("popup") && node.classList.contains("text");
/** 可选的技能：画成技能主人的立绘，下方写技能名 */
const isSkill = node => !!node.owner && !!lib.skill[node.link];
/** 写着字的选项（文字选项、花色小牌），区别于牌和武将 */
const isWord = node => isTextOption(node) || node.classList.contains("tdnodes");

/** 点到的是当前弹窗里的哪一项（牌、武将、文字选项、花色小牌、整个花色框……） */
export function optionAt(target, event = _status.event) {
	const dialog = event?.dialog;
	const buttons = dialog?.buttons;
	if (!buttons?.length || !event.filterButton || !dialog.contains(target)) return null;
	for (let node = target; node && node !== dialog; node = node.parentElement) {
		if (buttons.includes(node)) return node;
	}
	return null;
}

/** 弹窗开着的时候，还得到牌桌上点人。人数由函数算的（【大雾】选几张就点几人）刚打开时是 0，也算 */
const wantsTarget = event => !!event?.filterTarget && !!event.isMine?.() && (typeof event.selectTarget === "function" || selectRange(event.selectTarget)[1] > 0);

/** 同一组选项：一排牌、一排小牌各算一组；文字选项合起来算一组，按行列摆的大格子（addNewRow）也是 */
export const optionGroup = node => (isTextOption(node) ? node.closest(".content") : node.classList.contains("item-container") ? node.closest(".content-container") : node.parentNode);

/**
 * 弹窗里牌和写着字的选项都有、眼下却只有一种能点：试着点一下，看另一种是不是这才轮到（【姊希】点了牌名，牌才能点）
 * @returns {"word" | "card" | ""} 要先点的那种；没有先后的返回空串
 */
function kindFirst(event) {
	const all = event.dialog.buttons;
	const lit = all.filter(node => node.classList.contains("selectable"));
	const word = isWord(lit[0]);
	const rest = all.filter(node => isWord(node) !== word);
	if (!rest.length || rest.some(node => lit.includes(node)) || selectRange(event.selectButton)[1] < 2) return "";
	try {
		return lit.slice(0, 6).some(first => supposing([first], () => rest.some(node => buttonFits(node, event)))) ? (word ? "word" : "card") : "";
	} catch {
		// 个别技能的规则依赖后面几步才有的数据：当作没有先后
		return "";
	}
}

/** 一项都还没选、而且得分先后点时，说从哪种点起；否则返回空串。每次询问只试一回 */
export function askFirst(event) {
	const { dialog } = event;
	if (ui.selected.buttons.length || !dialog?.buttons?.length) return "";
	if (dialog._plusFirst?.event !== event) {
		// 本体还没判断过哪些能点
		if (!dialog.buttons.some(node => node.classList.contains("selectable"))) return "";
		dialog._plusFirst = { event, text: FIRST[kindFirst(event)] ?? "" };
	}
	return dialog._plusFirst.text;
}

/** 弹窗的标题说清了要做什么：带着这些字（“获得其中一张牌”“是否……？”） */
const SAYS = /[选获弃交将令给展移置摸用换声猜？?：:，,]/;

/** 标题只写了技能名（【绝武】【领戍】挑当什么牌用），或只报了别人刚拿走哪张（五谷丰登） */
function lacksAsk(event) {
	if (event.name !== "chooseButton") return false;
	if (event.getParent?.()?.name === "wugu") return true;
	const titles = [...event.dialog.content.children].filter(node => node.classList.contains("caption"));
	return titles.length > 0 && !SAYS.test(titles.map(node => node.textContent).join(""));
}

/** 只选一项的弹窗，标题没说要做什么时补一句 */
function singleText(event) {
	if (!lacksAsk(event)) return "";
	const { buttons } = event.dialog;
	const every = test => buttons.every(test);
	const unit = every(node => node.classList.contains("character")) ? "名武将" : every(isSkill) ? "个技能" : every(node => node.classList.contains("card")) ? "张牌" : "项";
	return ui.selected.buttons.length ? `已选 1 ${unit}，点「确定」` : `请选择 1 ${unit}`;
}

/** 已选几项。区间写成“2”“1~3”，不限张数时只写已选数；选完还要点人的，写清下一步 */
function progressText(event) {
	if (wantsTarget(event)) return askBoth(event);
	const [min, max] = selectRange(event.selectButton);
	if (!(max > 1)) return max === 1 ? singleText(event) : "";
	const count = ui.selected.buttons.length;
	const lack = count >= min ? askLack(event) : "";
	if (lack) return `已选 ${count} 项，${lack}`;
	if (!Number.isFinite(max) || max >= event.dialog.buttons.length) return min > 1 ? `已选 ${count} 项（至少 ${min} 项）` : `已选 ${count} 项`;
	return min === max ? `已选 ${count}/${max} 项` : `已选 ${count} 项（最多 ${max} 项）`;
}

function dressOptions(dialog) {
	const event = _status.event;
	const picking = event?.dialog === dialog && !!event.filterButton && !!event.isMine?.();
	toggle(dialog, "plus-picking", picking);
	const first = picking ? askFirst(event) : "";
	toggle(dialog, "plus-wait", !!first);
	const progress = first || (picking ? progressText(event) : "");
	if ((dialog.dataset.plusPick || "") !== progress) {
		if (progress) dialog.dataset.plusPick = progress;
		else delete dialog.dataset.plusPick;
	}

	let no = 0;
	for (const button of dialog.buttons || []) {
		if (!button.classList || button.classList.contains("plus-choice-row")) continue;
		if (isTextOption(button)) {
			no++;
			if (button.dataset.plusNo) continue;
			button.dataset.plusNo = String(no);
			button.classList.add("plus-option");
			button.parentElement?.classList.add("plus-option-wrap");
		} else if (button.classList.contains("tdnodes")) {
			if (button.dataset.plusTd) continue;
			button.dataset.plusTd = /^[♥♦]\uFE0E?$/.test(button.textContent.trim()) ? "red" : "on";
			button.parentElement?.classList.add("plus-td-row");
		} else if (isSkill(button)) {
			button.classList.add("plus-skill-card");
		}
	}
}

/* ---------------- 数字选择 ---------------- */

function drawChips(select, box) {
	box.replaceChildren(
		...[...select.options].map(option => {
			const chip = document.createElement("div");
			chip.className = "plus-num";
			chip.textContent = option.textContent;
			chip.dataset.value = option.value;
			chip.classList.toggle("on", option.selected);
			chip.classList.toggle("off", option.disabled);
			return chip;
		})
	);
}

function dressNumbers(dialog) {
	if (_status.event?.name !== "chooseNumbers" || _status.event.dialog !== dialog) return;
	const selects = [...dialog.content.querySelectorAll(":scope > select.add-setting")].filter(select => !select.dataset.plusNums && select.options.length <= MAX_CHIPS);
	// 本体在最后垫了一行空白，撑出一截空地方
	const last = dialog.content.lastElementChild;
	if (last?.classList.contains("caption") && !last.textContent.trim()) last.remove();
	for (const select of selects) {
		select.dataset.plusNums = "on";
		const box = document.createElement("div");
		box.className = "plus-nums";
		select.after(box);
		drawChips(select, box);
		box.addEventListener(lib.config.touchscreen ? "touchend" : "click", e => {
			const chip = e.target.closest?.(".plus-num");
			if (!chip || chip.classList.contains("off") || chip.classList.contains("on")) return;
			select.value = chip.dataset.value;
			// 本体改完一个数会重建所有下拉框的选项（几个数有总和限制时，别的数可选范围跟着变）
			select.onchange?.();
			for (const other of dialog.content.querySelectorAll(":scope > select[data-plus-nums]")) {
				drawChips(other, other.nextElementSibling);
			}
		});
	}
}

/**
 * 按行列排的弹窗，标题是第一行里的一个格子：没有牌也没有按钮的首行就是标题。
 * 写成“###名称###说明”的（【武威】【严教】），本体把名称和说明都接在这一行后面，标题带空着：把名称放回去
 */
function dressRowTitle(dialog) {
	const first = dialog.classList.contains("addNewRow") ? dialog.content.querySelector(":scope > .row-container") : null;
	if (first && first === dialog.content.firstElementChild && !first.classList.contains("plus-row-title") && !first.querySelector(".card, .button, .popup")) {
		first.classList.add("plus-row-title");
		const box = first.firstElementChild;
		const name = first.nextElementSibling;
		if (box && !box.childElementCount && name?.classList.contains("caption")) box.append(name);
	}
	const event = _status.event;
	if (event?.name !== "chooseToMove_new" || event.dialog !== dialog || dialog.classList.contains("plus-rows-move") || !event.isMine?.()) return;
	// 分牌的弹窗：第 0 格是标题，往后名称、牌各一格（本体按这个次序认区域）
	dialog.classList.add("plus-rows-move");
	dialog.itemContainers.forEach((box, i) => i && box.classList.add(i % 2 ? "plus-row-name" : "plus-row-box"));
}

/* ---------------- 底部说明 ---------------- */

/** 本体写在观星类弹窗最后一行的长句，换成按实际操作写的短句 */
function moveHint(dialog) {
	const raw = [...dialog.content.children].findLast(node => node.classList.contains("choosetomove"));
	if (!raw?.textContent.startsWith("点击或拖动两张牌")) return null;
	const areas = dialog.content.querySelectorAll(":scope > .buttons.guanxing").length;
	return { raw, text: HINTS[dialog.content.querySelector(":scope > .select-all") ? "batch" : areas > 1 ? "areas" : "single"] };
}

/** 加上说明栏（infoBar.js）；观星类弹窗的操作说明并到这一栏里 */
export function dressBottom(dialog, kind) {
	const zoned = dialog.classList.contains("plus-zone-dialog");
	if (dialog._plusInfo || (!kind && !zoned) || !enabled()) return;
	// 手机横屏上拆牌、顺牌不留说明栏：对方的牌多半是暗的，高度让给牌；想看说明长按那张牌
	if (zoned && isShort()) return;
	const hint = kind === "move" ? moveHint(dialog) : null;
	dressInfo(dialog, hint?.text ?? (dialog.classList.contains("plus-rows-move") ? HINTS.areas : undefined));
	if (!hint) return;
	hint.raw.firstElementChild.textContent = hint.text;
	if (dialog._plusInfo) hint.raw.classList.add("plus-hint-raw");
}

/* ---------------- 大小 ---------------- */

/** 两侧座位之间能放多宽。只避开左右两边、高度上够得着的座位；上排座位本来就在弹窗后面，不算 */
export function roomWidth(bottom, reach) {
	const mid = ui.arena.offsetWidth / 2;
	let half = mid - 16;
	for (const player of [...game.players, ...game.dead]) {
		const top = player.offsetTop;
		if (player === game.me || !player.offsetHeight || top < TOP_ROW || top + player.offsetHeight <= bottom - reach) continue;
		const left = player.offsetLeft;
		const right = left + player.offsetWidth;
		if (right < mid) half = Math.min(half, mid - right - 14);
		else if (left > mid) half = Math.min(half, left - mid - 14);
	}
	return Math.round(Math.max(420, Math.min(980, half * 2)));
}

/**
 * 各排牌（或武将）在每一档下的缩放、一行放几张、一共占多高。一次量好，换档时不再读布局
 * @param {number} total - 观星类弹窗每个区域按放几张留宽；0 表示普通弹窗
 */
function planRows(rows, room, total) {
	const base = isShort() ? SHORT_CARD : window.decadeUI?.zooms?.card || 0.864;
	const sizes = rows.map(row => {
		const first = row.firstElementChild;
		const count = Math.max(total ? 3 : 1, total || row.childElementCount);
		const people = !!first?.classList.contains("character");
		return { row, count, scale: base * (people ? (count <= 6 ? 1.35 : 1.15) : 1), step: (first?.offsetWidth || 108) + 12, tall: (first?.offsetHeight || 142) + 10 };
	});
	return steps().map(density => {
		const plan = { lines: 1, height: 0, set: [] };
		for (const { row, count, scale, step, tall } of sizes) {
			const zoom = scale * density;
			const fit = Math.max(1, Math.floor((room - PAD) / (step * zoom)));
			const lines = Math.ceil(count / fit);
			plan.lines = Math.max(plan.lines, lines);
			plan.height += lines * tall * zoom;
			// 观星类：牌会在几个区域间搬来搬去，每排都按“全放在这里”留宽
			plan.set.push([row, String(Math.round(zoom * 1000) / 1000), `${(total ? Math.min(count, fit) : Math.ceil(count / lines)) * step + 2}px`]);
		}
		return plan;
	});
}

function usePlan({ set }) {
	for (const [row, zoom, width] of set) {
		if (row.style.zoom !== zoom) row.style.setProperty("zoom", zoom, "important");
		setVar(row, "--plus-row", width);
		if (row.dataset.plusCap) setVar(row, "--plus-zoom", zoom);
	}
}

/** 还差多少像素才放得下。弹窗没顶到最高时一定放得下：这时多出来的几像素是武将牌的势力徽记、名条探出去的，不算 */
const overflow = dialog => (dialog.offsetHeight < parseFloat(dialog.style.getPropertyValue("--plus-room-h")) - 1 ? 0 : dialog.contentContainer.scrollHeight - dialog.contentContainer.clientHeight);

/**
 * 从第 i 档起往小里缩，直到弹窗里不用滚动。
 * 每换一档，弹窗里的牌都要重算一次样式，所以先按各排的高度估一估该缩到哪一档，中间几档不逐个试
 * @returns {number} 最后用的是第几档
 */
function shrink(dialog, plans, i) {
	for (;;) {
		usePlan(plans[i]);
		const over = overflow(dialog);
		if (over <= 1 || i >= plans.length - 1) return i;
		const { height } = plans[i];
		do i++;
		while (i < plans.length - 1 && height - plans[i].height < over - 1);
	}
}

/** 从第几档开始试：缩小一点就能少一排的，直接从那一档开始；观星类的牌有先后，尽量缩到一排放得下 */
function firstStep(plans, total) {
	if (total) return plans.findIndex(plan => plan.lines === 1);
	const { lines } = plans[isShort() ? leastStep() : 1];
	return plans.findIndex(plan => plan.lines === lines);
}

function layRows(dialog, rows, width, total) {
	setVar(dialog, "--plus-room-w", `${width}px`);
	if (!rows.length) return 0;
	const plans = planRows(rows, width - (total ? NAME_SIDE + (dialog.querySelector(".select-all") ? ALL_SIDE : 0) : 0), total);
	return shrink(dialog, plans, Math.max(0, firstStep(plans, total)));
}

/** 手机横屏：牌已经缩得太小时，说明栏先少写几行（观星、分牌的标题本来就写着怎么操作，整行让出来），再把牌放大 */
function favorCards(dialog, step, again) {
	const bar = dialog._plusInfo;
	if (!bar || dialog.classList.contains("plus-behind")) return;
	const tooSmall = () => step > leastStep() || overflow(dialog) > 1;
	if (!tooSmall()) return;
	bar.style.setProperty("--plus-info-lines", "1");
	step = again();
	if (!tooSmall() || !dialog.classList.contains("plus-fit-move")) return;
	trimInfo(dialog, Infinity);
	dialog.content.querySelector(":scope > .choosetomove:last-child")?.classList.add("plus-hint-raw");
	again();
}

/**
 * 按行列排的弹窗，一格里的牌放不下时叠起来，头一张和末一张都露全。
 * 本体也会叠，但用的是弹窗刚建好时的宽度，弹窗按座位收窄以后就不够叠，首尾两张各被切掉半边
 */
function packRow(box) {
	const cards = box.querySelectorAll(":scope > .item");
	const last = cards.length - 1;
	const wide = box.offsetWidth;
	if (last < 1 || !wide) return;
	const { paddingLeft, paddingRight } = getComputedStyle(box);
	const room = box.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
	const card = (cards[0].getBoundingClientRect().width * wide) / box.getBoundingClientRect().width;
	const gap = Math.min(ROW_GAP, (room - card) / last - card);
	// 牌自己带着 zoom，外边距也会跟着缩
	const zoom = card / parseFloat(getComputedStyle(cards[0]).width);
	setVar(box, "--ml", `${Math.floor((gap / zoom) * 10) / 10}px`);
}

/** 弹窗后面那几位上排武将：上沿与下沿（牌桌坐标）。没盖住谁就返回 null */
function seatsBehind(dialog, bottom) {
	const mid = ui.arena.offsetWidth / 2;
	const half = dialog.offsetWidth / 2;
	const seats = game.players.filter(player => player !== game.me && player.offsetTop < TOP_ROW && player.offsetLeft < mid + half && player.offsetLeft + player.offsetWidth > mid - half);
	if (!seats.length) return null;
	const top = Math.max(...seats.map(player => player.offsetTop));
	const low = Math.max(...seats.map(player => player.offsetTop + player.offsetHeight));
	return bottom - dialog.offsetHeight < low ? { top, low } : null;
}

/**
 * 每组牌前面的小标题（“你的手牌”“你的装备”）记到那组牌上，.plus-fit-low 时竖写在牌的左边，不单占一行
 * @returns {boolean} 有没有这样的标题
 */
function capRows(dialog) {
	for (const caption of dialog.content.querySelectorAll(":scope > .caption:not(:first-child):not(.plus-option-wrap)")) {
		const row = caption.nextElementSibling;
		const text = caption.textContent.trim();
		if (!row?.classList.contains("buttons") || !text || text.length > CAP_TEXT || /^[请选]/.test(text)) continue;
		row.dataset.plusCap = text;
		caption.classList.add("plus-cap-side");
	}
	return !!dialog.content.querySelector(":scope > .plus-cap-side");
}

/**
 * 给上排武将让地方：弹窗放宽、压矮，几组选项并排（.plus-fit-low）。
 * 先试着让他们整个露出来，不行就露出名字和脸；还放不下，说明栏先少写几行，再缩小牌；最后能压多矮压多矮。
 */
function layLow(dialog, rows, bottom, { top, low }) {
	const face = Math.round(top + (low - top) * FACE);
	const width = roomWidth(bottom, bottom - face);
	const plans = planRows(rows, width - (capRows(dialog) ? CAP_SIDE : 0), 0);
	const least = leastStep();
	/** 现在用的是第 i 档，还有富余就放大几档 */
	const grow = i => {
		const spare = parseFloat(dialog.style.getPropertyValue("--plus-room-h")) - dialog.offsetHeight + plans[i].height;
		const best = plans.findIndex(plan => plan.height <= spare);
		if (best >= 0 && best < i) shrink(dialog, plans, best);
	};
	dialog.classList.add("plus-fit-low");
	setVar(dialog, "--plus-room-w", `${width}px`);
	usePlan(plans[least]);
	for (const line of [low, face]) {
		setVar(dialog, "--plus-room-h", `${bottom - line - 4}px`);
		if (overflow(dialog) <= 1) return grow(least);
	}
	const over = overflow(dialog);
	if (over < (dialog._plusInfo?.offsetHeight ?? 0)) trimInfo(dialog, over);
	shrink(dialog, plans, least);
	if (overflow(dialog) <= 1) return;
	if (dialog._plusInfo) trimInfo(dialog, Infinity);
	if (overflow(dialog) <= 1) return grow(plans.length - 1);
	setVar(dialog, "--plus-room-h", `${Math.max(200, bottom - 4)}px`);
}

/**
 * 观星、分牌：每个区域留几张牌的宽。一般按“全放在这里”留，搬来搬去大小不变；
 * 手机横屏上牌多了会缩得太小，改成比眼下最多的那个区域多留一张，区域里的牌变多时再重排
 */
function spreadOf(rows) {
	const counts = rows.map(row => row.childElementCount);
	const all = counts.reduce((sum, count) => sum + count, 0);
	return isShort() ? Math.min(all, Math.max(6, ...counts.map(count => count + 1))) : all;
}

/** 给弹窗打上类名（宽高从此跟着内容走），返回它的种类 */
export function markFit(dialog) {
	const kind = kindOf(dialog);
	toggle(dialog, "plus-fit", !!kind);
	toggle(dialog, "plus-fit-rows", kind === "rows");
	toggle(dialog, "plus-fit-move", kind === "move");
	toggle(dialog, "plus-fit-body", kind === "body");
	if (!kind && dialog._plusFit) {
		delete dialog._plusFit;
		dialog.classList.remove("plus-fit-low");
		for (const row of dialog.content.querySelectorAll(":scope > .buttons")) row.style.removeProperty("zoom");
	}
	return kind;
}

/**
 * 按内容定弹窗大小
 * @param {HTMLElement} dialog
 * @param {string} kind - markFit 的结果
 * @param {number} bottom - 弹窗下沿最低能到哪（牌桌坐标）
 */
export function fitDialog(dialog, kind, bottom) {
	const rows = kind === "rows" ? [] : [...dialog.content.querySelectorAll(":scope > .buttons:not(.smallzoom):not(.plus-td-row):not(.scrollbuttons)")];
	const total = kind === "move" ? spreadOf(rows) : 0;
	// 退到后面的弹窗收起了说明栏（controls.js 的 stepBack），这时不去量它、也不撤掉它
	const hasInfo = () => !!dialog._plusInfo && !dialog.classList.contains("plus-behind");
	// 还要到牌桌上点人的，不能盖住人
	const aiming = _status.event?.dialog === dialog && wantsTarget(_status.event);
	const keyOf = () => [kind, ui.arena.offsetWidth, total || rows.map(row => row.childElementCount).join("."), dialog.content.childElementCount, hasInfo(), aiming].join("|");
	const last = dialog._plusFit;
	const same = last?.key === keyOf();
	if (same && last.bottom === bottom) return;

	// 只是下沿高了一点（倒计时条比弹窗晚一拍出来）：照刚才的排法还放得下，就不从头再试
	if (same && bottom < last.bottom) {
		setVar(dialog, "--plus-room-h", `${parseFloat(dialog.style.getPropertyValue("--plus-room-h")) + bottom - last.bottom}px`);
		if (overflow(dialog) <= 1 && (!aiming || dialog.classList.contains("plus-fit-low") || !seatsBehind(dialog, bottom))) {
			last.bottom = bottom;
			return;
		}
	}

	dialog.classList.remove("plus-fit-low");
	setVar(dialog, "--plus-room-h", `${Math.max(200, bottom - 4)}px`);
	const room = roomWidth(bottom, ROW_REACH);
	let step = layRows(dialog, rows, room, total);
	// 比一排牌高的弹窗会伸到两侧座位旁边，再收窄一次
	const height = dialog.offsetHeight;
	const width = Math.min(room, height > ROW_REACH ? roomWidth(bottom, height) : room);
	if (width < room) step = layRows(dialog, rows, width, total);
	if (isShort() && rows.length) favorCards(dialog, step, () => layRows(dialog, rows, width, total));
	const seats = aiming ? seatsBehind(dialog, bottom) : null;
	if (seats) layLow(dialog, rows, bottom, seats);
	// 牌缩到最小仍要滚动时，先让说明栏让位；还不够，才亮出滚动条
	if (overflow(dialog) > 1 && hasInfo() && trimInfo(dialog, overflow(dialog))) layRows(dialog, rows, width, total);
	toggle(dialog.contentContainer, "plus-scroll-gold", overflow(dialog) > 1);
	if (kind === "rows") dialog.querySelectorAll(".item-container").forEach(packRow);
	if (hasInfo()) settleInfo(dialog);
	dialog._plusFit = { key: keyOf(), bottom };
}

/* ---------------- 拖开弹窗 ---------------- */

const clamp = (value, min, max) => Math.min(Math.max(value, Math.min(min, 0)), Math.max(max, 0));

/** 拖动的位移不超出牌桌（直接改传进来的数组）：拖到顶栏下面或屏幕外面，里面的牌就点不到了 */
function limitDrag(dialog, shift) {
	const left = ui.arena.offsetLeft + dialog.offsetLeft;
	const top = ui.arena.offsetTop + dialog.offsetTop - Number(dialog.dataset.plusLift || 0);
	const ceiling = ui.window.querySelector(":scope > .plus-official-topbar")?.offsetHeight || 0;
	shift[0] = clamp(shift[0], EDGE - left, ui.window.offsetWidth - EDGE - left - dialog.offsetWidth);
	shift[1] = clamp(shift[1], ceiling + EDGE - top, ui.window.offsetHeight - EDGE - top - dialog.offsetHeight);
}

/** 弹窗自己变大、窗口变小，或本体开了“记住对话框位置”时，拖开过的弹窗也要留在牌桌里 */
export function keepInside(dialog) {
	const shift = dialog._dragtransform;
	if (!shift || dialog._dragorigin || !enabled()) return;
	const next = [...shift];
	limitDrag(dialog, next);
	if (next[0] === shift[0] && next[1] === shift[1]) return;
	dialog._dragtransform = next;
	dialog.style.transform = `translate(${next[0]}px, ${next[1]}px)`;
}

let installed = false;

export function setupDialogs() {
	if (installed || typeof ui.click.checkdialogtranslate !== "function") return;
	installed = true;
	const base = ui.click.checkdialogtranslate;
	ui.click.checkdialogtranslate = function (translate, dialog, ...rest) {
		if (dialog?.parentNode === ui.arena && enabled()) limitDrag(dialog, translate || dialog._dragtransform);
		return base.call(this, translate, dialog, ...rest);
	};
	// 牌在几格之间搬来搬去，本体每次都会重算怎么叠：接在它后面按现在的宽度再算一次
	lib.hooks?.checkOverflow?.push?.(function plusDialogs_checkOverflow(option, box) {
		if (box.closest(".plus-fit-rows")) packRow(box);
	});
}

/* ---------------- 着装 ---------------- */

/** 弹窗里的选项统一着装；重复调用无副作用 */
export function dressDialog(dialog) {
	if (!kindOf(dialog)) return;
	dressOptions(dialog);
	dressNumbers(dialog);
	dressRowTitle(dialog);
	if (dialog._plusInfo) dressInfo(dialog);
}
