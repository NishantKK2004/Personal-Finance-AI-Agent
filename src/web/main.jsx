import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Bot,
  LogOut,
  Plus,
  Send,
  ShieldCheck,
  WalletCards
} from "lucide-react";
import "./styles.css";

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD"
});

const defaultBudgets = [
  { category: "Housing", amount: "" },
  { category: "Groceries", amount: "" },
  { category: "Dining", amount: "" },
  { category: "Transport", amount: "" },
  { category: "Utilities", amount: "" }
];

function App() {
  const [user, setUser] = useState(() => readStoredUser());
  const [summary, setSummary] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [question, setQuestion] = useState("Where can I improve my budget this month?");
  const [answer, setAnswer] = useState("");
  const [authMode, setAuthMode] = useState("register");
  const [authError, setAuthError] = useState("");
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
  const [onboarding, setOnboarding] = useState({
    monthlyIncome: "",
    savingsGoal: "",
    housingPayment: "",
    debtPayment: "",
    dependents: "0",
    primaryGoal: "Build an emergency fund",
    riskTolerance: "Moderate",
    notes: "",
    budgets: defaultBudgets
  });
  const [form, setForm] = useState({
    amount: "",
    category: "Groceries",
    merchant: "",
    description: "",
    date: new Date().toISOString().slice(0, 10),
    type: "EXPENSE"
  });

  useEffect(() => {
    if (user?.id && user.hasCompletedOnboarding) refreshFinanceData(user.id);
  }, [user]);

  const budgetAlerts = useMemo(() => {
    return summary?.budgetStatus?.filter((budget) => budget.percentUsed >= 80) || [];
  }, [summary]);

  async function submitAuth(event) {
    event.preventDefault();
    setAuthError("");

    const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
    const payload = authMode === "register" ? authForm : { email: authForm.email, password: authForm.password };
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await response.json();

    if (!response.ok) {
      setAuthError(readApiError(result, "Unable to continue"));
      return;
    }

    persistUser(result.user);
    setUser(result.user);
    setSummary(null);
    setTransactions([]);
  }

  async function submitOnboarding(event) {
    event.preventDefault();
    if (!user) return;

    const response = await fetch(`/api/users/${user.id}/onboarding`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(onboarding)
    });
    const result = await response.json();

    if (!response.ok) {
      setAuthError(readApiError(result, "Unable to save finance profile"));
      return;
    }

    persistUser(result.user);
    setUser(result.user);
  }

  async function refreshFinanceData(userId) {
    const [summaryResponse, transactionsResponse] = await Promise.all([
      fetch(`/api/finance/summary/${userId}`),
      fetch(`/api/finance/transactions/${userId}`)
    ]);

    const transactionsResult = await transactionsResponse.json();
    setSummary(await summaryResponse.json());
    setTransactions(transactionsResult.data || transactionsResult);
  }

  async function submitTransaction(event) {
    event.preventDefault();
    if (!user) return;

    await fetch("/api/finance/transaction", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, userId: user.id })
    });

    setForm({
      amount: "",
      category: form.category,
      merchant: "",
      description: "",
      date: new Date().toISOString().slice(0, 10),
      type: form.type
    });
    await refreshFinanceData(user.id);
  }

  async function askAgent(event) {
    event.preventDefault();
    if (!user || !question.trim()) return;

    setAnswer("Thinking...");
    const response = await fetch("/api/agent/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: user.id, query: question })
    });
    const result = await response.json();
    setAnswer(result.answer);
  }

  function updateBudget(index, field, value) {
    setOnboarding((current) => ({
      ...current,
      budgets: current.budgets.map((budget, budgetIndex) =>
        budgetIndex === index ? { ...budget, [field]: value } : budget
      )
    }));
  }

  function logout() {
    localStorage.removeItem("financeAgentUser");
    setUser(null);
    setSummary(null);
    setTransactions([]);
  }

  if (!user) {
    return (
      <main className="app-shell auth-shell">
        <section className="auth-panel">
          <div>
            <p className="eyebrow">Personal Finance AI Agent</p>
            <h1>{authMode === "register" ? "Create your account" : "Welcome back"}</h1>
          </div>
          <form className="stack-form" onSubmit={submitAuth}>
            {authMode === "register" && (
              <label>
                Full name
                <input required value={authForm.name} onChange={(event) => setAuthForm({ ...authForm, name: event.target.value })} />
              </label>
            )}
            <label>
              Email
              <input required type="email" value={authForm.email} onChange={(event) => setAuthForm({ ...authForm, email: event.target.value })} />
            </label>
            <label>
              Password
              <input required minLength={8} type="password" value={authForm.password} onChange={(event) => setAuthForm({ ...authForm, password: event.target.value })} />
            </label>
            {authError && <p className="form-error">{authError}</p>}
            <button type="submit">
              <ShieldCheck size={18} />
              {authMode === "register" ? "Create Account" : "Log In"}
            </button>
          </form>
          <button className="ghost-button" type="button" onClick={() => setAuthMode(authMode === "register" ? "login" : "register")}>
            {authMode === "register" ? "I already have an account" : "Create a new account"}
          </button>
        </section>
      </main>
    );
  }

  if (!user.hasCompletedOnboarding) {
    return (
      <main className="app-shell">
        <section className="workspace onboarding-workspace">
          <header className="topbar">
            <div>
              <p className="eyebrow">Finance setup</p>
              <h1>Tell the agent what to track</h1>
            </div>
            <button className="ghost-button" type="button" onClick={logout}>
              <LogOut size={18} />
              Sign Out
            </button>
          </header>

          <form className="onboarding-grid" onSubmit={submitOnboarding}>
            <div className="panel">
              <div className="panel-heading">
                <h2>Income and goals</h2>
              </div>
              <div className="stack-form">
                <label>
                  Monthly income
                  <input required type="number" min="0" step="0.01" value={onboarding.monthlyIncome} onChange={(event) => setOnboarding({ ...onboarding, monthlyIncome: event.target.value })} />
                </label>
                <label>
                  Monthly savings goal
                  <input required type="number" min="0" step="0.01" value={onboarding.savingsGoal} onChange={(event) => setOnboarding({ ...onboarding, savingsGoal: event.target.value })} />
                </label>
                <label>
                  Primary financial goal
                  <select value={onboarding.primaryGoal} onChange={(event) => setOnboarding({ ...onboarding, primaryGoal: event.target.value })}>
                    <option>Build an emergency fund</option>
                    <option>Pay down debt</option>
                    <option>Save for a purchase</option>
                    <option>Improve monthly cashflow</option>
                    <option>Prepare for investing</option>
                  </select>
                </label>
                <label>
                  Risk tolerance
                  <select value={onboarding.riskTolerance} onChange={(event) => setOnboarding({ ...onboarding, riskTolerance: event.target.value })}>
                    <option>Conservative</option>
                    <option>Moderate</option>
                    <option>Aggressive</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="panel">
              <div className="panel-heading">
                <h2>Required expenses</h2>
              </div>
              <div className="stack-form">
                <label>
                  Housing payment
                  <input type="number" min="0" step="0.01" value={onboarding.housingPayment} onChange={(event) => setOnboarding({ ...onboarding, housingPayment: event.target.value })} />
                </label>
                <label>
                  Monthly debt payments
                  <input type="number" min="0" step="0.01" value={onboarding.debtPayment} onChange={(event) => setOnboarding({ ...onboarding, debtPayment: event.target.value })} />
                </label>
                <label>
                  Dependents
                  <input type="number" min="0" step="1" value={onboarding.dependents} onChange={(event) => setOnboarding({ ...onboarding, dependents: event.target.value })} />
                </label>
                <label>
                  Notes
                  <textarea value={onboarding.notes} onChange={(event) => setOnboarding({ ...onboarding, notes: event.target.value })} />
                </label>
              </div>
            </div>

            <div className="panel wide-panel">
              <div className="panel-heading">
                <h2>Monthly budgets</h2>
                <span>Saved to Prisma</span>
              </div>
              <div className="budget-editor">
                {onboarding.budgets.map((budget, index) => (
                  <div className="budget-edit-row" key={`${budget.category}-${index}`}>
                    <input required value={budget.category} onChange={(event) => updateBudget(index, "category", event.target.value)} />
                    <input required type="number" min="0" step="0.01" placeholder="Amount" value={budget.amount} onChange={(event) => updateBudget(index, "amount", event.target.value)} />
                  </div>
                ))}
              </div>
              <button type="submit">
                <WalletCards size={18} />
                Save Finance Profile
              </button>
            </div>
          </form>
        </section>
      </main>
    );
  }

  if (!summary) {
    return <main className="loading">Loading your finance dashboard...</main>;
  }

  return (
    <main className="app-shell">
      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">Personal Finance AI Agent</p>
            <h1>{user.name}</h1>
          </div>
          <div className="topbar-actions">
            <div className="health-pill">
              <WalletCards size={18} />
              <span>{summary.savingsRate}% savings rate</span>
            </div>
            <button className="ghost-button" type="button" onClick={logout}>
              <LogOut size={18} />
              Sign Out
            </button>
          </div>
        </header>

        <section className="metrics-grid" aria-label="Financial summary">
          <Metric icon={<ArrowUpCircle />} label="Income" value={currency.format(summary.income)} />
          <Metric icon={<ArrowDownCircle />} label="Expenses" value={currency.format(summary.expenses)} />
          <Metric icon={<WalletCards />} label="Net Cashflow" value={currency.format(summary.netCashflow)} />
          <Metric icon={<AlertTriangle />} label="Anomalies" value={summary.anomalies.length} />
        </section>

        <section className="content-grid">
          <div className="panel">
            <div className="panel-heading">
              <h2>Budget Status</h2>
              <span>{budgetAlerts.length} attention items</span>
            </div>
            <div className="budget-list">
              {summary.budgetStatus.map((budget) => (
                <div className="budget-row" key={budget.id}>
                  <div>
                    <strong>{budget.category}</strong>
                    <span>{currency.format(budget.spent)} of {currency.format(budget.amount)}</span>
                  </div>
                  <div className="progress-track" aria-label={`${budget.category} budget used`}>
                    <div className="progress-fill" style={{ width: `${Math.min(budget.percentUsed, 100)}%` }} />
                  </div>
                  <small>{budget.percentUsed}%</small>
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-heading">
              <h2>AI Query</h2>
              <Bot size={20} />
            </div>
            <form className="agent-form" onSubmit={askAgent}>
              <textarea value={question} onChange={(event) => setQuestion(event.target.value)} />
              <button type="submit">
                <Send size={18} />
                Ask
              </button>
            </form>
            <p className="agent-answer">{answer || "Ask about budgets, anomalies, savings, or spending patterns."}</p>
          </div>
        </section>

        <section className="content-grid bottom-grid">
          <div className="panel">
            <div className="panel-heading">
              <h2>Add Transaction</h2>
              <Plus size={20} />
            </div>
            <form className="transaction-form" onSubmit={submitTransaction}>
              <input required placeholder="Merchant" value={form.merchant} onChange={(event) => setForm({ ...form, merchant: event.target.value })} />
              <input required type="number" min="0" step="0.01" placeholder="Amount" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
              <input required placeholder="Category" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} />
              <input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
              <select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
                <option value="EXPENSE">Expense</option>
                <option value="INCOME">Income</option>
              </select>
              <input placeholder="Description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
              <button type="submit">
                <Plus size={18} />
                Add
              </button>
            </form>
          </div>

          <div className="panel">
            <div className="panel-heading">
              <h2>Recent Transactions</h2>
              <span>{transactions.length} tracked</span>
            </div>
            <div className="transaction-list">
              {transactions.slice(0, 8).map((transaction) => (
                <div className="transaction-row" key={transaction.id}>
                  <div>
                    <strong>{transaction.merchant}</strong>
                    <span>{transaction.category} - {new Date(transaction.date).toLocaleDateString()}</span>
                  </div>
                  <b className={transaction.type === "INCOME" ? "income" : "expense"}>
                    {transaction.type === "INCOME" ? "+" : "-"}{currency.format(transaction.amount)}
                  </b>
                </div>
              ))}
            </div>
          </div>
        </section>
      </section>
    </main>
  );
}

function Metric({ icon, label, value }) {
  return (
    <div className="metric">
      <div className="metric-icon">{icon}</div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function readStoredUser() {
  try {
    return JSON.parse(localStorage.getItem("financeAgentUser"));
  } catch {
    return null;
  }
}

function persistUser(user) {
  localStorage.setItem("financeAgentUser", JSON.stringify(user));
}

function readApiError(result, fallback) {
  if (typeof result?.error === "string") return result.error;
  return result?.error?.message || fallback;
}

createRoot(document.getElementById("root")).render(<App />);
