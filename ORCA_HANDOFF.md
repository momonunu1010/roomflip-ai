# ORCA_HANDOFF.md — RoomFlip AI Orchestration Handoff Brief

## 1. Current State (Already Completed & Live)
- **Live URL:** `https://roomflip-ai-psi.vercel.app` (Vercel Hobby, auto-deploys on GitHub `main` push)
- **GitHub Repo:** `https://github.com/momonunu1010/roomflip-ai`
- **Local Path:** `C:\Users\think\.gemini\antigravity\scratch\roomflip-ai`
- **Implemented v1 Features:**
  - Mobile-first Next.js 15 + Tailwind v4 UI (`RoomFlipStudio.tsx`)
  - Photorealistic Before/After showcase slider + `Auto-Sweep (Reels Mode)` (`BeforeAfterSlider.tsx`)
  - 6 viral interior presets + Custom Concept Chat (KR/EN) + Iterative Chat Refinement (`v1/v2/v3`)
  - Gemini Image makeover (`gemini-3.1-flash-image-preview`) + Gemini Vision 10–16 real-item shopping extractor (`gemini-3-flash-preview`) with category filters & Amazon/IKEA/Google Shop links
  - Server-side IP rate limiting + global daily cost circuit breaker (`src/lib/guard.ts`)
  - Polar.sh / Lemon Squeezy / VIP license key redemption with HMAC-signed `HttpOnly` cookie (`src/app/api/redeem/route.ts`)
  - Legal pages (`/terms`, `/privacy`, `/refund`)
- **Payments Status:**
  - Polar.sh org `roomflip-ai` created; 2 products (`$9.99` / 20 credits, `$19.99` / 60 credits) + License Keys + Checkout Links created; KB Kookmin Bank payout connected; manual ID verification requested with Polar Support (waiting for approval).

## 2. Team Roles (Founder Mandate)
Read `AGENTS.md` and `CLAUDE.md`.
- **Antigravity (You — Project Lead / Coordinator inside Orca):** Coordinate workers, review outputs, merge verified changes to `main`, keep founder updated in clear Korean.
- **Codex (Main Developer):** Implement all code changes in isolated Orca Git worktrees (`--worktree new-child --agent codex`).
- **Claude Code (Independent Code & Security Auditor):** Run independent read-only security/code audits (`--agent claude`) before and after v2 development.

## 3. Exact Execution Order Requested by Founder (1 → 3 → 2)

### Phase 1: Independent v1 Security & Code Audit (Claude Code)
- Dispatch a **Claude Code** worker (`--environment local --worktree current --agent claude`) to perform a read-only security & reliability audit of:
  - `src/lib/guard.ts`
  - `src/app/api/transform/route.ts`
  - `src/app/api/redeem/route.ts`
  - `src/components/RoomFlipStudio.tsx`, `PaywallModal.tsx`, `BeforeAfterSlider.tsx`
- Collect Critical / High findings.

### Phase 2 (User's Step 3): v2 Pro Multimodal Feature Development (Codex) + Security Fixes
- Dispatch a **Codex** worker in an isolated child worktree (`--environment local --worktree new-child --name v2-multimodal --agent codex`) to:
  1. Fix any Critical/High security or reliability issues reported by Claude Code in Phase 1.
  2. Build **RoomFlip Pro v2 Multimodal Features** (mobile-first, gated cleanly with quota/cost protection):
     - **5–10s Room Video Tour Upload (`/api/pro-consult`):** User uploads a short smartphone video panning around their room (client-side size/duration validation). Backend calls OpenAI `gpt-6.3-astra` (when `OPENAI_API_KEY` is configured) with graceful fallback to Gemini multimodal (`gemini-3-flash-preview`) so it works immediately even before `OPENAI_API_KEY` is added! Returns: structured room spatial diagnosis (lighting, layout bottlenecks, furniture placement upgrades, budget plan) + extracts the best keyframe from the video (client-side canvas frame capture or selected frame) to feed straight into the existing RoomFlip Before/After makeover pipeline!
     - **Voice Interior Designer (Audio Input):** Mobile-friendly mic button in the Concept Chat & Refinement bar allowing users to speak naturally in Korean or English (records WebM/MP4 audio clip or uses browser Speech/Audio upload to `/api/pro-consult` for `gpt-6.3-astra` native audio understanding + Gemini fallback) to dictate room redesign & refinement instructions hands-free.
  3. Preserve all rules in `AGENTS.md` (`translate="no"` Chrome Translate safety, `checkAndConsumeQuota`, strict TypeScript, `tsc --noEmit` + `npm run build` passing).

### Phase 3: Independent v2 Cross-Verification (Claude Code) & Merge
- Dispatch **Claude Code** (`--agent claude`) to independently audit Codex's `v2-multimodal` worktree (security, payload limits for video/audio uploads on Vercel ~4.5MB body cap, cost protection, Chrome Translate safety, build verification).
- Before merging or deploying, confirm production has a strong `SESSION_SECRET` and a shared Redis connection through `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` or the `KV_REST_API_URL` and `KV_REST_API_TOKEN` aliases. Leave `ALLOW_MEMORY_STORE` off. Missing storage returns 503. Only non-paid previews may opt into ephemeral memory.
- Once approved, merge to `main`, verify `.\node_modules\.bin\tsc.cmd --noEmit` and `npm.cmd run build`.

### Phase 4 (User's Step 2): v2 Launch & First Traffic (TikTok/Reels + Reddit)
- Guide the founder (in simple Korean, zero jargon) to:
  - Push `main` to GitHub (auto-deploys to Vercel) and optionally add `OPENAI_API_KEY` to Vercel env vars
  - Record and post the first 7-second viral Short/Reel showcasing the new **Room Video Tour + Voice AI Redesign** feature and post on Reddit (`r/SideProject`) using `LAUNCH_AND_MARKETING_KIT.md`.
