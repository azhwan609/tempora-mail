import { createHash, randomBytes, randomUUID, createHmac, timingSafeEqual } from "node:crypto";

export const uuid = () => randomUUID();
export const newMailboxToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token) => createHash("sha256").update(token).digest("hex");
export const randomLocalPart = () => randomBytes(8).toString("hex");

export function verifyMailgunSignature(body, signingKey) {
  if (!signingKey || !body?.timestamp || !body?.token || !body?.signature) return false;
  const timestamp = Number(body.timestamp);
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 15 * 60) return false;
  const expected = createHmac("sha256", signingKey).update(String(body.timestamp) + String(body.token)).digest("hex");
  const supplied = Buffer.from(String(body.signature), "hex");
  const wanted = Buffer.from(expected, "hex");
  return supplied.length === wanted.length && timingSafeEqual(supplied, wanted);
}

export function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}