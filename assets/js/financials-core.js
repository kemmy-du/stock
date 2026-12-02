/* 股析 StockInsight — 财报汇总纯逻辑（浏览器挂 window.FinCore，Node 可 require） */
(function (root) {
  "use strict";

  const FIELDS = [
    "code", "name", "period",
    "holders", "holders_date", "avg_free", "holders_qoq", "avg_free_qoq",
    "q_rev", "q_np", "q_deduct", "q_gm", "q_nm",
    "rev_qoq", "np_qoq", "rev_yoy", "np_yoy",
    "pe_dyn", "pb", "mcap", "fcap",
    "y_rev", "y_np", "y_deduct", "y_gm", "y_nm", "y_rev_yoy", "y_np_yoy",
  ];

  const num = (v) => (typeof v === "number" && isFinite(v) ? v : null);

  function formatYi(v) {
    const n = num(v);
    if (n === null) return "—";
    return (n / 1e8).toLocaleString("zh-CN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  function formatNum(v, digits) {
    const n = num(v);
    if (n === null) return "—";
    const d = digits == null ? 2 : digits;
    return n.toLocaleString("zh-CN", {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    });
  }
  function formatPct(v) {
    const n = num(v);
    if (n === null) return "—";
    return (n > 0 ? "+" : "") + n.toFixed(2) + "%";
  }
  function periodLabel(dateStr) {
    if (!dateStr) return "—";
    const year = dateStr.slice(0, 4);
    const md = dateStr.slice(5);
    if (md === "03-31") return year + "一季报";
    if (md === "06-30") return year + "二季报";
    if (md === "09-30") return year + "三季报";
    if (md === "12-31") return year + "四季报";
    return dateStr;
  }

  function fromSnapshot(data) {
    const fields = (data && data.fields) || FIELDS;
    const rows = ((data && data.rows) || []).map((r) => {
      const o = {};
      fields.forEach((f, i) => { o[f] = r[i]; });
      return o;
    });
    return {
      fields,
      rows,
      generatedAt: (data && data.generated_at) || "—",
      tradeDate: (data && data.trade_date) || "—",
      newCodes: (data && Array.isArray(data.new_codes))
        ? data.new_codes.map(String) : [],
    };
  }

  function filterRows(rows, query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      String(r.code || "").toLowerCase().includes(q) ||
      String(r.name || "").toLowerCase().includes(q));
  }

  /** 自选股清单归一化：兼容 "600519" 与 "600519.SH"，忽略空值、非 6 位代码与非数组输入。 */
  function normalizeWatchCodes(list) {
    const out = new Set();
    if (!Array.isArray(list)) return out;
    for (const raw of list) {
      const s = String(raw == null ? "" : raw).trim().toUpperCase();
      if (!s) continue;
      const code = s.split(".")[0];
      if (/^\d{6}$/.test(code)) out.add(code);
    }
    return out;
  }

  /** 按自选股代码集合过滤财报行；集合为空时返回空数组（由页面提示清单为空）。 */
  function filterByWatchlist(rows, codes) {
    if (!codes || codes.size === 0) return [];
    return rows.filter((r) => codes.has(String(r.code)));
  }

  function isNum(v) { return typeof v === "number" && isFinite(v); }

  function inRange(v, min, max) {
    if (!isNum(v)) return false;
    if (isNum(min) && v < min) return false;
    if (isNum(max) && v > max) return false;
    return true;
  }

  function filterByConditions(rows, filters, mode) {
    const f = filters || {};
    const annual = mode === "y";
    const periods = !annual && Array.isArray(f.periods) && f.periods.length
      ? new Set(f.periods) : null;
    const npKey = annual ? "y_np" : "q_np";
    const deductKey = annual ? "y_deduct" : "q_deduct";
    const gmKey = annual ? "y_gm" : "q_gm";
    const nmKey = annual ? "y_nm" : "q_nm";
    // 环比只存在于单季口径，年度视图下忽略
    const revQoqMin = annual ? null : f.revQoqMin;
    const npQoqMin = annual ? null : f.npQoqMin;
    const profit = f.profit && f.profit !== "all" ? f.profit : null;
    const ranges = ["peMin", "peMax", "pbMin", "pbMax", "mcapMin", "mcapMax"];
    const floors = ["gmMin", "nmMin", "deductRatioMin"];
    const active = periods || profit || isNum(revQoqMin) || isNum(npQoqMin) ||
      ranges.some((k) => isNum(f[k])) || floors.some((k) => isNum(f[k]));
    if (!active) return rows;

    return rows.filter((r) => {
      if (periods && !periods.has(r.period)) return false;
      if (profit === "profit" && !(isNum(r[npKey]) && r[npKey] > 0)) return false;
      if (profit === "loss" && !(isNum(r[npKey]) && r[npKey] < 0)) return false;
      if (isNum(revQoqMin) && !(isNum(r.rev_qoq) && r.rev_qoq >= revQoqMin)) return false;
      if (isNum(npQoqMin) && !(isNum(r.np_qoq) && r.np_qoq >= npQoqMin)) return false;
      if ((isNum(f.peMin) || isNum(f.peMax)) && !inRange(r.pe_dyn, f.peMin, f.peMax)) return false;
      if ((isNum(f.pbMin) || isNum(f.pbMax)) && !inRange(r.pb, f.pbMin, f.pbMax)) return false;
      if ((isNum(f.mcapMin) || isNum(f.mcapMax)) && !inRange(r.mcap, f.mcapMin, f.mcapMax)) return false;
      if (isNum(f.gmMin) && !(isNum(r[gmKey]) && r[gmKey] >= f.gmMin)) return false;
      if (isNum(f.nmMin) && !(isNum(r[nmKey]) && r[nmKey] >= f.nmMin)) return false;
      if (isNum(f.deductRatioMin)) {
        if (!(isNum(r[npKey]) && r[npKey] > 0 && isNum(r[deductKey]))) return false;
        if (r[deductKey] / r[npKey] * 100 < f.deductRatioMin) return false;
      }
      return true;
    });
  }

  function cmp(a, b) {
    if (typeof a === "string" || typeof b === "string") {
      return String(a).localeCompare(String(b), "zh-CN");
    }
    return a - b;
  }
  function sortRows(rows, keys) {
    const out = rows.slice();
    out.sort((ra, rb) => {
      for (const { key, dir } of keys) {
        const a = ra[key];
        const b = rb[key];
        const an = a == null || a === "";
        const bn = b == null || b === "";
        if (an && bn) continue;
        if (an) return 1;   // 空值永远置底
        if (bn) return -1;
        const c = cmp(a, b);
        if (c !== 0) return c * dir;
      }
      return 0;
    });
    return out;
  }

  function paginate(rows, page, size) {
    const pages = Math.max(1, Math.ceil(rows.length / size) || 1);
    const cur = Math.min(Math.max(1, page), pages);
    return { items: rows.slice((cur - 1) * size, cur * size), pages, page: cur };
  }

  const Q_BY_MONTH = { "03": 1, "06": 2, "09": 3, "12": 4 };
  const PREV_MD = { 2: "03-31", 3: "06-30", 4: "09-30" };
  function prevDate(dateStr) {
    const y = +dateStr.slice(0, 4);
    const q = Q_BY_MONTH[dateStr.slice(5, 7)];
    if (q === 1) return (y - 1) + "-12-31";
    return y + "-" + PREV_MD[q];
  }

  function trendSeries(history, mode, limit) {
    const byDate = {};
    for (const r of history || []) {
      if (r && r.date) byDate[r.date] = r;
    }
    const dates = Object.keys(byDate).sort();
    const singles = dates.map((d) => {
      const cur = byDate[d];
      const prev = byDate[prevDate(d)];
      const single = (f) => {
        if (cur[f] == null) return null;
        if (d.slice(5) === "03-31") return cur[f];
        return prev && prev[f] != null ? cur[f] - prev[f] : null;
      };
      return { date: d, rev: single("rev"), np: single("np"), gross: single("gross") };
    });

    if (mode === "y") {
      const years = {};
      for (const s of singles) {
        const y = s.date.slice(0, 4);
        const a = years[y] = years[y] || { rev: 0, np: 0, gross: 0, n: 0, ok: true, grossOk: true };
        a.n++;
        if (s.rev == null || s.np == null) a.ok = false;
        if (s.gross == null) a.grossOk = false;
        a.rev += s.rev || 0;
        a.np += s.np || 0;
        a.gross += s.gross || 0;
      }
      const list = Object.keys(years).sort()
        .filter((y) => years[y].ok && years[y].n === 4)
        .slice(-(limit || 6))
        .map((y) => {
          const a = years[y];
          return { label: y, rev: a.rev, np: a.np, gross: a.grossOk ? a.gross : null };
        });
      return toSeries(list);
    }

    const list = singles.slice(-(limit || 12)).map((s) => ({
      label: s.date.slice(0, 4) + "Q" + Q_BY_MONTH[s.date.slice(5, 7)],
      rev: s.rev, np: s.np, gross: s.gross,
    }));
    return toSeries(list);
  }

  function toSeries(list) {
    const yi = (v) => (v == null ? null : Math.round(v / 1e8 * 100) / 100);
    const pct = (a, b) => (a == null || b == null || b === 0 ? null : Math.round(a / b * 10000) / 100);
    return {
      labels: list.map((x) => x.label),
      revenue: list.map((x) => yi(x.rev)),
      profit: list.map((x) => yi(x.np)),
      gm: list.map((x) => pct(x.gross, x.rev)),
      nm: list.map((x) => pct(x.np, x.rev)),
    };
  }

  const CACHE_KEY = "si.financials.snapshot";

  /** 读回上次快照原文；隐私模式、配额异常或内容损坏都按无缓存处理。 */
  function readSnapshotCache(storage) {
    try {
      if (!storage || typeof storage.getItem !== "function") return null;
      const raw = storage.getItem(CACHE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object" || !Array.isArray(data.rows)) return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function writeSnapshotCache(storage, payload) {
    try {
      if (!storage || typeof storage.setItem !== "function") return false;
      storage.setItem(CACHE_KEY, JSON.stringify(payload));
      return true;
    } catch (e) {
      return false;
    }
  }

  /** 同一份快照判定：生成时间与交易日都相同即无需重绘。 */
  function isSameSnapshot(a, b) {
    if (!a || !b) return false;
    return a.generated_at === b.generated_at && a.trade_date === b.trade_date;
  }

  const api = {
    FIELDS, formatYi, formatNum, formatPct, periodLabel,
    fromSnapshot, filterRows, filterByConditions, sortRows, paginate, trendSeries,
    normalizeWatchCodes, filterByWatchlist,
    CACHE_KEY, readSnapshotCache, writeSnapshotCache, isSameSnapshot,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.FinCore = api;
})(typeof window !== "undefined" ? window : globalThis);
