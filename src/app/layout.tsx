import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RoomFlip AI — Flip Your Room in 15 Seconds",
  description:
    "Upload 1 photo of your messy or plain room and see an instant AI interior makeover with a DIY budget & shopping checklist.",
  openGraph: {
    title: "RoomFlip AI — Flip Your Room in 15 Seconds",
    description:
      "Turn any studio, bedroom, or Airbnb into a designer space from 1 smartphone photo.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0A0A0C",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#0A0A0C] text-zinc-100 antialiased selection:bg-amber-400/30 selection:text-amber-100">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
