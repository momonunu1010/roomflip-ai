import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — RoomFlip AI",
};

export default function PrivacyPage() {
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
        <h1 className="text-2xl font-extrabold text-white">Privacy Policy</h1>
        <p className="text-xs text-zinc-400">Last updated: December 14, 2026</p>
      </header>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">
          1. Photos, Room Tours and Voice
        </h2>
        <p>
          Room photos you upload are transmitted securely to our AI processing
          provider (Google Gemini API) solely to generate your redesigned room
          image and DIY shopping checklist. We do not sell your photos, publish
          your private photos publicly, or permanently store your uploaded
          images on our servers.
        </p>
        <p>
          Room tours are sampled on your device. When you request an analysis,
          we send five still images and your design goal for processing. The
          original video stays on your device. Voice dictation sends a recording
          of up to 20 seconds for transcription and editing. These features use
          OpenAI or Google Gemini and may try both providers if a request fails.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">
          2. Cookies &amp; Technical Data
        </h2>
        <p>
          We use a signed{" "}
          <code>HttpOnly</code> cookie to identify your pass. We keep your balance and
          redemption records on the server and temporarily count requests by IP
          address to prevent automated abuse. We
          do not use invasive third-party advertising trackers.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">
          3. Payment Information
        </h2>
        <p>
          All card payments, billing addresses, and tax receipts are handled
          directly by our payment processor (Lemon Squeezy / Polar). RoomFlip AI
          never sees or stores your credit card number.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">
          4. Third-Party Shopping Links
        </h2>
        <p>
          Our DIY shopping checklist includes external search links (such as
          Amazon, IKEA, and Google Shopping). Clicking these links takes you to
          third-party sites governed by their own privacy policies.
        </p>
      </section>

      <section className="space-y-2 text-sm leading-relaxed">
        <h2 className="text-base font-bold text-white">5. Contact</h2>
        <p>
          For any privacy or data requests, email us at{" "}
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
