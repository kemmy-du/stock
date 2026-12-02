# 股析 StockInsight

静态股票分析报告网站，由 CodeBuddy 生成报告数据，GitHub Pages 托管渲染。
访问地址：<https://kemmy-du.github.io/stock>

> 报告库当前为空：2026-11-07 已取消全部已发布报告（删除 `reports/*.json`，`reports/index.json` 置为 `[]`）；报告页面保留，显示空状态。CodeBuddy 发布目录已同步清理，避免雷达流水线重新推送旧报告。

## 架构

```
CodeBuddy（stock-report skill）
  ① ifind-finance-data / market-data 取数（行情、财务、新闻）
  ② CodeBuddy 内置大模型完成分析并撰写结论
  ③ scripts/build_report.py 组装 JSON
  ④ scripts/publish.sh 通过 gh api 提交到本仓库
        ↓
GitHub Pages（main 分支根目录）→ 网页读取 reports/*.json 渲染
```

## 目录结构

```
├── index.html            # 首页：股票雷达（下拉选标的 + 实时同步）+ 最新报告
├── library.html          # 报告库：侧边栏（市场→标的）+ 搜索筛选
├── report.html           # 报告详情：章节锚点菜单 + ECharts
├── market.html           # 市场概览：指数速览 + 已覆盖标的
├── financials.html       # 财报汇总：全 A 股指标列表 + 个股趋势
├── citic.html            # 中信多空：股指期货会员持仓（IF/IH/IC/IM）
├── about.html            # 关于与免责声明
├── assets/
│   ├── css/style.css     # 灰色精致主题（web-design skill 令牌体系）
│   ├── js/common.js      # 导航 / 格式化 / 数据加载
│   ├── js/charts.js      # ECharts 灰色主题（K线 + 迷你走势 + 财报趋势）
│   ├── js/financials-core.js  # 财报纯逻辑（排序/搜索/分页/趋势序列，可 Node 测试）
│   ├── js/financials.js  # 财报列表与个股面板
│   └── js/render.js      # 各页面渲染逻辑
├── data/market.json      # 指数快照（Actions 每日自动更新）
├── data/radar.json       # 雷达快照（东财公告 + 资讯，免 MCP 额度）
├── data/financials.json  # 财报汇总快照（脚本生成）
├── data/watchlist.json   # 自选股清单（手工维护，只存 6 位代码）
├── scripts/
│   ├── financials_calc.py       # 单季/同比/年化计算
│   ├── build_financials.py      # 财报快照生成
│   ├── test_financials_calc.py  # 计算单元测试
│   └── test_financials_core.js  # 前端逻辑测试
├── .github/workflows/financials.yml  # 每交易日 18:30 自动更新快照
└── reports/
    ├── index.json        # 报告索引
    └── <市场>-<代码>-<日期>.json
```

## 报告 JSON Schema

```jsonc
{
  "id": "US-AAPL-2026-10-18",
  "symbol": "AAPL", "market": "US", "name": "苹果",
  "generated_at": "ISO8601",
  "company": { "full_name", "industry", "listed_at", "exchange", "main_business" },
  "overview": { "price", "change_pct", "currency", "as_of" },
  "cover": "一句话结论",
  "price_series": [ { "date", "open", "high", "low", "close", "volume", "change_pct" } ],
  "indicators": { "ma5", "ma20", "ema20", "rsi14", "macd": { "dif", "dea", "hist" } },
  "financials": { "revenue", "revenue_yoy", "net_profit", "net_profit_yoy", "roe", "pe_ttm", "pb", "report_period" },
  "news": [ { "title", "source", "date", "sentiment", "summary" } ],
  "analysis": { "rating", "summary", "bull_points": [], "bear_points": [] }
}
```

## 生成新报告

在 CodeBuddy 中触发 `stock-report` 技能：

```
生成 600519 分析报告
生成 AAPL 分析报告
```

技能会完成取数 → 分析 → 组装 → 发布全流程，本网站自动更新。

## 股票雷达

- 数据分两层：`data/radar.json` 是离线快照（本机 LaunchAgent 每 30 分钟用东财公告接口 `np-anotice-stock` + 资讯搜索 `search-api-web` 生成，不再依赖 iFinD 额度）；页面再按当前选中标的调用同一资讯搜索接口拉取实时新闻，与快照合并去重后按时间倒序展示。
- 交互：顶部下拉框选择单一标的（不再整屏罗列全部标的），分类 chips 只统计当前标的；状态条显示快照时间、实时条数、最近同步时刻。
- 刷新：默认每 60 秒自动同步一次当前标的，"同步"按钮可立即拉取；有新条目时插入顶部并打 `NEW`，失败按指数退避重试。

## 财报汇总

- 数据：东方财富 `RPT_F10_FINANCE_MAINFINADATA`（财报指标）+ `RPT_VALUEANALYSIS_DET`（最新交易日估值）+ `RPT_F10_EH_HOLDERNUM`（股东总数与人均流通股），覆盖全部 A 股（含北交所）
- 口径：季度视图全部为**单季数据**（不是累计值）：一季报 = Q1 累计，二季报 = 中报 − Q1，三季报 = 三季报累计 − 中报，四季报 = 年报 − 三季报；环比 = 本季单季 ÷ 上一单季 − 1，同比 = 本季单季 ÷ 去年同季单季 − 1；毛利率 = 单季毛利润 ÷ 单季营收；动态 PE = 总市值 ÷ 年化归母净利；「报告期」列标注该行单季所属季度（如 2026二季报，可排序）；「股东总数」为 F10 口径的总股东户数（含 A/B/H 股）、「人均流通股数」为流通股 ÷ 股东总数（股），两者均带较上期变化（环比）列，悬停可看截至日期；连续两个季度无财报的退市整理股不纳入
- 年度视图：取最新报告期的上一年度，四个单季齐全才汇总，报告期显示为「2025年报」
- 筛选：报告期（多选，选项随快照动态生成）、盈利状态、单季营收/归母环比下限、动态 PE/PB 区间、总市值区间、毛利率/净利率/扣非占归母下限；与搜索、多列排序、分页叠加，条件以标签展示可单独移除；年度视图下报告期与环比筛选隐藏，其余阈值改用全年口径
- 自选股：工具栏「☆ 自选」切换只看 `data/watchlist.json` 里的标的，与上述筛选、搜索、排序共存；清单只存 6 位代码（也兼容 `600519.SH` 写法），增删直接改该文件并推送即可，无需改代码；清单为空时表体提示，不影响默认「全部」视图。清单按 A 股代码与财报行匹配，ETF/港股/场外基金不会出现在财报表中，不要写入（写了也不会命中）；页面用随机参数拉取该文件，改动推送后立即生效
- 更新：GitHub Actions 每天 07:00 与每交易日 18:30（北京时间）各运行一次，依次执行 `scripts/build_financials.py` 与 `scripts/build_market.py`（指数快照，腾讯 A 股 + 新浪美股），数据有变化才提交；也可在 Actions 页手动触发 `workflow_dispatch`
- 防护：`build_financials.py` 写文件前校验行数，低于 1,000 行或较上一版骤降 40% 以上即退出码 3、不覆盖线上快照（2026-12-01 起 Runner 侧东财报表接口连续返回空，曾把 0 行快照发上线，导致财报页空白）
- 本地：`python3 scripts/build_financials.py` 生成 `data/financials.json`，再打开 `financials.html`
- 测试：`cd scripts && python3 -m unittest test_financials_calc -v`、`node scripts/test_financials_core.js`

## 设计说明

- 视觉：浅灰纸面（`#F4F5F7` 底 / 白色卡片）+ 深灰文字 + 红涨绿跌，唯一强调色为深灰
- 令牌：三层 CSS 令牌（原始值 → 语义别名 → 组件），8px 间距基数，1.25 字阶
- 可访问性：语义化 HTML、`:focus-visible` 焦点环、`prefers-reduced-motion` 降级
- 响应式：<640px 单列 + 汉堡菜单，640–1024px 折叠侧边栏，>1024px 完整布局

## 免责声明

内容由自动化流程基于公开数据生成，仅供学习研究参考，不构成投资建议。
