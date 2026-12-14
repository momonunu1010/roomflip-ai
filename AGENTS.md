# AGENTS.md — RoomFlip AI Multi-Agent Team Constitution

## 1. Project Overview
- **Product:** RoomFlip AI (`https://roomflip-ai-psi.vercel.app`)
- **Stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Hosting:** Vercel (auto-deploys from GitHub `main`)
- **Payments:** Polar.sh (License Keys + Checkout Links via `/api/redeem`) + Lemon Squeezy fallback
- **Current AI Engines:**
  - Room image makeover: Google Gemini (`GEMINI_IMAGE_MODEL`, default `gemini-3.1-flash-image-preview`)
  - Before/After visual shopping extractor: Google Gemini (`GEMINI_VISION_MODEL`, default `gemini-3-flash-preview`)
  - Planned v2 Pro multimodal engine: OpenAI `gpt-6.3-astra` (Video Tour & Voice Interior Coaching)

## 2. Team Roles & Responsibilities (Orca Orchestration)
1. **Antigravity — Project Lead / CTO / Coordinator**
   - Owns product direction, UX/architecture specs, task breakdown, Orca worker orchestration, final merge, and release approval.
2. **Codex (GPT-6.3 Astra) — Main Developer**
   - Owns feature implementation, API routes, frontend components, multimodal (video/audio/image) engineering, and build verification.
   - Always works cleanly on isolated branches/worktrees when orchestrated via Orca, keeping commits atomic and verified (`tsc --noEmit` + `npm run build`).
3. **Claude Code — Independent Code & Security Auditor**
   - Performs independent security audits, architecture/edge-case reviews, and regression checks on PRs/worktrees before merge.
   - Focus areas: secret hygiene, API cost-abuse / rate-limit bypasses, cookie signing & replay attacks on `/api/redeem`, payload size/DoS vectors, React/Chrome Translate DOM resilience, and TypeScript strictness.

## 3. Non-Negotiable Engineering Rules
- **Secrets & Env:** Never log, commit, or expose `GEMINI_API_KEY`, `OPENAI_API_KEY`, `SESSION_SECRET`, or `.env.local`. All AI/payment API keys must remain strictly server-side.
- **Cost Protection:** Every paid/metered AI API endpoint MUST enforce `checkAndConsumeQuota` (or an equivalent server-side rate limiter + global daily circuit breaker) from `src/lib/guard.ts`.
- **Chrome Translate Resilience:** Wrap dynamic/conditional button labels and badges in `<span>` with `translate="no"` so browser auto-translate never triggers React `removeChild` crashes.
- **Windows Tooling:** On Windows PowerShell, invoke `npm.cmd` and `.\node_modules\.bin\tsc.cmd`.
- **Verification Gate:** Before reporting task completion, run:
  - `.\node_modules\.bin\tsc.cmd --noEmit`
  - `npm.cmd run build`

## 4. Key Architecture Map
- `src/app/page.tsx` — Main entry rendering `RoomFlipStudio`
- `src/components/RoomFlipStudio.tsx` — Mobile-first studio UI (upload, presets, custom concept chat, iterative chat refinement, Vision shopping checklist)
- `src/components/BeforeAfterSlider.tsx` — Touch-friendly comparison slider + Auto-Sweep Reels Mode
- `src/components/PaywallModal.tsx` — One-time credit packs + license key redemption modal
- `src/app/api/transform/route.ts` — Image makeover + Vision shopping audit route
- `src/app/api/redeem/route.ts` — Polar / Lemon Squeezy / VIP license key verification + signed `HttpOnly` pass cookie
- `src/lib/guard.ts` — HMAC cookie signing, IP rate limit, global daily cost circuit breaker
- `src/lib/styles.ts` — Preset styles, prompts, and TypeScript interfaces
- `src/app/{terms,privacy,refund}/page.tsx` — Legal pages for payment processor compliance
