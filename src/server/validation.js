import crypto from "node:crypto";

export function badRequest(message, details = undefined) {
  const error = new Error(message);
  error.status = 400;
  error.details = details;
  return error;
}

export function parseMoney(value, fieldName, options = {}) {
  const number = Number(value);
  const minimum = options.minimum ?? 0;
  const maximum = options.maximum ?? 100000000;

  if (!Number.isFinite(number) || number < minimum || number > maximum) {
    throw badRequest(`${fieldName} must be a number between ${minimum} and ${maximum}`);
  }

  return Math.round(number * 100) / 100;
}

export function parseInteger(value, fieldName, options = {}) {
  const number = Number(value);
  const minimum = options.minimum ?? 0;
  const maximum = options.maximum ?? 1000;

  if (!Number.isInteger(number) || number < minimum || number > maximum) {
    throw badRequest(`${fieldName} must be an integer between ${minimum} and ${maximum}`);
  }

  return number;
}

export function parseDateOnly(value, fieldName = "date") {
  if (!value) throw badRequest(`${fieldName} is required`);

  const input = String(value);
  const dateOnly = input.includes("T") ? input.slice(0, 10) : input;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) {
    throw badRequest(`${fieldName} must use YYYY-MM-DD format`);
  }

  const date = new Date(`${dateOnly}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw badRequest(`${fieldName} is invalid`);
  }

  return date;
}

export function cleanText(value, fieldName, options = {}) {
  const text = String(value ?? "").trim();
  const minLength = options.minLength ?? 1;
  const maxLength = options.maxLength ?? 120;

  if (text.length < minLength || text.length > maxLength) {
    throw badRequest(`${fieldName} must be between ${minLength} and ${maxLength} characters`);
  }

  return text;
}

export function optionalText(value, fieldName, maxLength = 500) {
  if (value === undefined || value === null || value === "") return null;
  return cleanText(value, fieldName, { minLength: 0, maxLength });
}

export function normalizeTransactionType(value) {
  return value === "INCOME" ? "INCOME" : "EXPENSE";
}

export function buildTransactionHash({ userId, amount, category, merchant, date, type }) {
  const dateKey = new Date(date).toISOString().slice(0, 10);
  return crypto
    .createHash("sha256")
    .update([userId, amount.toFixed(2), category.toLowerCase(), merchant.toLowerCase(), dateKey, type].join("|"))
    .digest("hex");
}
