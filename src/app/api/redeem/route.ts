import { NextRequest, NextResponse } from "next/server";
import { PASS_COOKIE_NAME, signPass, verifyPass } from "@/lib/guard";

// Keep track of redeemed keys in memory to prevent double redemption per instance
const redeemedKeys = new Set<string>();

/**
 * GET /api/redeem -> returns current server-verified pass status
 */
export async function GET(req: NextRequest) {
  const pass = verifyPass(req.cookies.get(PASS_COOKIE_NAME)?.value);
  if (!pass) {
    return NextResponse.json({
      hasPaidPass: false,
      credits: null,
      plan: null,
    });
  }
  return NextResponse.json({
    hasPaidPass: true,
    credits: pass.credits,
    plan: pass.plan,
  });
}

/**
 * POST /api/redeem -> validates a Lemon Squeezy license key, Polar license key,
 * or founder promo code, then sets an HttpOnly signed cookie with HD credits.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { licenseKey?: string };
    const key = body.licenseKey?.trim();

    if (!key || key.length < 4) {
      return NextResponse.json(
        { error: "Please enter a valid license or unlock key." },
        { status: 400 }
      );
    }

    const existingPass = verifyPass(req.cookies.get(PASS_COOKIE_NAME)?.value);
    const existingCredits = existingPass?.credits ?? 0;

    let creditsToAdd = 0;
    let plan: "starter" | "creator" | "vip" = "starter";

    // 1. Founder VIP / Promo Codes (configure VIP_PASS_CODES=LAUNCH20,FRIEND60 in Vercel env)
    const vipEnv = process.env.VIP_PASS_CODES?.trim() || "";
    const vipCodes = vipEnv
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    if (vipCodes.includes(key.toUpperCase())) {
      creditsToAdd = key.toUpperCase().includes("60") ? 60 : 20;
      plan = "vip";
    }

    // 2. Polar.sh License Key validation (when POLAR_ORGANIZATION_ID is configured)
    if (creditsToAdd === 0 && process.env.POLAR_ORGANIZATION_ID?.trim()) {
      const polarRes = await fetch(
        "https://api.polar.sh/v1/customer-portal/license-keys/validate",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            key,
            organization_id: process.env.POLAR_ORGANIZATION_ID.trim(),
          }),
        }
      );

      if (polarRes.ok) {
        const polarData = (await polarRes.json()) as {
          status?: string;
          limit_usage?: number | null;
        };
        if (polarData.status === "granted") {
          if (redeemedKeys.has(key)) {
            return NextResponse.json(
              { error: "This license key has already been redeemed." },
              { status: 409 }
            );
          }
          redeemedKeys.add(key);
          creditsToAdd =
            typeof polarData.limit_usage === "number" && polarData.limit_usage > 0
              ? polarData.limit_usage
              : 20;
          plan = creditsToAdd >= 60 ? "creator" : "starter";
        }
      }
    }

    // 3. Lemon Squeezy License Key validation (works out-of-the-box with zero API key!)
    if (creditsToAdd === 0) {
      try {
        const lsRes = await fetch(
          "https://api.lemonsqueezy.com/v1/licenses/validate",
          {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({ license_key: key }).toString(),
          }
        );

        if (lsRes.ok) {
          const lsData = (await lsRes.json()) as {
            valid?: boolean;
            meta?: { variant_name?: string; product_name?: string };
          };
          if (lsData.valid) {
            if (redeemedKeys.has(key)) {
              return NextResponse.json(
                { error: "This license key has already been redeemed." },
                { status: 409 }
              );
            }
            redeemedKeys.add(key);
            const label = `${lsData.meta?.product_name || ""} ${lsData.meta?.variant_name || ""}`.toLowerCase();
            creditsToAdd = label.includes("60") || label.includes("host") || label.includes("creator") ? 60 : 20;
            plan = creditsToAdd >= 60 ? "creator" : "starter";
          }
        }
      } catch (lsErr) {
        console.error("Lemon Squeezy validation error:", lsErr);
      }
    }

    if (creditsToAdd === 0) {
      return NextResponse.json(
        {
          error:
            "Invalid or expired license key. Check your checkout receipt email and try again.",
        },
        { status: 400 }
      );
    }

    const totalCredits = existingCredits + creditsToAdd;
    const signedToken = signPass({
      credits: totalCredits,
      plan,
      issuedAt: Date.now(),
      keyHint: key.slice(-4),
    });

    const response = NextResponse.json({
      success: true,
      addedCredits: creditsToAdd,
      totalCredits,
      plan,
    });

    response.cookies.set(PASS_COOKIE_NAME, signedToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 180, // 180 days
    });

    return response;
  } catch (err) {
    console.error("Redeem error:", err);
    return NextResponse.json(
      { error: "Failed to verify license key. Please retry." },
      { status: 500 }
    );
  }
}
