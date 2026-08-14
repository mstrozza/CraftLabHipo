"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var core = require("../mortgage-core.js");

function closeTo(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + " no está dentro de " + tolerance + " de " + expected);
}

test("migra una hipoteca anterior como fija sin alterar su TIN", function () {
  var loan = core.normalizeLoan({ years: 30, tin: 1.6 });
  assert.equal(loan.mortgageType, "fixed");
  assert.equal(loan.fixedTin, 1.6);
  assert.equal(loan.tin, 1.6);
});

test("calcula una hipoteca fija con cuota constante y saldo final cero", function () {
  var result = core.buildMortgageSchedule(150000, { mortgageType: "fixed", years: 30, fixedTin: 1.6 });
  assert.equal(result.schedule.length, 361);
  assert.equal(result.fixedMonths, 360);
  assert.equal(result.variableMonths, 0);
  closeTo(result.schedule[1].payment, result.schedule[240].payment, 0.01);
  closeTo(result.schedule[360].outstanding, 0, 0.001);
});

test("suma euríbor y diferencial para una hipoteca variable", function () {
  var result = core.buildMortgageSchedule(150000, {
    mortgageType: "variable",
    years: 30,
    euribor: 2.798,
    spread: 0.8
  });
  closeTo(result.variableRate, 3.598, 0.0001);
  assert.equal(result.schedule[1].phase, "variable");
  closeTo(result.schedule[1].annualRate, 3.598, 0.0001);
  closeTo(result.schedule[360].outstanding, 0, 0.001);
});

test("recalcula la cuota al pasar del tramo fijo al variable", function () {
  var result = core.buildMortgageSchedule(150000, {
    mortgageType: "mixed",
    years: 30,
    fixedTin: 1.6,
    fixedYears: 10,
    euribor: 2.798,
    spread: 0.8
  });
  assert.equal(result.fixedMonths, 120);
  assert.equal(result.variableMonths, 240);
  assert.equal(result.schedule[120].phase, "fixed");
  assert.equal(result.schedule[121].phase, "variable");
  closeTo(result.schedule[120].annualRate, 1.6, 0.0001);
  closeTo(result.schedule[121].annualRate, 3.598, 0.0001);
  assert.ok(result.variablePayment > result.fixedPayment);
  closeTo(result.schedule[360].outstanding, 0, 0.001);
});

test("limita el tramo fijo para conservar al menos un mes variable", function () {
  var phases = core.mortgagePhases({ mortgageType: "mixed", years: 15, fixedYears: 25 });
  assert.equal(phases.fixedMonths, 179);
  assert.equal(phases.variableMonths, 1);
});

test("interpreta la respuesta oficial del Banco de España", function () {
  var euribor = core.parseEuriborResponse([{
    serie: "D_1NBAF472",
    fechaValor: "2026-06-01T08:15:00Z",
    valor: 2.798
  }]);
  assert.deepEqual(euribor, {
    value: 2.798,
    referenceDate: "2026-06-01",
    series: "D_1NBAF472",
    source: "Banco de España"
  });
});

test("mantiene el último euríbor guardado cuando la respuesta no es válida", function () {
  var euribor = core.resolveEuribor(null, {
    value: 2.521,
    referenceDate: "2026-05-01",
    fetchedAt: "2026-06-03T10:00:00Z"
  });
  assert.equal(euribor.status, "cached");
  assert.equal(euribor.value, 2.521);
  assert.equal(euribor.referenceDate, "2026-05-01");
});
