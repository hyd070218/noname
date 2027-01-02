/**
 * @fileoverview 手牌运动 - 临界阻尼弹簧
 * @description
 * 每张手牌的水平/纵向位置都由一条“解析解”弹簧轨迹描述：位置和速度随时可以精确算出来，不需要逐帧积分。
 * 目标改变时，从当前位置 + 当前速度接着走，所以鼠标在牌面上来回快速扫动也不会顿挫、回弹或跳变。
 * 轨迹采样成关键帧交给 Web Animations（transform 由合成线程播放），主线程忙着结算 / AI 思考时手牌照样顺滑。
 */

/** 关键帧采样步长（毫秒），约等于 60Hz 一帧 */
const STEP = 1000 / 60;
/** 与目标的距离小于这个值就算到位（像素） */
const EPSILON = 0.35;
/** 单段轨迹最长时间（毫秒），兜底防止异常参数产生超长动画 */
const MAX_MS = 900;

/** 动画时间轴时间，与 Animation.startTime 同一把钟 */
export const clock = () => Number(document.timeline?.currentTime ?? performance.now());

/**
 * 临界阻尼弹簧：x(t) = T + (A + B·t)·e^(-ω·t)
 * @param {number} x0 - 起点
 * @param {number} v0 - 初速度（像素/秒）
 * @param {number} target - 目标
 * @param {number} omega - 角频率，越大越干脆
 * @param {number} sec - 经过的秒数
 * @returns {[number, number]} [位置, 速度]
 */
export function springAt(x0, v0, target, omega, sec) {
	const a = x0 - target;
	const b = v0 + omega * a;
	const e = Math.exp(-omega * sec);
	const p = a + b * sec;
	return [target + p * e, (b - omega * p) * e];
}

/**
 * 把初速度限制在“临界阻尼下不会越过目标”的范围内
 * @param {number} a - 起点相对目标的位移
 * @param {number} v - 初速度
 * @param {number} omega
 */
const damp = (a, v, omega) => (a > 0 ? Math.max(v, -omega * a) : a < 0 ? Math.min(v, -omega * a) : 0);

/**
 * 一张牌的运动轨迹。segs 按开始时间排列，每段是一次“改目标”；
 * 段可以排在将来（涟漪由近及远依次出发），在它开始之前牌继续沿上一段运动。
 */
export class Track {
	constructor(x, y) {
		/** @type {{ at: number, x: number, y: number, vx: number, vy: number, tx: number, ty: number, w: number }[]} */
		this.segs = [{ at: -Infinity, x, y, vx: 0, vy: 0, tx: x, ty: y, w: 20 }];
		this.anim = null;
		/** 选中上提：当前状态与切换时刻，用来估算出牌瞬间的真实高度 */
		this.lifted = false;
		this.liftAt = -Infinity;
	}

	get target() {
		const last = this.segs[this.segs.length - 1];
		return { x: last.tx, y: last.ty };
	}

	/** 某一时刻的位置与速度 */
	at(time) {
		let seg = this.segs[0];
		for (const s of this.segs) {
			if (s.at <= time) seg = s;
			else break;
		}
		if (seg.at === -Infinity) return { x: seg.x, y: seg.y, vx: 0, vy: 0 };
		const sec = Math.max(0, time - seg.at) / 1000;
		const [x, vx] = springAt(seg.x, seg.vx, seg.tx, seg.w, sec);
		const [y, vy] = springAt(seg.y, seg.vy, seg.ty, seg.w, sec);
		return { x, y, vx, vy };
	}

	/** 直接放到某处（拖拽跟手、窗口缩放时使用） */
	jump(x, y, vx = 0, vy = 0, time = clock()) {
		this.segs = [{ at: time, x, y, vx, vy, tx: x, ty: y, w: 60 }];
	}

	/**
	 * 改目标
	 * @param {number} tx
	 * @param {number} ty
	 * @param {number} omega
	 * @param {number} now
	 * @param {number} delay - 多少毫秒后才出发
	 * @returns {boolean} 目标是否真的变了
	 */
	aim(tx, ty, omega, now, delay = 0) {
		const last = this.segs[this.segs.length - 1];
		if (Math.abs(last.tx - tx) < 0.5 && Math.abs(last.ty - ty) < 0.5) return false;
		const start = now + delay;
		const p = this.at(start);
		// 速度接着上一段走，但不允许快到冲过头再弹回来：纸牌是有分量的，只会稳稳停住
		p.vx = damp(p.x - tx, p.vx, omega);
		p.vy = damp(p.y - ty, p.vy, omega);
		// 丢掉比新段更晚出发的旧计划，以及早已被取代的历史段
		this.segs = this.segs.filter(s => s.at < start);
		while (this.segs.length > 1 && this.segs[1].at <= now) this.segs.shift();
		this.segs.push({ at: start, x: p.x, y: p.y, vx: p.vx, vy: p.vy, tx, ty, w: omega });
		return true;
	}

	/** 从 now 开始到静止为止的采样点；已经静止时返回 null */
	frames(now) {
		const last = this.segs[this.segs.length - 1];
		const points = [];
		for (let i = 0, t = 0; t <= MAX_MS; i++, t = i * STEP) {
			const p = this.at(now + t);
			points.push(p);
			if (now + t < last.at) continue;
			const moving = Math.abs(p.x - last.tx) > EPSILON || Math.abs(p.y - last.ty) > EPSILON || Math.abs(p.vx) > 14 || Math.abs(p.vy) > 14;
			if (!moving) break;
		}
		if (points.length < 2) return null;
		const end = points[points.length - 1];
		end.x = last.tx;
		end.y = last.ty;
		return points;
	}
}

/** 采样步长，供调用方换算动画时长 */
export const FRAME_MS = STEP;
