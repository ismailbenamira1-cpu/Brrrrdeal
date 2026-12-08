(() => {
  "use strict";

  const STORAGE_KEY = "brrrr_saved_deals_v1";

  const PRESETS = {
    good: {
      address: "412 Maple Ave",
      city: "Indianapolis",
      state: "IN",
      propertyType: "Single Family",
      sqft: 1450,
      purchasePrice: 118000,
      arv: 210000,
      rehabBudget: 25000,
      rehabContingencyPct: 10,
      rehabMonths: 3,
      buyClosingPct: 2.5,
      financingMode: "hard_money",
      downPaymentPct: 25,
      rehabFinancedPct: 0,
      hmRate: 10,
      hmPoints: 2,
      refiLtv: 75,
      refiRate: 6.25,
      refiTermYears: 30,
      refiPointsPct: 1.0,
      refiClosingPct: 1.5,
      monthlyRent: 1850,
      otherIncome: 0,
      taxes: 2100,
      insurance: 1150,
      pmPct: 8,
      vacancyPct: 5,
      maintPct: 7,
      capexPct: 4,
      utilitiesOwner: 0,
      hoaOther: 0,
      minCoc: 8,
      minDscr: 1.15
    },
    weak: {
      address: "1842 Oakridge Ln",
      city: "Austin",
      state: "TX",
      propertyType: "Single Family",
      sqft: 1620,
      purchasePrice: 265000,
      arv: 355000,
      rehabBudget: 38000,
      rehabContingencyPct: 10,
      rehabMonths: 3,
      buyClosingPct: 2.5,
      financingMode: "hard_money",
      downPaymentPct: 20,
      rehabFinancedPct: 0,
      hmRate: 10.5,
      hmPoints: 2,
      refiLtv: 75,
      refiRate: 6.75,
      refiTermYears: 30,
      refiPointsPct: 1.0,
      refiClosingPct: 1.5,
      monthlyRent: 2450,
      otherIncome: 0,
      taxes: 5800,
      insurance: 1900,
      pmPct: 8,
      vacancyPct: 5,
      maintPct: 7,
      capexPct: 5,
      utilitiesOwner: 0,
      hoaOther: 0,
      minCoc: 8,
      minDscr: 1.20
    }
  };

  const FIELD_IDS = Object.keys(PRESETS.good);
  let lastSnapshot = null;

  // --- Formatting Helpers ---
  const fmtMoney = (v) => {
    if (!Number.isFinite(v)) return v > 0 ? "∞" : "-∞";
    const sign = v < 0 ? "-" : "";
    return sign + "$" + Math.round(Math.abs(v)).toLocaleString("en-US");
  };

  const fmtPct = (v, decimals = 1) => {
    if (v === Infinity) return "∞";
    if (v === -Infinity) return "-∞";
    return (v * 100).toFixed(decimals) + "%";
  };

  const clamp = (val, min, max) => Math.min(Math.max(val, min), max);

  function monthlyMortgagePI(principal, annualRate, years) {
    if (principal <= 0 || years <= 0) return 0;
    const r = annualRate / 12;
    const n = years * 12;
    if (r === 0) return principal / n;
    return (principal * (r * Math.pow(1 + r, n))) / (Math.pow(1 + r, n) - 1);
  }

  // --- Core BRRRR Financial Engine ---
  function calculateBRRRR(d) {
    const cont = d.rehabContingencyPct / 100;
    const buyClosePct = d.buyClosingPct / 100;
    const downPct = clamp(d.downPaymentPct / 100, 0, 1);
    const rehabFinPct = clamp(d.rehabFinancedPct / 100, 0, 1);
    const hmRate = d.hmRate / 100;
    const hmPts = d.hmPoints / 100;

    const refiLtv = d.refiLtv / 100;
    const refiRate = d.refiRate / 100;
    const refiPtsPct = d.refiPointsPct / 100;
    const refiClosePct = d.refiClosingPct / 100;

    const pmPct = d.pmPct / 100;
    const vacPct = d.vacancyPct / 100;
    const maintPct = d.maintPct / 100;
    const capexPct = d.capexPct / 100;
    const minCoc = d.minCoc / 100;

    // 1. Acquisition & Rehab
    const rehabTotal = d.rehabBudget * (1 + cont);
    const buyClosing = d.purchasePrice * buyClosePct;
    const holdingCosts = ((d.taxes + d.insurance) / 12 + 200) * d.rehabMonths;
    const totalProjectCost = d.purchasePrice + buyClosing + rehabTotal + holdingCosts;
    const forcedEquity = d.arv - totalProjectCost;

    // 2. 70% Rule
    const maxOffer70 = d.arv * 0.70 - d.rehabBudget;
    const actual70 = d.purchasePrice + d.rehabBudget;
    const pass70 = actual70 <= d.arv * 0.70;

    // 3. Purchase / Bridge Financing
    let bridgeLoan = 0;
    let bridgePoints = 0;
    let bridgeInterest = 0;
    let cashPreRefi = 0;

    if (d.financingMode === "cash") {
      cashPreRefi = totalProjectCost;
    } else {
      const downPayment = d.purchasePrice * downPct;
      const purchaseLoan = Math.max(0, d.purchasePrice - downPayment);
      const rehabLoan = rehabTotal * rehabFinPct;
      bridgeLoan = purchaseLoan + rehabLoan;
      bridgePoints = bridgeLoan * hmPts;
      bridgeInterest = (purchaseLoan + 0.5 * rehabLoan) * hmRate * (d.rehabMonths / 12);
      cashPreRefi =
        downPayment +
        (rehabTotal - rehabLoan) +
        bridgePoints +
        buyClosing +
        holdingCosts +
        bridgeInterest;
    }

    // 4. Refinance
    const newLoan = d.arv * refiLtv;
    const refiCosts = newLoan * (refiPtsPct + refiClosePct);
    const netCashOut = newLoan - bridgeLoan - refiCosts;
    const cashLeft = Math.max(0, cashPreRefi - netCashOut);
    const excessCashOut = Math.max(0, netCashOut - cashPreRefi);
    const capRecoveredPct = cashPreRefi > 0 ? Math.max(0, netCashOut / cashPreRefi) : 0;
    const monthlyPI = monthlyMortgagePI(newLoan, refiRate, d.refiTermYears);

    // 5. Stabilized Operations (Year 1)
    const grossMonthly = d.monthlyRent + d.otherIncome;
    const grossAnnual = grossMonthly * 12;
    const vacancyLoss = grossAnnual * vacPct;
    const collected = Math.max(0, grossAnnual - vacancyLoss);
    const pmExp = collected * pmPct;
    const maintExp = grossAnnual * maintPct;
    const capexExp = grossAnnual * capexPct;
    const totalOpex =
      d.taxes +
      d.insurance +
      pmExp +
      maintExp +
      vacancyLoss +
      capexExp +
      d.utilitiesOwner +
      d.hoaOther;

    const noi = grossAnnual - totalOpex;
    const annualDebt = monthlyPI * 12;
    const annualCf = noi - annualDebt;
    const monthlyCf = annualCf / 12;

    let coc = 0;
    if (cashLeft <= 1) {
      coc = annualCf > 0 ? Infinity : annualCf < 0 ? -Infinity : 0;
    } else {
      coc = annualCf / cashLeft;
    }

    const capRate = d.arv > 0 ? noi / d.arv : 0;
    const dscr = annualDebt > 0 ? noi / annualDebt : Infinity;
    const rentToCost = totalProjectCost > 0 ? d.monthlyRent / totalProjectCost : 0;

    // 6. Investor Scorecard & Verdict
    const positiveCf = annualCf > 0;
    const infiniteReturn = cashLeft <= 1 && positiveCf;
    const nearInfinite = cashLeft < 2500 && positiveCf;
    const meetsDscr = dscr >= d.minDscr;
    const meetsCoc = (coc >= minCoc && positiveCf) || infiniteReturn;

    let verdict = "REVIEW NEEDED";
    let bannerClass = "weak";
    if (infiniteReturn && meetsDscr) {
      verdict = "STRONG BRRRR CANDIDATE";
      bannerClass = "strong";
    } else if ((meetsCoc || nearInfinite) && positiveCf && meetsDscr) {
      verdict = "SOLID DEAL";
      bannerClass = "solid";
    } else if (positiveCf) {
      verdict = "MARGINAL";
      bannerClass = "marginal";
    }

    return {
      rehabTotal,
      buyClosing,
      holdingCosts,
      totalProjectCost,
      forcedEquity,
      maxOffer70,
      actual70,
      pass70,
      bridgeLoan,
      bridgePoints,
      bridgeInterest,
      cashPreRefi,
      newLoan,
      refiCosts,
      netCashOut,
      cashLeft,
      excessCashOut,
      capRecoveredPct,
      monthlyPI,
      grossMonthly,
      grossAnnual,
      vacancyLoss,
      pmExp,
      maintExp,
      capexExp,
      totalOpex,
      noi,
      annualDebt,
      annualCf,
      monthlyCf,
      coc,
      capRate,
      dscr,
      rentToCost,
      positiveCf,
      infiniteReturn,
      meetsDscr,
      meetsCoc,
      verdict,
      bannerClass
    };
  }

  // --- DOM Helpers ---
  function readInputs() {
    const deal = {};
    for (const id of FIELD_IDS) {
      const el = document.getElementById(id);
      deal[id] = el.type === "number" ? parseFloat(el.value) || 0 : el.value;
    }
    return deal;
  }

  function writeInputs(deal) {
    for (const id of FIELD_IDS) {
      if (deal[id] !== undefined) {
        document.getElementById(id).value = deal[id];
      }
    }
    syncBridgeVisibility();
    render();
  }

  function syncBridgeVisibility() {
    const mode = document.getElementById("financingMode").value;
    document.getElementById("bridgeFields").classList.toggle("disabled-block", mode === "cash");
  }

  function fillKeyValueTable(tableEl, rows) {
    tableEl.innerHTML = "";
    for (const [label, val, rowClass] of rows) {
      const tr = document.createElement("tr");
      if (rowClass) tr.className = rowClass;
      const tdLabel = document.createElement("td");
      tdLabel.textContent = label;
      const tdVal = document.createElement("td");
      tdVal.className = "num";
      tdVal.textContent = val;
      tr.append(tdLabel, tdVal);
      tableEl.appendChild(tr);
    }
  }

  // --- Render UI ---
  function render() {
    const d = readInputs();
    const r = calculateBRRRR(d);
    lastSnapshot = { inputs: d, analysis: r };

    // Verdict banner
    const banner = document.getElementById("verdictBanner");
    banner.className = "verdict-banner " + r.bannerClass;
    banner.textContent = `${r.verdict} — ${d.address}, ${d.city}, ${d.state} | DSCR ${
      r.dscr === Infinity ? "∞" : r.dscr.toFixed(2) + "x"
    } | Monthly Cash Flow ${fmtMoney(r.monthlyCf)}`;

    // KPIs
    document.getElementById("kpiMonthlyCf").textContent = fmtMoney(r.monthlyCf);
    document.getElementById("kpiAnnualCf").textContent = fmtMoney(r.annualCf) + "/yr";
    document.getElementById("kpiCapRec").textContent = fmtPct(r.capRecoveredPct);
    document.getElementById("kpiCashOut").textContent = fmtMoney(r.netCashOut) + " net out";
    document.getElementById("kpiCashLeft").textContent = fmtMoney(r.cashLeft);
    document.getElementById("kpiPreRefi").textContent = fmtMoney(r.cashPreRefi) + " pre-refi";
    document.getElementById("kpiDscr").textContent = r.dscr === Infinity ? "∞" : r.dscr.toFixed(2) + "x";
    document.getElementById("kpiDscrTarget").textContent = "Target " + d.minDscr.toFixed(2) + "x";
    document.getElementById("kpiCoc").textContent = fmtPct(r.coc);
    document.getElementById("kpiCapRate").textContent = "Cap Rate " + fmtPct(r.capRate);

    // Visual meters
    const recPct = clamp(r.capRecoveredPct * 100, 0, 100);
    document.getElementById("recoveryBarFill").style.width = recPct.toFixed(1) + "%";
    document.getElementById("recoveryBarLabel").textContent = fmtPct(r.capRecoveredPct);

    const splitBar = document.getElementById("monthlySplitBar");
    const splitLegend = document.getElementById("monthlySplitLegend");
    splitBar.innerHTML = "";
    splitLegend.innerHTML = "";

    const monthlyOpex = r.totalOpex / 12;
    const monthlyDebt = r.monthlyPI;
    const base = Math.max(r.grossMonthly, monthlyOpex + monthlyDebt, 1);
    const segments = [
      { label: "OpEx", val: monthlyOpex, cls: "seg-opex", color: "#f59e0b" },
      { label: "Debt P&I", val: monthlyDebt, cls: "seg-debt", color: "#38bdf8" }
    ];
    if (r.monthlyCf >= 0) {
      segments.push({ label: "Cash Flow", val: r.monthlyCf, cls: "seg-cf", color: "#22c55e" });
    } else {
      segments.push({ label: "Shortfall", val: Math.abs(r.monthlyCf), cls: "seg-loss", color: "#ef4444" });
    }

    for (const seg of segments) {
      const div = document.createElement("div");
      div.className = seg.cls;
      div.style.width = ((seg.val / base) * 100).toFixed(1) + "%";
      splitBar.appendChild(div);

      const item = document.createElement("span");
      const dot = document.createElement("i");
      dot.className = "dot";
      dot.style.background = seg.color;
      item.append(dot, document.createTextNode(`${seg.label}: ${fmtMoney(seg.val)}`));
      splitLegend.appendChild(item);
    }

    // Scorecard checklist
    const checks = [
      ["70% Rule", r.pass70, `Max Offer ${fmtMoney(r.maxOffer70)}`],
      ["Positive Cash Flow", r.positiveCf, `${fmtMoney(r.monthlyCf)}/mo`],
      [`DSCR ≥ ${d.minDscr.toFixed(2)}x`, r.meetsDscr, r.dscr === Infinity ? "∞" : `${r.dscr.toFixed(2)}x`],
      [`CoC ≥ ${d.minCoc}%`, r.meetsCoc, fmtPct(r.coc)],
      ["Infinite Return", r.infiniteReturn, r.infiniteReturn ? "100%+ Recovered" : `${fmtMoney(r.cashLeft)} left`]
    ];
    const checklistEl = document.getElementById("scorecardChecklist");
    checklistEl.innerHTML = "";
    for (const [name, ok, detail] of checks) {
      const box = document.createElement("div");
      box.className = "check-item";
      const pill = document.createElement("span");
      pill.className = "pill " + (ok ? "pass" : "fail");
      pill.textContent = ok ? "PASS" : "FAIL";
      box.append(pill, document.createTextNode(` ${name} (${detail})`));
      checklistEl.appendChild(box);
    }

    // Financial Tables
    fillKeyValueTable(document.getElementById("acqTable"), [
      ["Purchase Price", fmtMoney(d.purchasePrice)],
      ["Rehab + Contingency", fmtMoney(r.rehabTotal)],
      ["Buy Closing Costs", fmtMoney(r.buyClosing)],
      ["Holding Costs (Rehab)", fmtMoney(r.holdingCosts)],
      ["Total Project Cost", fmtMoney(r.totalProjectCost), "total"],
      ["After Repair Value (ARV)", fmtMoney(d.arv)],
      ["Forced Equity Created", fmtMoney(r.forcedEquity), "total"],
      ["Bridge Loan Amount", fmtMoney(r.bridgeLoan)],
      ["Bridge Points + Interest", fmtMoney(r.bridgePoints + r.bridgeInterest)],
      ["Cash Invested Pre-Refi", fmtMoney(r.cashPreRefi), "total"],
      ["New Refi Loan", fmtMoney(r.newLoan)],
      ["Refi Closing + Points", fmtMoney(r.refiCosts)],
      ["Monthly P&I", fmtMoney(r.monthlyPI)],
      ["Net Cash-Out / (In)", fmtMoney(r.netCashOut)],
      ["Cash Left in Deal", fmtMoney(r.cashLeft), "total"]
    ]);

    fillKeyValueTable(document.getElementById("opsTable"), [
      ["Gross Annual Income", fmtMoney(r.grossAnnual)],
      ["Vacancy Loss", "-" + fmtMoney(r.vacancyLoss)],
      ["Property Taxes", fmtMoney(d.taxes)],
      ["Insurance", fmtMoney(d.insurance)],
      ["Property Management", fmtMoney(r.pmExp)],
      ["Maintenance", fmtMoney(r.maintExp)],
      ["CapEx Reserve", fmtMoney(r.capexExp)],
      ["Owner Utilities & HOA", fmtMoney(d.utilitiesOwner + d.hoaOther)],
      ["Total Operating Expenses", fmtMoney(r.totalOpex), "total"],
      ["Net Operating Income (NOI)", fmtMoney(r.noi), "total"],
      ["Annual Debt Service", fmtMoney(r.annualDebt)],
      ["Annual Cash Flow", fmtMoney(r.annualCf), "total"],
      ["Cap Rate (on ARV)", fmtPct(r.capRate, 2)],
      ["Rent-to-Total-Cost Ratio", fmtPct(r.rentToCost, 2)]
    ]);

    renderSensitivities(d);
  }

  function renderSensitivities(d) {
    // 1. Rent vs Refi Rate -> Monthly Cash Flow
    const rentDeltas = [-0.10, -0.05, 0, 0.05, 0.10];
    const rateDeltas = [-1.0, -0.5, 0, 0.5, 1.0];
    const s1 = document.getElementById("sens1Table");
    s1.innerHTML = "";

    const head1 = document.createElement("tr");
    const h1Title = document.createElement("th");
    h1Title.textContent = "Rent Δ";
    head1.appendChild(h1Title);
    for (const rd of rateDeltas) {
      const th = document.createElement("th");
      th.className = "num";
      th.textContent = Math.max(0, d.refiRate + rd).toFixed(2) + "%";
      head1.appendChild(th);
    }
    s1.appendChild(head1);

    for (const rnt of rentDeltas) {
      const tr = document.createElement("tr");
      const label = document.createElement("td");
      label.textContent = (rnt >= 0 ? "+" : "") + (rnt * 100).toFixed(0) + "%";
      tr.appendChild(label);

      for (const rd of rateDeltas) {
        const sim = calculateBRRRR({
          ...d,
          monthlyRent: d.monthlyRent * (1 + rnt),
          refiRate: Math.max(0, d.refiRate + rd)
        });
        const td = document.createElement("td");
        td.className = "num " + (sim.monthlyCf > 50 ? "cell-good" : sim.monthlyCf < 0 ? "cell-bad" : "cell-mid");
        td.textContent = fmtMoney(sim.monthlyCf);
        tr.appendChild(td);
      }
      s1.appendChild(tr);
    }

    // 2. ARV vs Rehab Overrun -> Cash Left in Deal
    const arvDeltas = [-0.10, -0.05, 0, 0.05, 0.10];
    const rehabDeltas = [-0.10, 0, 0.15, 0.30, 0.50];
    const s2 = document.getElementById("sens2Table");
    s2.innerHTML = "";

    const head2 = document.createElement("tr");
    const h2Title = document.createElement("th");
    h2Title.textContent = "ARV Δ";
    head2.appendChild(h2Title);
    for (const rh of rehabDeltas) {
      const th = document.createElement("th");
      th.className = "num";
      th.textContent = (rh >= 0 ? "+" : "") + (rh * 100).toFixed(0) + "% rehab";
      head2.appendChild(th);
    }
    s2.appendChild(head2);

    for (const ad of arvDeltas) {
      const tr = document.createElement("tr");
      const label = document.createElement("td");
      label.textContent = (ad >= 0 ? "+" : "") + (ad * 100).toFixed(0) + "%";
      tr.appendChild(label);

      for (const rh of rehabDeltas) {
        const sim = calculateBRRRR({
          ...d,
          arv: d.arv * (1 + ad),
          rehabBudget: d.rehabBudget * (1 + rh)
        });
        const td = document.createElement("td");
        td.className = "num " + (sim.cashLeft <= 100 ? "cell-good" : sim.cashLeft > 15000 ? "cell-bad" : "cell-mid");
        td.textContent = fmtMoney(sim.cashLeft);
        tr.appendChild(td);
      }
      s2.appendChild(tr);
    }
  }

  // --- Saved Deals (localStorage) ---
  function getSavedDeals() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    } catch {
      return [];
    }
  }

  function setSavedDeals(list) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }

  function renderSavedDeals() {
    const list = getSavedDeals();
    const table = document.getElementById("savedDealsTable");
    const body = document.getElementById("savedDealsBody");
    const emptyMsg = document.getElementById("savedEmptyMsg");

    body.innerHTML = "";
    if (!list.length) {
      table.hidden = true;
      emptyMsg.hidden = false;
      return;
    }

    table.hidden = false;
    emptyMsg.hidden = true;

    list.forEach((entry, idx) => {
      const tr = document.createElement("tr");
      const res = calculateBRRRR(entry.inputs);

      const cells = [
        `${entry.inputs.address}, ${entry.inputs.city}, ${entry.inputs.state}`,
        fmtMoney(entry.inputs.purchasePrice),
        fmtMoney(entry.inputs.arv),
        fmtMoney(res.monthlyCf),
        fmtMoney(res.cashLeft),
        res.dscr === Infinity ? "∞" : res.dscr.toFixed(2) + "x",
        res.verdict
      ];

      cells.forEach((txt, cIdx) => {
        const td = document.createElement("td");
        if (cIdx >= 1 && cIdx <= 5) td.className = "num";
        td.textContent = txt;
        tr.appendChild(td);
      });

      const actionTd = document.createElement("td");
      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "mini-btn";
      loadBtn.textContent = "Load";
      loadBtn.addEventListener("click", () => writeInputs(entry.inputs));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "mini-btn";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", () => {
        const updated = getSavedDeals().filter((_, i) => i !== idx);
        setSavedDeals(updated);
        renderSavedDeals();
      });

      actionTd.append(loadBtn, delBtn);
      tr.appendChild(actionTd);
      body.appendChild(tr);
    });
  }

  // --- Exports ---
  function triggerDownload(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportJson() {
    if (!lastSnapshot) return;
    triggerDownload(
      "brrrr_analysis.json",
      JSON.stringify(lastSnapshot, null, 2),
      "application/json"
    );
  }

  function exportCsv() {
    if (!lastSnapshot) return;
    const { inputs: d, analysis: r } = lastSnapshot;
    const rows = [
      ["Metric", "Value"],
      ["Address", `${d.address}, ${d.city}, ${d.state}`],
      ["Property Type", d.propertyType],
      ["Purchase Price", d.purchasePrice],
      ["Rehab + Contingency", r.rehabTotal.toFixed(2)],
      ["Total Project Cost", r.totalProjectCost.toFixed(2)],
      ["After Repair Value", d.arv],
      ["Forced Equity", r.forcedEquity.toFixed(2)],
      ["70% Rule Max Offer", r.maxOffer70.toFixed(2)],
      ["Cash Invested Pre-Refi", r.cashPreRefi.toFixed(2)],
      ["New Refi Loan", r.newLoan.toFixed(2)],
      ["Cash Left in Deal", r.cashLeft.toFixed(2)],
      ["Annual NOI", r.noi.toFixed(2)],
      ["Annual Debt Service", r.annualDebt.toFixed(2)],
      ["Monthly Cash Flow", r.monthlyCf.toFixed(2)],
      ["DSCR", r.dscr === Infinity ? "Infinite" : r.dscr.toFixed(2)],
      ["Cap Rate (%)", (r.capRate * 100).toFixed(2)],
      ["Verdict", r.verdict]
    ];
    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    triggerDownload("brrrr_analysis.csv", csv, "text/csv;charset=utf-8;");
  }

  // --- Event Wiring ---
  for (const id of FIELD_IDS) {
    const el = document.getElementById(id);
    el.addEventListener("input", () => {
      if (id === "financingMode") syncBridgeVisibility();
      render();
    });
  }

  document.getElementById("btnPresetGood").addEventListener("click", () => writeInputs(PRESETS.good));
  document.getElementById("btnPresetWeak").addEventListener("click", () => writeInputs(PRESETS.weak));
  document.getElementById("btnSaveDeal").addEventListener("click", () => {
    const list = getSavedDeals();
    list.unshift({ savedAt: new Date().toISOString(), inputs: readInputs() });
    setSavedDeals(list);
    renderSavedDeals();
  });
  document.getElementById("btnClearSaved").addEventListener("click", () => {
    setSavedDeals([]);
    renderSavedDeals();
  });
  document.getElementById("btnExportJson").addEventListener("click", exportJson);
  document.getElementById("btnExportCsv").addEventListener("click", exportCsv);
  document.getElementById("btnPrint").addEventListener("click", () => window.print());

  // Boot
  writeInputs(PRESETS.good);
  renderSavedDeals();
})();