"use client";

import React, { useState } from "react";
import { Check, KeyRound, Loader2, Sparkles, X, Zap } from "lucide-react";

import { errorMessage, postJson, type Redemption } from "@/lib/client";
import { trackEvent } from "@/lib/analytics";

interface PaywallModalProps {
  open: boolean;
  onClose: () => void;
  onCreditsUnlocked: (totalCredits: number, isPaid: boolean) => void;
}

const localDemo = process.env.NODE_ENV !== "production";
const unavailable = "Checkout is unavailable. Enter your license key below or try again later.";
const STARTER_CHECKOUT_URL = process.env.NEXT_PUBLIC_CHECKOUT_URL?.trim();
const CREATOR_CHECKOUT_URL =
  process.env.NEXT_PUBLIC_CREATOR_CHECKOUT_URL?.trim() || STARTER_CHECKOUT_URL;

export function PaywallModal({
  open,
  onClose,
  onCreditsUnlocked,
}: PaywallModalProps) {
  const [licenseKey, setLicenseKey] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [redeemSuccess, setRedeemSuccess] = useState<string | null>(null);

  if (!open) return null;

  const handleCheckout = (
    pack: "starter" | "creator",
    url: string | undefined,
    fallbackDemoCredits: number,
  ) => {
    trackEvent("checkout_clicked", { pack });
    if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    if (!localDemo) {
      setRedeemError(unavailable);
      return;
    }
    onCreditsUnlocked(fallbackDemoCredits, true);
    onClose();
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licenseKey.trim() || redeeming) return;

    setRedeeming(true);
    setRedeemError(null);
    setRedeemSuccess(null);

    try {
      const data = await postJson<Redemption>("/api/redeem", { licenseKey: licenseKey.trim() });
      trackEvent("pass_redeemed", { plan: data.plan, credits: data.addedCredits });
      setRedeemSuccess(`Unlocked! You now have ${data.totalCredits} HD Flips.`);
      setLicenseKey("");
      onCreditsUnlocked(data.totalCredits, true);
      setTimeout(() => {
        setRedeemSuccess(null);
        onClose();
      }, 900);
    } catch (error) {
      setRedeemError(errorMessage(error));
    } finally {
      setRedeeming(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-md">
      <div className="relative w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl border border-white/15 bg-zinc-950 p-5 sm:p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close pricing modal"
          className="absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-300 border border-amber-400/25">
          <Sparkles className="h-3.5 w-3.5" />
          No subscription. Pass valid for 180 days.
        </div>

        <h2 className="text-xl font-bold tracking-tight text-white">
          Unlock HD Flips &amp; Video Tours
        </h2>
        <p className="mt-1 text-sm text-zinc-400">
          Remove watermarks, generate 3-angle After Video Tours, and unlock your
          full 10–16 item Vision shopping blueprint immediately.
        </p>

        <div className="mt-4 space-y-3">
          {/* Starter Pack */}
          <div className="relative rounded-2xl border-2 border-amber-400 bg-amber-400/[0.06] p-4">
            <span
              translate="no"
              className="absolute -top-2.5 right-4 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-zinc-950"
            >
              Most Popular
            </span>
            <div className="flex items-baseline justify-between">
              <div>
                <h3 className="font-bold text-white">Starter Flip Pack</h3>
                <p className="text-xs text-zinc-400">
                  20 HD Credits ($0.50 / flip)
                </p>
              </div>
              <div className="text-right">
                <span className="text-2xl font-extrabold text-white">$9.99</span>
                <span className="block text-[11px] text-zinc-400">one-time</span>
              </div>
            </div>
            <ul className="mt-3 space-y-1.5 text-xs text-zinc-200">
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                No watermark + clean HD photo &amp; tour video exports
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                3-Angle After Video Tours (2 credits) &amp; 15 daily Voice prompts
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                Full AI Vision DIY shopping checklist (all 10–16 items unlocked)
              </li>
            </ul>
            <button
              type="button"
              translate="no"
              onClick={() => handleCheckout("starter", STARTER_CHECKOUT_URL, 20)}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 py-3 text-sm font-bold text-zinc-950 shadow-lg shadow-amber-400/20 transition hover:bg-amber-300 active:scale-[0.99]"
            >
              <Zap className="h-4 w-4 fill-current" />
              <span translate="no">
                {STARTER_CHECKOUT_URL
                  ? "Get 20 HD Credits — $9.99"
                  : localDemo ? "Unlock 20 Local Demo Credits" : "Checkout unavailable"}
              </span>
            </button>
          </div>

          {/* Host / Creator Pack */}
          <div className="relative rounded-2xl border border-white/15 bg-white/[0.03] p-4">
            <span
              translate="no"
              className="absolute -top-2.5 right-4 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300"
            >
              Best Value · Save 33%
            </span>
            <div className="flex items-baseline justify-between">
              <div>
                <h3 className="font-semibold text-white">
                  Airbnb Host / Creator Pack
                </h3>
                <p className="text-xs text-zinc-400">
                  60 HD Credits ($0.33 / flip) + Commercial Rights
                </p>
              </div>
              <div className="text-right">
                <span className="text-xl font-bold text-white">$19.99</span>
                <span className="block text-[11px] text-zinc-400">one-time</span>
              </div>
            </div>
            <ul className="mt-2.5 space-y-1 text-[11px] text-zinc-300">
              <li className="flex items-center gap-2">
                <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                Up to 60 HD room flips or 30 multi-angle After Video Tours
              </li>
              <li className="flex items-center gap-2">
                <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                Commercial rights for listings, client decks &amp; Reels
              </li>
            </ul>
            <button
              type="button"
              translate="no"
              onClick={() => handleCheckout("creator", CREATOR_CHECKOUT_URL, 60)}
              className="mt-3 w-full rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-zinc-200 transition hover:bg-white/10"
            >
              <span translate="no">
                {CREATOR_CHECKOUT_URL
                  ? "Get 60 HD Credits — $19.99"
                  : localDemo ? "Unlock 60 Local Demo Credits" : "Checkout unavailable"}
              </span>
            </button>
          </div>

          {/* Already Purchased? License Key Redemption */}
          <form
            onSubmit={handleRedeem}
            className="rounded-2xl border border-white/10 bg-black/50 p-3.5 space-y-2.5"
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
              <span>Already purchased? Paste your License Key</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                minLength={6}
                maxLength={128}
                value={licenseKey}
                onChange={(e) => setLicenseKey(e.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX or VIP code"
                className="flex-1 rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                translate="no"
                disabled={redeeming || !licenseKey.trim()}
                className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl bg-white px-3.5 text-xs font-bold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
              >
                {redeeming ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <span>Unlock</span>
                )}
              </button>
            </div>
            {redeemError && (
              <p translate="no" role="status" className="text-[11px] text-red-300">{redeemError}</p>
            )}
            {redeemSuccess && (
              <p translate="no" role="status" className="text-[11px] text-emerald-300">{redeemSuccess}</p>
            )}
          </form>
        </div>

        <p translate="no" className="mt-3 text-center text-[11px] text-zinc-500">
          {STARTER_CHECKOUT_URL
            ? "Instant checkout via Lemon Squeezy / Polar. Paste your receipt key above to unlock."
            : localDemo ? "Local preview. Demo credits apply only to this session." : unavailable}
        </p>
      </div>
    </div>
  );
}
