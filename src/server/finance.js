export function summarizeFinances(transactions, budgets, profile = null) {
  const income = sumByType(transactions, "INCOME");
  const expenses = sumByType(transactions, "EXPENSE");
  const netCashflow = income - expenses;
  const byCategory = summarizeByCategory(transactions);
  const budgetStatus = budgets.map((budget) => {
    const spent = byCategory[budget.category] || 0;
    const remaining = budget.amount - spent;

    return {
      ...budget,
      spent,
      remaining,
      percentUsed: budget.amount > 0 ? Math.round((spent / budget.amount) * 100) : 0
    };
  });

  const anomalies = detectAnomalies(transactions);
  const forecast = forecastCashflow(transactions);

  return {
    income,
    expenses,
    netCashflow,
    savingsRate: income > 0 ? Math.round((netCashflow / income) * 100) : 0,
    byCategory,
    budgetStatus,
    anomalies,
    forecast,
    profile
  };
}

export function detectAnomalies(transactions) {
  const expenses = transactions.filter((transaction) => transaction.type === "EXPENSE");
  const average = expenses.length ? expenses.reduce((total, item) => total + item.amount, 0) / expenses.length : 0;
  const threshold = Math.max(average * 2.5, 500);

  return expenses
    .filter((transaction) => transaction.isAnomaly || transaction.amount >= threshold)
    .map((transaction) => ({
      id: transaction.id,
      merchant: transaction.merchant,
      amount: transaction.amount,
      category: transaction.category,
      date: transaction.date,
      reason: transaction.isAnomaly ? "Flagged transaction" : `Amount exceeds $${Math.round(threshold)} anomaly threshold`
    }));
}

export function forecastCashflow(transactions) {
  const monthly = new Map();

  for (const transaction of transactions) {
    const month = new Date(transaction.date).toISOString().slice(0, 7);
    const current = monthly.get(month) || { income: 0, expenses: 0 };
    if (transaction.type === "INCOME") current.income += transaction.amount;
    if (transaction.type === "EXPENSE") current.expenses += transaction.amount;
    monthly.set(month, current);
  }

  const entries = [...monthly.values()];
  if (!entries.length) return { projectedIncome: 0, projectedExpenses: 0, projectedNet: 0 };

  const projectedIncome = average(entries.map((entry) => entry.income));
  const projectedExpenses = average(entries.map((entry) => entry.expenses));

  return {
    projectedIncome,
    projectedExpenses,
    projectedNet: projectedIncome - projectedExpenses
  };
}

export function buildFinanceContext(summary, recentQueries = []) {
  const categories = Object.entries(summary.byCategory)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([category, amount]) => `${category}: $${amount.toFixed(2)}`)
    .join(", ");

  const profileLines = summary.profile
    ? [
        `Primary goal: ${summary.profile.primaryGoal}`,
        `Savings goal: $${summary.profile.savingsGoal.toFixed(2)}`,
        `Risk tolerance: ${summary.profile.riskTolerance}`,
        `Dependents: ${summary.profile.dependents}`,
        `Debt payment: $${summary.profile.debtPayment.toFixed(2)}`,
        `Housing payment: $${summary.profile.housingPayment.toFixed(2)}`
      ]
    : ["Profile: not completed"];
  const historyLines = recentQueries.length
    ? recentQueries.map((item) => `Previous Q: ${item.question}\nPrevious A: ${item.answer}`).join("\n")
    : "No previous AI conversation history.";

  return [
    `Income: $${summary.income.toFixed(2)}`,
    `Expenses: $${summary.expenses.toFixed(2)}`,
    `Net cashflow: $${summary.netCashflow.toFixed(2)}`,
    `Savings rate: ${summary.savingsRate}%`,
    `Top expense categories: ${categories || "none"}`,
    `Anomalies: ${summary.anomalies.length}`,
    ...profileLines,
    `Recent AI history:\n${historyLines}`
  ].join("\n");
}

export function fallbackAgentAnswer(question, summary) {
  const lowerQuestion = question.toLowerCase();
  const topCategory = Object.entries(summary.byCategory).sort((a, b) => b[1] - a[1])[0];

  if (lowerQuestion.includes("budget")) {
    const overBudget = summary.budgetStatus.filter((budget) => budget.remaining < 0);
    if (overBudget.length) {
      return `You are over budget in ${overBudget.map((budget) => budget.category).join(", ")}. Start there before making broader changes.`;
    }
    return "Your tracked budgets are currently under their limits. Keep watching the categories closest to 80% usage.";
  }

  if (lowerQuestion.includes("anomaly") || lowerQuestion.includes("fraud")) {
    return summary.anomalies.length
      ? `I found ${summary.anomalies.length} unusual transaction(s). Review the largest flagged merchant first: ${summary.anomalies[0].merchant}.`
      : "I do not see obvious anomalies in the current transaction set.";
  }

  if (lowerQuestion.includes("save") || lowerQuestion.includes("saving")) {
    const target = summary.profile?.savingsGoal;
    const targetLine = target ? ` Your monthly savings goal is $${target.toFixed(2)}.` : "";
    return `Your estimated savings rate is ${summary.savingsRate}%.${targetLine} ${summary.savingsRate >= 20 ? "That is a strong baseline." : "Try reducing the largest flexible category this month."}`;
  }

  return topCategory
    ? `Your biggest expense category is ${topCategory[0]} at $${topCategory[1].toFixed(2)}. Net cashflow is $${summary.netCashflow.toFixed(2)}.`
    : "Add transactions and budgets, then I can give more specific financial guidance.";
}

function summarizeByCategory(transactions) {
  return transactions
    .filter((transaction) => transaction.type === "EXPENSE")
    .reduce((result, transaction) => {
      result[transaction.category] = (result[transaction.category] || 0) + transaction.amount;
      return result;
    }, {});
}

function sumByType(transactions, type) {
  return transactions
    .filter((transaction) => transaction.type === type)
    .reduce((total, transaction) => total + transaction.amount, 0);
}

function average(values) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}
