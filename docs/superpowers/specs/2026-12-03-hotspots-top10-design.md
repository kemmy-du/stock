# 热点题材前 10 页设计（hotspots.html）

日期：2026-12-03
状态：已确认，待实施

## 1. 目标

新增一个「热点题材」菜单页，每天收盘后自动产出一张与用户提供的同花顺截图同构的表：**方向 | 地位（龙头/助攻/卡位/跟风）| 名称**，并给每个方向配一句话点评。

已确认的决策：

1. 内容形态 = 表格 + 每方向一句话点评。
2. 调度 = **照财报页那套走 GitHub Actions workflow**（Actions 出表 + 模板点评并发布），再由本机 Qoder 定时任务补模型点评。点评环节失败不影响当天有表。
3. 四档地位 = **脚本规则定档**，模型不参与分档。
4. 前 10 方向 = **综合分**排序（涨停家数为主权重）。
5. 快照留存 = 最近 **10 个交易日**，页面可切日期。
6. 归并逻辑与点评数字校验闸门 = 已确认采纳（这两项是设计里新增、原需求没有的）。

非目标（YAGNI）：

- 不做题材历史轮动图、不做个股多点位回溯，只做当日表 + 按日切换。
- 不做人工编辑入口，清单和分级全部来自接口与规则。
- 不把 ETF、港股、可转债纳入（涨停池本身只覆盖 A 股）。
- 不改动财报页、雷达、市场概览的任何行为。

## 2. 数据来源（2026-12-03 本机与 Actions 双侧实测）

| 用途 | 接口 | 关键字段 |
|---|---|---|
| 概念板块榜 | `push2.eastmoney.com/api/qt/clist/get?fs=m:90+t:3+f:!50&fid=f3` | `f12` 板块代码 BKxxxx、`f14` 板块名、`f3` 当日涨幅%、`f104` 上涨家数、`f105` 下跌家数、`f128`/`f140` 领涨股 |
| 板块成分股 | 同域，`fs=b:BK0995+f:!50` | `f12` 代码、`f14` 名称、`f3` 涨幅%、`f10` 量比、`f20` 总市值 |
| 涨停池 | `push2ex.eastmoney.com/getTopicZTPool?dpt=wz.ztzt&date=YYYYMMDD` | `c` 代码、`n` 名称、`zdp` 涨幅%、`lbc` 连板数、`fbt`/`lbt` 首末封板时间、`fund` 封单额（元）、`zbc` 炸板次数、`ltsz` 流通市值、`hs` 换手、`zttj.days`/`zttj.ct` = N 天 M 板、`qdate` 数据日期、`tc` 总数 |
| 交易日判定 | `push2his.eastmoney.com/api/qt/stock/kline/get?secid=1.000001&klt=101&lmt=4` | 上证指数最近几根日 K 的日期，最后一根即最近交易日 |

实测结论：

- 概念板块共 562 个，`m:90 t:3` 天然只含**题材**板块，不含行业（`t:2`）与地域（`t:1`）。
- 涨停池 2026-12-02 共 85 只，字段完整。截图中的常山北明（`lbc=5`、`fbt=92500`、`fund≈12.7亿`）、荣联科技、直真科技、黑芝麻（3 板）均可对上，说明该表本就是这两套数据的拼接结果，可复现。
- 涨停池的 `hybk` 是**行业**（IT服务Ⅱ、休闲食品），不是题材，**不得**用它做分组，必须走「板块成分股 ∩ 涨停池」。
- 收盘前请求 `date=当天` 会回落到上一交易日（实测 00:24 请求 20261203 返回 `qdate=20261202`），因此脚本必须校验 `qdate`。
- 三个接口在本机 IPv4 下均可达；`em_source.py` 已有强制 IPv4 与 UA/Referer 处理，新脚本复用同一套 `_get_json`。

**GitHub Actions 侧可达性（2026-12-03 用一次性探针 workflow 实测，run `46927328864`，探针文件已删除）：**

| 接口 | Actions 结果 |
|---|---|
| `push2` 概念板块榜 | ✅ `rc=0 total=562`，样本 `BK0995 华为昇腾 +6.84%` |
| `push2` 板块成分股 | ✅ `rc=0 total=71` |
| `push2ex` 涨停池 | ✅ `qdate=20261202 tc=85` |
| `datacenter-web` F10 财报 | ❌ `rc=None rows=0`（财报页空快照事故的同一病根） |

结论：本页主链路**不依赖 F10**，可以完全放在 Actions 上跑，与财报页 `.github/workflows/financials.yml` 同构，不受本机开机状态影响。

**时区坑：** Actions runner 的系统时区是 UTC，`datetime.date.today()` 在 15:30（北京时间）触发时恰好与北京同日，但脚本仍必须显式用 `zoneinfo.ZoneInfo("Asia/Shanghai")` 取「今天」，不得依赖 runner 本地时间；交易日历与 `qdate` 比较一律用北京日期。

## 3. 方向选取

1. 取概念板块按涨幅降序的**前 40 个**作为候选池（`pn=1&pz=500` 分页取全量再本地排序，不依赖接口排序稳定性）。
2. 逐个拉成分股，与涨停池求交，得到每个板块的涨停成员集合 `R`。
3. **剔除 `|R| < 3` 的板块**：1–2 只票动撑不出跟风梯队，属于窄题材。
4. **归并**（按综合分降序贪心，先出现者为主，后续命中条件的并入它）：
   - 触发条件 A：两个板块的涨停成员 Jaccard 相似度 ≥ 0.5；
   - 触发条件 B：两个板块名前 2 个字相同（如「华为昇腾 / 华为欧拉 / 华为鲲鹏」共享「华为」）；板块名不足 2 字时该条件恒不成立，只走条件 A；
   - 命名：组内涨停家数最多的板块名；若组内 ≥ 3 个板块且都共享同一前 2 字，命名为「前 2 字 + 系」（例：华为系）；
   - 成员：合并后 `R` 取并集，同一只票只保留一份（按代码去重）。
5. **综合分** `score = |R| × 3 + 板块涨幅 × 1 + 组内最高连板数 × 2`。板块涨幅取组内最高值。
6. 按 `score` 降序取**前 10** 个方向。当日涨停总数偏少导致不足 10 个时，输出实际条数，不硬凑。

## 4. 四档分级规则

记 `R` = 该方向的涨停成员，`U` = 该方向成分股中**未涨停但大涨**的股票（主板涨幅 ≥ 9.8%，创业板/科创板 ≥ 19.8%，北交所 ≥ 29.8%；用阈值而非恰好等于涨停价，是为了容忍接口小数位）。

按顺序分配，每档分配后从池中移除已分配股票：

1. **龙头**（1 只）：`R` 中按 `lbc` 降序 → `fbt` 升序 → `fund` 降序，取第一。
2. **助攻**（≤ 3 只）：`R` 剩余中满足 `lbc ≥ 2`，或 `lbc == 1` 且 `fund` 在 `R` 剩余中排名前 2；按 `lbc` 降序 → `fund` 降序取前 3。
3. **卡位**（≤ 3 只）：`R` 剩余中 `lbc == 1` 且 `ltsz` 在**该方向全部涨停成员 `R`（含已分配的龙头/助攻）**中排名前 3（大市值首板补涨、占住关键位置）；按 `ltsz` 降序取前 3。
4. **跟风**（≤ 6 只）：`R` 剩余按 `zdp` 降序，接 `U` 按 `zdp` 降序，合计取前 6；`U` 只允许进这一档。超出 6 只的部分折叠为「等 N 只」，`N` 为被折叠的真实数量。

每只股票随档位带上客观依据串：`{lbc}板 / {fbt 转 HH:MM}封 / 封单{fund/1e8 保留 1 位}亿`；`U` 档用 `+{zdp}% / 未涨停`。页面上直接可见，便于人工验证规则没有抽风。

## 5. 点评生成与数字校验闸门

`build_hotspots.py` 先按模板生成点评并写入 `comment`，保证即使模型环节整体失败，页面也有一句完全由数据构成的话：

> `{龙头名} {lbc} 板领涨，板块上涨 {f104} 家、涨停 {R 数} 家，封单 {龙头 fund} 亿`

模型点评走**覆盖 + 校验**，不允许模型直接改主快照：

1. Agent 只写 `data/hotspots/comments-<date>.json`，形如 `{"华为系": "一句话", ...}`，每句 ≤ 40 字。
2. `scripts/apply_hotspot_comments.py` 逐条校验：用正则抽出点评里所有 `\d+(\.\d+)?`，每个数字必须命中该方向的**允许数字集合**才放行。允许集合由脚本从源数据构造，包含：涨停家数、各股连板数、`zttj.days`/`zttj.ct`、封单额（元与亿两种量纲、含 1 位小数舍入）、涨幅、流通市值与总市值（亿，1 位小数）、首末封板时间（`HHMM`、`HH:MM`、分钟数）、方向序号 1–10、日期分量（`2026`/`12`/`03`/`1203`/`20261203`）、全市场涨停总数与最高连板数。
3. 任一数字不命中 → **拒绝覆盖该方向**，保留模板点评，并把原因写入该方向的 `comment_note` 字段，页面上不显示、仅供排查。
4. 校验只针对数字。文字部分（题材名、股票名）另做一道包含性检查：点评里出现的股票名必须属于该方向成员，否则同样拒绝——防止把别的题材的票写成这个方向的龙头。

已知代价：允许集合是穷举构造的，模型写「近 3 个月」这类源数据里不存在的时间跨度会被误拒并退回模板点评。这是刻意的取舍——宁可退回一句朴素但真实的话，也不放过一个编造的数字。

## 6. 数据产物

```
data/hotspots.json                 # 索引：latest + 最近 10 个交易日的日期列表
data/hotspots/2026-12-03.json      # 单日快照，约 30–60 KB
data/hotspots/comments-2026-12-03.json  # 模型点评输入，校验通过后可清理
```

单日快照结构：

```json
{
  "date": "2026-12-03",
  "generated_at": "2026-12-03 15:31:07",
  "market": {"zt_total": 85, "max_lbc": 5, "theme_count": 10, "anomaly": ""},
  "themes": [
    {
      "rank": 1, "name": "华为系", "bk_codes": ["BK0995", "BK1013"],
      "score": 41.8, "pct": 6.84, "up_count": 142, "zt_count": 8, "max_lbc": 5,
      "comment": "常山北明 5 板领涨，板块上涨 142 家、涨停 8 家，封单 12.7 亿",
      "comment_source": "template", "comment_note": "",
      "tiers": {
        "leader": [{"code": "000158", "name": "常山北明", "lbc": 5, "fbt": "09:25", "fund_yi": 12.7, "zdp": 10.01, "detail": "5板 / 09:25封 / 封单12.7亿"}],
        "assist": [], "position": [], "follow": [], "folded": 3
      }
    }
  ]
}
```

索引结构：`{"latest": "2026-12-03", "days": ["2026-12-03", "2026-12-02", ...]}`，`days` 按日期降序、最多 10 项；写入新快照时裁剪并删除更早的 `data/hotspots/*.json`。`market.anomaly` 为空串表示正常，否则写入触发 §9 告警的说明，页面顶部原样显示。

## 7. 定时任务（两段式）

### 7.1 主链路：GitHub Actions 出表

新增 `.github/workflows/hotspots.yml`，结构照抄 `financials.yml`（同样的 `workflow_dispatch` 便于手动补跑、同样的「有变化才提交 + rebase 重试 5 次」逻辑）：

- schedule：cron `30 7 * * 1-5`（= 北京时间 15:30）。GitHub Actions 不支持 cron 时区字段，只能按 UTC 写。
- steps：`unittest discover -s scripts` → `python3 scripts/build_hotspots.py` → 仅当 `git status --porcelain -- data/hotspots data/hotspots.json` 非空时提交 `chore(hotspots): 更新 YYYY-MM-DD 题材快照` 并推送。
- 提交路径白名单只含 `data/hotspots/` 与 `data/hotspots.json`，与 `financials.yml`（只提交 `financials.json`/`market.json`）、radar（只提交 `radar.json`）互不覆盖。
- 已知现象：GitHub 定时任务常延迟 1–4 小时才触发。涨停池收盘后全天可取，延迟只影响上线时间，不影响数据正确性，因此不做额外处理。

### 7.2 补链路：本机 Qoder 定时任务写点评

- schedule：cron `0 19 * * 1-5`，`timeZone: Asia/Shanghai`（19:00 给 Actions 的延迟留足余量）。
- cwd：`/Users/duming/qoder/workspace/stock`（站点唯一发布源，不走 CodeBuddy 副本）。
- prompt 自包含，步骤：读 `data/hotspots.json` → **若 `latest` 不是今天的北京日期就直接结束**（节假日/Actions 未跑，不写点评、不提交）→ 读 `data/hotspots/<latest>.json`，挑出 `comment_source == "template"` 的方向 → 写 `data/hotspots/comments-<date>.json` → `python3 scripts/apply_hotspot_comments.py` → 跑单测 → `git fetch && git rebase origin/main` 后提交 `docs(hotspots): 补充 YYYY-MM-DD 题材点评` 并推送。
- 这一步是纯润色：失败、电脑关机、模型输出被校验全部拒绝，都只意味着点评停留在模板句，表格与数字不受影响。

页面必须显式显示索引里的 `latest` 日期，并在 `latest` 落后于最近交易日时给出「数据截至 YYYY-MM-DD」提示，不得伪装成当日。

## 8. 前端

新增三个文件，不改动现有页面的任何逻辑（其他 HTML 只允许出现 `?v=` 查询参数这一处字符串变化）。

- `hotspots.html`：导航 + KPI 区 + 日期切换 + 主表 + 免责声明。
- `assets/js/hotspots-core.js`：`window.HotCore`，Node 可 require 的纯逻辑——`buildTableRows(themes)`（算 rowspan 与档位行序）、`tierLabel`、`foldOverflow`、`formatFund`、`formatTime`、`pickDay(index, requested)`。
- `assets/js/hotspots.js`：取数（`data/hotspots.json` 带 `?cb=` 随机参数，索引文件小、必须即时）、状态、渲染、日期切换。

主表与你截图同构的三列：**方向 | 地位 | 名称**。方向列用 `rowspan` 合并，副文案放一句话点评与「涨停 N 家 / 板块 +x.xx%」；地位列用色块（龙头红、助攻橙、卡位蓝、跟风灰）；名称列每只股票后跟 `detail` 小字。

`assets/js/common.js` 的 `NAV_ITEMS` 在「财报」之后插入 `{ href: "hotspots.html", label: "热点题材" }`——注意这是全站 8 个 HTML 共用的导航数组，改一处即可，但 `common.js` 被所有页面引用，**版本号要在全部页面一起升**，否则旧 HTML 会拿到旧 `common.js`、菜单不出现（历史上 `market.html` 踩过这个坑）。

`style.css` 只新增表格与色块两类规则，引用它的 8 个页面同样统一升 `?v=`。

## 9. 异常处理

- **非交易日**：先用上证指数最近一根日 K 的日期判定（实测能正确跳过周末）。该日期不等于今天（北京时间）→ 打印 `skip: 非交易日` 并 `exit 0`，不写文件、不提交、workflow 保持绿色。Actions 的 cron 无法只排交易日，若这里用非零退出，每个节假日都会白显一次红。
- **交易日但数据未就绪**：涨停池 `qdate` 不等于今天 → 间隔 60 秒重试最多 3 次；仍不等 → `exit 3` 显红且不写文件。沿用 2026-12-01 财报空快照事故的教训：宁可显红，不静默发布空表或半表。
- **接口部分失败**：板块榜或涨停池任一取不到 → 直接失败退出，不产出半张表。成分股个别板块 404/超时 → 跳过该板块并在 stderr 记录。
- **方向数 < 3**（极端情况：全市场几乎无涨停，或全是撑不出梯队的窄题材）：`exit 3` 保留上一版，不发布一张只有两三行的表。
- **点评环节失败**（Agent 没跑、模型输出不合格）：不影响发布，页面显示模板点评，`comment_source` 为 `template`。
- **快照行数骤降**：当日方向数或涨停总数较上一版下降超过 60%，stderr 告警但仍发布（题材轮动本身波动大，不做硬拦截），只在页面顶部标注异常提示。

## 10. 测试

`scripts/test_hotspots.py`（进现有 CI 的 `unittest discover`，无需改 workflow）：

- 综合分计算与 `|R| < 3` 剔除；
- 归并：Jaccard ≥ 0.5 命中、前 2 字命中、都不命中时保持独立、命名规则（含「××系」）、成员并集去重；
- 四档分级：板数并列取首封最早、封单并列取最大、助攻的 `lbc==1 且封单前 2` 分支、卡位的大市值首板条件、`U` 只能进跟风、折叠数量正确；
- 板块阈值：主板 / 创业板科创板 / 北交所三档大涨判定；
- 点评校验：真实数字放行、编造数字拦截并回退模板、股票名跨方向拦截；
- 10 日窗口裁剪与过期文件删除；
- 交易日判定：非交易日 `exit 0` 且不写文件；交易日 `qdate` 落后时重试 3 次后 `exit 3` 且未写文件；北京日期在 UTC runner 环境下取值正确。

`scripts/test_hotspots_core.js`：`buildTableRows` 的 rowspan 与行序、`foldOverflow`、`formatFund`/`formatTime` 边界（0 封单、跨小时）、`pickDay` 对缺失日期的回退。

端到端：先手动 `workflow_dispatch` 跑一次 `hotspots.yml`，再用 `date=20261202` 本地生成一份历史快照，确认页面至少有两个日期可切换；线上核验导航入口、KPI、10 个方向的表格、日期切换与非交易日陈旧提示。

## 11. 发布

两条提交路径都走 git push，Pages 自动部署：`hotspots.yml` 只提交 `data/hotspots/` 与 `data/hotspots.json`（题材快照），本机点评任务只提交同一批数据文件里的 `comment`/`comment_source`/`comments-*.json`（点评），源码与 HTML 的改动只来自人工提交。三者与 `financials.yml`（`financials.json`/`market.json`）、radar（`radar.json`）的提交白名单互不相交，不会互相覆盖。

上线核验沿用现有流程：轮询 `gh api repos/kemmy-du/stock/pages/builds/latest` 到 `built`，再 curl 带随机参数核对实际字节；首次上线要看的是导航出现「热点题材」、表格有 10 个方向、日期切换能回到 12-02 的历史快照。
