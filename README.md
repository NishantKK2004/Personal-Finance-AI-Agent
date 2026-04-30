# Personal Finance AI Agent

An operational AI-powered personal finance assistant for tracking spending, monitoring budgets, detecting unusual transactions, and asking finance questions against your local data.

## Tech Stack

- React + Vite frontend
- Node.js + Express API
- Prisma 7 + Prisma Client
- SQLite local database
- OpenAI integration with a built-in fallback when no API key is configured

## Prerequisites

- Node.js 20 or later
- Git

## Setup

Install dependencies:

```bash
npm install
```

Create your local environment file:

```bash
cp .env.example .env
```

On Windows PowerShell, use:

```powershell
Copy-Item .env.example .env
```

Initialize the local SQLite database and seed demo data:

```bash
npm run db:setup
```

You can also use Prisma migrations on a fresh database:

```bash
npm run prisma:migrate
npm run db:seed
```

Start the app:

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

## User Flow

New users are created from the website:

1. Create an account with name, email, and password.
2. Complete the finance setup page with income, savings goal, required expenses, goals, risk tolerance, and monthly budgets.
3. The app saves that information to Prisma, creates initial budget records, adds the starting monthly income transaction, and then opens the dashboard.

Returning users can log in with their email and password. The current local version stores the signed-in user in browser `localStorage`; for production, add server-side sessions or JWT validation before exposing personal financial data.

The API runs on:

```text
http://localhost:3001
```

## Environment Variables

```env
DATABASE_URL="file:./prisma/dev.db"
OPENAI_API_KEY=""
PLAID_CLIENT_ID=""
PLAID_SECRET=""
JWT_SECRET="change-me-in-production"
PORT=3001
WEB_ORIGIN="http://localhost:3000"
```

`OPENAI_API_KEY` is optional. When it is empty, `/api/agent/query` returns deterministic local finance guidance.

## Scripts

- `npm run dev` - starts the API and web app
- `npm run dev:api` - starts only the Express API
- `npm run dev:web` - starts only the Vite web app
- `npm run build` - builds the frontend
- `npm test` - runs finance and validation tests
- `npm run start` - serves the API and built frontend
- `npm run db:setup` - generates Prisma client, creates SQLite tables, and seeds demo data
- `npm run db:seed` - resets demo finance data
- `npm run prisma:generate` - regenerates Prisma Client
- `npm run prisma:migrate` - standard Prisma migration command

## API Overview

```text
GET  /api/health
GET  /api/users/demo
POST /api/auth/register
POST /api/auth/login
GET  /api/users/:user_id
GET  /api/users/:user_id/profile
POST /api/users/:user_id/onboarding
GET  /api/finance/summary/:user_id
GET  /api/finance/transactions/:user_id?page=1&pageSize=25&search=&category=&type=&from=&to=
POST /api/finance/transaction
PUT  /api/finance/transaction/:transaction_id
DELETE /api/finance/transaction/:transaction_id
POST /api/agent/query
GET  /api/agent/history/:user_id
```

## Data Quality

- Money fields are parsed, bounded, and rounded to cents.
- Date input is normalized as `YYYY-MM-DD` at midday UTC to reduce timezone drift.
- Transaction listings support pagination, search, category/type filters, and date ranges.
- Onboarding income and required-expense transactions use deterministic hashes to avoid duplicate starting records.
- Transaction create/update/delete and onboarding saves write audit log records.
- The local database setup script can add new columns/tables to an existing SQLite database.

## AI Behavior

- AI answers include finance profile context such as goal, savings target, risk tolerance, dependents, housing, and debt payments.
- Recent AI query history is included in future AI context.
- AI query history is stored in Prisma with answer, model, OpenAI usage flag, latency, token usage, estimated cost, and timestamp.
- The system prompt includes guardrails for tax, legal, and investment topics.
- When no `OPENAI_API_KEY` is set, deterministic local fallback guidance is used and logged as `local-fallback`.

## Notes

This project uses Prisma 7 with the `@prisma/adapter-better-sqlite3` driver adapter. `prisma.config.ts` owns the datasource URL for Prisma CLI commands.

## License

MIT
