import crypto from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(crypto.scrypt);
const keyLength = 64;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = await scrypt(password, salt, keyLength);
  return `${salt}:${derivedKey.toString("hex")}`;
}

export async function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;

  const [salt, hash] = storedHash.split(":");
  const derivedKey = await scrypt(password, salt, keyLength);
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), derivedKey);
}

export function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    hasCompletedOnboarding: Boolean(user.profile)
  };
}
