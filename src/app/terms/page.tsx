import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service — RoomFlip AI",
};

export default function TermsPage() {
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
        <h1 className="text-2xl font-extrabold text-white">Terms of Service</h1>
        <p className="text-xs text-zinc-400">Last updated: December 14, 2026</p>
      </header>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">1. Service Overview</h2>
        <p>
          RoomFlip AI (&ldquo;we&rdquo;, &ldquo;our&rdquo;, &ldquo;Service&rdquo;) provides AI-assisted
          interior design visualization and DIY shopping suggestions based on
          room photographs uploaded by users. Outputs are conceptual visual
          renders for inspiration and planning purposes only and do not
          constitute architectural, structural, or licensed interior design
          advice.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">
          2. Digital Credit Packs &amp; Payments
        </h2>
        <p>
          We offer free preview flips and one-time digital credit packs (such as
          Starter Flip Pack — 20 HD Flips for $9.99, and Host/Creator Pack — 60
          HD Flips for $19.99). Payments and sales taxes are securely processed
          by our Merchant of Record partner (Lemon Squeezy or Polar). Credits
          are delivered immediately via a license key and do not automatically
          renew.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">3. Acceptable Use</h2>
        <p>
          You agree to upload only room or property photos you have the right to
          use, and not to upload unlawful, harmful, or explicit content, nor
          attempt to abuse, scrape, or bypass our API rate limits.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">
          4. Ownership of Generated Visuals
        </h2>
        <p>
          You retain all rights to your original uploaded photographs. Subject
          to compliance with these Terms, paid credit pack holders may download
          and use generated RoomFlip AI images for personal renovation planning
          or property staging inspiration (commercial rights included in the
          Host/Creator Pack).
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">5. Contact</h2>
        <p>
          For questions regarding these Terms, contact us at{" "}
          <a
            href={`mailto:${supportEmail}`}
            className="text-amber-300 underline"
          >
            {supportEmail}
          </a>
          .
        </p>
      </section>
    </main>
  );
}
