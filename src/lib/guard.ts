import crypto from "node:crypto";
import { isIP } from "node:net";
import { NextRequest } from "next/server";
import {
  consumePassCredit, consumePassCredits, decrementCounter, decrementCounterBy, getCounter,
  getPassCredits, incrementCounter, incrementCounterBy, refundPassCredit, refundPassCredits,
} from "./store";

const DAY = 86_400;
export const PASS_TTL = 180 * DAY;
export const PASS_COOKIE_NAME = "roomflip_pass_v1";

export interface PassPayload {
  jti: string;
  plan: "starter" | "creator" | "vip";
  issuedAt: number;
}

export interface TourSessionPayload {
  tourId: string;
  jti: string | null;
  roomType: string;
  styleId: string;
  customPrompt: string;
  totalAngles: number;
  globalKey: string;
  exp: number;
}

export function positiveInt(value: string | undefined, fallback: number) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

function getSigningSecret() {
  const secret = process.env.SESSION_SECRET?.trim();
  if (process.env.NODE_ENV !== "production") return secret || "roomflip-local-dev-only";
  if (!secret || secret.length < 32 || secret === "change-me-to-a-long-random-string") {
    throw new Error("Invalid session configuration");
  }
  return secret;
}

function signature(data: string) {
  return crypto.createHmac("sha256", getSigningSecret()).update(data).digest("base64url");
}

export function signPass(payload: PassPayload): string {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${signature(data)}`;
}

export function verifyPass(token?: string): PassPayload | null {
  getSigningSecret(); // Fail before contacting a payment provider, even without a cookie.
  if (!token) return null;
  const [data, sig, extra] = token.split(".");
  if (!data || !sig || extra !== undefined) return null;
  const expected = Buffer.from(signature(data));
  const actual = Buffer.from(sig);
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const { jti, plan, issuedAt } = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    const age = Date.now() - issuedAt;
    if (typeof jti !== "string" || !/^[a-f0-9]{32,128}$/i.test(jti) ||
        !["starter", "creator", "vip"].includes(plan) ||
        !Number.isInteger(issuedAt) || age < 0 || age >= PASS_TTL * 1000) return null;
    return { jti, plan, issuedAt };
  } catch {
    return null;
  }
}

export function signTourToken(payload: TourSessionPayload): string {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${signature(`tour:${data}`)}`;
}

export function verifyTourToken(token?: string): TourSessionPayload | null {
  getSigningSecret();
  if (!token) return null;
  const [data, sig, extra] = token.split(".");
  if (!data || !sig || extra !== undefined) return null;
  const expected = Buffer.from(signature(`tour:${data}`));
  const actual = Buffer.from(sig);
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Partial<TourSessionPayload>;
    if (
      typeof parsed.tourId !== "string" || !/^[a-f0-9]{32}$/i.test(parsed.tourId) ||
      (parsed.jti !== null && (typeof parsed.jti !== "string" || !/^[a-f0-9]{32,128}$/i.test(parsed.jti))) ||
      typeof parsed.roomType !== "string" || !parsed.roomType ||
      typeof parsed.styleId !== "string" || !parsed.styleId ||
      typeof parsed.customPrompt !== "string" || parsed.customPrompt.length > 500 ||
      typeof parsed.totalAngles !== "number" || !Number.isInteger(parsed.totalAngles) ||
      parsed.totalAngles < 2 || parsed.totalAngles > 3 ||
      typeof parsed.globalKey !== "string" || !/^flips-paid:\d{4}-\d{2}-\d{2}$/.test(parsed.globalKey) ||
      typeof parsed.exp !== "number" || !Number.isInteger(parsed.exp) || parsed.exp <= Date.now()
    ) return null;
    return parsed as TourSessionPayload;
  } catch {
    return null;
  }
}

export function getPassJti(req: NextRequest): string | null {
  return passFor(req)?.jti ?? null;
}

export function getClientIp(req: NextRequest) {
  for (const name of ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"]) {
    const ip = req.headers.get(name)?.split(",")[0].trim();
    if (!ip) continue;
    if (isIP(ip) === 4) return ip;
    if (isIP(ip) === 6 && !ip.includes("%")) {
      const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
      const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(canonical);
      if (mapped) {
        return mapped.slice(1).flatMap(word => {
          const n = parseInt(word, 16);
          return [n >> 8, n & 255];
        }).join(".");
      }
      const [left, right] = canonical.split("::").map(part => part ? part.split(":") : []);
      const words = right ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
      return words.slice(0, 4).join(":") + "::/64";
    }
  }
  if (process.env.NODE_ENV !== "production") return "127.0.0.1";
  throw new Error("Missing client address");
}

const unlimited = () => process.env.NODE_ENV !== "production" && process.env.DEV_UNLIMITED === "true";
const freeLimit = () => positiveInt(process.env.FREE_DAILY_LIMIT, 2);
const freeWindowDays = () => positiveInt(process.env.FREE_WINDOW_DAYS, 7);
const today = () => new Date().toISOString().slice(0, 10);
const passFor = (req: NextRequest) => verifyPass(req.cookies.get(PASS_COOKIE_NAME)?.value);
const freeCounterKey = (ip: string, day: string, windowDays: number) =>
  windowDays === 1 ? `free:${day}:${ip}` : `free:w${windowDays}:${ip}`;

export async function getQuotaStatus(req: NextRequest) {
  const pass = passFor(req);
  const freeDailyLimit = freeLimit();
  const windowDays = freeWindowDays();
  const [credits, used] = await Promise.all([
    pass ? getPassCredits(pass.jti) : 0,
    getCounter(freeCounterKey(getClientIp(req), today(), windowDays)),
  ]);
  return {
    hasPass: credits > 0, credits, plan: pass?.plan ?? null,
    freeRemaining: unlimited() ? 99 : Math.max(0, freeDailyLimit - used),
    freeDailyLimit, freeWindowDays: windowDays,
  };
}

export type Quota =
  | { allowed: false; reason: string; statusCode: 402 | 429 | 503 }
  | { allowed: true; isPaid: boolean; remainingCredits: number; globalKey: string; counterKey?: string; jti?: string; cost?: number };

export async function checkAndConsumePaidCredits(req: NextRequest, cost = 2): Promise<Quota> {
  if (!Number.isSafeInteger(cost) || cost < 1 || cost > 10) throw new Error("Invalid credit cost");
  const day = today();
  const globalKey = `flips-paid:${day}`;
  const cap = positiveInt(process.env.MAX_DAILY_GLOBAL_PAID_FLIPS, 500);
  const capacity = { allowed: false, statusCode: 503, reason: "Daily AI capacity reached. Please try again tomorrow." } as const;

  if (unlimited()) {
    if (await incrementCounterBy(globalKey, 2 * DAY, cost, cap) < 0) return capacity;
    return { allowed: true, isPaid: true, remainingCredits: 99, globalKey, cost };
  }

  const pass = passFor(req);
  if (!pass) {
    return {
      allowed: false,
      statusCode: 402,
      reason: `Multi-angle Video After Tour requires ${cost} pass credits. Unlock a pass to transform your room video.`,
    };
  }

  const remainingCredits = await consumePassCredits(pass.jti, cost);
  if (remainingCredits < 0) {
    return {
      allowed: false,
      statusCode: 402,
      reason: `Multi-angle Video After Tour requires ${cost} pass credits. Top up your pass to continue.`,
    };
  }

  let reserved = false;
  try {
    reserved = await incrementCounterBy(globalKey, 2 * DAY, cost, cap) > 0;
    if (!reserved) return capacity;
    return { allowed: true, isPaid: true, remainingCredits, globalKey, jti: pass.jti, cost };
  } finally {
    if (!reserved) await refundPassCredits(pass.jti, cost);
  }
}

export async function refundPaidPartialCredit(jti: string | null, globalKey: string) {
  const refunds: Promise<unknown>[] = [decrementCounter(globalKey)];
  if (jti) refunds.push(refundPassCredit(jti));
  const results = await Promise.allSettled(refunds);
  if (results.some(result => result.status === "rejected")) console.error("Partial credit refund failed");
}

export async function checkAndConsumeQuota(
  req: NextRequest, feature: "transform" | "video-tour" | "voice" = "transform",
): Promise<Quota> {
  const pass = passFor(req);
  const ip = getClientIp(req);
  const day = today();
  const voice = feature === "voice";
  const capacity = { allowed: false, statusCode: 503, reason: "Daily AI capacity reached. Please try again tomorrow." } as const;

  // A paid reservation never depends on free or voice traffic. Restore the
  // credit even if the paid circuit breaker itself is unreachable.
  if (pass && !voice) {
    const remainingCredits = await consumePassCredit(pass.jti);
    if (remainingCredits >= 0) {
      const globalKey = `flips-paid:${day}`;
      const cap = positiveInt(process.env.MAX_DAILY_GLOBAL_PAID_FLIPS, 500);
      let reserved = false;
      try {
        reserved = await incrementCounter(globalKey, 2 * DAY, cap) > 0;
        if (!reserved) return capacity;
        return { allowed: true, isPaid: true, remainingCredits, globalKey, jti: pass.jti };
      } finally {
        if (!reserved) await refundPassCredit(pass.jti);
      }
    }
  }

  const globalKey = voice ? `voice-global:${day}` : `flips-free:${day}`;
  const cap = voice
    ? positiveInt(process.env.MAX_DAILY_GLOBAL_VOICE, 300)
    : positiveInt(process.env.MAX_DAILY_GLOBAL_FREE_FLIPS, positiveInt(process.env.MAX_DAILY_GLOBAL_FLIPS, 150));
  if (await incrementCounter(globalKey, 2 * DAY, cap) < 0) return capacity;

  // Keep the exact reservation keys so refunds across UTC midnight hit the original day.
  let reserved = false;
  try {
    if (unlimited()) {
      reserved = true;
      return { allowed: true, isPaid: false, remainingCredits: 99, globalKey };
    }
    const windowDays = freeWindowDays();
    const voicePass = voice && pass && await getPassCredits(pass.jti) > 0 ? pass.jti : undefined;
    const voiceLimit = voicePass ? 15 : positiveInt(process.env.FREE_DAILY_VOICE_LIMIT, 3);
    const limit = voice ? voiceLimit : freeLimit();
    const counterKey = voice ? `voice:${day}:${voicePass ?? ip}` : freeCounterKey(ip, day, windowDays);
    const counterTtl = voice || windowDays === 1 ? 2 * DAY : windowDays * DAY;
    const used = await incrementCounter(counterKey, counterTtl, limit);
    if (used < 0) {
      const freeReason = windowDays === 1
        ? "You've used today's free flips. Use a pass or try again tomorrow."
        : windowDays === 7
          ? `You've used your ${limit} free weekly flips. Unlock a one-time pass to keep flipping!`
          : `You've used your ${limit} free flips for this ${windowDays}-day period. Unlock a one-time pass to keep flipping!`;
      return voice
        ? { allowed: false, statusCode: 429, reason: "Daily voice limit reached. Type your instructions or try tomorrow." }
        : { allowed: false, statusCode: 402, reason: freeReason };
    }
    reserved = true;
    return { allowed: true, isPaid: !!voicePass, remainingCredits: limit - used, globalKey, counterKey };
  } finally {
    if (!reserved) await decrementCounter(globalKey);
  }
}

export async function refundQuota(_req: NextRequest, quota: Quota) {
  if (!quota.allowed) return;
  const cost = quota.cost ?? 1;
  const refunds = [decrementCounterBy(quota.globalKey, cost)];
  if (quota.jti) refunds.push(refundPassCredits(quota.jti, cost));
  if (quota.counterKey) refunds.push(decrementCounter(quota.counterKey));
  const results = await Promise.allSettled(refunds);
  if (results.some(result => result.status === "rejected")) console.error("Quota refund failed");
}
