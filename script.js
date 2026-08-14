(function () {
  "use strict";

  var initialSection = location.hash.slice(1);
  var isBootstrapping = true;
  var Core = window.MortgageCore;
  var EURIBOR_API = "https://app.bde.es/bierest/resources/srdatosapp/favoritas?idioma=es&series=D_1NBAF472";
  var EURIBOR_CACHE_KEY = "mi-hipoteca-euribor-cache";
  var EURIBOR_FALLBACK = { value: 2.798, referenceDate: "2026-06-01" };
  if (initialSection) history.replaceState(null, "", location.pathname + location.search);

  var DEFAULTS = {
    name: "Maker",
    price: 265000,
    ltv: 80,
    years: 25,
    tin: 2.75,
    mortgageType: "fixed",
    fixedTin: 2.75,
    fixedYears: 10,
    euribor: 2.798,
    euriborDate: "2026-06-01",
    spread: 0.8,
    reviewMonths: 12,
    homeInsurance: 29,
    lifeInsurance: 21,
    startDate: "2024-02-01",
    region: "Madrid"
  };

  var REGIONS = {
    "Andalucía": 7, "Aragón": 8, "Asturias": 8, "Baleares": 8, "Canarias": 6.5,
    "Cantabria": 9, "Castilla-La Mancha": 9, "Castilla y León": 8, "Cataluña": 10,
    "Ceuta": 6, "Comunidad Valenciana": 10, "Extremadura": 8, "Galicia": 9,
    "Madrid": 6, "Melilla": 6, "Murcia": 8, "Navarra": 6, "País Vasco": 4, "La Rioja": 7
  };

  var money = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  var money2 = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var state = {
    loan: loadLoan(),
    euribor: loadEuribor(),
    today: toInputDate(new Date()),
    extra: 100,
    scheduleYear: "all",
    theme: localStorage.getItem("mi-hipoteca-theme") === "dark" ? "dark" : "light"
  };

  function loadLoan() {
    try {
      return Core.normalizeLoan(Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem("mi-hipoteca-data") || "{}")));
    } catch (error) {
      return Core.normalizeLoan(DEFAULTS);
    }
  }

  function loadEuribor() {
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(EURIBOR_CACHE_KEY) || "null"); } catch (error) { cached = null; }
    return Core.resolveEuribor(null, cached, EURIBOR_FALLBACK);
  }

  function parseDate(value) {
    var parts = value.split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2], 12);
  }

  function toInputDate(date) {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  }

  function addMonths(date, months) {
    var result = new Date(date);
    var day = result.getDate();
    result.setDate(1);
    result.setMonth(result.getMonth() + months);
    result.setDate(Math.min(day, new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate()));
    return result;
  }

  function fullMonthsBetween(start, end) {
    var months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth();
    if (end.getDate() < start.getDate()) months -= 1;
    return Math.max(0, months);
  }

  function buildSchedule(principal, annualRate, months) {
    var monthlyRate = annualRate / 100 / 12;
    var payment = monthlyRate === 0 ? principal / months : principal * monthlyRate / (1 - Math.pow(1 + monthlyRate, -months));
    var rows = [{ month: 0, payment: 0, interest: 0, principal: 0, outstanding: principal }];
    var outstanding = principal;
    for (var month = 1; month <= months; month += 1) {
      var interest = outstanding * monthlyRate;
      var principalPaid = Math.min(outstanding, payment - interest);
      outstanding = Math.max(0, outstanding - principalPaid);
      rows.push({ month: month, payment: payment, interest: interest, principal: principalPaid, outstanding: outstanding });
    }
    return rows;
  }

  function calculate(loanOverride) {
    var loan = Core.normalizeLoan(loanOverride || state.loan);
    var principal = loan.price * Math.min(100, Math.max(0, loan.ltv)) / 100;
    var rateModel = Core.buildMortgageSchedule(principal, loan);
    var months = rateModel.months;
    var schedule = rateModel.schedule;
    var start = parseDate(loan.startDate);
    var current = parseDate(state.today);
    var elapsed = Math.max(0, Math.min(months, fullMonthsBetween(start, current)));
    var row = schedule[elapsed];
    var pending = row.outstanding;
    var paid = principal - pending;
    var totalInterest = schedule.reduce(function (sum, item) { return sum + item.interest; }, 0);
    var interestPaid = schedule.slice(1, elapsed + 1).reduce(function (sum, item) { return sum + item.interest; }, 0);
    var futureInterest = Math.max(0, totalInterest - interestPaid);
    var nextDate = addMonths(start, Math.min(months, elapsed + 1));
    var remaining = Math.max(0, months - elapsed);
    var nextRow = schedule[Math.min(months, elapsed + 1)] || schedule[months];
    var monthly = nextRow ? nextRow.payment : 0;
    var monthlyTotal = monthly + loan.homeInsurance + loan.lifeInsurance;
    var completion = principal ? paid / principal * 100 : 0;
    var endDate = addMonths(start, months);
    var itpRate = REGIONS[loan.region] || 6;
    var itp = loan.price * itpRate / 100;
    var entry = loan.price - principal;
    var otherCosts = Math.round(1800 + Math.min(2200, loan.price * 0.006));
    return {
      principal: principal, months: months, schedule: schedule, start: start, current: current,
      elapsed: elapsed, pending: pending, paid: paid, totalInterest: totalInterest,
      interestPaid: interestPaid, futureInterest: futureInterest, nextDate: nextDate,
      remaining: remaining, monthly: monthly, monthlyTotal: monthlyTotal, completion: completion,
      endDate: endDate, itpRate: itpRate, itp: itp, entry: entry, otherCosts: otherCosts,
      currentRate: nextRow ? nextRow.annualRate : loan.fixedTin,
      currentPhase: nextRow ? nextRow.phase : loan.mortgageType,
      fixedMonths: rateModel.fixedMonths,
      variableMonths: rateModel.variableMonths,
      fixedRate: rateModel.fixedRate,
      variableRate: rateModel.variableRate,
      fixedPayment: rateModel.fixedPayment,
      variablePayment: rateModel.variablePayment,
      mortgageType: loan.mortgageType
    };
  }

  function calculateSaving(calc) {
    if (state.extra <= 0 || calc.pending <= 0) return { interest: 0, months: 0 };
    var balance = calc.pending;
    var interest = 0;
    var months = 0;
    while (balance > 0.01 && months < calc.remaining) {
      var scheduledRow = calc.schedule[Math.min(calc.schedule.length - 1, calc.elapsed + months + 1)];
      var rate = (scheduledRow ? scheduledRow.annualRate : calc.currentRate) / 100 / 12;
      var scheduledPayment = scheduledRow ? scheduledRow.payment : calc.monthly;
      var monthInterest = balance * rate;
      interest += monthInterest;
      balance = Math.max(0, balance - (Math.max(0, scheduledPayment - monthInterest) + state.extra));
      months += 1;
    }
    return { interest: Math.max(0, calc.futureInterest - interest), months: Math.max(0, calc.remaining - months) };
  }

  function monthLabel(total) {
    var years = Math.floor(total / 12);
    var months = total % 12;
    if (!years) return months + " " + (months === 1 ? "mes" : "meses");
    if (!months) return years + " " + (years === 1 ? "año" : "años");
    return years + " " + (years === 1 ? "año" : "años") + " y " + months + " " + (months === 1 ? "mes" : "meses");
  }

  function daysBetween(from, to) {
    return Math.max(0, Math.ceil((to.getTime() - from.getTime()) / 86400000));
  }

  function bind(name, value) {
    document.querySelectorAll("[data-bind=\"" + name + "\"]").forEach(function (node) { node.textContent = value; });
  }

  function render() {
    var calc = calculate();
    var saving = calculateSaving(calc);
    var loan = state.loan;
    var nextMonth = calc.nextDate.toLocaleDateString("es-ES", { month: "short" }).replace(".", "");
    var recommended = calc.entry + calc.itp + calc.otherCosts;
    var paidTotal = calc.paid + calc.interestPaid;
    var pendingTotal = calc.pending + calc.futureInterest;
    var totalLoan = calc.principal + calc.totalInterest;
    var paidCostPercent = totalLoan ? paidTotal / totalLoan * 100 : 0;
    var remainingCostPercent = Math.max(0, 100 - paidCostPercent);
    var nextMilestone = Math.min(totalLoan, Math.max(10000, (Math.floor(paidTotal / 10000) + 1) * 10000));
    var paymentRateLabel = loan.mortgageType === "fixed" ? "Fija" : (calc.currentPhase === "fixed" ? "Tramo fijo" : "Variable");
    var rateDetail = loan.mortgageType === "fixed"
      ? "Fijo durante todo el plazo"
      : (loan.mortgageType === "mixed"
        ? "Mixta · " + Math.round(loan.fixedYears) + " años fijos"
        : "Euríbor + " + loan.spread.toFixed(2).replace(".", ",") + "%");
    var values = {
      name: loan.name || "Maker",
      todayText: calc.current.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }),
      pendingMoney: money.format(calc.pending),
      principalMoney: money.format(calc.principal),
      completion: calc.completion.toFixed(1),
      completionRounded: calc.completion.toFixed(0),
      monthlyTotalMoney2: money2.format(calc.monthlyTotal),
      monthlyMoney2: money2.format(calc.monthly),
      nextDateLong: calc.nextDate.toLocaleDateString("es-ES", { day: "numeric", month: "long" }),
      remainingText: monthLabel(calc.remaining),
      endYear: calc.endDate.getFullYear(),
      startYear: calc.start.getFullYear(),
      tin: calc.currentRate.toFixed(2),
      paymentRateLabel: paymentRateLabel,
      rateDetail: rateDetail,
      paidMoney: money.format(calc.paid),
      paidTotalMoney: money.format(paidTotal),
      pendingTotalMoney: money.format(pendingTotal),
      paidCostPercent: paidCostPercent.toFixed(1),
      remainingCostPercent: remainingCostPercent.toFixed(1),
      nextMilestoneMoney: money.format(nextMilestone),
      futureInterestMoney: money.format(calc.futureInterest),
      interestPaidMoney: money.format(calc.interestPaid),
      totalLoanMoney: money.format(totalLoan),
      daysToNext: daysBetween(calc.current, calc.nextDate),
      nextMonth: nextMonth,
      nextDay: calc.nextDate.getDate(),
      nextYear: calc.nextDate.getFullYear(),
      insuranceMoney: money.format(loan.homeInsurance + loan.lifeInsurance),
      savingMoney: money.format(saving.interest),
      savingTime: monthLabel(saving.months),
      extraMoney: money.format(state.extra),
      totalMonths: calc.months,
      entryMoney: money.format(calc.entry),
      entryPercent: (100 - loan.ltv).toFixed(0),
      itpMoney: money.format(calc.itp),
      itpRate: calc.itpRate,
      region: loan.region,
      otherCostsMoney: money.format(calc.otherCosts),
      recommendedMoney: money.format(recommended),
      priceMoney: money.format(loan.price),
      notaryMoney: money.format(calc.otherCosts * 0.48),
      agencyMoney: money.format(calc.otherCosts * 0.18),
      appraisalMoney: money.format(calc.otherCosts * 0.34)
    };
    Object.keys(values).forEach(function (key) { bind(key, values[key]); });
    document.getElementById("next-payment-progress").style.width = Math.max(4, Math.min(100, (1 - values.daysToNext / 31) * 100)) + "%";
    var todayInput = document.getElementById("today-input");
    todayInput.min = toInputDate(calc.start);
    todayInput.max = toInputDate(calc.endDate);
    todayInput.value = state.today;
    document.getElementById("avatar-button").textContent = (loan.name || "M").slice(0, 1).toUpperCase();
    document.querySelectorAll(".extra-input").forEach(function (input) { input.value = state.extra; });
    document.getElementById("extra-range").value = state.extra;
    drawDonut(calc);
    drawBalanceChart(calc, "balance-chart");
    drawBalanceChart(calc, "amortization-balance-chart", 241.5);
    renderSchedule(calc);
    renderRegions();
    syncAmortizationLayout();
    renderSimulatorPreview();
  }

  function syncAmortizationLayout() {
    var simulatorColumn = document.querySelector("#amortizacion .amortization-simulator-column");
    var paymentPlan = document.querySelector("#amortizacion .table-card");
    if (!simulatorColumn || !paymentPlan) return;
    if (window.innerWidth > 1180) {
      var simulatorHeight = simulatorColumn.getBoundingClientRect().height;
      if (!simulatorHeight) return;
      paymentPlan.style.height = simulatorHeight + "px";
      paymentPlan.style.maxHeight = "none";
    } else {
      paymentPlan.style.height = "";
      paymentPlan.style.maxHeight = "";
    }
  }

  function drawDonut(calc) {
    var canvas = document.getElementById("donut");
    var dpr = window.devicePixelRatio || 1;
    var size = 260;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = size + "px";
    canvas.style.height = size + "px";
    var ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    var values = [calc.paid + calc.interestPaid, calc.pending, calc.futureInterest];
    var darkTheme = document.documentElement.dataset.theme === "dark";
    var colors = darkTheme ? ["#82776c", "#b58a45", "#356f98"] : ["#dfe7dc", "#a8c99a", "#6893b2"];
    var total = values.reduce(function (sum, value) { return sum + value; }, 0) || 1;
    var angle = -Math.PI / 2;
    values.forEach(function (value, index) {
      var segment = value / total * Math.PI * 2;
      var gap = Math.min(0.018, segment * 0.16);
      var next = angle + segment;
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, 102, angle + gap, next - gap);
      ctx.strokeStyle = colors[index];
      ctx.lineWidth = 42;
      ctx.lineCap = "butt";
      ctx.stroke();
      angle = next;
    });
  }

  function drawFixedPhaseMarker(ctx, calc, points, left, right, top, bottom, darkTheme) {
    if (calc.mortgageType !== "mixed" || !calc.fixedMonths || !points[calc.fixedMonths]) return;
    var transitionX = points[calc.fixedMonths].x;
    var labelText = "Fin del tramo fijo";
    var labelTop = Math.max(2, top - 23);
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = darkTheme ? "rgba(178,217,104,.7)" : "rgba(93,153,99,.65)";
    ctx.beginPath(); ctx.moveTo(transitionX, top); ctx.lineTo(transitionX, bottom); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = "10px Manrope, system-ui";
    var labelWidth = ctx.measureText(labelText).width + 16;
    var labelCenter = Math.min(right - labelWidth / 2, Math.max(left + labelWidth / 2, transitionX));
    ctx.fillStyle = darkTheme ? "#2d512e" : "#e1efdd";
    ctx.fillRect(labelCenter - labelWidth / 2, labelTop, labelWidth, 19);
    ctx.fillStyle = darkTheme ? "#f2f6ed" : "#315a36";
    ctx.textAlign = "center";
    ctx.fillText(labelText, labelCenter, labelTop + 13);
    ctx.restore();
  }

  function drawBalanceChart(calc, canvasId, chartHeight) {
    var canvas = document.getElementById(canvasId);
    if (!canvas) return;
    var parentWidth = canvas.parentElement.clientWidth || 600;
    var width = Math.max(322, parentWidth);
    var height = chartHeight || 207;
    var dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    var ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    var left = 16.1, right = width - 16.1, top = 18.4, bottom = height - 42.55;
    var darkTheme = document.documentElement.dataset.theme === "dark";
    ctx.strokeStyle = darkTheme ? "rgba(218,225,230,.12)" : "rgba(113,119,106,.16)";
    ctx.setLineDash([4.6, 5.75]);
    for (var i = 0; i < 4; i += 1) {
      var lineY = top + (bottom - top) / 3 * i;
      ctx.beginPath(); ctx.moveTo(left, lineY); ctx.lineTo(right, lineY); ctx.stroke();
    }
    ctx.setLineDash([]);
    var projectedBalance = calc.pending;
    var projected = calc.schedule.map(function (row, index) {
      if (index <= calc.elapsed) return row.outstanding;
      if (projectedBalance <= 0) return 0;
      var rate = row.annualRate / 100 / 12;
      var interest = projectedBalance * rate;
      var principalPaid = Math.max(0, row.payment - interest) + state.extra;
      projectedBalance = Math.max(0, projectedBalance - principalPaid);
      return projectedBalance;
    });
    var points = projected.map(function (outstanding, index) {
      return { x: left + index / (projected.length - 1) * (right - left), y: bottom - outstanding / calc.principal * (bottom - top) };
    });
    var gradient = ctx.createLinearGradient(0, top, 0, bottom);
    gradient.addColorStop(0, darkTheme ? "rgba(93,174,86,.30)" : "rgba(124,179,128,.32)");
    gradient.addColorStop(1, "rgba(124,179,128,0)");
    ctx.beginPath(); ctx.moveTo(points[0].x, bottom);
    points.forEach(function (point) { ctx.lineTo(point.x, point.y); });
    ctx.lineTo(points[points.length - 1].x, bottom); ctx.closePath(); ctx.fillStyle = gradient; ctx.fill();
    ctx.beginPath();
    points.forEach(function (point, index) { index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y); });
    ctx.strokeStyle = "#609b67"; ctx.lineWidth = 3.45; ctx.lineJoin = "round"; ctx.stroke();
    drawFixedPhaseMarker(ctx, calc, points, left, right, top, bottom, darkTheme);
    ctx.fillStyle = darkTheme ? "#b8bec4" : "#71776a"; ctx.font = "13.8px Manrope, system-ui"; ctx.textAlign = "center";
    for (var label = 0; label < 5; label += 1) {
      var ratio = label / 4;
      ctx.fillText(String(addMonths(calc.start, Math.round((projected.length - 1) * ratio)).getFullYear()), left + ratio * (right - left), height - 6.9);
    }
  }

  function renderSchedule(calc) {
    var selector = document.getElementById("schedule-year");
    var maxYears = Math.max(1, Math.ceil(calc.months / 12));
    var showAll = state.scheduleYear === "all";
    if (!showAll) state.scheduleYear = Math.max(1, Math.min(maxYears, Number(state.scheduleYear) || 1));
    selector.innerHTML = "<option value=\"all\"" + (showAll ? " selected" : "") + ">Todas las cuotas</option>" + Array.from({ length: maxYears }, function (_, index) {
      var year = index + 1;
      return "<option value=\"" + year + "\"" + (year === state.scheduleYear ? " selected" : "") + ">Año " + year + "</option>";
    }).join("");
    var firstMonth = showAll ? 1 : (state.scheduleYear - 1) * 12 + 1;
    var rows = showAll ? calc.schedule.slice(1) : calc.schedule.slice(firstMonth, Math.min(firstMonth + 12, calc.schedule.length));
    document.getElementById("schedule-body").innerHTML = scheduleRowsHtml(rows, calc);
    document.getElementById("print-schedule-body").innerHTML = scheduleRowsHtml(calc.schedule.slice(1), calc);
    window.requestAnimationFrame(positionNextPayment);
  }

  function scheduleRowsHtml(rows, calc) {
    return rows.map(function (row) {
      var current = row.month === calc.elapsed + 1;
      return "<tr" + (current ? " class=\"current-row\"" : "") + ">" +
        "<td><b>#" + row.month + "</b>" + (current ? "<span>Próxima</span>" : "") + "</td>" +
        "<td>" + addMonths(calc.start, row.month).toLocaleDateString("es-ES", { month: "short", year: "numeric" }) + "</td>" +
        "<td>" + money2.format(row.payment) + "</td><td>" + money2.format(row.interest) + "</td>" +
        "<td>" + money2.format(row.principal) + "</td><td><strong>" + money2.format(row.outstanding) + "</strong></td></tr>";
    }).join("");
  }

  function positionNextPayment() {
    var tableWrap = document.querySelector("#amortizacion .table-wrap");
    var currentRow = document.querySelector("#schedule-body .current-row");
    if (!tableWrap) return;
    if (!currentRow) {
      tableWrap.scrollTop = 0;
      return;
    }
    var tableHead = tableWrap.querySelector("thead");
    var headerHeight = tableHead ? tableHead.getBoundingClientRect().height : 0;
    tableWrap.scrollTop = Math.max(0, currentRow.offsetTop - headerHeight);
  }

  function renderRegions() {
    document.getElementById("region-tiles").innerHTML = Object.keys(REGIONS).map(function (region) {
      return "<button data-region=\"" + region + "\" class=\"" + (state.loan.region === region ? "active" : "") + "\"><span>" + region + "</span><strong>" + REGIONS[region] + "%</strong></button>";
    }).join("");
  }

  function simulatorLoanFromForm() {
    var form = document.getElementById("simulator-loan-form");
    if (!form) return Object.assign({}, state.loan);
    var price = Math.max(0, Number(form.elements.price.value) || 0);
    var principal = Math.max(0, Number(form.elements.principal.value) || 0);
    var checkedType = form.querySelector("input[name=\"mortgageType\"]:checked");
    return Core.normalizeLoan({
      name: state.loan.name || "Maker",
      price: price,
      ltv: price ? principal / price * 100 : 0,
      years: Math.max(1, Number(form.elements.years.value) || 1),
      mortgageType: checkedType ? checkedType.value : "fixed",
      fixedTin: Math.max(0, Number(form.elements.fixedTin.value) || 0),
      fixedYears: Math.max(1 / 12, Number(form.elements.fixedYears.value) || 1),
      euribor: state.euribor.value,
      euriborDate: state.euribor.referenceDate,
      spread: Number(form.elements.spread.value) || 0,
      reviewMonths: Number(form.elements.reviewMonths.value) || 12,
      homeInsurance: Math.max(0, Number(form.elements.homeInsurance.value) || 0),
      lifeInsurance: Math.max(0, Number(form.elements.lifeInsurance.value) || 0),
      startDate: form.elements.startDate.value || state.loan.startDate,
      region: form.elements.region.value || state.loan.region
    });
  }

  function simulatorLoanMatchesSaved(draft) {
    return ["price", "ltv", "years", "mortgageType", "fixedTin", "fixedYears", "spread", "reviewMonths", "homeInsurance", "lifeInsurance", "startDate", "region"].every(function (key) {
      if (typeof draft[key] === "number") return Math.abs(draft[key] - Number(state.loan[key])) < 0.005;
      return draft[key] === state.loan[key];
    });
  }

  function updateMortgageTypeUI(type) {
    var form = document.getElementById("simulator-loan-form");
    if (!form) return;
    var years = Math.max(1, Number(form.elements.years.value) || 1);
    var fixedYears = Math.max(1 / 12, Number(form.elements.fixedYears.value) || 1);
    var mixed = type === "mixed";
    var variable = type === "variable";
    var fixedPhase = document.getElementById("simulator-fixed-phase");
    var variablePhase = document.getElementById("simulator-variable-phase");
    var euriborPanel = document.getElementById("euribor-panel");
    var mixedOnly = form.querySelector(".mixed-only-field");

    fixedPhase.hidden = variable;
    variablePhase.hidden = type === "fixed";
    euriborPanel.hidden = type === "fixed";
    mixedOnly.hidden = !mixed;
    form.elements.fixedTin.required = !variable;
    form.elements.fixedYears.required = mixed;
    form.elements.spread.required = type !== "fixed";
    form.elements.reviewMonths.required = type !== "fixed";
    form.elements.fixedYears.max = Math.max(1, Math.floor(years - 1 / 12));
    form.elements.fixedYears.setCustomValidity(mixed && fixedYears * 12 >= years * 12 ? "El tramo fijo debe ser menor que el plazo total." : "");
    form.elements.variableYears.value = variable ? years : Math.max(0, years - fixedYears);
  }

  function syncSimulatorForm(loan) {
    var form = document.getElementById("simulator-loan-form");
    if (!form) return;
    loan = Core.normalizeLoan(loan);
    form.elements.price.value = Math.round(loan.price);
    form.elements.principal.value = Math.round(loan.price * loan.ltv / 100);
    form.elements.startDate.value = loan.startDate;
    form.elements.years.value = loan.years;
    form.elements.fixedTin.value = loan.fixedTin;
    form.elements.fixedYears.value = Math.min(loan.fixedYears, Math.max(1, loan.years - 1));
    form.elements.spread.value = loan.spread;
    form.elements.reviewMonths.value = loan.reviewMonths;
    form.elements.homeInsurance.value = loan.homeInsurance;
    form.elements.lifeInsurance.value = loan.lifeInsurance;
    form.elements.region.value = loan.region;
    var typeInput = form.querySelector("input[name=\"mortgageType\"][value=\"" + loan.mortgageType + "\"]");
    if (typeInput) typeInput.checked = true;
    updateMortgageTypeUI(loan.mortgageType);
    renderEuribor();
    renderSimulatorPreview();
  }

  function bindSimulator(name, value) {
    document.querySelectorAll("[data-sim-bind=\"" + name + "\"]").forEach(function (node) { node.textContent = value; });
  }

  function renderSimulatorPreview() {
    var form = document.getElementById("simulator-loan-form");
    if (!form || !form.elements.price.value) return;
    var checkedType = form.querySelector("input[name=\"mortgageType\"]:checked");
    var mortgageType = checkedType ? checkedType.value : "fixed";
    updateMortgageTypeUI(mortgageType);
    var draft = simulatorLoanFromForm();
    var principalInput = form.elements.principal;
    var invalidPrincipal = draft.price <= 0 || draft.ltv <= 0 || draft.ltv > 100;
    principalInput.setCustomValidity(invalidPrincipal ? "El capital financiado debe ser mayor que cero y no superar el precio del inmueble." : "");
    var previewLoan = Object.assign({}, draft, { ltv: Math.max(0.01, Math.min(100, draft.ltv)) });
    var calc = calculate(previewLoan);
    var ltv = Math.max(0, draft.ltv);
    bindSimulator("principalMoney", money.format(calc.principal));
    bindSimulator("interestMoney", money.format(calc.totalInterest));
    bindSimulator("endYear", String(calc.endDate.getFullYear()));
    bindSimulator("ltvText", ltv.toFixed(1).replace(".", ",") + "% del precio del inmueble");
    bindSimulator("termText", Math.round(previewLoan.years) + " años · " + calc.months + " cuotas");

    if (mortgageType === "mixed") {
      bindSimulator("kpiOneLabel", "Cuota durante tramo fijo");
      bindSimulator("kpiOneValue", money2.format(calc.fixedPayment));
      bindSimulator("kpiOneDetail", Math.round(previewLoan.fixedYears) + " años al " + previewLoan.fixedTin.toFixed(2).replace(".", ",") + "%");
      bindSimulator("kpiTwoLabel", "Cuota estimada variable");
      bindSimulator("kpiTwoValue", money2.format(calc.variablePayment));
      bindSimulator("kpiTwoDetail", "Con euríbor " + previewLoan.euribor.toFixed(3).replace(".", ",") + "%");
      bindSimulator("kpiThreeLabel", "TIN variable aplicado");
      bindSimulator("kpiThreeValue", calc.variableRate.toFixed(3).replace(".", ",") + " %");
      bindSimulator("kpiThreeDetail", "Euríbor + " + previewLoan.spread.toFixed(2).replace(".", ",") + "%");
    } else if (mortgageType === "variable") {
      bindSimulator("kpiOneLabel", "Cuota estimada variable");
      bindSimulator("kpiOneValue", money2.format(calc.variablePayment));
      bindSimulator("kpiOneDetail", "Sin seguros vinculados");
      bindSimulator("kpiTwoLabel", "Euríbor 12 meses");
      bindSimulator("kpiTwoValue", previewLoan.euribor.toFixed(3).replace(".", ",") + " %");
      bindSimulator("kpiTwoDetail", "Referencia " + euriborReferenceLabel(state.euribor.referenceDate));
      bindSimulator("kpiThreeLabel", "TIN variable aplicado");
      bindSimulator("kpiThreeValue", calc.variableRate.toFixed(3).replace(".", ",") + " %");
      bindSimulator("kpiThreeDetail", "Euríbor + " + previewLoan.spread.toFixed(2).replace(".", ",") + "%");
    } else {
      bindSimulator("kpiOneLabel", "Cuota mensual");
      bindSimulator("kpiOneValue", money2.format(calc.fixedPayment));
      bindSimulator("kpiOneDetail", "Sin seguros vinculados");
      bindSimulator("kpiTwoLabel", "TIN fijo");
      bindSimulator("kpiTwoValue", previewLoan.fixedTin.toFixed(2).replace(".", ",") + " %");
      bindSimulator("kpiTwoDetail", "Durante todo el plazo");
      bindSimulator("kpiThreeLabel", "Intereses totales");
      bindSimulator("kpiThreeValue", money.format(calc.totalInterest));
      bindSimulator("kpiThreeDetail", "Durante toda la vida del préstamo");
    }

    document.getElementById("simulator-ltv-value").textContent = ltv.toFixed(1).replace(".", ",") + "%";
    document.getElementById("simulator-ltv-bar").style.width = Math.max(0, Math.min(100, ltv)) + "%";
    var note = document.querySelector("#simulator-preview-note span");
    var notePrefix = mortgageType === "fixed" ? "Estimación calculada con el TIN fijo indicado." : "Estimación realizada con el último euríbor oficial disponible.";
    note.textContent = notePrefix + (simulatorLoanMatchesSaved(draft) ? "" : " Los cambios aún no se han aplicado.");
    var legend = document.getElementById("simulator-chart-legend");
    legend.children[0].hidden = mortgageType === "variable";
    legend.children[1].hidden = mortgageType === "fixed";
    drawSimulatorChart(calc);
  }

  function drawSimulatorChart(calc) {
    var canvas = document.getElementById("simulator-preview-chart");
    if (!canvas || !canvas.parentElement.clientWidth) return;
    var panelStyle = getComputedStyle(canvas.parentElement);
    var panelPadding = parseFloat(panelStyle.paddingLeft) + parseFloat(panelStyle.paddingRight);
    var width = Math.max(1, Math.floor(canvas.parentElement.clientWidth - panelPadding));
    var height = 300;
    var dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    var ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    var left = 58, right = width - 20, top = 34, bottom = height - 38;
    var dark = document.documentElement.dataset.theme === "dark";
    ctx.strokeStyle = dark ? "rgba(255,255,255,.09)" : "rgba(71,122,77,.12)";
    ctx.setLineDash([5, 6]);
    for (var row = 0; row < 5; row += 1) {
      var y = top + row * (bottom - top) / 4;
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
      ctx.fillStyle = dark ? "#aeb6ac" : "#747c72";
      ctx.font = "10px Manrope, system-ui";
      ctx.textAlign = "right";
      ctx.fillText(money.format(calc.principal * (1 - row / 4)), left - 8, y + 3);
    }
    ctx.setLineDash([]);
    var points = calc.schedule.map(function (item, index) {
      return { x: left + index / (calc.schedule.length - 1) * (right - left), y: bottom - item.outstanding / calc.principal * (bottom - top) };
    });
    var gradient = ctx.createLinearGradient(0, top, 0, bottom);
    gradient.addColorStop(0, dark ? "rgba(104,188,104,.32)" : "rgba(114,169,118,.30)");
    gradient.addColorStop(1, "rgba(114,169,118,0)");
    ctx.beginPath(); ctx.moveTo(points[0].x, bottom);
    points.forEach(function (point) { ctx.lineTo(point.x, point.y); });
    ctx.lineTo(points[points.length - 1].x, bottom); ctx.closePath(); ctx.fillStyle = gradient; ctx.fill();
    function strokeSegment(from, to, color) {
      if (to <= from) return;
      ctx.beginPath();
      for (var index = from; index <= to; index += 1) {
        index === from ? ctx.moveTo(points[index].x, points[index].y) : ctx.lineTo(points[index].x, points[index].y);
      }
      ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.stroke();
    }
    if (calc.mortgageType === "mixed") {
      strokeSegment(0, calc.fixedMonths, dark ? "#73c47a" : "#5d9963");
      strokeSegment(calc.fixedMonths, points.length - 1, dark ? "#b2d968" : "#85aa52");
      drawFixedPhaseMarker(ctx, calc, points, left, right, top, bottom, dark);
    } else {
      strokeSegment(0, points.length - 1, calc.mortgageType === "variable" ? (dark ? "#b2d968" : "#85aa52") : (dark ? "#73c47a" : "#5d9963"));
    }
    ctx.fillStyle = dark ? "#aeb6ac" : "#747c72"; ctx.font = "12px Manrope, system-ui"; ctx.textAlign = "center";
    [0, .25, .5, .75, 1].forEach(function (ratio) {
      ctx.fillText(String(addMonths(calc.start, Math.round((calc.schedule.length - 1) * ratio)).getFullYear()), left + ratio * (right - left), height - 8);
    });
  }

  function euriborReferenceLabel(value) {
    if (!value) return "sin fecha";
    return parseDate(value).toLocaleDateString("es-ES", { month: "long", year: "numeric" });
  }

  function renderEuribor() {
    var value = document.getElementById("euribor-value");
    if (!value) return;
    value.textContent = state.euribor.value.toFixed(3).replace(".", ",") + " %";
    document.getElementById("euribor-reference").textContent = euriborReferenceLabel(state.euribor.referenceDate);
    document.getElementById("euribor-status").textContent = state.euribor.status === "live" ? "Actualizado" : (state.euribor.status === "cached" ? "Dato guardado" : "Referencia incluida");
  }

  function refreshEuribor(showFeedback) {
    var button = document.getElementById("euribor-refresh");
    if (button) button.disabled = true;
    return fetch(EURIBOR_API, { cache: "no-store" }).then(function (response) {
      if (!response.ok) throw new Error("No se pudo consultar el euríbor");
      return response.json();
    }).then(function (payload) {
      var latest = Core.resolveEuribor(payload, state.euribor, EURIBOR_FALLBACK);
      latest.fetchedAt = new Date().toISOString();
      state.euribor = latest;
      localStorage.setItem(EURIBOR_CACHE_KEY, JSON.stringify(latest));
      state.loan.euribor = latest.value;
      state.loan.euriborDate = latest.referenceDate;
      localStorage.setItem("mi-hipoteca-data", JSON.stringify(state.loan));
      renderEuribor();
      render();
      if (showFeedback) showToast("Euríbor actualizado");
      return latest;
    }).catch(function () {
      state.euribor = Core.resolveEuribor(null, state.euribor, EURIBOR_FALLBACK);
      renderEuribor();
      renderSimulatorPreview();
      if (showFeedback) showToast("Usando el último euríbor guardado");
      return state.euribor;
    }).finally(function () {
      if (button) button.disabled = false;
    });
  }

  function initializeSimulator() {
    var select = document.querySelector("#simulator-loan-form select[name=\"region\"]");
    if (!select) return;
    select.innerHTML = Object.keys(REGIONS).map(function (region) { return "<option value=\"" + region + "\">" + region + "</option>"; }).join("");
    syncSimulatorForm(state.loan);
  }

  function navigate(id) {
    if (!document.getElementById(id)) id = "resumen";
    document.querySelectorAll(".view").forEach(function (view) { view.classList.toggle("active-page", view.id === id); });
    document.querySelectorAll("[data-section]").forEach(function (button) { button.classList.toggle("active", button.dataset.section === id); });
    document.body.dataset.section = id;
    closeMenu();
    if (!isBootstrapping && location.hash !== "#" + id) history.replaceState(null, "", "#" + id);
    window.requestAnimationFrame(function () {
      if (id === "amortizacion") drawBalanceChart(calculate(), "amortization-balance-chart", 241.5);
      if (id === "resumen") drawBalanceChart(calculate(), "balance-chart");
      if (id === "simulador") renderSimulatorPreview();
      syncAmortizationLayout();
      positionNextPayment();
    });
  }

  function setTheme(theme) {
    state.theme = theme;
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("mi-hipoteca-theme", theme);
    document.getElementById("sidebar-theme-icon").textContent = theme === "dark" ? "☾" : "☀";
    document.getElementById("sidebar-theme-label").textContent = theme === "dark" ? "Oscuro" : "Claro";
    var switchButton = document.getElementById("theme-mode-switch");
    switchButton.setAttribute("aria-checked", String(theme === "dark"));
    switchButton.setAttribute("aria-label", theme === "dark" ? "Activar tema claro" : "Activar tema oscuro");
    render();
  }

  function openEditor() {
    var form = document.getElementById("loan-form");
    Object.keys(DEFAULTS).forEach(function (key) {
      if (form.elements[key]) form.elements[key].value = state.loan[key];
    });
    document.getElementById("loan-modal").hidden = false;
    form.elements.name.focus();
  }

  function closeEditor() {
    document.getElementById("loan-modal").hidden = true;
  }

  function openMenu() {
    document.getElementById("sidebar").classList.add("open");
    document.getElementById("menu-backdrop").hidden = false;
    document.getElementById("menu-button").setAttribute("aria-expanded", "true");
    document.getElementById("menu-button").setAttribute("aria-label", "Cerrar menú");
  }

  function closeMenu() {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("menu-backdrop").hidden = true;
    document.getElementById("menu-button").setAttribute("aria-expanded", "false");
    document.getElementById("menu-button").setAttribute("aria-label", "Abrir menú");
  }

  function toggleMenu() {
    document.getElementById("sidebar").classList.contains("open") ? closeMenu() : openMenu();
  }

  function showToast(message) {
    var toast = document.getElementById("toast");
    toast.textContent = "✓ " + message;
    toast.hidden = false;
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(function () { toast.hidden = true; }, 2200);
  }

  document.addEventListener("click", function (event) {
    var sectionButton = event.target.closest("[data-section], [data-go]");
    if (sectionButton) navigate(sectionButton.dataset.section || sectionButton.dataset.go);
    if (event.target.closest(".open-editor, #avatar-button")) {
      syncSimulatorForm(state.loan);
      navigate("simulador");
    }
    if (event.target.closest(".close-modal")) closeEditor();
    if (event.target.closest(".print-button")) window.print();
    var regionButton = event.target.closest("[data-region]");
    if (regionButton) {
      state.loan.region = regionButton.dataset.region;
      localStorage.setItem("mi-hipoteca-data", JSON.stringify(state.loan));
      render();
      showToast("Comunidad actualizada");
    }
  });

  document.getElementById("sidebar-simulator").addEventListener("click", function (event) {
    event.preventDefault();
    event.stopPropagation();
    navigate("simulador");
  });

  document.getElementById("loan-form").addEventListener("submit", function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    state.loan = Core.normalizeLoan(Object.assign({}, state.loan, {
      name: form.elements.name.value.trim() || "Maker",
      price: Number(form.elements.price.value),
      ltv: Number(form.elements.ltv.value),
      years: Number(form.elements.years.value),
      tin: Number(form.elements.tin.value),
      fixedTin: Number(form.elements.tin.value),
      homeInsurance: Number(form.elements.homeInsurance.value),
      lifeInsurance: Number(form.elements.lifeInsurance.value),
      startDate: form.elements.startDate.value,
      region: state.loan.region
    }));
    localStorage.setItem("mi-hipoteca-data", JSON.stringify(state.loan));
    closeEditor();
    render();
    showToast("Datos actualizados");
  });

  document.getElementById("simulator-loan-form").addEventListener("input", renderSimulatorPreview);
  document.getElementById("simulator-loan-form").addEventListener("change", renderSimulatorPreview);
  document.getElementById("simulator-loan-form").addEventListener("submit", function (event) {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    state.loan = simulatorLoanFromForm();
    localStorage.setItem("mi-hipoteca-data", JSON.stringify(state.loan));
    render();
    syncSimulatorForm(state.loan);
    navigate("resumen");
    showToast("Hipoteca actualizada");
  });
  document.getElementById("simulator-discard").addEventListener("click", function () {
    syncSimulatorForm(state.loan);
    showToast("Cambios descartados");
  });
  document.getElementById("simulator-restore").addEventListener("click", function () {
    syncSimulatorForm(Core.normalizeLoan(Object.assign({}, DEFAULTS, {
      name: state.loan.name || DEFAULTS.name,
      euribor: state.euribor.value,
      euriborDate: state.euribor.referenceDate
    })));
    showToast("Ejemplo cargado para revisar");
  });
  document.getElementById("euribor-refresh").addEventListener("click", function () { refreshEuribor(true); });

  document.getElementById("loan-modal").addEventListener("mousedown", function (event) {
    if (event.target === event.currentTarget) closeEditor();
  });
  document.getElementById("menu-button").addEventListener("click", function (event) {
    event.preventDefault();
    event.stopPropagation();
    toggleMenu();
  });
  document.getElementById("menu-backdrop").addEventListener("click", closeMenu);
  document.getElementById("theme-mode-switch").addEventListener("click", function (event) {
    event.preventDefault();
    setTheme(state.theme === "dark" ? "light" : "dark");
  });
  document.getElementById("today-input").addEventListener("change", function (event) {
    if (!event.target.value) return;
    state.today = event.target.value;
    render();
  });
  document.querySelectorAll(".extra-input, #extra-range").forEach(function (input) {
    input.addEventListener("input", function (event) { state.extra = Math.max(0, Number(event.target.value)); render(); });
  });
  document.getElementById("schedule-year").addEventListener("change", function (event) {
    state.scheduleYear = event.target.value === "all" ? "all" : Math.max(1, Number(event.target.value) || 1);
    renderSchedule(calculate());
  });
  document.getElementById("copy-button").addEventListener("click", function () {
    var calc = calculate();
    var summary = "Mi Hipoteca\nCapital pendiente: " + money.format(calc.pending) + "\nPróxima cuota: " + money2.format(calc.monthlyTotal) + "\nPlazo restante: " + monthLabel(calc.remaining) + "\nTIN: " + calc.currentRate.toFixed(2) + "%";
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(summary).then(function () { showToast("Resumen copiado"); });
    } else {
      var area = document.createElement("textarea");
      area.value = summary; document.body.appendChild(area); area.select(); document.execCommand("copy"); area.remove(); showToast("Resumen copiado");
    }
  });
  document.getElementById("reset-button").addEventListener("click", function () {
    state.loan = Core.normalizeLoan(Object.assign({}, DEFAULTS, { euribor: state.euribor.value, euriborDate: state.euribor.referenceDate })); state.today = toInputDate(new Date());
    localStorage.setItem("mi-hipoteca-data", JSON.stringify(state.loan)); render(); showToast("Valores de ejemplo restaurados");
  });
  window.addEventListener("hashchange", function () { navigate(location.hash.slice(1)); });
  window.addEventListener("resize", function () { window.clearTimeout(render.resizeTimer); render.resizeTimer = window.setTimeout(render, 100); });
  document.addEventListener("keydown", function (event) { if (event.key === "Escape") { closeEditor(); closeMenu(); } });

  initializeSimulator();
  setTheme(state.theme);
  render();
  navigate(initialSection || "resumen");
  refreshEuribor(false);
  isBootstrapping = false;
}());
