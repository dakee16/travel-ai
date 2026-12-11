import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Trip-link guests have no account yet. Joining gives each person a secret
 * token "<memberId>.<secret>", kept in their browser. Only a SHA-256 hash of
 * the secret is stored, so a leaked database can't be used to act as anyone.
 */
export function newMemberToken(memberId: string) {
  const secret = randomBytes(32).toString("base64url");
  return { token: `${memberId}.${secret}`, hash: hashSecret(secret) };
}

export function hashSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

export function parseToken(header: string | undefined): { memberId: string; secret: string } | null {
  const match = header?.match(/^Bearer ([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,})$/i);
  return match ? { memberId: match[1]!.toLowerCase(), secret: match[2]! } : null;
}

export function secretMatches(secret: string, storedHash: string) {
  const a = Buffer.from(hashSecret(secret), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

// No 0/o, 1/l/i: codes get read out loud and typed.
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** The short code in a trip link, e.g. tragent.app/t/k7m2qx9wpd (about 50 bits). */
export function newTripCode(length = 10) {
  let code = "";
  for (let i = 0; i < length; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}
