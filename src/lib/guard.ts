import crypto from "node:crypto";
import { NextRequest } from "next/server";

// In-memory rate limit & circuit breaker (per serverless instance)
// Protects against accidental API bill spikes during viral traffic or bot abuse.
interface IpUsage {
  count: number;
  resetAt: number;
}

const ipStore = new Map<string, IpUsage>();
let globalDailyCount = 0;
let globalResetAt = Date.now() + 24 * 60 * 60 * 1000;

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export const PASS_COOKIE_NAME = "roomflip_pass_v1";

export interface PassPayload {
  credits: number;
  plan: "starter" | "creator" | "vip";
  issuedAt: number;
  keyHint?: string;
}

function getSigningSecret(): string {
  return (
    process.env.SESSION_SECRET?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    "roomflip-dev-fallback-secret"
  );
}

export function signPass(payload: PassPayload): string {
  const data = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(data)
    .digest("base64url");
  return `${data}.${sig}`;
}

export function verifyPass(token?: string | null): PassPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSigningSecret())
    .update(data)
    .digest("base64url");

  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    const parsed = JSON.parse(
      Buffer.from(data, "base64url").toString("utf8")
    ) as PassPayload;
    if (typeof parsed.credits !== "number" || parsed.credits < 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "127.0.0.1";
}

export function checkAndConsumeQuota(req: NextRequest): {
  allowed: boolean;
  isPaid: boolean;
  remainingCredits: number;
  updatedPassToken?: string;
  reason?: string;
  statusCode?: number;
} {
  const now = Date.now();

  // Reset global 24h circuit breaker if needed
  if (now > globalResetAt) {
    globalDailyCount = 0;
    globalResetAt = now + ONE_DAY_MS;
  }

  // Global daily safety cap (prevents runaway API costs even under viral spike/bots)
  const maxDailyGlobal = Number(process.env.MAX_DAILY_GLOBAL_FLIPS || "250");
  if (maxDailyGlobal > 0 && globalDailyCount >= maxDailyGlobal) {
    return {
      allowed: false,
      isPaid: false,
      remainingCredits: 0,
      statusCode: 503,
      reason:
        "High demand right now! Daily AI capacity reached — please try again in a few hours.",
    };
  }

  // 1. Check signed Paid Pass cookie first
  const passCookie = req.cookies.get(PASS_COOKIE_NAME)?.value;
  const pass = verifyPass(passCookie);
  if (pass && pass.credits > 0) {
    const nextCredits = pass.credits - 1;
    globalDailyCount += 1;
    const updatedPassToken = signPass({
      ...pass,
      credits: nextCredits,
    });
    return {
      allowed: true,
      isPaid: true,
      remainingCredits: nextCredits,
      updatedPassToken,
    };
  }

  // 2. Local founder unlimited dev bypass (set DEV_UNLIMITED=true in .env.local)
  if (process.env.DEV_UNLIMITED === "true") {
    globalDailyCount += 1;
    return {
      allowed: true,
      isPaid: false,
      remainingCredits: 99,
    };
  }

  // 3. Free tier per-IP 24h rate limit (default: 2 free flips/day)
  const freeDailyLimit = Number(process.env.FREE_DAILY_LIMIT || "2");
  const ip = getClientIp(req);
  const existing = ipStore.get(ip);

  let record: IpUsage;
  if (!existing || now > existing.resetAt) {
    record = { count: 0, resetAt: now + ONE_DAY_MS };
  } else {
    record = existing;
  }

  if (record.count >= freeDailyLimit) {
    return {
      allowed: false,
      isPaid: false,
      remainingCredits: 0,
      statusCode: 402,
      reason: `You've used your ${freeDailyLimit} free AI room flips for today. Unlock 20 HD flips for $9.99 (one-time) to keep flipping!`,
    };
  }

  record.count += 1;
  ipStore.set(ip, record);
  globalDailyCount += 1;

  return {
    allowed: true,
    isPaid: false,
    remainingCredits: Math.max(0, freeDailyLimit - record.count),
  };
}
