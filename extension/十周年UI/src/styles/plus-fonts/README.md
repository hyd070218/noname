# 定制层字体（十周年体验增强）

这里的两个字体文件供 `src/styles/plus-theme.css` 的 `@font-face` 使用，用来让大厅、牌桌提示条、按钮、技能名弹字的字体更接近官方十周年的质感。两个都是 **SIL Open Font License 1.1** 授权的开源字体，可免费商用、可随软件一起分发；许可证全文与版权声明见同目录的 `OFL-*.txt`。

| 文件                 | CSS 字体名                         | 来源                                                                            | 用途                                     |
| -------------------- | ---------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------- |
| `PlusSerif-SC.woff2` | `PlusSerif`（变量 `--plus-serif`） | 思源宋体 / Noto Serif SC（Google Fonts `ofl/notoserifsc`），固定为 SemiBold 600 | 正文、按钮、提示条、对话框标题           |
| `PlusBrush-SC.woff2` | `PlusBrush`（变量 `--plus-brush`） | 马善政毛笔楷书 / Ma Shan Zheng（Google Fonts `ofl/mashanzheng`）                | 大厅标题、技能名弹字、看板将名、特效大字 |

## 子集化方式

原字体每个都有十几 MB，这里只保留游戏里会用到的字：

- `PlusSerif-SC`：GB2312 全部 6763 个汉字 + 常用标点，以及本体武将/卡牌/定制层文本里出现的字，共约 7800 字；
- `PlusBrush-SC`：GB2312 一级常用字 3755 个 + 武将名、技能名、卡牌名等短词里出现的字，共约 4700 字。

用 [fonttools](https://github.com/fonttools/fonttools) 完成（`varLib.instancer` 把可变字重固定到 600，再 `pyftsubset --flavor=woff2 --layout-features='*'`）。子集里没有的生僻字会自动回落到系统字体（宋体/楷体），不会显示成方块。

子集化属于 OFL 允许的“修改版本”，两个字体均未声明保留字体名（Reserved Font Name），所以以新文件名分发并附带原许可证即可。

## 想换字体

把新的 woff2 放进来，改 `src/styles/plus-theme.css` 开头两段 `@font-face` 的 `url(...)` 即可；或者只改 `:root` 里的 `--plus-serif` / `--plus-brush`，把自己电脑上已安装的字体名放在最前面。
