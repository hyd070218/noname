/**
 * @fileoverview 拖牌出牌：松手时指着谁就打给谁
 * @description
 * 本体自带“把牌拖到目标身上直接打出”，但规则别扭：
 * - 划过谁就锁定谁，再指到别人也不换，松手打错人；划过人以后在空处松手，也会打给那个人；
 * - 只有一个合法目标时系统已经先替你选好，拖到他身上反而算“再点一下”把他取消，松手什么也不发生；
 * - 拖出去又拖回手牌里，松在旁边的牌上，照样打出去；已经点起来的牌，按住再拖则没有反应。
 *
 * 这里在本体处理每次移动与松手之前先把选择校正好，真正的出牌仍由本体完成：
 * - 只选一个目标的牌，松手时指着谁就打给谁，路过的人不算；指着不能选的人松手会说明原因；
 * - 能选多个目标的牌（铁索连环、离间等）仍是划过谁连上谁；桃、无中生有这类不用选人的，拖到桌面松手即用；
 * - 松手时还没选全（没指到人、弃牌还差几张）：牌保持提起，接着点就行，不会整个收回；
 * - 拖回手牌区就是放弃，再拖出去又可以继续。
 * 指向线是鎏金箭头（本体是白色虚线）：松手就会打出时变成朱红，指着不能选的人时变灰。
 */
import { lib, game, ui, get, _status } from "noname";
import { plusOn } from "../keys.js";
import { explainCard, explainTarget } from "../feedback.js";
import { makeRoom, pickCard, quietCheck, selectRange, setTargets } from "../selection.js";
import { cardAnchor, handZone, holdOpen } from "./hand.js";

/**
 * 正在往外拖的牌
 * @type {null | { card: HTMLElement, event: object, zone: object, home: boolean, out: boolean, left: boolean, refused: boolean, auto: HTMLElement[], seat: HTMLElement|null, bad: boolean }}
 * home 从手牌区里出发（右键取消后要先回到手牌区才能再拖）；out 牌现在在手牌区外；left 曾经拖出去过；
 * auto 刚拖出来时系统已经替玩家选好的目标；seat 正指着的座位；bad 指着的人不能选
 */
let aim = null;

/** 本体是否正处在“拖着这张牌”的状态 */
const armed = () => !!_status.mousedragging && _status.mousedragorigin === aim.card && aim.card.classList.contains("selected");

/**
 * 牌在手牌区外时不参与鼠标命中：横拖转出牌的牌正从指针下面飞回牌位，
 * 本体会误以为又拖回了原处而放弃；拖没拖回手牌由 moveAim 自己判断
 */
function setOut(out) {
	aim.out = out;
	aim.card.classList.toggle("plus-hand-aim", out);
}

/** 只清掉本体的拖拽状态，不动已选的牌与目标 */
export function clearDrag() {
	_status.mousedragging = null;
	_status.mousedragorigin = null;
	_status.mouseleft = false;
	_status.dragstatuschanged = false;
	if (_status.lastdragchange) _status.lastdragchange.length = 0;
	ui.arena?.classList.remove("dragging");
}

/** 让本体进入“拖着这张牌”的状态；轮不到我或这张牌不能用时返回 false */
function arm() {
	const { card } = aim;
	if (!lib.config.enable_drag || _status.auto || !_status.event?.isMine?.() || !ui.arena?.classList.contains("selecting")) return false;
	if (!card.classList.contains("selected")) {
		const { classList } = card;
		// 正选着别的牌、又只能选一张：拖的是这张，就让那张退下
		if (!classList.contains("selectable") && !aim.refused && plusOn(lib, "switchPick")) makeRoom(card, aim.event);
		if (!classList.contains("selectable") || classList.contains("noclick")) {
			if (!aim.refused && !classList.contains("selectable")) explainCard(card);
			aim.refused = true;
			return false;
		}
		pickCard(card);
		if (!card.classList.contains("selected")) return false;
	}
	// 本体从这里起画它自己的虚线（关掉「官方牌桌风格」时用得上）
	const from = cardAnchor(card);
	_status.mousedragging = { clientX: from.x, clientY: from.y };
	_status.mousedragorigin = card;
	_status.selectionfull = false;
	_status.multitarget = false;
	_status.lastmouseutc = get.utc();
	ui.arena.classList.add("dragging");
	return true;
}

/** 放弃：只收回这一张，别的已选牌不动 */
function putBack() {
	const picked = armed();
	clearDrag();
	if (picked && _status.event === aim.event) pickCard(aim.card);
}

/** 指着的座位变了 */
function pointAt(seat) {
	const { event } = aim;
	aim.seat = seat;
	aim.bad = false;
	if (!event.filterTarget || typeof event.custom?.replace?.target === "function") return;
	const max = selectRange(event.selectTarget)[1];
	const picked = ui.selected.targets;
	if (max < 0) {
		// 目标固定的牌：指着别人松手，多半是想给他用，不能当成对自己用
		aim.bad = !!seat && seat !== game.me && !picked.includes(seat);
		return;
	}
	if (max !== 1) return;
	const swap = list => {
		setTargets(list);
		if (_status.lastdragchange) _status.lastdragchange.length = 0;
		_status.selectionfull = false;
	};
	if (!seat) {
		// 离开座位：路过的人不算数，恢复成刚拖出来时的样子
		if (picked.length !== aim.auto.length || picked.some(player => !aim.auto.includes(player))) swap(aim.auto);
	} else if (picked.includes(seat)) {
		// 已经选着他：拖过来是确认，别让本体当成再点一下取消
		_status.dragstatuschanged = seat;
	} else {
		if (!seat.classList.contains("selectable") && picked.length) swap([]);
		// 空出位置后能选的人，本体紧接着就会选上；仍不能选说明不合法
		aim.bad = !seat.classList.contains("selectable");
	}
}

export function startAim(card, e) {
	aim = { card, event: _status.event, zone: handZone(), home: true, out: false, left: false, refused: false, auto: [], seat: null, bad: false };
	moveAim(e);
}

export function moveAim(e) {
	if (!aim) return;
	// 超时或流程已经走到下一步
	if (_status.event !== aim.event) return cancelAim();
	// 触屏的指针事件始终落在起手那张牌上，指到谁要自己找
	const node = lib.config.touchscreen ? document.elementFromPoint(e.clientX, e.clientY) : e.target;
	const seat = node?.closest?.("#arena > .player") ?? null;
	const { zone } = aim;
	const inHand = !seat && e.clientX > zone.left && e.clientX < zone.right && e.clientY > (aim.out ? zone.enter : zone.exit);
	if (aim.out && (inHand || !armed())) {
		putBack();
		setOut(false);
		aim.home = inHand;
		aim.seat = null;
		aim.bad = false;
		hideLine();
		return;
	}
	if (!aim.out) {
		if (inHand) aim.home = true;
		if (inHand || !aim.home || (!armed() && !arm())) return;
		setOut(true);
		holdOpen(aim.card);
		aim.left = true;
		_status.mouseleft = true;
		aim.auto = [...ui.selected.targets];
	}
	if (seat !== aim.seat) pointAt(seat);
	drawLine(e);
}

/** 弃牌、制衡这类还能接着选的，松手只是把牌留在提起的位置 */
function wantsMore() {
	const { event } = aim;
	const max = event.filterCard ? selectRange(event.selectCard)[1] : 1;
	return max > 1 && ui.selected.cards.length < max;
}

/** 现在松手会不会打出去 */
const complete = () => !aim.bad && !wantsMore() && quietCheck(aim.event, false);

/**
 * 松手
 * @returns {boolean} 这次松手已经处理完，紧跟着的 click / touchend 不能再算点牌；false 表示照常交给本体（打出，或只是普通点击）
 */
export function endAim() {
	if (!aim) return false;
	if (_status.event !== aim.event) return cancelAim();
	const { out, left, seat, bad, auto } = aim;
	const play = out && armed() && complete();
	setOut(false);
	if (out && !play) {
		clearDrag();
		if (bad) {
			explainTarget(seat);
			if (selectRange(aim.event.selectTarget)[1] === 1) setTargets(auto);
		}
	}
	aim = null;
	hideLine();
	return left && !play;
}

/** 切走窗口、流程中断等：放弃这次拖拽 */
export function cancelAim() {
	if (!aim) return false;
	const { left } = aim;
	setOut(false);
	putBack();
	aim = null;
	hideLine();
	return left;
}

/* ---------------- 鎏金指向线 ---------------- */

const SVG = "http://www.w3.org/2000/svg";
let line = null;
let shown = false;
let toneFrame = 0;

function ensureLine() {
	if (line) return line;
	const svg = document.createElementNS(SVG, "svg");
	svg.setAttribute("class", "plus-aim-line");
	svg.innerHTML = `<path class="plus-aim-glow"/><path class="plus-aim-core"/><path class="plus-aim-flow"/><path class="plus-aim-head" d="M0 0 L-20 -9 L-14 0 L-20 9 Z"/>`;
	document.body.appendChild(svg);
	line = { svg, paths: [...svg.querySelectorAll("path")].slice(0, 3), head: svg.querySelector(".plus-aim-head") };
	return line;
}

/** 颜色晚一帧再定：本体要在这次移动之后才选上目标、点亮「确定」 */
function syncTone() {
	toneFrame = 0;
	if (!shown || !aim) return;
	const ok = ui.confirm?.node?.ok;
	line.svg.classList.toggle("locked", !aim.bad && !!ok && !ok.classList.contains("disabled") && !wantsMore());
	line.svg.classList.toggle("refused", aim.bad);
}

function drawLine(e) {
	if (!plusOn(lib, "theme")) return;
	const { svg, paths, head } = ensureLine();
	if (!shown) {
		shown = true;
		svg.classList.add("show");
	}
	const zoom = game.documentZoom || 1;
	const from = cardAnchor(aim.card);
	const x0 = from.x / zoom;
	const y0 = from.y / zoom + 10;
	const x1 = e.clientX / zoom;
	const y1 = e.clientY / zoom;
	const cx = x0 + (x1 - x0) * 0.18;
	const cy = Math.min(y0, y1) - Math.max(40, Math.abs(y0 - y1) * 0.22) + (y0 - y1) * 0.3;
	const d = `M${x0.toFixed(1)} ${y0.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
	for (const path of paths) path.setAttribute("d", d);
	const angle = (Math.atan2(y1 - cy, x1 - cx) * 180) / Math.PI;
	head.setAttribute("transform", `translate(${x1.toFixed(1)} ${y1.toFixed(1)}) rotate(${angle.toFixed(1)})`);
	toneFrame ||= requestAnimationFrame(syncTone);
}

function hideLine() {
	if (!shown) return;
	shown = false;
	line.svg.classList.remove("show", "locked", "refused");
}
