import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  getClientIp, getQuotaStatus, PASS_COOKIE_NAME, PASS_TTL, positiveInt,
  signPass, verifyPass, type PassPayload,
} from "@/lib/guard";
import {
  claimRedeemedKey, getPassCredits, getRedemption, incrementCounter, incrementVipUsage,
  memoryPreview, setPassCredits, updateRedemption,
} from "@/lib/store";
import { errorResponse, InputError, readJson } from "@/lib/validation";

export const maxDuration = 15;
// Redemption records must outlive the browser pass.
const REDEMPTION_TTL = 10 * 365 * 86_400;

export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await getQuotaStatus(req), { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return errorResponse("Unable to check your balance right now.", 503);
  }
}

function findVip(normalized: string) {
  for (const entry of process.env.VIP_PASS_CODES?.split(",") ?? []) {
    const [code, amount, uses, extra] = entry.split(":").map(s => s.trim());
    const credits = positiveInt(amount, 0);
    const maxUses = uses === undefined ? 1 : positiveInt(uses, 0);
    if (extra !== undefined || !credits || !maxUses || code.toUpperCase() !== normalized) continue;
    if (process.env.NODE_ENV === "production" && code.length < 12) continue;
    return { credits, maxUses };
  }
}

async function validateLicense(key: string, deadline: AbortSignal, recovering = false): Promise<number> {
  const organization = process.env.POLAR_ORGANIZATION_ID?.trim();
  if (organization) {
    const response = await fetch("https://api.polar.sh/v1/customer-portal/license-keys/validate", {
      method: "POST",
      signal: AbortSignal.any([deadline, AbortSignal.timeout(8000)]),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, organization_id: organization, increment_usage: recovering ? undefined : 1 }),
    });
    if (response.status >= 500 || response.status === 429) throw new Error("Provider busy");
    if (response.ok) {
      const data: { status?: string; usage?: number; limit_usage?: number | null } = await response.json();
      if (data.status === "granted") {
        const limit = data.limit_usage ?? 20;
        const usage = data.usage ?? 0;
        // Polar returns usage after the increment. Only the first validation may issue a pass.
        if (!Number.isSafeInteger(limit) || limit <= 0 || !Number.isSafeInteger(usage) ||
            usage < 0 || usage > limit || usage > 1) return 0;
        // An interrupted validation may already have incremented usage. Probe first.
        if (recovering && usage === 0) return validateLicense(key, deadline);
        return limit;
      }
    }
  }

  const storeId = process.env.LEMONSQUEEZY_STORE_ID?.trim();
  if (!storeId) return 0;
  const response = await fetch("https://api.lemonsqueezy.com/v1/licenses/activate", {
    method: "POST",
    signal: AbortSignal.any([deadline, AbortSignal.timeout(8000)]),
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ license_key: key, instance_name: "roomflip-web" }),
  });
  if (response.status >= 500 || response.status === 429) throw new Error("Provider busy");
  if (!response.ok) return 0;
  const data: {
    activated?: boolean;
    meta?: { store_id?: number; product_id?: number; product_name?: string; variant_name?: string };
  } = await response.json();
  const meta = data.meta;
  if (data.activated !== true || meta?.store_id == null || String(meta.store_id) !== storeId) return 0;
  const products = process.env.LEMONSQUEEZY_PRODUCT_IDS?.trim();
  if (products && (meta.product_id == null ||
      !products.split(",").map(id => id.trim()).includes(String(meta.product_id)))) return 0;
  return /60|host|creator/i.test(`${meta.product_name} ${meta.variant_name}`) ? 60 : 20;
}

const conflict = () => new InputError("This license key has already been redeemed or is being verified.", 409);

async function paidPass(hash: string, key: string, deadline: AbortSignal) {
  let jti = randomBytes(20).toString("hex");
  let pending = `pending:${jti}:${Date.now()}`;
  let recovering = false;
  let verified: string | undefined;
  if (!await claimRedeemedKey(hash, REDEMPTION_TTL, pending)) {
    const record = await getRedemption(hash);
    if (!record) throw conflict();
    const [stage, id, stamp] = record.split(":");
    if (!/^[a-f0-9]{40}$/.test(id)) throw conflict(); // Includes legacy, non-recoverable claims.
    jti = id;
    if (stage === "pending") {
      // Active requests own the claim until the route's 15s execution window ends.
      if (Date.now() - Number(stamp) < maxDuration * 1000) throw conflict();
      pending = `pending:${jti}:${Date.now()}`;
      if (!await updateRedemption(hash, record, pending)) throw conflict();
      recovering = true;
    } else if (stage === "verified" || stage === "issued") {
      verified = record;
    } else {
      throw conflict();
    }
  }

  if (!verified) {
    let credits: number;
    try {
      credits = await validateLicense(key, deadline, recovering);
    } catch (error) {
      // Keep the ID but release the lease for a read-only Polar usage check on retry.
      console.error("License validation interrupted", hash);
      await updateRedemption(hash, pending, `pending:${jti}:0`);
      throw error;
    }
    if (!credits) {
      await updateRedemption(hash, pending, null);
      throw new InputError("Invalid or expired key. Check your receipt and try again.");
    }
    const plan = credits >= 60 ? "creator" : "starter";
    // Persist the provider decision before granting credits. A retry can finish
    // this grant without incrementing Polar usage or activating another license.
    verified = `verified:${jti}:${plan}:${credits}:${Date.now()}`;
    if (!await updateRedemption(hash, pending, verified)) throw conflict();
  }

  const [stage, , plan, amount, timestamp] = verified.split(":");
  const credits = Number(amount);
  const issuedAt = Number(timestamp);
  const ttl = PASS_TTL - Math.ceil((Date.now() - issuedAt) / 1000);
  if ((plan !== "starter" && plan !== "creator") || !Number.isSafeInteger(credits) || credits < 1 ||
      !Number.isSafeInteger(issuedAt) || ttl <= 0 || ttl > PASS_TTL) throw conflict();

  const created = stage === "verified" && await setPassCredits(jti, credits, ttl);
  if (!created && await getPassCredits(jti) !== credits) throw conflict();
  if (stage === "verified") {
    const issued = verified.replace(/^verified:/, "issued:");
    if (!await updateRedemption(hash, verified, issued) && await getRedemption(hash) !== issued) throw conflict();
  }
  if (!created || recovering) console.info("Recovered license pass", hash);
  return { jti, issuedAt, plan, credits, ttl } as const;
}

export async function POST(req: NextRequest) {
  const deadline = AbortSignal.timeout(9500); // Reserve time to persist or release the claim.
  try {
    if (await incrementCounter(`redeem:${getClientIp(req)}`, 600, 5) < 0) {
      return errorResponse("Too many attempts. Try again in 10 minutes.", 429);
    }
    const { licenseKey } = await readJson(req, 2048);
    if (typeof licenseKey !== "string" || licenseKey.length > 128 || licenseKey.trim().length < 6) {
      return errorResponse("Please enter a valid license key.", 400);
    }
    const key = licenseKey.trim();
    const normalized = key.toUpperCase();
    const hash = createHash("sha256").update(normalized).digest("hex");
    const vip = findVip(normalized);
    const current = verifyPass(req.cookies.get(PASS_COOKIE_NAME)?.value);
    // Never replace a different pass while it still holds credits.
    if (current && ((vip && current.plan === "vip") || await getPassCredits(current.jti) > 0)) {
      if (vip || !(await getRedemption(hash))?.startsWith(`issued:${current.jti}:`)) {
        return errorResponse("A pass is already linked. You cannot combine active passes or reuse a VIP pass.", 409);
      }
    }

    let grant: PassPayload & { credits: number; ttl: number };
    if (vip) {
      if (!await incrementVipUsage(hash, vip.maxUses, REDEMPTION_TTL)) {
        return errorResponse("This code has already been redeemed.", 409);
      }
      const jti = randomBytes(20).toString("hex");
      if (!await setPassCredits(jti, vip.credits, PASS_TTL)) throw conflict();
      grant = { jti, plan: "vip", issuedAt: Date.now(), credits: vip.credits, ttl: PASS_TTL };
    } else {
      if (memoryPreview()) return errorResponse("Paid licenses are unavailable in preview mode.", 503);
      try {
        grant = await paidPass(hash, key, deadline);
      } catch (error) {
        if (!(error instanceof InputError)) console.error("License issuance interrupted", hash);
        throw error;
      }
    }

    const { jti, issuedAt, plan, credits, ttl } = grant;
    const token = signPass({ jti, plan, issuedAt });
    const response = NextResponse.json({ success: true, addedCredits: credits, totalCredits: credits, plan });
    response.cookies.set(PASS_COOKIE_NAME, token, {
      httpOnly: true, secure: process.env.NODE_ENV === "production",
      sameSite: "lax", path: "/", maxAge: ttl,
    });
    return response;
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error.message, error.status);
    console.error("Pass service unavailable");
    return errorResponse("Cannot verify your key right now. Please try again later.", 503);
  }
}
