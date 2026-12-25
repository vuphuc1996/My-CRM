/* =====================================================================
 * My-CRM Static Adaptive Analytics Engine (Offline, hỗ trợ tới năm 2050)
 * Tự thích ứng ngưỡng theo dữ liệu thực của từng người dùng — không cần AI mạng ngoài.
 * ===================================================================== */
(function (global) {
  "use strict";

  const MIN_YEAR = 2020;
  const MAX_YEAR = 2050;

  function parseMY(str) {
    if (!str) return null;
    if (typeof global.parseDateString === "function") {
      const d = global.parseDateString(str);
      if (d && !isNaN(d.getTime())) return { month: d.getMonth() + 1, year: d.getFullYear(), date: d };
    }
    const m = String(str).trim().match(/^(\d{1,2})\/(\d{4})$/);
    if (!m) return null;
    const mm = Number(m[1]), yy = Number(m[2]);
    if (mm < 1 || mm > 12 || yy < 1900 || yy > 2100) return null;
    return { month: mm, year: yy, date: new Date(yy, mm - 1, 1) };
  }

  function vnd(n) {
    const val = Math.round(Number(n) || 0);
    return val.toLocaleString("vi-VN") + " đ";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function quantile(sortedArr, q) {
    if (!sortedArr.length) return 0;
    const pos = (sortedArr.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    if (sortedArr[base + 1] !== undefined) {
      return sortedArr[base] + rest * (sortedArr[base + 1] - sortedArr[base]);
    }
    return sortedArr[base];
  }

  function classifyTransType(rawType) {
    const t = String(rawType || "").toLowerCase().trim();
    if (t.includes("gia hạn") || t.includes("gia han") || t.includes("renew")) return "renew";
    if (t.includes("mới") || t.includes("moi") || t.includes("new") || t.includes("đấu nối") || t.includes("dau noi")) return "new";
    return "other";
  }

  function getPeriodRange(mode, year, sub) {
    const y = Number(year);
    if (mode === "month") {
      const m = Number(sub) || 1;
      const pm = m === 1 ? 12 : m - 1;
      const py = m === 1 ? y - 1 : y;
      return {
        label: `Tháng ${String(m).padStart(2, "0")}/${y}`,
        prevLabel: `Tháng ${String(pm).padStart(2, "0")}/${py}`,
        yoyLabel: `Tháng ${String(m).padStart(2, "0")}/${y - 1}`,
        inCur: (mm, yy) => yy === y && mm === m,
        inPrev: (mm, yy) => yy === py && mm === pm,
        inYoy: (mm, yy) => yy === y - 1 && mm === m
      };
    }
    if (mode === "quarter") {
      const q = Number(sub) || 1;
      const mStart = (q - 1) * 3 + 1, mEnd = q * 3;
      const pq = q === 1 ? 4 : q - 1;
      const py = q === 1 ? y - 1 : y;
      const pmStart = (pq - 1) * 3 + 1, pmEnd = pq * 3;
      return {
        label: `Quý ${q}/${y}`,
        prevLabel: `Quý ${pq}/${py}`,
        yoyLabel: `Quý ${q}/${y - 1}`,
        inCur: (mm, yy) => yy === y && mm >= mStart && mm <= mEnd,
        inPrev: (mm, yy) => yy === py && mm >= pmStart && mm <= pmEnd,
        inYoy: (mm, yy) => yy === y - 1 && mm >= mStart && mm <= mEnd
      };
    }
    if (mode === "h1") {
      return {
        label: `6 tháng đầu năm ${y}`,
        prevLabel: `6 tháng cuối năm ${y - 1}`,
        yoyLabel: `6 tháng đầu năm ${y - 1}`,
        inCur: (mm, yy) => yy === y && mm >= 1 && mm <= 6,
        inPrev: (mm, yy) => yy === y - 1 && mm >= 7 && mm <= 12,
        inYoy: (mm, yy) => yy === y - 1 && mm >= 1 && mm <= 6
      };
    }
    if (mode === "h2") {
      return {
        label: `6 tháng cuối năm ${y}`,
        prevLabel: `6 tháng đầu năm ${y}`,
        yoyLabel: `6 tháng cuối năm ${y - 1}`,
        inCur: (mm, yy) => yy === y && mm >= 7 && mm <= 12,
        inPrev: (mm, yy) => yy === y && mm >= 1 && mm <= 6,
        inYoy: (mm, yy) => yy === y - 1 && mm >= 7 && mm <= 12
      };
    }
    return {
      label: `Năm ${y}`,
      prevLabel: `Năm ${y - 1}`,
      yoyLabel: `Năm ${y - 1}`,
      inCur: (mm, yy) => yy === y,
      inPrev: (mm, yy) => yy === y - 1,
      inYoy: (mm, yy) => yy === y - 1
    };
  }

  function summarizeBucket(rows) {
    let revenue = 0, paid = 0, debt = 0;
    let newCount = 0, newRev = 0;
    let renewCount = 0, renewRev = 0;
    let otherCount = 0, otherRev = 0;
    const mstSet = new Set();
    const byService = new Map();

    for (const r of rows) {
      const amt = Number(r.transAmount) || 0;
      const isPaid = String(r.transStatus || "").toUpperCase() === "YES";
      const kind = classifyTransType(r.transType);
      const mst = String(r.mst || "").trim() || "UNKNOWN";
      const svc = String(r.service || "Khác").trim() || "Khác";

      revenue += amt;
      if (isPaid) paid += amt; else debt += amt;
      mstSet.add(mst);

      if (kind === "new") { newCount++; newRev += amt; }
      else if (kind === "renew") { renewCount++; renewRev += amt; }
      else { otherCount++; otherRev += amt; }

      if (!byService.has(svc)) byService.set(svc, { name: svc, count: 0, revenue: 0, newCount: 0, renewCount: 0 });
      const s = byService.get(svc);
      s.count++;
      s.revenue += amt;
      if (kind === "new") s.newCount++;
      if (kind === "renew") s.renewCount++;
    }

    const totalTx = rows.length;
    return {
      revenue, paid, debt,
      totalTx, uniqueMst: mstSet.size,
      avgTx: totalTx ? revenue / totalTx : 0,
      newCount, newRev,
      renewCount, renewRev,
      otherCount, otherRev,
      renewShare: totalTx ? (renewCount / totalTx) * 100 : 0,
      paidRate: revenue ? (paid / revenue) * 100 : 0,
      services: [...byService.values()].sort((a, b) => b.revenue - a.revenue)
    };
  }

  function pctDelta(cur, base) {
    if (!base && !cur) return null;
    if (!base && cur > 0) return Infinity;
    return ((cur - base) / base) * 100;
  }

  function fmtDelta(delta) {
    if (delta === null) return '<span class="sa-delta sa-flat">— Chưa có dữ liệu so sánh</span>';
    if (delta === Infinity) return '<span class="sa-delta sa-up">▲ Phát sinh mới</span>';
    const sign = delta > 0 ? "▲ +" : delta < 0 ? "▼ " : "● ";
    const cls = delta > 0 ? "sa-up" : delta < 0 ? "sa-down" : "sa-flat";
    return `<span class="sa-delta ${cls}">${sign}${delta.toFixed(1)}%</span>`;
  }

  function computeAdaptiveAnalysis(state, opts) {
    const kpiRows = Array.isArray(state && state.kpiServices) ? state.kpiServices : [];
    const rawRows = Array.isArray(state && state.rawServices) ? state.rawServices : [];
    const mode = opts.mode || "month";
    const year = Math.min(MAX_YEAR, Math.max(MIN_YEAR, Number(opts.year) || new Date().getFullYear()));
    const sub = opts.sub || 1;
    const period = getPeriodRange(mode, year, sub);

    const parsedTx = [];
    for (const r of kpiRows) {
      const p = parseMY(r.startDate);
      if (p) parsedTx.push({ raw: r, month: p.month, year: p.year });
    }

    const curRows = parsedTx.filter(x => period.inCur(x.month, x.year)).map(x => x.raw);
    const prevRows = parsedTx.filter(x => period.inPrev(x.month, x.year)).map(x => x.raw);
    const yoyRows = parsedTx.filter(x => period.inYoy(x.month, x.year)).map(x => x.raw);

    const cur = summarizeBucket(curRows);
    const prev = summarizeBucket(prevRows);
    const yoy = summarizeBucket(yoyRows);

    // Ngưỡng tự thích ứng theo toàn bộ lịch sử dữ liệu của chính người dùng này
    const allAmounts = kpiRows.map(r => Number(r.transAmount) || 0).filter(v => v > 0).sort((a, b) => a - b);
    const medianTx = quantile(allAmounts, 0.5);
    const p75Tx = quantile(allAmounts, 0.75);

    // Phân tích hành vi theo từng MST (gộp lịch sử KPI + trạng thái hiện tại ở Data)
    const mstMap = new Map();
    const ensureMst = (mst, name) => {
      const key = String(mst || "").trim() || "CHƯA_CÓ_MST";
      if (!mstMap.has(key)) {
        mstMap.set(key, {
          mst: key,
          name: String(name || key).trim() || key,
          totalRev: 0, curRev: 0, prevRev: 0,
          txTotal: 0, curTx: 0,
          newCount: 0, renewCount: 0, otherCount: 0,
          debt: 0, activePkgs: 0, expiredPkgs: 0,
          upcomingPkgs: 0,
          services: new Set()
        });
      }
      return mstMap.get(key);
    };

    const now = new Date();
    const nowYM = now.getFullYear() * 12 + (now.getMonth() + 1);
    const targetEndYM = mode === "month" ? year * 12 + Number(sub)
      : mode === "quarter" ? year * 12 + Number(sub) * 3
      : mode === "h1" ? year * 12 + 6
      : year * 12 + 12;

    for (const item of parsedTx) {
      const r = item.raw;
      const m = ensureMst(r.mst, r.name);
      const amt = Number(r.transAmount) || 0;
      const kind = classifyTransType(r.transType);
      m.totalRev += amt;
      m.txTotal++;
      if (kind === "new") m.newCount++;
      else if (kind === "renew") m.renewCount++;
      else m.otherCount++;
      if (String(r.transStatus || "").toUpperCase() !== "YES") m.debt += amt;
      if (r.service) m.services.add(String(r.service).trim());

      if (period.inCur(item.month, item.year)) {
        m.curRev += amt;
        m.curTx++;
      }
      if (period.inPrev(item.month, item.year)) {
        m.prevRev += amt;
      }
    }

    for (const r of rawRows) {
      const m = ensureMst(r.mst, r.name);
      if (r.service) m.services.add(String(r.service).trim());
      const exp = parseMY(r.expiryDate);
      if (exp) {
        const expYM = exp.year * 12 + exp.month;
        if (expYM < nowYM) m.expiredPkgs++;
        else {
          m.activePkgs++;
          if (expYM >= nowYM && expYM <= targetEndYM) m.upcomingPkgs++;
        }
      }
    }

    const mstList = [...mstMap.values()];
    const mstTotals = mstList.map(m => m.totalRev).filter(v => v > 0).sort((a, b) => a - b);
    const vipThreshold = Math.max(quantile(mstTotals, 0.75), 1);

    for (const m of mstList) {
      const hasDrop = m.prevRev > 0 && m.curRev < m.prevRev * 0.7;
      if (m.debt > 0 || m.expiredPkgs > 0 || hasDrop) {
        m.group = "care";
        m.groupLabel = "Cần chăm sóc";
      } else if (m.totalRev >= vipThreshold && (m.renewCount >= 1 || m.services.size >= 2 || m.txTotal >= 2)) {
        m.group = "vip";
        m.groupLabel = "VIP / Nòng cốt";
      } else if (m.renewCount >= 2 || (m.renewCount >= 1 && m.newCount >= 1)) {
        m.group = "loyal";
        m.groupLabel = "Gia hạn đều";
      } else if (m.newCount > 0 && m.renewCount === 0) {
        m.group = "new";
        m.groupLabel = "Khách mới";
      } else {
        m.group = "stable";
        m.groupLabel = "Ổn định";
      }
    }

    mstList.sort((a, b) => (b.curRev - a.curRev) || (b.totalRev - a.totalRev));

    // Dự báo doanh thu gia hạn từ dữ liệu expiryDate rơi vào kỳ đang chọn
    let forecastCount = 0;
    let forecastRev = 0;
    const forecastItems = [];
    for (const r of rawRows) {
      const exp = parseMY(r.expiryDate);
      if (exp && period.inCur(exp.month, exp.year)) {
        const estAmt = Number(r.transAmount) || medianTx || 0;
        forecastCount++;
        forecastRev += estAmt;
        forecastItems.push({
          mst: r.mst, name: r.name, service: r.service,
          expiryDate: r.expiryDate, estAmt
        });
      }
    }

    // Tạo kết luận & khuyến nghị thích ứng theo dữ liệu thực
    const dPrev = pctDelta(cur.revenue, prev.revenue);
    const dYoy = pctDelta(cur.revenue, yoy.revenue);
    const dTx = pctDelta(cur.totalTx, prev.totalTx);

    const insights = [];
    const warnings = [];
    const actions = [];

    if (!cur.totalTx) {
      insights.push(`Trong **${period.label}** chưa ghi nhận giao dịch phát sinh trên sheet KPI.`);
      if (forecastCount > 0) {
        actions.push(`Có **${forecastCount} gói dịch vụ** đến hạn trong ${period.label} (ước tính khoảng **${vnd(forecastRev)}** theo lịch sử dữ liệu) — có thể chủ động lập kế hoạch gia hạn.`);
      } else {
        actions.push(`Chọn kỳ khác có dữ liệu (hoặc bổ sung giao dịch vào sheet KPI) để xem so sánh tăng trưởng và hành vi MST.`);
      }
    } else {
      insights.push(`**${period.label}** ghi nhận **${vnd(cur.revenue)}** từ **${cur.totalTx} giao dịch** (${cur.uniqueMst} MST hoạt động), trung bình **${vnd(cur.avgTx)}/giao dịch**.`);
      if (dPrev !== null && dPrev !== Infinity) {
        if (dPrev >= 15) insights.push(`Tăng trưởng nổi bật **+${dPrev.toFixed(1)}%** so với ${period.prevLabel}.`);
        else if (dPrev <= -15) warnings.push(`Doanh thu giảm **${dPrev.toFixed(1)}%** so với ${period.prevLabel} — nên rà soát các MST giảm chi tiêu.`);
        else insights.push(`Nhịp doanh thu tương đối ổn định (**${dPrev >= 0 ? "+" : ""}${dPrev.toFixed(1)}%**) so với ${period.prevLabel}.`);
      }
      if (mode !== "year" && dYoy !== null && dYoy !== Infinity) {
        insights.push(`So với cùng kỳ năm trước (${period.yoyLabel}): **${dYoy >= 0 ? "+" : ""}${dYoy.toFixed(1)}%**.`);
      }

      if (cur.renewShare >= 60) {
        insights.push(`Tỷ trọng **Gia hạn chiếm ${cur.renewShare.toFixed(1)}%** (${cur.renewCount}/${cur.totalTx} giao dịch) — nền tảng khách hàng cũ giữ nhịp tốt.`);
        actions.push(`Tăng cường mở rộng **Mua mới** để không phụ thuộc quá nhiều vào chu kỳ gia hạn.`);
      } else if (cur.renewShare <= 30 && cur.newCount > 0) {
        insights.push(`Tỷ trọng **Mua mới cao (${(100 - cur.renewShare).toFixed(1)}%)** — nguồn khách đang mở rộng tốt.`);
        actions.push(`Thiết lập lịch nhắc chăm sóc các khách vừa mua mới để chuyển đổi thành **Gia hạn đều**.`);
      }

      if (cur.services.length) {
        const topSvc = cur.services[0];
        const share = cur.revenue ? (topSvc.revenue / cur.revenue) * 100 : 0;
        insights.push(`Dịch vụ đóng góp lớn nhất: **${topSvc.name}** (${vnd(topSvc.revenue)}, chiếm **${share.toFixed(1)}%**).`);
        if (share >= 65 && cur.services.length > 1) {
          warnings.push(`Doanh thu đang tập trung cao vào **${topSvc.name}** (${share.toFixed(1)}%).`);
        }
      }

      if (cur.debt > 0) {
        const debtShare = cur.revenue ? (cur.debt / cur.revenue) * 100 : 0;
        warnings.push(`Còn công nợ chưa thanh toán **${vnd(cur.debt)}** (${debtShare.toFixed(1)}% doanh thu kỳ này).`);
        actions.push(`Ưu tiên đối soát & thu hồi công nợ ở nhóm MST có trạng thái **Cần chăm sóc**.`);
      }

      const top3Rev = mstList.slice(0, 3).reduce((s, m) => s + m.curRev, 0);
      const top3Share = cur.revenue ? (top3Rev / cur.revenue) * 100 : 0;
      if (cur.uniqueMst >= 5 && top3Share >= 60) {
        warnings.push(`Top 3 MST chiếm **${top3Share.toFixed(1)}%** doanh thu kỳ — rủi ro tập trung khách hàng lớn.`);
      }
      if (forecastCount > 0) {
        actions.push(`Trong **${period.label}** có **${forecastCount} gói** đến hạn gia hạn (ước tính **${vnd(forecastRev)}**).`);
      }
    }

    const totalCare = mstList.filter(m => m.group === "care").length;
    const totalVip = mstList.filter(m => m.group === "vip").length;
    if (totalCare > 0) actions.push(`Hiện có **${totalCare} MST** thuộc nhóm *Cần chăm sóc* (nợ, hết hạn hoặc giảm chi tiêu).`);
    if (totalVip > 0) actions.push(`Duy trì chăm sóc định kỳ cho **${totalVip} MST** *VIP / Nòng cốt* (ngưỡng động: ≥ ${vnd(vipThreshold)}).`);

    return {
      period, mode, year, sub,
      cur, prev, yoy,
      deltas: { prev: dPrev, yoy: dYoy, tx: dTx },
      thresholds: { medianTx, p75Tx, vipThreshold },
      mstList,
      forecast: { count: forecastCount, revenue: forecastRev, items: forecastItems.slice(0, 10) },
      insights, warnings, actions,
      totalYears: collectAvailableYears(kpiRows, rawRows)
    };
  }

  function collectAvailableYears(kpiRows, rawRows) {
    const years = new Set();
    const curY = new Date().getFullYear();
    for (let y = MIN_YEAR; y <= Math.max(curY + 2, 2030); y++) years.add(y);
    for (const r of kpiRows) {
      const p = parseMY(r.startDate);
      if (p && p.year >= MIN_YEAR && p.year <= MAX_YEAR) years.add(p.year);
    }
    for (const r of rawRows) {
      const e = parseMY(r.expiryDate);
      if (e && e.year >= MIN_YEAR && e.year <= MAX_YEAR) years.add(e.year);
    }
    // Cho phép chọn linh hoạt tới năm 2050
    for (let y = curY; y <= MAX_YEAR; y++) years.add(y);
    return [...years].sort((a, b) => a - b);
  }

  function boldMd(text) {
    return esc(text).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  const saState = {
    mode: "month",
    year: new Date().getFullYear(),
    sub: new Date().getMonth() + 1,
    groupFilter: "all",
    query: ""
  };

  function populateSubSelector() {
    const wrap = document.getElementById("saSubWrap");
    const sel = document.getElementById("saSubSelect");
    if (!wrap || !sel) return;
    if (saState.mode === "month") {
      wrap.hidden = false;
      wrap.style.removeProperty("display");
      sel.innerHTML = Array.from({ length: 12 }, (_, i) => {
        const m = i + 1;
        return `<option value="${m}" ${m === Number(saState.sub) ? "selected" : ""}>Tháng ${String(m).padStart(2, "0")}</option>`;
      }).join("");
    } else if (saState.mode === "quarter") {
      wrap.hidden = false;
      wrap.style.removeProperty("display");
      const curQ = Math.min(4, Math.max(1, Number(saState.sub) || 1));
      saState.sub = curQ;
      sel.innerHTML = [1, 2, 3, 4].map(q =>
        `<option value="${q}" ${q === curQ ? "selected" : ""}>Quý ${q} (T${(q - 1) * 3 + 1}–T${q * 3})</option>`
      ).join("");
    } else {
      wrap.hidden = true;
      wrap.style.setProperty("display", "none", "important"); /* thắng .d-flex */
    }
  }

  function renderSmartAnalytics() {
    const body = document.getElementById("saResultBody");
    const yearSel = document.getElementById("saYearSelect");
    if (!body) return;

    const appState = (typeof state !== "undefined" ? state : { kpiServices: [], rawServices: [] }) /* const state không nằm trong window */;
    const years = collectAvailableYears(appState.kpiServices || [], appState.rawServices || []);
    if (yearSel && (!yearSel.options.length || yearSel.options.length !== years.length)) {
      yearSel.innerHTML = years.map(y =>
        `<option value="${y}" ${y === Number(saState.year) ? "selected" : ""}>Năm ${y}</option>`
      ).join("");
    }
    populateSubSelector();

    const res = computeAdaptiveAnalysis(appState, saState);
    const { cur, period, deltas, thresholds, forecast } = res;

    // Lọc danh sách MST
    const q = saState.query.trim().toLowerCase();
    const filteredMst = res.mstList.filter(m => {
      if (saState.groupFilter !== "all" && m.group !== saState.groupFilter) return false;
      if (!q) return true;
      return m.mst.toLowerCase().includes(q) || m.name.toLowerCase().includes(q);
    });

    const groupBadge = (g, lbl) => {
      const map = {
        vip: "bg-success-subtle text-success-emphasis border-success-subtle",
        loyal: "bg-primary-subtle text-primary-emphasis border-primary-subtle",
        new: "bg-info-subtle text-info-emphasis border-info-subtle",
        care: "bg-danger-subtle text-danger-emphasis border-danger-subtle",
        stable: "bg-secondary-subtle text-secondary-emphasis border-secondary-subtle"
      };
      return `<span class="badge border ${map[g] || map.stable}">${esc(lbl)}</span>`;
    };

    const counts = {
      all: res.mstList.length,
      vip: res.mstList.filter(x => x.group === "vip").length,
      loyal: res.mstList.filter(x => x.group === "loyal").length,
      new: res.mstList.filter(x => x.group === "new").length,
      care: res.mstList.filter(x => x.group === "care").length
    };

    body.innerHTML = `
      <div class="row g-2 mb-3">
        <div class="col-6 col-lg-3">
          <div class="sa-kpi">
            <div class="sa-kpi-label">Doanh thu ${esc(period.label)}</div>
            <div class="sa-kpi-val text-primary">${vnd(cur.revenue)}</div>
            <div>${fmtDelta(deltas.prev)} <span class="text-muted small">vs ${esc(period.prevLabel)}</span></div>
          </div>
        </div>
        <div class="col-6 col-lg-3">
          <div class="sa-kpi">
            <div class="sa-kpi-label">Giao dịch &amp; MST</div>
            <div class="sa-kpi-val">${cur.totalTx} <span class="fs-6 fw-normal text-muted">GD · ${cur.uniqueMst} MST</span></div>
            <div class="small text-muted">TB ${vnd(cur.avgTx)} / GD</div>
          </div>
        </div>
        <div class="col-6 col-lg-3">
          <div class="sa-kpi">
            <div class="sa-kpi-label">Mua mới vs Gia hạn</div>
            <div class="sa-kpi-val">${cur.newCount} <span class="fs-6 text-muted">/</span> ${cur.renewCount}</div>
            <div class="small text-muted">Tỷ trọng gia hạn: <strong>${cur.renewShare.toFixed(1)}%</strong></div>
          </div>
        </div>
        <div class="col-6 col-lg-3">
          <div class="sa-kpi">
            <div class="sa-kpi-label">Đã thu / Công nợ</div>
            <div class="sa-kpi-val ${cur.debt > 0 ? "text-danger" : "text-success"}">${cur.paidRate.toFixed(1)}%</div>
            <div class="small text-muted">Nợ kỳ này: <strong>${vnd(cur.debt)}</strong></div>
          </div>
        </div>
      </div>

      <div class="row g-3 mb-3">
        <div class="col-12 col-lg-7">
          <div class="sa-panel h-100">
            <h6 class="sa-panel-title"><i class="fa-solid fa-lightbulb text-warning me-1"></i>Đánh giá tổng quan thích ứng (dữ liệu thực)</h6>
            <ul class="sa-list mb-2">${res.insights.map(t => `<li>${boldMd(t)}</li>`).join("")}</ul>
            ${res.warnings.length ? `<div class="sa-warn-box mb-2"><div class="fw-semibold small mb-1"><i class="fa-solid fa-triangle-exclamation me-1"></i>Cảnh báo cần lưu ý</div><ul class="sa-list mb-0">${res.warnings.map(t => `<li>${boldMd(t)}</li>`).join("")}</ul></div>` : ""}
            <div class="sa-action-box">
              <div class="fw-semibold small mb-1"><i class="fa-solid fa-bullseye me-1"></i>Khuyến nghị hành động</div>
              <ul class="sa-list mb-0">${res.actions.map(t => `<li>${boldMd(t)}</li>`).join("")}</ul>
            </div>
            <div class="text-muted mt-2" style="font-size:11px;">Ngưỡng tự tính từ data của bạn: Trung vị GD <strong>${vnd(thresholds.medianTx)}</strong> · P75 <strong>${vnd(thresholds.p75Tx)}</strong> · Ngưỡng VIP <strong>${vnd(thresholds.vipThreshold)}</strong>. So sánh cùng kỳ (${esc(period.yoyLabel)}): ${fmtDelta(deltas.yoy)}.</div>
          </div>
        </div>
        <div class="col-12 col-lg-5">
          <div class="sa-panel h-100">
            <h6 class="sa-panel-title"><i class="fa-solid fa-layer-group text-primary me-1"></i>Cơ cấu dịch vụ &amp; Dự báo đến hạn</h6>
            ${cur.services.length ? `<div class="table-responsive mb-2"><table class="table table-sm align-middle mb-0 sa-table">
              <thead><tr><th>Dịch vụ</th><th class="text-center">Mới/GH</th><th class="text-end">Doanh thu</th></tr></thead>
              <tbody>${cur.services.slice(0, 6).map(s => `<tr><td class="fw-medium">${esc(s.name)}</td><td class="text-center small">${s.newCount}/${s.renewCount}</td><td class="text-end">${vnd(s.revenue)}</td></tr>`).join("")}</tbody>
            </table></div>` : `<div class="text-muted small mb-2">Chưa có giao dịch dịch vụ trong kỳ này.</div>`}
            <div class="sa-forecast-box">
              <div class="small fw-semibold"><i class="fa-solid fa-calendar-check me-1"></i>Đến hạn trong ${esc(period.label)}</div>
              <div class="d-flex justify-content-between align-items-baseline mt-1">
                <span><strong>${forecast.count}</strong> gói cần theo dõi</span>
                <span class="fw-bold text-primary">~${vnd(forecast.revenue)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="sa-panel">
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
          <h6 class="sa-panel-title mb-0"><i class="fa-solid fa-building-user text-info me-1"></i>Hành vi giao dịch theo từng MST (${filteredMst.length})</h6>
          <input type="text" id="saMstSearch" class="form-control form-control-sm" style="max-width:240px;" placeholder="Tìm MST / Tên DN..." value="${esc(saState.query)}">
        </div>
        <div class="d-flex flex-wrap gap-1 mb-2">
          ${[["all", "Tất cả"], ["vip", "VIP / Nòng cốt"], ["loyal", "Gia hạn đều"], ["new", "Khách mới"], ["care", "Cần chăm sóc"]].map(([k, l]) =>
            `<button type="button" class="btn btn-sm ${saState.groupFilter === k ? "btn-primary" : "btn-outline-secondary"} sa-chip" data-sa-group="${k}">${l} (${counts[k] || 0})</button>`
          ).join("")}
        </div>
        <div class="table-responsive" style="max-height:280px;">
          <table class="table table-sm table-hover align-middle mb-0 sa-table">
            <thead class="sticky-top"><tr><th>MST / Doanh nghiệp</th><th class="text-center">Mới</th><th class="text-center">Gia hạn</th><th class="text-end">Kỳ này</th><th class="text-end">Tổng lũy kế</th><th class="text-end">Công nợ</th><th class="text-center">Nhóm</th></tr></thead>
            <tbody>
              ${filteredMst.length ? filteredMst.slice(0, 80).map(m => `<tr>
                <td><div class="fw-semibold small">${esc(m.name)}</div><div class="text-muted" style="font-size:11px;">${esc(m.mst)} · ${m.services.size} DV</div></td>
                <td class="text-center">${m.newCount}</td>
                <td class="text-center">${m.renewCount}</td>
                <td class="text-end">${vnd(m.curRev)}</td>
                <td class="text-end fw-medium">${vnd(m.totalRev)}</td>
                <td class="text-end ${m.debt > 0 ? "text-danger fw-semibold" : "text-muted"}">${m.debt > 0 ? vnd(m.debt) : "0 đ"}</td>
                <td class="text-center">${groupBadge(m.group, m.groupLabel)}</td>
              </tr>`).join("") : `<tr><td colspan="7" class="text-center text-muted py-3">Không có MST phù hợp bộ lọc.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;

    body.querySelectorAll("[data-sa-group]").forEach(btn => {
      btn.addEventListener("click", () => {
        saState.groupFilter = btn.getAttribute("data-sa-group");
        renderSmartAnalytics();
      });
    });
    const searchEl = document.getElementById("saMstSearch");
    if (searchEl) {
      searchEl.addEventListener("input", () => {
        const pos = searchEl.selectionStart || 0;
        saState.query = searchEl.value;
        renderSmartAnalytics();
        const next = document.getElementById("saMstSearch");
        if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch (e) {} }
      });
    }
  }

  function openSmartAnalyticsModal() {
    const modalEl = document.getElementById("smartAnalyticsModal");
    if (!modalEl) return;
    if (global.bootstrap && global.bootstrap.Modal) {
      global.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
    renderSmartAnalytics();
  }

  function bindUI() {
    const modeSel = document.getElementById("saModeSelect");
    const yearSel = document.getElementById("saYearSelect");
    const subSel = document.getElementById("saSubSelect");
    if (modeSel) {
      modeSel.addEventListener("change", () => {
        saState.mode = modeSel.value;
        if (saState.mode === "quarter") saState.sub = Math.ceil((new Date().getMonth() + 1) / 3);
        else if (saState.mode === "month") saState.sub = new Date().getMonth() + 1;
        renderSmartAnalytics();
      });
    }
    if (yearSel) {
      yearSel.addEventListener("change", () => {
        saState.year = Number(yearSel.value) || new Date().getFullYear();
        renderSmartAnalytics();
      });
    }
    if (subSel) {
      subSel.addEventListener("change", () => {
        saState.sub = Number(subSel.value) || 1;
        renderSmartAnalytics();
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindUI);
  } else {
    bindUI();
  }

  global.SmartAnalytics = {
    open: openSmartAnalyticsModal,
    render: renderSmartAnalytics,
    compute: computeAdaptiveAnalysis,
    MIN_YEAR, MAX_YEAR
  };
  global.openSmartAnalyticsModal = openSmartAnalyticsModal;
})(window);
