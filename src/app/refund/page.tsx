import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Refund Policy — RoomFlip AI",
};

export default function RefundPage() {
  const supportEmail =
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@roomflip.app";

  return (
    <main className="mx-auto max-w-2xl px-4 py-12 text-zinc-300 space-y-6">
      <Link
        href="/"
        className="inline-flex items-center text-xs font-semibold text-amber-400 hover:underline"
      >
        ← Back to RoomFlip AI
      </Link>

      <header className="space-y-2 border-b border-white/10 pb-5">
        <h1 className="text-2xl font-extrabold text-white">Refund Policy</h1>
        <p className="text-xs text-zinc-400">Last updated: December 14, 2026</p>
      </header>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">
          1. 14-Day Money-Back Guarantee (Unused Packs)
        </h2>
        <p>
          If you purchase a RoomFlip AI credit pack and have not redeemed or
          used the credits, you may request a full 100% refund within 14 days of
          purchase — no questions asked.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">
          2. Technical Issues &amp; Failed Generations
        </h2>
        <p>
          Because AI image generation incurs real-time GPU/API compute costs per
          flip, credit packs that have been substantially consumed are generally
          non-refundable. However, if you experience a technical bug, failed
          generation, or accidental duplicate charge, we will promptly restore
          your credits or issue a full refund.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">
          3. How to Request a Refund
        </h2>
        <p>
          Email{" "}
          <a
            href={`mailto:${supportEmail}`}
            className="text-amber-300 underline"
          >
            {supportEmail}
          </a>{" "}
          with your order receipt number or purchase email. We respond within 24
          to 48 hours and process approved refunds back to your original payment
          method.
        </p>
      </section>
    </main>
  );
}
