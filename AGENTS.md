# AGENTS.md — RoomFlip AI Multi-Agent Team Constitution

## 1. Project Overview
- **Product:** RoomFlip AI (`https://roomflip-ai-psi.vercel.app`)
- **Stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Vercel Analytics
- **Hosting & Store:** Vercel (auto-deploys from GitHub `main`) + Upstash Redis (`KV_REST_API_URL` / `KV_REST_API_TOKEN`)
- **Payments:** Polar.sh (License Keys + Checkout Links via `/api/redeem`) + Lemon Squeezy fallback + optional Amazon affiliate links
- **Production AI Engines:**
  - Room image makeover & multi-angle video after: Google Gemini (`GEMINI_IMAGE_MODEL`, default `gemini-3.1-flash-image-preview`)
  - Before/After visual shopping extractor: Google Gemini (`GEMINI_VISION_MODEL`, default `gemini-3-flash-preview`)
  - Pro multimodal engine (360° Video Tour & Voice Coaching): OpenAI `gpt-6.3-astra` (`OPENAI_PRO_MODEL`) with Gemini multimodal fallback

## 2. Team Roles & Responsibilities (Orca Orchestration)
1. **Antigravity — Project Lead / CTO / Coordinator**
   - Owns product direction, UX/architecture specs, task breakdown, tier-appropriate model/effort routing, Orca worker orchestration, final merge, and release approval.
2. **Codex (GPT-6.3 Astra) — Main Developer**
   - Owns feature implementation, API routes, frontend components, multimodal (video/audio/image) engineering, and build verification.
   - Always works cleanly on isolated branches/worktrees when orchestrated via Orca, keeping commits atomic and verified.
3. **Claude Code — Independent Code & Security Auditor**
   - Performs independent security audits, architecture/edge-case reviews, and regression checks on PRs/worktrees before merge.
   - Focus areas: secret hygiene, API cost-abuse / rate-limit bypasses, cookie signing & replay attacks on `/api/redeem`, payload size/DoS vectors, React/Chrome Translate DOM resilience, and TypeScript strictness.

## 3. Non-Negotiable Engineering Rules
- **Secrets & Env:** Never log, commit, or expose `GEMINI_API_KEY`, `OPENAI_API_KEY`, `SESSION_SECRET`, `KV_REST_API_TOKEN`, or `.env.local`. All AI/payment/store secrets must remain strictly server-side.
- **Cost Protection:** Every paid/metered AI API endpoint MUST enforce `checkAndConsumeQuota` or `checkAndConsumePaidCredits` (server-side rate limiter + global daily circuit breaker) from `src/lib/guard.ts`.
- **Chrome Translate Resilience:** Wrap dynamic/conditional button labels and badges in `<span>` with `translate="no"` so browser auto-translate never triggers React `removeChild` crashes.
- **Windows Tooling:** On Windows PowerShell, invoke `npm.cmd` and `.\node_modules\.bin\tsc.cmd`.
- **Verification Gate:** Before reporting task completion, run:
  - `node --test tests/api.test.cjs`
  - `.\node_modules\.bin\tsc.cmd --noEmit`
  - `npm.cmd run build`

## 4. Model & Reasoning Effort Routing Policy (Token Hygiene)
Grounded in official OpenAI, Anthropic, and Google DeepMind guidance (reasoning/thinking tokens bill at output rates): match every task to the lowest tier that solves it reliably on the first pass.

| Tier | Task Scope | Model Tier (Antigravity / Codex / Claude) | Effort (`effort` / `thinking_level`) |
|---|---|---|---|
| **T0. Explore / Simple** | Code search, file summaries, log checks, copy/typo fixes, formatting | Lightweight (`flash_lite` / `haiku` / mini) | `low` *(or `minimal`)* |
| **T1. Routine Dev** | Well-scoped UI/API changes, unit tests, docs, standard reviews | Balanced (`flash` / `sonnet` / standard GPT) | `medium` |
| **T2. Core Build / Design** | Multi-file features, payment/quota/async pipelines, non-trivial debugging | Flagship (`pro` / `gpt-6.3-astra` / `opus` or `sonnet`) | `medium`–`high` |
| **T3. Security / Hard Bugs** | Auth/payment/concurrency audits, root-cause outages, major refactors | Frontier reasoning (`opus` / `gpt-6.3-astra` / `gemini-4-neon`) | `high` *(only `xhigh` when stuck)* |

### Operating Rules
- **Set per worker/subagent, don't thrash mid-thread:** Switching effort levels mid-conversation can invalidate prompt caches; pick the tier once when spawning a subagent/worker.
- **Narrow context up front:** Brief workers with exact file paths, line ranges, and target symbols instead of broad directory sweeps.
- **Escalate instead of retry-looping:** If a T0/T1 pass fails a complex logic or concurrency bug once, escalate cleanly to T2/T3 rather than burning tokens on repeated retries.
- **Keep instructions lean:** Keep `AGENTS.md` and `CLAUDE.md` concise (< 150 lines) to avoid fixed prompt overhead and instruction dilution.

## 5. Key Architecture Map
- `src/app/page.tsx` — Main entry rendering `RoomFlipStudio`
- `src/components/RoomFlipStudio.tsx` — Studio UI (upload, presets, custom concept chat, iterative refinement, gated Vision shopping checklist)
- `src/components/VideoTourPanel.tsx` & `VideoAfterPlayer.tsx` — 360° video diagnosis, 3-angle After Video Tour, downloadable reel
- `src/components/BeforeAfterSlider.tsx` — Touch-friendly comparison slider + Auto-Sweep Reels Mode
- `src/components/PaywallModal.tsx` — One-time credit packs + license key redemption modal
- `src/app/api/transform/route.ts` — Image makeover + Vision shopping audit route
- `src/app/api/pro-consult/route.ts` & `src/lib/pro-engine.ts` — Video Tour & Voice Coaching (OpenAI primary + Gemini fallback)
- `src/app/api/video-after/route.ts` — Paid 2-credit multi-angle After Video Tour route
- `src/app/api/redeem/route.ts` — Polar / Lemon Squeezy / VIP license verification + signed `HttpOnly` pass cookie
- `src/lib/guard.ts` & `src/lib/store.ts` — HMAC pass/tour signing, Upstash Redis atomic counters, 7-day free window, global daily circuit breakers
- `src/lib/affiliate.ts` & `src/lib/analytics.ts` — Affiliate link builder (Amazon/IKEA/Google/Coupang) + Vercel Analytics funnel events
- `src/lib/styles.ts` — Preset styles, prompts, and TypeScript interfaces
- `src/app/{terms,privacy,refund}/page.tsx` — Legal pages for payment processor compliance
