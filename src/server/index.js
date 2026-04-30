import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import OpenAI from "openai";
import { hashPassword, publicUser, verifyPassword } from "./auth.js";
import { prisma } from "./db.js";
import { buildFinanceContext, fallbackAgentAnswer, summarizeFinances } from "./finance.js";

const app = express();
const port = Number(process.env.PORT || 3001);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, "../../dist");

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.WEB_ORIGIN || "http://localhost:3000" }));
app.use(express.json());

app.get("/api/health", (_request, response) => {
  response.json({ ok: true, service: "personal-finance-ai-agent" });
});

app.get("/api/users/demo", async (_request, response, next) => {
  try {
    const user = await getOrCreateDemoUser();
    response.json(user);
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/register", async (request, response, next) => {
  try {
    const { name, email, password } = request.body;
    if (!name || !email || !password) {
      response.status(400).json({ error: "name, email, and password are required" });
      return;
    }

    if (String(password).length < 8) {
      response.status(400).json({ error: "password must be at least 8 characters" });
      return;
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizeEmail(email) }
    });

    if (existingUser) {
      response.status(409).json({ error: "An account already exists for this email" });
      return;
    }

    const user = await prisma.user.create({
      data: {
        name: String(name).trim(),
        email: normalizeEmail(email),
        passwordHash: await hashPassword(String(password))
      },
      include: { profile: true }
    });

    response.status(201).json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/login", async (request, response, next) => {
  try {
    const { email, password } = request.body;
    if (!email || !password) {
      response.status(400).json({ error: "email and password are required" });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizeEmail(email) },
      include: { profile: true }
    });

    if (!user || !(await verifyPassword(String(password), user.passwordHash))) {
      response.status(401).json({ error: "Invalid email or password" });
      return;
    }

    response.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/users/:user_id", async (request, response, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: request.params.user_id },
      include: { profile: true }
    });

    if (!user) {
      response.status(404).json({ error: "User not found" });
      return;
    }

    response.json(publicUser(user));
  } catch (error) {
    next(error);
  }
});

app.get("/api/users/:user_id/profile", async (request, response, next) => {
  try {
    const profile = await prisma.financeProfile.findUnique({
      where: { userId: request.params.user_id }
    });
    response.json({ profile });
  } catch (error) {
    next(error);
  }
});

app.post("/api/users/:user_id/onboarding", async (request, response, next) => {
  try {
    const userId = request.params.user_id;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      response.status(404).json({ error: "User not found" });
      return;
    }

    const onboarding = normalizeOnboardingInput(request.body);
    const month = currentMonth();

    await prisma.$transaction(async (tx) => {
      await tx.financeProfile.upsert({
        where: { userId },
        update: onboarding.profile,
        create: { userId, ...onboarding.profile }
      });

      await tx.budget.deleteMany({ where: { userId, month } });
      if (onboarding.budgets.length) {
        await tx.budget.createMany({
          data: onboarding.budgets.map((budget) => ({ ...budget, userId, month }))
        });
      }

      await tx.transaction.create({
        data: {
          userId,
          amount: onboarding.profile.monthlyIncome,
          category: "Income",
          merchant: "Monthly Income",
          description: "Income entered during onboarding",
          date: new Date(),
          type: "INCOME"
        }
      });

      if (onboarding.startingExpenses.length) {
        await tx.transaction.createMany({
          data: onboarding.startingExpenses.map((expense) => ({ ...expense, userId }))
        });
      }
    });

    const savedUser = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true }
    });

    response.status(201).json({ user: publicUser(savedUser) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/finance/summary/:user_id", async (request, response, next) => {
  try {
    const userId = request.params.user_id;
    const { transactions, budgets } = await getFinanceData(userId);
    response.json(summarizeFinances(transactions, budgets));
  } catch (error) {
    next(error);
  }
});

app.get("/api/finance/transactions/:user_id", async (request, response, next) => {
  try {
    const transactions = await prisma.transaction.findMany({
      where: { userId: request.params.user_id },
      orderBy: { date: "desc" }
    });
    response.json(transactions);
  } catch (error) {
    next(error);
  }
});

app.post("/api/finance/transaction", async (request, response, next) => {
  try {
    const data = normalizeTransactionInput(request.body);
    const transaction = await prisma.transaction.create({ data });
    response.status(201).json(transaction);
  } catch (error) {
    next(error);
  }
});

app.post("/api/agent/query", async (request, response, next) => {
  try {
    const { userId, query } = request.body;
    if (!userId || !query) {
      response.status(400).json({ error: "userId and query are required" });
      return;
    }

    const { transactions, budgets } = await getFinanceData(userId);
    const summary = summarizeFinances(transactions, budgets);
    const answer = await answerWithAgent(query, summary);

    response.json({ answer, summary });
  } catch (error) {
    next(error);
  }
});

app.use(express.static(distPath));
app.get("*", (_request, response) => {
  response.sendFile(path.join(distPath, "index.html"));
});

app.use((error, _request, response, _next) => {
  console.error(error);
  response.status(error.status || 500).json({ error: error.message || "Internal server error" });
});

app.listen(port, () => {
  console.log(`API server listening on http://localhost:${port}`);
});

async function getFinanceData(userId) {
  const [transactions, budgets] = await Promise.all([
    prisma.transaction.findMany({ where: { userId }, orderBy: { date: "desc" } }),
    prisma.budget.findMany({ where: { userId }, orderBy: { category: "asc" } })
  ]);

  return { transactions, budgets };
}

async function getOrCreateDemoUser() {
  return prisma.user.upsert({
    where: { email: "demo@example.com" },
    update: {},
    create: {
      email: "demo@example.com",
      name: "Demo User",
      passwordHash: "demo-login-disabled",
      budgets: {
        create: [
          { category: "Housing", amount: 1800, month: currentMonth() },
          { category: "Groceries", amount: 650, month: currentMonth() },
          { category: "Dining", amount: 350, month: currentMonth() },
          { category: "Transport", amount: 300, month: currentMonth() }
        ]
      }
    }
  });
}

async function answerWithAgent(query, summary) {
  if (!process.env.OPENAI_API_KEY) {
    return fallbackAgentAnswer(query, summary);
  }

  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const completion = await client.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      {
        role: "system",
        content: "You are a careful personal finance assistant. Give concise, practical guidance. Do not provide legal, tax, or investment advice as certainty."
      },
      {
        role: "user",
        content: `Question: ${query}\n\nFinancial context:\n${buildFinanceContext(summary)}`
      }
    ]
  });

  return completion.choices[0]?.message?.content || fallbackAgentAnswer(query, summary);
}

function normalizeTransactionInput(body) {
  const requiredFields = ["userId", "amount", "category", "merchant", "date"];
  for (const field of requiredFields) {
    if (body[field] === undefined || body[field] === "") {
      const error = new Error(`${field} is required`);
      error.status = 400;
      throw error;
    }
  }

  return {
    userId: body.userId,
    amount: Number(body.amount),
    category: String(body.category).trim(),
    merchant: String(body.merchant).trim(),
    description: body.description ? String(body.description).trim() : null,
    date: new Date(body.date),
    type: body.type === "INCOME" ? "INCOME" : "EXPENSE",
    isAnomaly: Boolean(body.isAnomaly)
  };
}

function normalizeOnboardingInput(body) {
  const requiredFields = ["monthlyIncome", "savingsGoal", "primaryGoal", "riskTolerance"];
  for (const field of requiredFields) {
    if (body[field] === undefined || body[field] === "") {
      const error = new Error(`${field} is required`);
      error.status = 400;
      throw error;
    }
  }

  const profile = {
    monthlyIncome: Number(body.monthlyIncome),
    savingsGoal: Number(body.savingsGoal),
    housingPayment: Number(body.housingPayment || 0),
    debtPayment: Number(body.debtPayment || 0),
    dependents: Number(body.dependents || 0),
    primaryGoal: String(body.primaryGoal).trim(),
    riskTolerance: String(body.riskTolerance).trim(),
    notes: body.notes ? String(body.notes).trim() : null
  };

  const budgets = normalizeBudgetInputs(body.budgets);
  const startingExpenses = [
    profile.housingPayment > 0 && buildStartingExpense(profile.housingPayment, "Housing", "Housing Payment"),
    profile.debtPayment > 0 && buildStartingExpense(profile.debtPayment, "Debt", "Debt Payment")
  ].filter(Boolean);

  return { profile, budgets, startingExpenses };
}

function normalizeBudgetInputs(budgets = []) {
  if (!Array.isArray(budgets)) return [];

  return budgets
    .map((budget) => ({
      category: String(budget.category || "").trim(),
      amount: Number(budget.amount || 0)
    }))
    .filter((budget) => budget.category && budget.amount > 0);
}

function buildStartingExpense(amount, category, merchant) {
  return {
    amount,
    category,
    merchant,
    description: "Expense entered during onboarding",
    date: new Date(),
    type: "EXPENSE"
  };
}

function normalizeEmail(email) {
  return String(email).trim().toLowerCase();
}

function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}
