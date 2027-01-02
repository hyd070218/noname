/**
 * @fileoverview 牌局护航 - 点按不串味
 * @description
 * 本体的「确定」「取消」「回合结束」和选项按钮，点下去都是同一句话：把答案写给“当前这件事”，再让牌局继续。
 * 它不看当前这件事是不是真的在等答案。技能一多，动画一段接一段，玩家点到的常常是上一次询问还没收走的按钮：
 * 答案写到了别的事情头上，正在放的动画被提前叫停；动画自己的定时器晚一步到，又把下一次询问叫停，
 * 那次询问没有答案，往下一读就报错，牌局停住。
 *
 * 1. 没有人在等答案时，点到的旧按钮一律不算，顺手收走；
 * 2. 正等着玩家选、答案还没给时，别处来的“继续”一律不理；
 * 3. 点下去的过程中报错，也保证牌局会接着走。
 */
import { lib, game, ui, _status } from "noname";
import { ASKS, report, record } from "./faults.js";

/** 有没有人在等答案。自己接管了「确定」的询问（手气卡、分牌）由它自己判断 */
function isWaiting(event) {
	const { add, replace } = event?.custom ?? {};
	return !!(_status.imchoosing || event?.choosing || add?.confirm || replace?.confirm);
}

const isNode = value => value instanceof HTMLElement;

/** 点到的是上一次询问留下的按钮 */
function isLeftover(node, event) {
	const bar = node.parentNode;
	return !node.isConnected || bar?.classList.contains("closing") || !isWaiting(event);
}

function dropBar(node) {
	const bar = node.parentNode;
	if (bar?.isConnected && !bar.classList.contains("closing")) bar.close?.();
}

/** 点到一半报错：答案已经写好的就继续，没写好的让玩家重新选 */
function settle(event) {
	try {
		if (event.result && _status.paused) {
			game.uncheck();
			game.resume();
		} else if (_status.imchoosing) {
			game.uncheck();
			game.check();
		}
	} catch (error) {
		report("收拾点按时报错", error, { quiet: true });
		if (event.result && _status.paused) {
			_status.imchoosing = false;
			game.resume();
		}
	}
}

function guardClick(name, isStale) {
	const raw = ui.click[name];
	ui.click[name] = function (...args) {
		const event = _status.event;
		if (!_status.connectMode && isStale(this, args[0], event)) return;
		try {
			return raw.apply(this, args);
		} catch (error) {
			report("点按时报错", error, { skill: name, quiet: true });
			settle(event);
		}
	};
}

/** 「确定」「取消」：不带按钮的调用是系统自己点的，照旧 */
function isStaleConfirm(_self, node, event) {
	if (!isNode(node) || !isLeftover(node, event)) return false;
	dropBar(node);
	return true;
}

/** 选项按钮：除了要有人在等，还得是这次给出的选项 */
function isStaleOption(self, _arg, event) {
	if (!isNode(self) || self.link === "ok" || self.link === "cancel" || self.parentNode?.custom) return false;
	const foreign = event?.name === "chooseControl" && event.controls?.length && !event.controls.includes(self.link);
	if (!foreign && !isLeftover(self, event)) return false;
	if (self.parentNode?.classList.contains("control")) dropBar(self);
	return true;
}

/* ---------------- 别处来的“继续” ---------------- */

/** 正要重来一遍的询问：这时的“继续”是它自己要的 */
const jumping = new WeakSet();

/** 技能自己接管了点选，什么时候继续由它说了算 */
const isCustom = ({ custom }) => !!custom?.add?.confirm || Object.keys(custom?.replace ?? {}).length > 0;

const isHeld = event => _status.imchoosing && !_status.auto && !_status.connectMode && !_status.video && ASKS.has(event?.name) && !event.result && !event.finished && !jumping.has(event) && !isCustom(event) && event.isMine();

function guardResume() {
	const proto = lib.element.GameEvent.prototype;
	const { goto, updateStep } = proto;
	proto.goto = function (step) {
		jumping.add(this);
		return goto.call(this, step);
	};
	proto.updateStep = function () {
		jumping.delete(this);
		return updateStep.call(this);
	};
	const raw = game.resume;
	game.resume = function (...args) {
		if (_status.paused && isHeld(_status.event)) {
			record("挡下一次多余的继续", "", _status.event);
			return;
		}
		return raw.apply(this, args);
	};
}

export function setupClickGuard() {
	guardClick("ok", isStaleConfirm);
	guardClick("cancel", isStaleConfirm);
	guardClick("control", isStaleOption);
	guardClick("dialogcontrol", isStaleOption);
	guardResume();
}
