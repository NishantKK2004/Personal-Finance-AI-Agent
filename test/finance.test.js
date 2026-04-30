import assert from "node:assert/strict";
import test from "node:test";
import { fallbackAgentAnswer, summarizeFinances } from "../src/server/finance.js";
import { parseDateOnly, parseMoney } from "../src/server/validation.js";

test("summarizeFinances includes profile-aware savings guidance", () => {
  const transactions = [
    { amount: 5000, type: "INCOME", category: "Income", merchant: "Payroll", date: new Date("2026-04-01T12:00:00Z") },
    { amount: 1500, type: "EXPENSE", category: "Housing", merchant: "Rent", date: new Date("2026-04-02T12:00:00Z") }
  ];
  const budgets = [{ id: "b1", category: "Housing", amount: 1800 }];
  const profile = {
    primaryGoal: "Build an emergency fund",
    savingsGoal: 1000,
    riskTolerance: "Moderate",
    dependents: 0,
    debtPayment: 0,
    housingPayment: 1500
  };

  const summary = summarizeFinances(transactions, budgets, profile);
  const answer = fallbackAgentAnswer("How are my savings?", summary);

  assert.equal(summary.savingsRate, 70);
  assert.match(answer, /\$1000\.00/);
});

test("validation rounds money and rejects invalid dates", () => {
  assert.equal(parseMoney("10.239", "amount"), 10.24);
  assert.throws(() => parseMoney("-1", "amount"), /amount must be/);
  assert.equal(parseDateOnly("2026-04-30").toISOString(), "2026-04-30T12:00:00.000Z");
  assert.throws(() => parseDateOnly("04/30/2026"), /YYYY-MM-DD/);
});
