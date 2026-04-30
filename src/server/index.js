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
import {
  badRequest,
  buildTransactionHash,
  cleanText,
  normalizeTransactionType,
  optionalText,
  parseDateOnly,
  parseInteger,
  parseMoney
} from "./validation.js";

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

      const incomeDate = parseDateOnly(new Date().toISOString().slice(0, 10));
      const incomeData = {
        userId,
        amount: onboarding.profile.monthlyIncome,
        category: "Income",
        merchant: "Monthly Income",
        description: "Income entered during onboarding",
        date: incomeDate,
        type: "INCOME",
        source: "onboarding"
      };
      incomeData.importHash = buildTransactionHash(incomeData);

      await tx.transaction.upsert({
        where: { userId_importHash: { userId, importHash: incomeData.importHash } },
        update: incomeData,
        create: incomeData
      });

      if (onboarding.startingExpenses.length) {
        for (const expense of onboarding.startingExpenses) {
          const data = { ...expense, userId };
          data.importHash = buildTransactionHash(data);
          await tx.transaction.upsert({
            where: { userId_importHash: { userId, importHash: data.importHash } },
            update: data,
            create: data
          });
        }
      }

      await writeAuditLog(tx, userId, "UPSERT", "FinanceProfile", userId, {
        budgets: onboarding.budgets.length,
        source: "onboarding"
      });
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
    const { transactions, budgets, profile } = await getFinanceData(userId);
    response.json(summarizeFinances(transactions, budgets, profile));
  } catch (error) {
    next(error);
  }
});

app.get("/api/finance/transactions/:user_id", async (request, response, next) => {
  try {
    const { where, pagination } = buildTransactionQuery(request.params.user_id, request.query);
    const [transactions, total] = await Promise.all([
      prisma.transaction.findMany({
        where,
        orderBy: { date: "desc" },
        skip: pagination.skip,
        take: pagination.take
      }),
      prisma.transaction.count({ where })
    ]);
    response.json({
      data: transactions,
      pagination: {
        page: pagination.page,
        pageSize: pagination.take,
        total,
        totalPages: Math.ceil(total / pagination.take)
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/finance/transaction", async (request, response, next) => {
  try {
    const data = normalizeTransactionInput(request.body);
    const transaction = await prisma.transaction.create({ data });
    await writeAuditLog(prisma, data.userId, "CREATE", "Transaction", transaction.id, {
      amount: transaction.amount,
      category: transaction.category
    });
    response.status(201).json(transaction);
  } catch (error) {
    next(error);
  }
});

app.put("/api/finance/transaction/:transaction_id", async (request, response, next) => {
  try {
    const data = normalizeTransactionInput(request.body);
    const transaction = await prisma.transaction.update({
      where: { id: request.params.transaction_id },
      data
    });
    await writeAuditLog(prisma, data.userId, "UPDATE", "Transaction", transaction.id, {
      amount: transaction.amount,
      category: transaction.category
    });
    response.json(transaction);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/finance/transaction/:transaction_id", async (request, response, next) => {
  try {
    const { userId } = request.body;
    if (!userId) throw badRequest("userId is required");

    const transaction = await prisma.transaction.delete({
      where: { id: request.params.transaction_id }
    });
    await writeAuditLog(prisma, userId, "DELETE", "Transaction", transaction.id, {
      amount: transaction.amount,
      category: transaction.category
    });
    response.status(204).send();
  } catch (error) {
    next(error);
  }
});

app.get("/api/agent/history/:user_id", async (request, response, next) => {
  try {
    const limit = Math.min(Number(request.query.limit || 20), 100);
    const history = await prisma.aiQuery.findMany({
      where: { userId: request.params.user_id },
      orderBy: { createdAt: "desc" },
      take: limit
    });
    response.json({ data: history });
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

    const { transactions, budgets, profile } = await getFinanceData(userId);
    const summary = summarizeFinances(transactions, budgets, profile);
    const recentQueries = await prisma.aiQuery.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 3
    });
    const aiResult = await answerWithAgent(query, summary, recentQueries);
    const savedQuery = await prisma.aiQuery.create({
      data: {
        userId,
        question: cleanText(query, "query", { maxLength: 1000 }),
        answer: aiResult.answer,
        model: aiResult.model,
        usedOpenAI: aiResult.usedOpenAI,
        latencyMs: aiResult.latencyMs,
        promptTokens: aiResult.promptTokens,
        completionTokens: aiResult.completionTokens,
        totalTokens: aiResult.totalTokens,
        estimatedCostCents: aiResult.estimatedCostCents
      }
    });

    response.json({ answer: aiResult.answer, summary, historyId: savedQuery.id });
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
  response.status(error.status || 500).json({
    error: {
      message: error.message || "Internal server error",
      details: error.details || null
    }
  });
});

app.listen(port, () => {
  console.log(`API server listening on http://localhost:${port}`);
});

async function getFinanceData(userId) {
  const [transactions, budgets, profile] = await Promise.all([
    prisma.transaction.findMany({ where: { userId }, orderBy: { date: "desc" } }),
    prisma.budget.findMany({ where: { userId }, orderBy: { category: "asc" } }),
    prisma.financeProfile.findUnique({ where: { userId } })
  ]);

  return { transactions, budgets, profile };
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

async function answerWithAgent(query, summary, recentQueries = []) {
  const start = Date.now();
  if (!process.env.OPENAI_API_KEY) {
    return {
      answer: fallbackAgentAnswer(query, summary),
      model: "local-fallback",
      usedOpenAI: false,
      latencyMs: Date.now() - start,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostCents: 0
    };
  }

  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const completion = await client.chat.completions.create({
    model,
    messages: [
      {
        role: "system",
        content: "You are a careful personal finance assistant. Give concise, practical guidance. Do not provide tax, legal, or investment advice as certainty. When the user asks for those topics, provide educational framing and suggest a qualified professional."
      },
      {
        role: "user",
        content: `Question: ${query}\n\nFinancial context:\n${buildFinanceContext(summary, recentQueries)}`
      }
    ]
  });

  return {
    answer: completion.choices[0]?.message?.content || fallbackAgentAnswer(query, summary),
    model,
    usedOpenAI: true,
    latencyMs: Date.now() - start,
    promptTokens: completion.usage?.prompt_tokens || 0,
    completionTokens: completion.usage?.completion_tokens || 0,
    totalTokens: completion.usage?.total_tokens || 0,
    estimatedCostCents: estimateOpenAICostCents(model, completion.usage)
  };
}

function estimateOpenAICostCents(model, usage = {}) {
  const pricing = {
    "gpt-4o-mini": { inputPerMillion: 0.15, outputPerMillion: 0.6 }
  };
  const rates = pricing[model];
  if (!rates || !usage) return 0;

  const inputCost = ((usage.prompt_tokens || 0) / 1_000_000) * rates.inputPerMillion;
  const outputCost = ((usage.completion_tokens || 0) / 1_000_000) * rates.outputPerMillion;
  return Math.round((inputCost + outputCost) * 100 * 10000) / 10000;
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

  const data = {
    userId: cleanText(body.userId, "userId", { maxLength: 80 }),
    amount: parseMoney(body.amount, "amount"),
    category: cleanText(body.category, "category", { maxLength: 80 }),
    merchant: cleanText(body.merchant, "merchant", { maxLength: 120 }),
    description: optionalText(body.description, "description", 500),
    date: parseDateOnly(body.date),
    type: normalizeTransactionType(body.type),
    source: cleanText(body.source || "manual", "source", { maxLength: 40 }),
    isAnomaly: Boolean(body.isAnomaly)
  };

  data.importHash = body.importHash || buildTransactionHash(data);
  return data;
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
    monthlyIncome: parseMoney(body.monthlyIncome, "monthlyIncome"),
    savingsGoal: parseMoney(body.savingsGoal, "savingsGoal"),
    housingPayment: parseMoney(body.housingPayment || 0, "housingPayment"),
    debtPayment: parseMoney(body.debtPayment || 0, "debtPayment"),
    dependents: parseInteger(body.dependents || 0, "dependents"),
    primaryGoal: cleanText(body.primaryGoal, "primaryGoal", { maxLength: 120 }),
    riskTolerance: cleanText(body.riskTolerance, "riskTolerance", { maxLength: 40 }),
    notes: optionalText(body.notes, "notes", 1000)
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
      category: cleanText(budget.category || "", "budget category", { maxLength: 80 }),
      amount: parseMoney(budget.amount || 0, "budget amount")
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
    type: "EXPENSE",
    source: "onboarding"
  };
}

function buildTransactionQuery(userId, query) {
  const page = Math.max(parseInteger(query.page || 1, "page", { minimum: 1, maximum: 100000 }), 1);
  const take = Math.min(parseInteger(query.pageSize || 25, "pageSize", { minimum: 1, maximum: 100 }), 100);
  const where = { userId };

  if (query.type) where.type = normalizeTransactionType(query.type);
  if (query.category) where.category = { contains: cleanText(query.category, "category", { maxLength: 80 }) };
  if (query.search) {
    const search = cleanText(query.search, "search", { maxLength: 120 });
    where.OR = [
      { merchant: { contains: search } },
      { category: { contains: search } },
      { description: { contains: search } }
    ];
  }
  if (query.from || query.to) {
    where.date = {};
    if (query.from) where.date.gte = parseDateOnly(query.from, "from");
    if (query.to) where.date.lte = parseDateOnly(query.to, "to");
  }

  return {
    where,
    pagination: {
      page,
      take,
      skip: (page - 1) * take
    }
  };
}

async function writeAuditLog(client, userId, action, entityType, entityId, metadata = null) {
  await client.auditLog.create({
    data: {
      userId,
      action,
      entityType,
      entityId,
      metadata: metadata ? JSON.stringify(metadata) : null
    }
  });
}

function normalizeEmail(email) {
  return String(email).trim().toLowerCase();
}

function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}
