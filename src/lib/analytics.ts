"use client";

import { track } from "@vercel/analytics";

export type PaywallTrigger =
  | "quota_402"
  | "watermark_download"
  | "locked_shopping"
  | "header_button"
  | "footer_button";

export type AnalyticsEvents = {
  flip_completed: { tier: "free" | "paid"; kind: "initial" | "refine" };
  video_tour_completed: { tier: "free" | "paid" };
  video_after_completed: { angles: number };
  paywall_opened: { trigger: PaywallTrigger };
  checkout_clicked: { pack: "starter" | "creator" };
  pass_redeemed: { plan: "starter" | "creator" | "vip"; credits: number };
  affiliate_clicked: { store: "amazon" | "ikea" | "google" | "coupang"; surface: "photo" | "video" };
};

export function trackEvent<K extends keyof AnalyticsEvents>(
  name: K,
  props: AnalyticsEvents[K],
): void {
  if (typeof window === "undefined") return;
  try {
    track(name, props);
  } catch {
    // Analytics must never interrupt studio actions.
  }
}
