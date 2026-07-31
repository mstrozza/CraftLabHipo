(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MortgageCore = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var TYPES = ["fixed", "mixed", "variable"];

  function finiteNumber(value, fallback) {
    var number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function normalizeLoan(input) {
    var source = input || {};
    var years = clamp(finiteNumber(source.years, 25), 1, 40);
    var mortgageType = TYPES.indexOf(source.mortgageType) >= 0 ? source.mortgageType : "fixed";
    var legacyTin = Math.max(0, finiteNumber(source.tin, 2.75));
    var fixedTin = Math.max(0, finiteNumber(source.fixedTin, legacyTin));
    var maximumFixedYears = Math.max(1 / 12, years - 1 / 12);
    var defaultFixedYears = Math.min(10, Math.max(1, years - 1));
    var fixedYears = clamp(finiteNumber(source.fixedYears, defaultFixedYears), 1 / 12, maximumFixedYears);
    var euribor = finiteNumber(source.euribor, 2.798);
    var spread = finiteNumber(source.spread, 0.8);
    var reviewMonths = [6, 12].indexOf(Number(source.reviewMonths)) >= 0 ? Number(source.reviewMonths) : 12;

    return Object.assign({}, source, {
      mortgageType: mortgageType,
      years: years,
      tin: mortgageType === "fixed" ? fixedTin : euribor + spread,
      fixedTin: fixedTin,
      fixedYears: fixedYears,
      euribor: euribor,
      euriborDate: source.euriborDate || "2026-06-01",
      spread: spread,
      reviewMonths: reviewMonths
    });
  }

  function annuityPayment(principal, annualRate, months) {
    if (principal <= 0 || months <= 0) return 0;
    var monthlyRate = annualRate / 100 / 12;
    if (Math.abs(monthlyRate) < 1e-12) return principal / months;
    return principal * monthlyRate / (1 - Math.pow(1 + monthlyRate, -months));
  }

  function mortgagePhases(input) {
    var loan = normalizeLoan(input);
    var months = Math.max(12, Math.round(loan.years * 12));
    var variableRate = Math.max(0, loan.euribor + loan.spread);
    var fixedMonths = loan.mortgageType === "fixed" ? months : 0;

    if (loan.mortgageType === "mixed") {
      fixedMonths = clamp(Math.round(loan.fixedYears * 12), 1, months - 1);
    }

    return {
      loan: loan,
      months: months,
      fixedMonths: fixedMonths,
      variableMonths: months - fixedMonths,
      fixedRate: loan.fixedTin,
      variableRate: variableRate
    };
  }

  function buildMortgageSchedule(principal, input) {
    var phases = mortgagePhases(input);
    var rows = [{
      month: 0,
      payment: 0,
      interest: 0,
      principal: 0,
      outstanding: Math.max(0, principal),
      annualRate: phases.fixedMonths ? phases.fixedRate : phases.variableRate,
      phase: phases.fixedMonths ? "fixed" : "variable"
    }];
    var outstanding = Math.max(0, principal);
    var payment = 0;
    var previousPhase = "";

    for (var month = 1; month <= phases.months; month += 1) {
      var fixedPhase = month <= phases.fixedMonths;
      var phase = fixedPhase ? "fixed" : "variable";
      var annualRate = fixedPhase ? phases.fixedRate : phases.variableRate;
      var remainingMonths = phases.months - month + 1;

      if (phase !== previousPhase) {
        payment = annuityPayment(outstanding, annualRate, remainingMonths);
        previousPhase = phase;
      }

      var monthlyRate = annualRate / 100 / 12;
      var interest = outstanding * monthlyRate;
      var principalPaid = Math.min(outstanding, Math.max(0, payment - interest));
      if (month === phases.months) principalPaid = outstanding;
      outstanding = Math.max(0, outstanding - principalPaid);

      rows.push({
        month: month,
        payment: principalPaid + interest,
        interest: interest,
        principal: principalPaid,
        outstanding: outstanding,
        annualRate: annualRate,
        phase: phase
      });
    }

    var variableStart = phases.fixedMonths < phases.months ? phases.fixedMonths + 1 : 0;
    return Object.assign({}, phases, {
      schedule: rows,
      fixedPayment: phases.fixedMonths ? rows[1].payment : 0,
      variablePayment: variableStart ? rows[variableStart].payment : 0
    });
  }

  function parseEuriborResponse(payload) {
    if (!Array.isArray(payload) || !payload.length) return null;
    var item = payload.find(function (entry) { return entry && entry.serie === "D_1NBAF472"; }) || payload[0];
    var value = finiteNumber(item && item.valor, NaN);
    if (!Number.isFinite(value) || !item || !item.fechaValor) return null;
    return {
      value: value,
      referenceDate: String(item.fechaValor).slice(0, 10),
      series: item.serie || "D_1NBAF472",
      source: "Banco de España"
    };
  }

  function resolveEuribor(payload, cached, fallback) {
    var live = parseEuriborResponse(payload);
    if (live) return Object.assign({ status: "live" }, live);
    if (cached && Number.isFinite(Number(cached.value))) {
      return {
        value: Number(cached.value),
        referenceDate: cached.referenceDate || cached.euriborDate || "",
        fetchedAt: cached.fetchedAt || "",
        series: cached.series || "D_1NBAF472",
        source: cached.source || "Banco de España",
        status: "cached"
      };
    }
    var base = fallback || { value: 2.798, referenceDate: "2026-06-01" };
    return {
      value: finiteNumber(base.value, 2.798),
      referenceDate: base.referenceDate || "2026-06-01",
      series: "D_1NBAF472",
      source: "Banco de España",
      status: "fallback"
    };
  }

  return {
    TYPES: TYPES.slice(),
    normalizeLoan: normalizeLoan,
    annuityPayment: annuityPayment,
    mortgagePhases: mortgagePhases,
    buildMortgageSchedule: buildMortgageSchedule,
    parseEuriborResponse: parseEuriborResponse,
    resolveEuribor: resolveEuribor
  };
}));
