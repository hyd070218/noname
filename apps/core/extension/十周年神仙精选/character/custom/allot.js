/**
 * 【太康】【洪武】共用的“分配标记”面板
 *
 * 两个技能都是“消耗任意枚标记，选择任意项效果”。面板里每个效果一行，点 + 就多选一次（花 cost 枚标记），
 * 选了几次，这个效果里的 X 就是几。
 */
import { game, ui, get, _status } from "noname";

const STYLE_ID = "zc-allot-style";
const CSS = `
.zc-allot-layer { position: absolute; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; animation: zc-allot-in .18s ease-out; }
.zc-allot-layer::before { content: ""; position: absolute; inset: -200px 0; z-index: -1; background: radial-gradient(ellipse at center, rgba(12,7,4,.45), rgba(6,3,2,.82)); }
@keyframes zc-allot-in { from { opacity: 0; } }
.zc-allot-layer :is(div, span, b, i, button, p) { position: static; transition: none; animation: none; box-sizing: border-box; font-style: normal; }
.zc-allot { display: flex; flex-direction: column; width: min(880px, 94%); max-height: 94%; border-radius: 10px; color: #f4e6c4; border: 2px solid #b98a3e; outline: 1px solid rgba(255,224,150,.35); outline-offset: -7px; box-shadow: 0 18px 50px rgba(0,0,0,.75), inset 0 0 60px rgba(0,0,0,.55); background: linear-gradient(160deg, var(--zc-a), var(--zc-b)); font-family: var(--plus-serif, "Noto Serif SC", serif); text-shadow: 0 1px 2px rgba(0,0,0,.8); overflow: hidden; }
.zc-allot[data-kind="jin"] { --zc-a: #47221f; --zc-b: #1c0d10; --zc-c: #d9534a; }
.zc-allot[data-kind="ming"] { --zc-a: #5a2a0c; --zc-b: #1f0d05; --zc-c: #f0a52c; }
.zc-allot-head { display: flex; align-items: baseline; gap: 14px; padding: 14px 24px 8px; }
.zc-allot-title { font-size: 27px; line-height: 32px; letter-spacing: 4px; color: #ffe3a0; font-family: var(--plus-brush, var(--plus-serif, serif)); }
.zc-allot-hint { flex: 1; font-size: 14px; line-height: 20px; color: #d6bf93; text-align: left; }
.zc-allot-left { font-size: 15px; line-height: 20px; white-space: nowrap; }
.zc-allot-left b { font-size: 22px; color: #ffd66e; margin: 0 3px; }
.zc-allot-rows { flex: 1; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 6px 20px 10px; }
.zc-allot-row { display: flex; align-items: center; gap: 10px; min-height: 62px; padding: 7px 8px 7px 12px; border-radius: 7px; border: 1px solid rgba(214,170,92,.32); background: rgba(0,0,0,.3); text-align: left; }
.zc-allot-row.on { border-color: #ffd66e; background: linear-gradient(90deg, color-mix(in srgb, var(--zc-c) 34%, transparent), rgba(0,0,0,.28)); box-shadow: 0 0 12px color-mix(in srgb, var(--zc-c) 45%, transparent); }
.zc-allot-text { flex: 1; min-width: 0; }
.zc-allot-text b { display: block; font-size: 16px; line-height: 20px; color: #ffe3a0; }
.zc-allot-text b i { margin-left: 8px; font-size: 13px; font-weight: normal; color: #ffb25e; }
.zc-allot-text span { display: block; margin-top: 2px; font-size: 13px; line-height: 17px; color: #e4d3ae; }
.zc-allot-text em { font-style: normal; color: #ffd66e; font-weight: bold; }
.zc-allot-step { display: flex; align-items: center; gap: 4px; }
.zc-allot-num { width: 30px; text-align: center; font-size: 20px; line-height: 32px; font-weight: bold; }
.zc-allot button[hidden] { display: block; visibility: hidden; }
.zc-allot button { cursor: pointer; font-family: inherit; color: #fff1cf; border: 1px solid #c79a4b; background: linear-gradient(#7a4a22, #42220d); border-radius: 6px; padding: 0; text-shadow: inherit; touch-action: manipulation; }
.zc-allot button:not(:disabled):hover { filter: brightness(1.2); }
.zc-allot button:not(:disabled):active { transform: scale(.94); }
.zc-allot button:disabled { opacity: .32; cursor: default; }
.zc-allot-step button { width: 34px; height: 34px; font-size: 20px; line-height: 30px; }
.zc-allot-step button.all { font-size: 14px; }
.zc-allot-foot { display: flex; justify-content: center; gap: 26px; padding: 8px 0 16px; }
.zc-allot-foot button { width: 148px; height: 40px; font-size: 18px; letter-spacing: 3px; }
.zc-allot-foot button.go { background: linear-gradient(var(--zc-c), #6d1c12); border-color: #ffe3a0; }
@media (max-height: 420px) {
	.zc-allot { max-height: 98%; }
	.zc-allot-head { padding-top: 10px; }
	.zc-allot-foot { padding-bottom: 10px; }
	.zc-allot-step { gap: 7px; }
	.zc-allot-step button { width: 42px; height: 42px; line-height: 38px; }
	.zc-allot-foot button { width: 170px; height: 46px; }
}
`;

function installStyle() {
	if (document.getElementById(STYLE_ID)) {
		return;
	}
	const style = document.createElement("style");
	style.id = STYLE_ID;
	style.textContent = CSS;
	document.head.appendChild(style);
}

const make = (tag, className, parent, html) => {
	const node = document.createElement(tag);
	if (className) {
		node.className = className;
	}
	if (html !== undefined) {
		node.innerHTML = html;
	}
	parent?.appendChild(node);
	return node;
};

/** 这样分一共要花几枚标记 */
export const costOf = (effects, counts) => counts.reduce((sum, num, index) => sum + num * effects[index].cost, 0);

/**
 * 玩家自己分配
 * @returns {Promise<number[] | null>} 每个效果选了几次；null 表示不发动
 */
function openPanel(event) {
	installStyle();
	const { effects, marks, title, hint, kind, markName } = event;
	const counts = effects.map(() => 0);
	const used = () => costOf(effects, counts);

	const layer = make("div", "zc-allot-layer", ui.window);
	const box = make("div", "zc-allot", layer);
	box.dataset.kind = kind;
	const head = make("div", "zc-allot-head", box);
	make("span", "zc-allot-title", head, title);
	make("span", "zc-allot-hint", head, hint);
	const left = make("span", "zc-allot-left", head);
	const rows = make("div", "zc-allot-rows", box);

	const refresh = [];
	const update = () => {
		const rest = marks - used();
		left.innerHTML = `还剩<b>${rest}</b>枚“${markName}”`;
		for (const fn of refresh) {
			fn(rest);
		}
		go.disabled = !used();
	};
	effects.forEach((effect, index) => {
		const { cost, max = Infinity } = effect;
		const row = make("div", "zc-allot-row", rows);
		const text = make("div", "zc-allot-text", row);
		make("b", "", text, `${effect.name}<i>${max > 1 ? "每次" : "限一次 "}${cost}枚</i>`);
		const info = make("span", "", text);
		const step = make("div", "zc-allot-step", row);
		const less = make("button", "", step, "－");
		const num = make("span", "zc-allot-num", step);
		const more = make("button", "", step, "＋");
		const all = make("button", "all", step, "全");
		all.title = "剩下的都花在这一项";
		all.hidden = max === 1;
		const add = amount => () => {
			counts[index] = Math.max(0, Math.min(max, counts[index] + Math.min(amount, Math.floor((marks - used()) / cost))));
			update();
		};
		less.onclick = add(-1);
		more.onclick = add(1);
		all.onclick = add(Infinity);
		refresh.push(rest => {
			const x = counts[index];
			row.classList.toggle("on", x > 0);
			num.textContent = x;
			info.innerHTML = effect.text(x ? `<em>${x}</em>` : "X", x);
			less.disabled = !x;
			more.disabled = all.disabled = rest < cost || x >= max;
		});
	});
	const foot = make("div", "zc-allot-foot", box);
	const back = make("button", "", foot, "取消");
	const go = make("button", "go", foot, "发动");
	update();

	return new Promise(resolve => {
		const close = result => {
			layer.remove();
			_status.imchoosing = false;
			resolve(result);
		};
		back.onclick = () => close(null);
		go.onclick = () => close(counts);
		event.switchToAuto = () => close(event.ai(marks));
		_status.imchoosing = true;
	});
}

/**
 * 分配标记
 * @param {Player} chooser - 谁来选
 * @param {object} options
 * @param {{ name: string, cost: number, max?: number, text: (x: string, num: number) => string }[]} options.effects - cost 是选一次花几枚
 * @param {number} options.marks - 手上有几枚
 * @param {string} options.title
 * @param {string} options.hint
 * @param {string} options.markName
 * @param {"jin" | "ming"} options.kind - 配色
 * @param {(marks: number) => number[] | null} options.ai - 电脑怎么分
 * @returns {Promise<number[] | null>}
 */
export async function chooseAllotment(chooser, options) {
	const next = game.createEvent("zcAllot", false);
	next.player = chooser;
	Object.assign(next, options);
	next.setContent(async event => {
		const manual = event.isMine() && !_status.auto && !_status.connectMode;
		event.result = { counts: manual ? await openPanel(event) : event.ai(event.marks) };
	});
	const { counts } = await next.forResult();
	const cost = counts ? costOf(options.effects, counts) : 0;
	return cost > 0 && cost <= options.marks ? counts : null;
}

/**
 * 选目标，最多 num 名；人数不足就全选
 * @param {Player} chooser
 * @param {string} prompt
 * @param {number} num
 * @param {(target: Player) => boolean} filter
 * @param {(target: Player) => number} [check] - 电脑给目标打的分，默认挑敌人
 */
export async function chooseVictims(chooser, prompt, num, filter, check) {
	const options = game.filterPlayer(filter);
	if (!options.length) {
		return [];
	}
	const result = await chooser
		.chooseTarget({
			prompt,
			selectTarget: [1, Math.min(num, options.length)],
			filterTarget(card, player, target) {
				return get.event().options.includes(target);
			},
		})
		.set("options", options)
		.set("ai", check ?? (target => -get.attitude(get.player(), target)))
		.forResult();
	return result.bool ? result.targets.sortBySeat(_status.currentPhase || chooser) : [];
}
