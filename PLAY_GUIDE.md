# 开玩指南：三国杀十周年定制版

## 网页版：手机、iPad、电脑打开就玩（推荐）

网址：**https://hyd070218.github.io/noname/**

不用装任何东西，打开就是大厅。第一次要下载约 50 MB（建议连 Wi-Fi），之后打开几秒就进，没网也能玩。

**放到桌面，像 App 一样全屏玩**

- iPhone / iPad：用 Safari 打开网址 → 点「分享」按钮（方框里一个向上的箭头）→「添加到主屏幕」。以后从桌面图标打开。
- 安卓：装安卓应用最省事，见下面「安卓应用」；也可以用 Chrome 打开网址 → 右上角菜单 →「添加到主屏幕」。
- 电脑：用 Chrome 或 Edge 打开，地址栏右边有个安装图标，点一下；不装也行，收藏网址即可。

手机、平板请横着拿。

**安卓应用**

1. 用手机浏览器打开 https://hyd070218.github.io/noname/sgs.apk ，下载好后点开它安装（不到 1 MB）。
2. 手机提示“不允许安装未知来源的应用”时，点「设置」，打开允许，再返回继续安装。
3. 打开桌面上的「三国杀十周年」。第一次要下载约 50 MB，之后几秒就进，没网也能玩。

应用里的游戏和网页版是同一份，仓库更新后自动变新，安装包不用重装。应用和浏览器各存各的战绩、收藏，互相不通；卸载应用会一起清掉。画面不对劲时，到应用商店把「Android System WebView」更新到最新。

**怎么更新**：什么都不用做。`main` 分支有了新提交（反重力、Codex、Claude 改完合并进来），GitHub 会自动重新打包发布，大约十分钟后，各台设备下次打开就是新版，只下载改过的那几个文件。想看发布到哪一步：仓库的 [Actions](https://github.com/hyd070218/noname/actions) 页，绿勾是发布好了，红叉是失败了（失败时网址上仍是上一版，照样能玩）。

**第一次要打开的两个开关（只做一次）**

1. 打开 https://github.com/hyd070218/noname/actions ，点绿色按钮「I understand my workflows, go ahead and enable them」。没有这个按钮就跳过。
2. 打开 https://github.com/hyd070218/noname/settings/pages ，把「Source」选成「GitHub Actions」。

然后到 Actions 页左侧点「发布网页版」→ 右边「Run workflow」跑第一次，或者等下一次合并。

**要知道的几件事**

- 网址是公开的，知道的人都能打开；里面只有游戏，没有你的账号信息。
- 战绩、收藏、设置存在各自设备的浏览器里，手机和电脑之间不会互相同步；清除浏览器数据会一起清掉。iPhone / iPad 上，Safari 里打开和从桌面图标打开算两份，认准桌面图标就好。
- iPhone / iPad 上背景音乐的大小用机身音量键调（苹果不许网页调），设置里拖到最左可以静音。
- 改了 decadeUI 仓库，要同步进 noname 仓库并合并到 `main` 才会上线（见第四节）。
- 网页版不能在游戏里导入扩展、换素材：把文件放进仓库，合并后自动上线。

## 一、Windows 本地一键开玩

1. 安装两样东西（装一次就行）：
   - [Node.js](https://nodejs.org/) LTS 版（22 或更新），一路“下一步”。
   - 打开 PowerShell，输入 `npm install -g pnpm` 安装 pnpm。
   - 另外需要 [Git](https://git-scm.com/download/win)。
2. 克隆并启动：

   ```powershell
   git clone https://github.com/hyd070218/noname.git
   cd noname
   pnpm install
   pnpm dev
   ```

3. 浏览器会自动打开 `http://127.0.0.1:8081/`（没自动打开就手动访问）。请用 Chrome 或 Edge，暂不支持 Firefox。
4. 第一次打开会弹出 GPL 协议提示，点“确定”。之后直接就是：
   - **十周年主大厅**：看板将（默认武诸葛亮，图鉴里可换；点立绘听台词）、官阶与欢乐豆、四种玩法（斗地主 / 欢乐成双 / 经典身份 / 单挑），底部木纹导航有官阶战绩、武将图鉴、设置；
   - **武将图鉴**照官方「武将」页：左侧魏蜀吴群神冥势力栏，武将卡是官方收藏卡样式；点卡进详情页（圆木框立绘、评价、技能、台词试听、设为看板、单将禁用），点「立即出战」直接用这名武将开一局，按 Esc 回列表；上面有收藏、最近、各系列，右上角能按名字、拼音、技能搜，点武将卡右上角的 ☆ 就收藏；
   - 点模式卡进入牌桌：十周年UI 牌桌 + 右上角记牌器、暂停、托管、倍速、认输、设置、返回大厅，还有龙纹选将、打击特效、技能播报、结算大屏；
   - 「十周年神仙精选」已开启：身份局（默认 8 人军争）、斗地主、欢乐成双(2v2)、单挑的选将框里只有武庙/冥/十周年谋/威/乐系列与标杆神将；
   - 冥赵云已在将池里。
   - 自创武将师勖、威司马炎、武朱元璋、武秦始皇、武汉武帝、武李世民、太清道德天尊在「自由选将」和武将图鉴的「自创」一栏，也会随机发到，电脑也会用。

> `pnpm install` 卡在 Electron 下载时：先执行 `$env:ELECTRON_SKIP_BINARY_DOWNLOAD=1`，再重新 `pnpm install`。浏览器玩不需要 Electron。

### 常用开关

- 关闭/打开神仙将池：「设置 → 模式与数据」里的精选将池总开关。下一局生效。
- 只想在某个模式生效：同一页面里分别勾选“斗地主 / 欢乐成双 / 身份局 / 单挑”。
- 改将池名单：编辑 `apps/core/extension/十周年神仙精选/main/pool.js`，保存后刷新网页。
- 切模式：在大厅点模式卡即可。斗地主卡上可选底分场（新手/精英/大师）和玩法（休闲 / 欢乐抢地主 / 智斗叫分；想要官方那种抢地主界面，选「欢乐」或「智斗」），身份卡上可选八人或五人。
- 欢乐豆、官阶、段位只存在本机浏览器里，是单机娱乐用的，和任何官方账号无关；「官阶战绩」右上角的「清空战绩」可以重来。

### 牌桌操作一览

- **不知道出什么**：点「提示」（或按 H），会替你选好牌和目标，但不打出，确认后再点「确定」；再点一次换一个主意。
- **手气卡**：身份局、斗地主开局手牌不好可以整手换一次，在「设置 → 模式与数据 → 手气卡」里能改成两次或关掉。
- **看牌**：鼠标划过手牌，两侧的牌像水波一样一张张让开，露出完整牌面；停一小会儿会浮出放大的牌和完整说明。触屏上按住一张牌半秒就能看，松手收起。
- **选牌**：点一下才提起，再点一下放回；直接点另一张能用的牌可以换选。
- **出牌**：选好牌和目标点「确定」。也可以把牌拖到目标身上松手，指着谁就打给谁；没指到人就松手，牌会留在提起的位置，再点人即可；拖回手牌算放弃。不需要选目标的牌，拖到桌面松手或双击就出。
- **发动技能**：点亮着的技能键，提示条会一步步写明选几张牌、选谁。提着牌、开着别的技能时也能直接点另一个技能换过去，再点一次就取消。点了没发动的，会弹出说明并写明原因。
- **整理**：横着拖动调整顺序，或点「整理」按钮。弃牌时横着滑过几张就连选几张。
- **快捷键**：空格或回车 = 确定；H = 提示；Esc 或在牌桌、弹窗的空白处点右键 = 收回选择（不会误结束回合），没有东西可收回时 Esc = 暂停 / 继续；数字键 1～9、0 = 第几张手牌或第几个选项。
- **弹窗里选牌、选项**：点一下选中，点另一个直接换；双击等于选中并确定；数字键选第几项。要选几个时，点错了再点一下，只收回这一个。鼠标指着哪张牌，弹窗最下面就写哪张的说明，写不下时右键看全文。弹窗挡住了想看的武将，按住标题或空白处把它拖开就行。
- **观星、分牌**：把牌拖到想放的位置或另一个区域，亮起来的地方就是会放到的地方；也可以先点一张，再点另一张交换。
- **看武将**：鼠标停在武将上半秒，出来一张资料卡，写着距离、够不够得着、攻击范围、手牌、技能、标记和装备。右键、双击或在触屏上长按武将可以细看：牌局暂停，多了立绘、收藏、台词试听，点外面收起。
- **嫌别人慢**：点右上角「倍速」，再点恢复。自己阵亡后底下有「倍速观战 / 再来一局 / 返回大厅」。
- **一对一单挑**：大厅底部最右边的「单挑」。「随机对手」由系统抽一名武将应战；「指定对手」先选自己的，再替对手选，想看谁打谁都行。旁边还能选「先后随机」「我先手」「我后手」，选过会记住；先手第一回合少摸一张牌，开场会写清楚谁先。打完点「原班再战」，双方武将都不换。
- **同一名武将再来一局**：结算大屏点「同将再战」。
- **谁在行动**：武将牌亮黄绿光的就是正在行动或正在想的人，卡面下方写着他在想什么；左下角的数字是手牌数，变红说明比体力多、弃牌阶段要弃。
- **屏幕大小**：界面会跟着窗口一起放大缩小，建议按 F11 全屏玩。嫌大嫌小在「设置 → 声音画面 → 界面缩放」里调。
- 手牌的牌面、卡背和牌桌背景在「设置 → 桌面外观」里换，点哪张换哪张；出牌节奏、自动确认、双击出牌、自动整理手牌在「设置 → 对局操作」。

### 十周年体验增强（大厅、界面、特效与流畅度）

十周年UI 里加了一个「十周年体验增强」分组，平时用不到。要用时打开「设置」，连点五下左下角的「十周年定制版」，进本体菜单的 扩展 → 十周年UI，拉到最下面：

- **第一次打开会自动应用十周年官方体验预设**：关闭「幻影出牌」拖尾（实测最大的卡顿来源）、十周年暗金对话框、全屏暗金菜单、米黄云纹牌桌背景（和官方牌桌一样的浅色石桌）。之后你自己改的设置不会被覆盖；想恢复就点「一键恢复十周年官方体验预设」。
- **十周年界面润色**（默认开）：顶栏按钮、对话框标题、结算表格换成十周年暗金配色。
- **显示帧率**（默认关）：牌桌顶部显示 FPS 和卡顿帧数，觉得卡的时候打开看看。
- **官方牌桌风格**（默认开）：对照官方十周年牌桌——按钮上方一条深色出牌提示条、紧贴其下的倒计时细条、浅棕六角「确定 / 取消 / 回合结束」按钮、技能播报，界面字体换成可商用的开源字体（思源宋体 + 马善政毛笔楷书）。想换背景：「设置 → 桌面外观」，点哪张换哪张。
- **十周年主大厅 / 局内十周年 HUD / 龙纹选将弹窗 / 战绩结算大屏 / 界面与打击音效**（默认都开）：不喜欢哪个就单独关掉，关掉后恢复原版样子。
- **打击特效强度**：关闭 / 简约 / 标准（默认）/ 华丽。电脑偏旧就选“简约”或“关闭”。
- 仍然觉得卡：同一菜单里关掉「动态皮肤」「击杀特效」，或在 选项 → 通用 打开「流畅模式」。

## 二、放入高清立绘与语音

所有素材都放在扩展目录里，不用动本体。

| 想替换的内容 | 放到哪里 | 文件名 |
| --- | --- | --- |
| 冥赵云立绘 | `apps/core/extension/十周年神仙精选/image/character/` | `ming_zhaoyun.jpg` |
| 冥赵云技能语音 | `apps/core/extension/十周年神仙精选/audio/skill/` | `mzy_chengpo1.mp3`、`mzy_chengpo2.mp3`、`mzy_mingxi1.mp3`、`mzy_mingxi2.mp3`、`mzy_anji1.mp3`、`mzy_anji2.mp3` |
| 冥赵云阵亡语音 | `apps/core/extension/十周年神仙精选/audio/die/` | `ming_zhaoyun.mp3` |
| 本体任意武将原画 | `apps/core/image/character/` | `<武将ID>.jpg`（ID 见 `CLAUDE.md` 清单） |
| 本体任意武将语音 | `apps/core/audio/skill/`、`apps/core/audio/die/` | `<技能ID>1.mp3`、`<武将ID>.mp3` |
| 十周年UI 露头头像 / 大立绘 | `apps/core/extension/十周年UI/image/character/dcloutou/`、`.../lihui/` | 同武将 ID，详见该目录 `docs/outcrop-avatar-api.md` |
| 十周年UI 动态皮肤（Spine） | `apps/core/extension/十周年UI/assets/dynamic/` | 见 `docs/dynamic-skin-api.md` |

说明：

- 冥赵云目前用神赵云的立绘和语音占位，直接覆盖同名文件即可。语音台词文字在 `character/ming_zhaoyun.js` 末尾，可一起改。
- 立绘建议 jpg、竖版；语音用 mp3。覆盖后按 Ctrl+F5 强制刷新。
- 十周年UI 的露头、立绘、动皮目录已设置为不入 Git，放大文件不会把仓库撑爆。

## 三、部署到自己的 Linux VPS（可选）

网页版已经放在 GitHub 上免费托管，一般用不到自己的服务器。想放到自己的域名下，用的是同一份产物 `dist-web/`（`dist/` 需要本地文件服务配合，直接放到 Nginx 上打不开）。以 Ubuntu 为例：

```bash
# 1. 安装 Node 22、pnpm，和压缩素材用的工具
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx git jpegoptim ffmpeg fonttools python3-brotli
sudo npm install -g pnpm

# 2. 拉代码并构建
git clone https://github.com/hyd070218/noname.git
cd noname
ELECTRON_SKIP_BINARY_DOWNLOAD=1 pnpm install
pnpm build                              # 产物在 dist/（约 1.5 GB）
node scripts/custom/web/build.mjs       # 加工成网页版 dist-web/（约 0.8 GB，第一次压缩素材要几分钟）

# 3. 放到网站目录
sudo mkdir -p /var/www/sgs
sudo rsync -a --delete dist-web/ /var/www/sgs/
```

Nginx 站点配置 `/etc/nginx/sites-available/sgs`：

```nginx
server {
    listen 80;
    server_name 你的域名;
    root /var/www/sgs;
    index index.html;

    # 自己玩可以加个密码：sudo apt install apache2-utils && sudo htpasswd -c /etc/nginx/.sgs_passwd 用户名
    # auth_basic "SGS";
    # auth_basic_user_file /etc/nginx/.sgs_passwd;

    gzip on;
    gzip_types text/css application/javascript application/json application/manifest+json;

    location / {
        try_files $uri $uri/ =404;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/sgs /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx    # 换成 HTTPS
```

注意：

- 要用 HTTPS。只有 http 时也能玩，但浏览器不许缓存到本机：每次打开都要重新下载，断网打不开，也不能添加到桌面全屏。
- 不要把 `pnpm serve`（本地文件服务，端口 8089）直接暴露到公网。它带有写文件、删文件的接口，只适合本机使用。
- 更新版本：`git pull && pnpm install && pnpm build && node scripts/custom/web/build.mjs && sudo rsync -a --delete dist-web/ /var/www/sgs/`。

## 四、以后怎么拉取原作者的更新

定制内容都放在独立的扩展目录和新增文件里，拉原作者的更新基本不会冲突。最简单的做法：

1. 在 GitHub 上分别打开你的 `noname` 和 `decadeUI` 仓库，点「Sync fork → Update branch」。
2. 本地更新：

   ```powershell
   cd noname;   git pull
   cd ..\decadeUI; git pull
   cd ..\noname
   node scripts/custom/sync-decadeui.mjs ..\decadeUI   # 把最新的十周年UI 同步进来
   pnpm install
   pnpm dev
   ```

   （`decadeUI` 要和 `noname` 放在同一个文件夹下；第一次用先 `git clone https://github.com/hyd070218/decadeUI.git`。）

万一 GitHub 提示有冲突，或想了解原理，看 `CLAUDE.md` 第 6 节「上游同步与合并策略」。
