import { prisma } from "../src/server/db.js";

async function main() {
  const user = await prisma.user.upsert({
    where: { email: "demo@example.com" },
    update: {},
    create: {
      email: "demo@example.com",
      name: "Demo User",
      passwordHash: "demo-login-disabled"
    }
  });

  await prisma.transaction.deleteMany({ where: { userId: user.id } });
  await prisma.budget.deleteMany({ where: { userId: user.id } });
  await prisma.financeProfile.deleteMany({ where: { userId: user.id } });

  const now = new Date();
  const month = now.toISOString().slice(0, 7);

  await prisma.budget.createMany({
    data: [
      { userId: user.id, category: "Housing", amount: 1800, month },
      { userId: user.id, category: "Groceries", amount: 650, month },
      { userId: user.id, category: "Dining", amount: 350, month },
      { userId: user.id, category: "Transport", amount: 300, month },
      { userId: user.id, category: "Utilities", amount: 260, month }
    ]
  });

  await prisma.financeProfile.create({
    data: {
      userId: user.id,
      monthlyIncome: 5200,
      savingsGoal: 900,
      housingPayment: 1700,
      debtPayment: 250,
      dependents: 0,
      primaryGoal: "Build an emergency fund",
      riskTolerance: "Moderate",
      notes: "Demo data for local development."
    }
  });

  await prisma.transaction.createMany({
    data: [
      { userId: user.id, amount: 5200, category: "Salary", merchant: "Acme Payroll", description: "Monthly paycheck", date: new Date(now.getFullYear(), now.getMonth(), 1), type: "INCOME" },
      { userId: user.id, amount: 1700, category: "Housing", merchant: "City Apartments", description: "Rent", date: new Date(now.getFullYear(), now.getMonth(), 2), type: "EXPENSE" },
      { userId: user.id, amount: 94.32, category: "Groceries", merchant: "Fresh Market", description: "Weekly groceries", date: new Date(now.getFullYear(), now.getMonth(), 4), type: "EXPENSE" },
      { userId: user.id, amount: 42.18, category: "Dining", merchant: "Noodle House", description: "Dinner", date: new Date(now.getFullYear(), now.getMonth(), 8), type: "EXPENSE" },
      { userId: user.id, amount: 260, category: "Utilities", merchant: "Power Co", description: "Electric bill", date: new Date(now.getFullYear(), now.getMonth(), 9), type: "EXPENSE" },
      { userId: user.id, amount: 780.45, category: "Shopping", merchant: "ElectroMart", description: "Laptop monitor", date: new Date(now.getFullYear(), now.getMonth(), 12), type: "EXPENSE", isAnomaly: true },
      { userId: user.id, amount: 68.9, category: "Transport", merchant: "Metro Card", description: "Transit reload", date: new Date(now.getFullYear(), now.getMonth(), 14), type: "EXPENSE" }
    ]
  });

  console.log(`Seeded demo user: ${user.id}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
