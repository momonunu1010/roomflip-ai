"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  Check,
  CheckCircle2,
  Coins,
  Download,
  ExternalLink,
  ImagePlus,
  Lightbulb,
  Loader2,
  Lock,
  MapPin,
  MessageSquareText,
  ScanSearch,
  Send,
  ShoppingBag,
  Sparkles,
  Wand2,
  Video,
} from "lucide-react";
import {
  ROOM_STYLES,
  ROOM_TYPES,
  type RoomTypeId,
  type ShoppingItem,
  getStyleById,
} from "@/lib/styles";
import { VideoTourPanel, type HeroFrame } from "./VideoTourPanel";
import { VoicePromptButton } from "./VoicePromptButton";
import { BeforeAfterSlider } from "./BeforeAfterSlider";
import { ApiError, compressPhoto, errorMessage, parseApiJson, postJson, type QuotaStatus } from "@/lib/client";
import {
  AMAZON_DISCLOSURE, affiliateRel, amazonSearchUrl, coupangSearchUrl,
  googleShopUrl, hasAmazonAffiliate, ikeaSearchUrl, shouldShowCoupang,
} from "@/lib/affiliate";
import { trackEvent, type PaywallTrigger } from "@/lib/analytics";
import { PaywallModal } from "./PaywallModal";

interface ChatRevision {
  watermarked: boolean;
  id: string;
  version: number;
  promptLabel: string;
  afterImageUrl: string;
  previewFilter?: string;
  designerNote: string;
  mode: "demo" | "live";
  styleLabel: string;
  shoppingItems: ShoppingItem[];
  estimatedBudget: string;
  budgetTip?: string;
  analyzedFromImage?: boolean;
}

interface TransformResult {
  mode: "demo" | "live";
  styleId: string;
  styleLabel: string;
  afterImageUrl: string;
  previewFilter?: string;
  designerNote: string;
  shoppingItems: ShoppingItem[];
  estimatedBudget: string;
  budgetTip?: string;
  analyzedFromImage?: boolean;
  palette: [string, string, string, string];
  watermarked: boolean;
}

interface TransformResponse extends Omit<TransformResult, "styleLabel" | "watermarked" | "afterImageUrl"> {
  afterImageUrl: string | null;
  isPaid?: boolean;
  remainingCredits?: number;
}

const PROGRESS_STEPS = [
  "Mapping walls, window & room geometry...",
  "Styling furniture, textures & warm lighting...",
  "Scanning After photo to build real shopping list...",
];

const CUSTOM_CONCEPT_CHIPS = [
  "Cozy Seoul Cafe (warm oak + plants)",
  "Dark Academia library with warm lamps",
  "Minimalist white Apple-style desk setup",
  "성수동 감성 우드 & 플랜테리어 원룸",
  "Pastel cream Pinterest bedroom",
];

const QUICK_TWEAK_CHIPS = [
  "Make the lighting warmer & cozier",
  "Add a large indoor plant by the window",
  "Switch bedding to crisp white linen",
  "조명을 더 아늑한 무드등으로 바꿔줘",
];

const SAMPLE_BEFORE_URL = "/samples/room-before.png";
const FREE_SHOPPING_PREVIEW_COUNT = 3;

export function RoomFlipStudio() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultSectionRef = useRef<HTMLDivElement>(null);
  const customInputRef = useRef<HTMLTextAreaElement>(null);

  // Hero showcase style switcher
  const [heroStyleId, setHeroStyleId] = useState("japandi");
  const heroStyle = getStyleById(heroStyleId);

  // User workspace state
  const [credits, setCredits] = useState<number | null>(null);
  const [hasPaidPack, setHasPaidPack] = useState<boolean>(false);
  const [paywallOpen, setPaywallOpen] = useState<boolean>(false);

  const [videoMode, setVideoMode] = useState(false);
  const [videoResetKey, setVideoResetKey] = useState(0);
  const [beforeImage, setBeforeImage] = useState<string>(SAMPLE_BEFORE_URL);
  const [isSamplePhoto, setIsSamplePhoto] = useState<boolean>(true);
  const [selectedRoomType, setSelectedRoomType] = useState<RoomTypeId>("studio");
  const [selectedStyleId, setSelectedStyleId] = useState<string>("japandi");
  const [customConcept, setCustomConcept] = useState<string>("");

  // Result & Iterative Chat State
  const [isTransforming, setIsTransforming] = useState<boolean>(false);
  const [isRefining, setIsRefining] = useState<boolean>(false);
  const [progressIdx, setProgressIdx] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [chatErrorMsg, setChatErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<TransformResult | null>(null);
  const [revisions, setRevisions] = useState<ChatRevision[]>([]);
  const [activeRevisionIdx, setActiveRevisionIdx] = useState<number>(0);
  const [refineInput, setRefineInput] = useState<string>("");
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [activeCategory, setActiveCategory] = useState<string>("All");

  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const balanceVersion = useRef(0);
  const beginRequest = () => {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    return true;
  };
  const endRequest = () => {
    locked.current = false;
    setBusy(false);
  };

  useEffect(() => {
    const controller = new AbortController();
    const version = balanceVersion.current;
    fetch("/api/redeem", { cache: "no-store", signal: controller.signal })
      .then(parseApiJson<QuotaStatus>)
      .then(data => {
        if (controller.signal.aborted || balanceVersion.current !== version) return;
        setCredits(data.hasPass ? data.credits : data.freeRemaining);
        setHasPaidPack(data.hasPass);
      })
      .catch(() => { /* An unavailable balance never blocks the next server check. */ });
    return () => controller.abort();
  }, []);

  const updateCredits = (next: number, paid?: boolean) => {
    balanceVersion.current++;
    setCredits(next);
    if (paid !== undefined) setHasPaidPack(paid);
  };

  const openPaywall = (trigger: PaywallTrigger) => {
    trackEvent("paywall_opened", { trigger });
    setPaywallOpen(true);
  };

  const handleRequestError = (error: unknown) => {
    if (error instanceof ApiError && error.status === 402) {
      openPaywall("quota_402");
      const version = balanceVersion.current;
      fetch("/api/redeem", { cache: "no-store" })
        .then(parseApiJson<QuotaStatus>)
        .then(data => {
          if (balanceVersion.current !== version) return;
          setCredits(data.hasPass ? data.credits : data.freeRemaining);
          setHasPaidPack(data.hasPass);
        })
        .catch(() => {});
    }
    return errorMessage(error);
  };

  // Cycle progress labels while generating
  useEffect(() => {
    if (!isTransforming) return;
    setProgressIdx(0);
    const interval = setInterval(() => {
      setProgressIdx((i) => (i + 1) % PROGRESS_STEPS.length);
    }, 1400);
    return () => clearInterval(interval);
  }, [isTransforming]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || locked.current) return;
    if (!file.type.startsWith("image/") || file.size > 15 * 1024 * 1024) {
      setErrorMsg("Choose a photo up to 15 MB.");
      return;
    }
    if (!beginRequest()) return;
    setErrorMsg(null);
    let url: string | undefined;
    try {
      url = URL.createObjectURL(file);
      setBeforeImage(await compressPhoto(url));
      setIsSamplePhoto(false);
      setResult(null);
      setRevisions([]);
    } catch (error) {
      setErrorMsg(errorMessage(error));
    } finally {
      if (url) URL.revokeObjectURL(url);
      endRequest();
    }
  };

  const handleGoHome = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    setPaywallOpen(false);
    if (!locked.current) {
      setVideoMode(false);
      setVideoResetKey((k) => k + 1);
      setBeforeImage(SAMPLE_BEFORE_URL);
      setIsSamplePhoto(true);
      setCustomConcept("");
      setRefineInput("");
      setErrorMsg(null);
      setChatErrorMsg(null);
      setResult(null);
      setRevisions([]);
      setActiveRevisionIdx(0);
      setCheckedItems({});
      setActiveCategory("All");
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleUseSample = () => {
    setBeforeImage(SAMPLE_BEFORE_URL);
    setIsSamplePhoto(true);
    setErrorMsg(null);
    setResult(null);
    setRevisions([]);
  };

  const isCustomMode = selectedStyleId === "custom";
  const selectedStyle = getStyleById(isCustomMode ? "japandi" : selectedStyleId);

  const request = { busy, beginRequest, endRequest, handleRequestError };

  const handleTransform = async (hero?: HeroFrame) => {
    const trimmedConcept = (hero?.prompt ?? customConcept).trim();
    const styleId = hero?.styleId ?? selectedStyleId;
    const style = getStyleById(styleId);
    const custom = styleId === "custom";
    const roomType = hero?.roomType ?? selectedRoomType;
    const photo = hero?.photo ?? beforeImage;
    const sample = !hero && isSamplePhoto;
    if (custom && !trimmedConcept) {
      setErrorMsg("Type your desired room concept in the chat box first!");
      customInputRef.current?.focus();
      return;
    }

    if (!beginRequest()) return;
    if (hero) {
      setVideoMode(false);
      setBeforeImage(photo);
      setIsSamplePhoto(false);
      setSelectedStyleId(styleId);
      setCustomConcept(trimmedConcept);
      setSelectedRoomType(roomType);
      setResult(null);
      setRevisions([]);
      setRefineInput("");
      requestAnimationFrame(() => document.getElementById("flip-room")?.scrollIntoView({ block: "center" }));
    }
    setIsTransforming(true);
    setErrorMsg(null);
    setChatErrorMsg(null);

    try {
      const data = await postJson<TransformResponse>("/api/transform", {
        imageBase64: sample ? await compressPhoto(photo) : photo,
        mimeType: "image/jpeg",
        styleId,
        roomType,
        isSample: sample,
        customPrompt: trimmedConcept || undefined,
        isRefinement: false,
      });

      if (data.mode === "demo") {
        await new Promise((r) => setTimeout(r, 900));
      }

      const afterUrl = data.afterImageUrl || photo;
      const previewFilter =
        data.mode === "demo" && !sample ? data.previewFilter : undefined;
      const styleLabel = custom ? "Custom Concept" : style.shortName;

      const initialItems = data.shoppingItems || style.shoppingItems;
      const initialBudget = data.estimatedBudget || style.estimatedBudget;
      const initialRevision: ChatRevision = {
        id: `rev-${Date.now()}`,
        version: 1,
        watermarked: !(data.isPaid ?? hasPaidPack),
        promptLabel: custom
          ? trimmedConcept
          : trimmedConcept
            ? `${style.name} + "${trimmedConcept}"`
            : `${style.name} preset`,
        afterImageUrl: afterUrl,
        previewFilter,
        designerNote: data.designerNote,
        mode: data.mode,
        styleLabel,
        shoppingItems: initialItems,
        estimatedBudget: initialBudget,
        budgetTip: data.budgetTip,
        analyzedFromImage: Boolean(data.analyzedFromImage),
      };

      setRevisions([initialRevision]);
      setActiveRevisionIdx(0);
      setCheckedItems({});
      setActiveCategory("All");
      setResult({
        mode: data.mode,
        styleId: custom ? "custom" : style.id,
        styleLabel,
        afterImageUrl: afterUrl,
        previewFilter,
        designerNote: data.designerNote,
        shoppingItems: initialItems,
        estimatedBudget: initialBudget,
        budgetTip: data.budgetTip,
        analyzedFromImage: Boolean(data.analyzedFromImage),
        palette: data.palette || style.palette,
        watermarked: initialRevision.watermarked,
      });

      if (typeof data.remainingCredits === "number") updateCredits(data.remainingCredits, data.isPaid);
      if (data.mode === "live") {
        trackEvent("flip_completed", { tier: (data.isPaid ?? hasPaidPack) ? "paid" : "free", kind: "initial" });
      }

      setTimeout(() => {
        resultSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 120);
    } catch (error) {
      setErrorMsg(handleRequestError(error));
    } finally {
      setIsTransforming(false);
      endRequest();
    }
  };

  const handleChatRefine = async (overridePrompt?: string) => {
    const promptText = (overridePrompt ?? refineInput).trim();
    if (!promptText || !result || !beginRequest()) return;
    setIsRefining(true);
    setChatErrorMsg(null);

    try {
      const currentRev = revisions[activeRevisionIdx];
      const baseSourceUrl = currentRev?.afterImageUrl || result.afterImageUrl;

      const data = await postJson<TransformResponse>("/api/transform", {
        imageBase64: await compressPhoto(baseSourceUrl),
        mimeType: "image/jpeg",
        originalBeforeBase64: isSamplePhoto ? await compressPhoto(beforeImage) : beforeImage,
        originalBeforeMimeType: "image/jpeg",
        styleId: result.styleId,
        roomType: selectedRoomType,
        isSample: false,
        customPrompt: promptText,
        isRefinement: true,
      });

      const nextAfterUrl = data.afterImageUrl || baseSourceUrl;
      const nextVersion = revisions.length + 1;
      const nextItems = data.shoppingItems || result.shoppingItems;
      const nextBudget = data.estimatedBudget || result.estimatedBudget;
      const nextRev: ChatRevision = {
        id: `rev-${Date.now()}`,
        version: nextVersion,
        watermarked: !(data.isPaid ?? hasPaidPack),
        promptLabel: promptText,
        afterImageUrl: nextAfterUrl,
        previewFilter:
          data.mode === "demo" ? data.previewFilter : undefined,
        designerNote: data.designerNote,
        mode: data.mode,
        styleLabel: `v${nextVersion} • Chat Edit`,
        shoppingItems: nextItems,
        estimatedBudget: nextBudget,
        budgetTip: data.budgetTip || result.budgetTip,
        analyzedFromImage: Boolean(data.analyzedFromImage),
      };

      const updatedRevisions = [...revisions, nextRev];
      setRevisions(updatedRevisions);
      setActiveRevisionIdx(updatedRevisions.length - 1);
      setCheckedItems({});
      setActiveCategory("All");
      setResult((prev) =>
        prev
          ? {
              ...prev,
              mode: data.mode,
              styleLabel: nextRev.styleLabel,
              watermarked: nextRev.watermarked,
              afterImageUrl: nextAfterUrl,
              previewFilter: nextRev.previewFilter,
              designerNote: data.designerNote,
              shoppingItems: nextItems,
              estimatedBudget: nextBudget,
              budgetTip: nextRev.budgetTip,
              analyzedFromImage: nextRev.analyzedFromImage,
            }
          : prev
      );
      setRefineInput("");
      if (typeof data.remainingCredits === "number") updateCredits(data.remainingCredits, data.isPaid);
      if (data.mode === "live") {
        trackEvent("flip_completed", { tier: (data.isPaid ?? hasPaidPack) ? "paid" : "free", kind: "refine" });
      }
    } catch (error) {
      setChatErrorMsg(handleRequestError(error));
    } finally {
      setIsRefining(false);
      endRequest();
    }
  };

  const handleSelectRevision = (idx: number) => {
    if (locked.current) return;
    const rev = revisions[idx];
    if (!rev) return;
    setActiveRevisionIdx(idx);
    setCheckedItems({});
    setResult((prev) =>
      prev
        ? {
            ...prev,
            mode: rev.mode,
            styleLabel: rev.styleLabel,
            watermarked: rev.watermarked,
            afterImageUrl: rev.afterImageUrl,
            previewFilter: rev.previewFilter,
            designerNote: rev.designerNote,
            shoppingItems: rev.shoppingItems,
            estimatedBudget: rev.estimatedBudget,
            budgetTip: rev.budgetTip,
            analyzedFromImage: rev.analyzedFromImage,
          }
        : prev
    );
  };

  const handleDownload = () => {
    if (!result) return;
    if (result.watermarked) {
      openPaywall("watermark_download");
      return;
    }
    const link = document.createElement("a");
    link.href = result.afterImageUrl;
    link.download = `roomflip-${result.styleId}-v${activeRevisionIdx + 1}.png`;
    link.click();
  };

  const activeCtaLabel = isCustomMode
    ? "Flip My Room (Custom Concept)"
    : customConcept.trim()
      ? `Flip My Room (${selectedStyle.shortName} + Chat)`
      : `Flip My Room (${selectedStyle.shortName})`;

  return (
    <div className="min-h-screen pb-24">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0A0A0C]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Link
            href="/"
            onClick={handleGoHome}
            aria-label="Go to RoomFlip AI home"
            className="group flex items-center gap-2 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-amber-300 to-orange-500 text-zinc-950 shadow-md shadow-amber-500/20 transition group-hover:scale-105">
              <Wand2 className="h-4 w-4" />
            </div>
            <div>
              <span className="text-sm font-extrabold tracking-tight text-white transition group-hover:text-amber-200">
                RoomFlip<span className="text-amber-400">AI</span>
              </span>
              <span translate="no" className="ml-1.5 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                Pro v2
              </span>
            </div>
          </Link>

          <button
            type="button"
            translate="no"
            disabled={busy}
            onClick={() => openPaywall("header_button")}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-400/20"
          >
            <Coins className="h-3.5 w-3.5" />
            <span translate="no">{credits === null ? "View passes" : `${credits} ${credits === 1 ? "Flip" : "Flips"} Left`}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pt-6 space-y-8">
        {/* HERO SECTION */}
        <section className="space-y-4">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-zinc-300">
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            Photo flips · Video tours · Voice design
          </div>

          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-[1.12]">
            Flip your plain room into a{" "}
            <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-orange-400 bg-clip-text text-transparent">
              scroll-stopping space.
            </span>
          </h1>

          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
            Share a photo or a short room tour. Pick a style, type your ideas,
            or tell your designer what to change in Korean or English.
          </p>

          {/* Instant Interactive Showcase Slider */}
          <div className="pt-1 space-y-3">
            <BeforeAfterSlider
              beforeSrc={SAMPLE_BEFORE_URL}
              afterSrc={heroStyle.demoImage}
              afterLabel={heroStyle.shortName}
              compact
            />

            {/* Quick Hero Vibe Preview Pills */}
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {ROOM_STYLES.map((style) => (
                <button
                  key={style.id}
                  type="button"
                  translate="no"
                  onClick={() => setHeroStyleId(style.id)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    heroStyleId === style.id
                      ? "bg-white text-zinc-950 font-semibold"
                      : "bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
                  }`}
                >
                  {style.shortName}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* INTERACTIVE STUDIO WORKSPACE */}
        <section
          id="studio"
          className="rounded-3xl border border-white/10 bg-zinc-900/60 p-4 sm:p-6 space-y-6 shadow-xl"
        >
          <div translate="no" role="group" aria-label="Studio mode" className="grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-black/40 p-1">
            {[false, true].map(video => (
              <button
                key={String(video)} type="button" translate="no" aria-pressed={videoMode === video}
                disabled={busy} onClick={() => setVideoMode(video)}
                className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-1 text-xs font-bold transition sm:text-sm ${
                  videoMode === video ? "bg-amber-400 text-zinc-950" : "text-zinc-300 hover:bg-white/5"
                }`}
              >
                {video ? <Video size={16} /> : <Camera size={16} />}
                <span translate="no">{video ? "Video After Tour" : "Photo Flip"}</span>
              </button>
            ))}
          </div>

          <div hidden={!videoMode}>
            <VideoTourPanel key={videoResetKey} request={request} initialRoom={selectedRoomType} hasPaidPack={hasPaidPack} onBalance={updateCredits} onFlip={handleTransform} />
          </div>
          <div hidden={videoMode} className="space-y-6">
            {/* Step 1: Upload Photo */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  Step 1 • Your Room Photo
                </span>
                {!isSamplePhoto ? (
                  <button
                    key="reset-sample"
                    type="button"
                    translate="no"
                    disabled={busy}
                    onClick={handleUseSample}
                    className="text-xs text-zinc-400 underline hover:text-white"
                  >
                    <span>Reset to Sample</span>
                  </button>
                ) : (
                  <span
                    key="sample-loaded"
                    translate="no"
                    className="text-[11px] text-zinc-400"
                  >
                    <span>Sample studio loaded</span>
                  </span>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                disabled={busy}
                onChange={handleFileChange}
                className="hidden"
              />

              <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-3 items-center">
                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/10 bg-zinc-950">
                  <img
                    src={beforeImage}
                    alt="Uploaded room preview"
                    className="h-full w-full object-cover"
                  />
                  <span
                    translate="no"
                    className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200"
                  >
                    {isSamplePhoto ? "SAMPLE" : "YOUR PHOTO"}
                  </span>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-amber-400/50 bg-amber-400/[0.06] px-4 py-3.5 text-sm font-semibold text-amber-200 transition hover:bg-amber-400/15"
                  >
                    <Camera className="h-4 w-4" />
                    Take Photo or Upload from Gallery
                  </button>
                  <p className="text-[11px] text-zinc-400 text-center sm:text-left">
                    Tip: Stand in a corner for a wide shot. Works best in daylight.
                  </p>
                </div>
              </div>
            </div>

            {/* Step 2: Room Type */}
            <div className="space-y-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                Step 2 • Room Type
              </span>
              <div className="flex flex-wrap gap-2">
                {ROOM_TYPES.map((rt) => (
                  <button
                    key={rt.id}
                    type="button"
                    translate="no"
                    disabled={busy}
                    onClick={() => setSelectedRoomType(rt.id)}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      selectedRoomType === rt.id
                        ? "bg-white text-zinc-950"
                        : "border border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/10"
                    }`}
                  >
                    {rt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Step 3: Pick Vibe OR Chat Your Own Concept */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  Step 3 • Choose Style or Describe Your Concept
                </span>
                <span translate="no" className="text-[11px] text-zinc-400">
                  {isCustomMode ? "Custom Prompt" : selectedStyle.estimatedBudget}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {ROOM_STYLES.map((style) => {
                  const active = selectedStyleId === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      disabled={busy}
                      translate="no"
                      onClick={() => setSelectedStyleId(style.id)}
                      className={`relative flex flex-col justify-between rounded-2xl border p-3 text-left transition ${
                        active
                          ? "border-amber-400 bg-amber-400/10 shadow-lg shadow-amber-400/10"
                          : "border-white/10 bg-zinc-950/60 hover:border-white/25"
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span translate="no" className="text-xs font-bold text-white">
                            {style.shortName}
                          </span>
                          {style.badge && (
                            <span
                              translate="no"
                              className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300"
                            >
                              {style.badge}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-zinc-400">
                          {style.tagline}
                        </p>
                      </div>

                      <div className="mt-2.5 flex items-center gap-1">
                        {style.palette.map((hex) => (
                          <span
                            key={hex}
                            className="h-3 w-3 rounded-full border border-white/20"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Custom Concept Chat Input Box */}
              <div
                className={`rounded-2xl border p-3.5 transition ${
                  isCustomMode
                    ? "border-amber-400 bg-amber-400/[0.08] shadow-lg shadow-amber-400/10"
                    : "border-white/10 bg-zinc-950/70"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <button
                    type="button"
                    translate="no"
                    disabled={busy}
                    onClick={() => {
                      setSelectedStyleId("custom");
                      customInputRef.current?.focus();
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-white"
                  >
                    <MessageSquareText className="h-4 w-4 text-amber-400" />
                    <span>Custom Concept Chat (한국어 / English)</span>
                  </button>

                  <button
                    type="button"
                    translate="no"
                    disabled={busy}
                    onClick={() =>
                      setSelectedStyleId(isCustomMode ? "japandi" : "custom")
                    }
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                      isCustomMode
                        ? "bg-amber-400 text-zinc-950"
                        : "bg-white/10 text-zinc-300 hover:bg-white/20"
                    }`}
                  >
                    <span translate="no">{isCustomMode ? "Custom Mode ON" : "Use Custom Only"}</span>
                  </button>
                </div>

                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                  <textarea
                    maxLength={500}
                    disabled={busy}
                    ref={customInputRef}
                    rows={2}
                    value={customConcept}
                    onFocus={() => {
                      if (!customConcept.trim()) setSelectedStyleId("custom");
                    }}
                    onChange={(e) => {
                      setCustomConcept(e.target.value);
                      if (e.target.value.trim() && selectedStyleId !== "custom") {
                        setSelectedStyleId("custom");
                      }
                    }}
                    placeholder='원하는 방 컨셉을 자유롭게 입력해 보세요 (예: "따뜻한 성수동 우드 카페 느낌, 간접조명이랑 큰 화분 추가해줘" 또는 "Cozy Harry Potter library room")'
                    className="w-full resize-none rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
                  />

                  <VoicePromptButton
                    context="concept" roomType={selectedRoomType} request={request}
                    onInstruction={text => {
                      setCustomConcept(text);
                      setSelectedStyleId("custom");
                      setErrorMsg(null);
                    }}
                  />
                </div>

                {/* Quick 1-Tap Concept Chips */}
                <div className="mt-2 flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {CUSTOM_CONCEPT_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      translate="no"
                      disabled={busy}
                      onClick={() => {
                        setSelectedStyleId("custom");
                        setCustomConcept(chip);
                      }}
                      className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-amber-400/50 hover:bg-amber-400/10 hover:text-amber-200"
                    >
                      <span translate="no">+ {chip}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {errorMsg && (
              <div role="alert" translate="no" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                {errorMsg}
              </div>
            )}

            {/* Primary CTA Button */}
            <button
              type="button"
              translate="no"
              disabled={busy}
              id="flip-room"
              onClick={() => handleTransform()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 py-4 text-sm sm:text-base font-extrabold text-zinc-950 shadow-xl shadow-amber-500/20 transition hover:brightness-105 active:scale-[0.99] disabled:opacity-70"
            >
              {isTransforming ? (
                <span translate="no" key="transforming" className="inline-flex items-center gap-2">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>{PROGRESS_STEPS[progressIdx]}</span>
                </span>
              ) : (
                <span translate="no" key="ready" className="inline-flex items-center gap-2">
                  <Wand2 className="h-5 w-5" />
                  <span>{activeCtaLabel}</span>
                </span>
              )}
            </button>
          </div>
        </section>

        {/* RESULT SECTION */}
        {result && !videoMode && (
          <section
            translate="no"
            ref={resultSectionRef}
            className="rounded-3xl border border-amber-400/30 bg-zinc-900/80 p-4 sm:p-6 space-y-5 shadow-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div
                  translate="no"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{`Makeover Ready • ${result.styleLabel}`}</span>
                </div>
                <p translate="no" className="mt-0.5 text-xs text-zinc-300 leading-relaxed">
                  {result.designerNote}
                </p>
              </div>

              <span
                translate="no"
                className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
                  result.mode === "live"
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                    : "bg-zinc-800 text-zinc-300 border border-white/10"
                }`}
              >
                {result.mode === "live" ? "Live Gemini AI" : "Demo Preview"}
              </span>
            </div>

            {/* Version Switcher Pills when iterating via Chat */}
            {revisions.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span translate="no" className="text-[11px] font-semibold text-zinc-400 mr-1">
                  Versions:
                </span>
                {revisions.map((rev, idx) => (
                  <button
                    key={rev.id}
                    type="button"
                    translate="no"
                    onClick={() => handleSelectRevision(idx)}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                      idx === activeRevisionIdx
                        ? "bg-amber-400 text-zinc-950"
                        : "bg-white/5 text-zinc-300 hover:bg-white/15"
                    }`}
                  >
                    {`v${rev.version}`}
                  </button>
                ))}
              </div>
            )}

            <BeforeAfterSlider
              beforeSrc={beforeImage}
              afterSrc={result.afterImageUrl}
              afterLabel={result.styleLabel}
              afterFilter={result.previewFilter}
              showWatermark={result.watermarked}
            />

            {/* ITERATIVE AI INTERIOR CHAT REFINEMENT PANEL */}
            <div className="rounded-2xl border border-amber-400/25 bg-zinc-950/90 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MessageSquareText className="h-4 w-4 text-amber-400" />
                  <h3 translate="no" className="text-sm font-bold text-white">
                    Refine This Room with AI Chat
                  </h3>
                </div>
                <span translate="no" className="text-[11px] text-zinc-400">
                  1 Flip / edit
                </span>
              </div>

              {/* Chat Thread History */}
              {revisions.length > 0 && (
                <div translate="no" className="max-h-40 space-y-2 overflow-y-auto pr-1">
                  {revisions.map((rev, idx) => (
                    <div
                      key={rev.id}
                      onClick={() => handleSelectRevision(idx)}
                      className={`cursor-pointer rounded-xl border p-2.5 text-xs transition ${
                        idx === activeRevisionIdx
                          ? "border-amber-400/40 bg-amber-400/[0.07]"
                          : "border-white/5 bg-white/[0.02] hover:bg-white/[0.05]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-amber-300">
                          You (v{rev.version}): {rev.promptLabel}
                        </span>
                        {idx === activeRevisionIdx && (
                          <span
                            translate="no"
                            className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200"
                          >
                            Viewing
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-400 line-clamp-2">
                        AI: {rev.designerNote}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Quick Tweak Chips */}
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {QUICK_TWEAK_CHIPS.map((tweak) => (
                  <button
                    key={tweak}
                    type="button"
                    translate="no"
                    disabled={busy}
                    onClick={() => handleChatRefine(tweak)}
                    className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-amber-400/40 hover:bg-amber-400/10 hover:text-amber-200 disabled:opacity-50"
                  >
                    <span translate="no">+ {tweak}</span>
                  </button>
                ))}
              </div>

              {chatErrorMsg && (
                <div role="alert" translate="no" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                  {chatErrorMsg}
                </div>
              )}

              {/* Chat Input Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleChatRefine();
                }}
                className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1.5"
              >
                <input
                  type="text"
                  maxLength={500}
                  value={refineInput}
                  disabled={busy}
                  onChange={(e) => setRefineInput(e.target.value)}
                  placeholder='예: "침구를 연베이지로 바꾸고 창문 옆에 스탠드 조명 추가해줘"'
                  className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/60 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
                />
                <VoicePromptButton
                  context="refine" roomType={selectedRoomType} request={request}
                  onInstruction={text => { setRefineInput(text); setChatErrorMsg(null); }}
                />
                <button
                  type="submit"
                  translate="no"
                  disabled={busy || !refineInput.trim()}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-50"
                >
                  {isRefining ? (
                    <span translate="no" key="refining" className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Editing...</span>
                    </span>
                  ) : (
                    <span translate="no" key="send" className="inline-flex items-center gap-1.5">
                      <Send className="h-3.5 w-3.5" />
                      <span>Apply</span>
                    </span>
                  )}
                </button>
              </form>
            </div>

            {/* Download & Upsell Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                translate="no"
                disabled={busy}
                onClick={handleDownload}
                className="flex items-center justify-center gap-2 rounded-xl bg-white py-3 text-xs sm:text-sm font-bold text-zinc-950 transition hover:bg-zinc-200"
              >
                {result.watermarked ? (
                  <span translate="no" key="wm" className="inline-flex items-center gap-2">
                    <Lock className="h-4 w-4" />
                    <span>Remove Watermark &amp; Download HD</span>
                  </span>
                ) : (
                  <span translate="no" key="hd" className="inline-flex items-center gap-2">
                    <Download className="h-4 w-4" />
                    <span>Download HD Image</span>
                  </span>
                )}
              </button>

              <button
                type="button"
                translate="no"
                onClick={() => {
                  if (locked.current) return;
                  const nextIdx =
                    (ROOM_STYLES.findIndex((s) => s.id === selectedStyleId) + 1) %
                    ROOM_STYLES.length;
                  setSelectedStyleId(ROOM_STYLES[nextIdx].id);
                  setCustomConcept("");
                }}
                className="flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 py-3 text-xs sm:text-sm font-semibold text-zinc-200 transition hover:bg-white/10"
              >
                <ImagePlus className="h-4 w-4" />
                <span>Try Another Style Next</span>
              </button>
            </div>

            {/* AI-EXTRACTED SHOPPABLE ROOM BLUEPRINT */}
            <div className="rounded-2xl border border-white/10 bg-zinc-950/90 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <ShoppingBag className="h-4 w-4 text-amber-400" />
                    <h3 className="text-sm font-bold text-white">
                      Shop This Exact After Room
                    </h3>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <span
                      translate="no"
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        result.analyzedFromImage
                          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/25"
                          : "bg-white/5 text-zinc-400 border border-white/10"
                      }`}
                    >
                      <ScanSearch className="h-3 w-3" />
                      {result.analyzedFromImage
                        ? `AI Vision Detected ${result.shoppingItems.length} Real Items`
                        : "Sample Style Blueprint"}
                    </span>
                    <span translate="no" className="text-[11px] text-zinc-400">
                      {`${Object.values(checkedItems).filter(Boolean).length} / ${result.shoppingItems.length} checked`}
                    </span>
                  </div>
                </div>

                <span
                  translate="no"
                  className="rounded-full bg-amber-400/15 px-3 py-1 text-xs font-bold text-amber-300 border border-amber-400/25"
                >
                  Est. {result.estimatedBudget}
                </span>
              </div>

              {/* 80/20 Smart Budget Tip */}
              {result.budgetTip && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/20 bg-amber-400/[0.05] px-3 py-2.5 text-xs text-amber-100/90 leading-relaxed">
                  <Lightbulb className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>{result.budgetTip}</span>
                </div>
              )}

              {/* Category Filter Pills (full list only) */}
              {(() => {
                const lockExtraItems =
                  !hasPaidPack &&
                  result.mode === "live" &&
                  result.shoppingItems.length > FREE_SHOPPING_PREVIEW_COUNT;
                const visibleEntries = lockExtraItems
                  ? result.shoppingItems
                      .slice(0, FREE_SHOPPING_PREVIEW_COUNT)
                      .map((item, idx) => ({ item, idx }))
                  : result.shoppingItems
                      .map((item, idx) => ({ item, idx }))
                      .filter(
                        ({ item }) =>
                          activeCategory === "All" || item.category === activeCategory
                      );
                const lockedItems = lockExtraItems
                  ? result.shoppingItems.slice(FREE_SHOPPING_PREVIEW_COUNT)
                  : [];

                return (
                  <>
                    {!lockExtraItems && result.shoppingItems.length > 4 && (
                      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                        {["All", "Furniture", "Lighting", "Textiles", "Surfaces", "Decor"].map(
                          (cat) => {
                            const count =
                              cat === "All"
                                ? result.shoppingItems.length
                                : result.shoppingItems.filter((i) => i.category === cat)
                                    .length;
                            if (cat !== "All" && count === 0) return null;
                            return (
                              <button
                                key={cat}
                                type="button"
                                translate="no"
                                onClick={() => setActiveCategory(cat)}
                                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                                  activeCategory === cat
                                    ? "bg-amber-400 text-zinc-950"
                                    : "border border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/10"
                                }`}
                              >
                                {`${cat} (${count})`}
                              </button>
                            );
                          }
                        )}
                      </div>
                    )}

                    {/* Detailed Visual Product Cards */}
                    <div className="space-y-2.5">
                      {visibleEntries.map(({ item, idx }) => {
                        const key = `${item.name}-${idx}`;
                        const checked = Boolean(checkedItems[key]);
                        const impactColor =
                          item.impact === "Must-Have"
                            ? "bg-amber-400/20 text-amber-300 border-amber-400/30"
                            : item.impact === "High Impact"
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/25"
                              : "bg-white/5 text-zinc-300 border-white/10";

                        return (
                          <div
                            key={key}
                            className={`rounded-xl border p-3 transition ${
                              checked
                                ? "border-emerald-500/30 bg-emerald-500/[0.04] opacity-75"
                                : "border-white/10 bg-white/[0.02]"
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <button
                                type="button"
                                aria-label={`Mark ${item.name} as ready`}
                                onClick={() =>
                                  setCheckedItems((prev) => ({
                                    ...prev,
                                    [key]: !prev[key],
                                  }))
                                }
                                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                                  checked
                                    ? "border-emerald-400 bg-emerald-400 text-zinc-950"
                                    : "border-white/25 bg-black/40 hover:border-amber-400"
                                }`}
                              >
                                {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                              </button>

                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <p
                                    className={`text-xs sm:text-sm font-bold ${
                                      checked
                                        ? "line-through text-zinc-400"
                                        : "text-zinc-100"
                                    }`}
                                  >
                                    {item.name}
                                  </p>
                                  <span
                                    translate="no"
                                    className="text-xs font-bold text-amber-300 shrink-0"
                                  >
                                    {item.priceRange}
                                  </span>
                                </div>

                                {/* Category + Impact + Placement Tags */}
                                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                  {item.impact && (
                                    <span
                                      translate="no"
                                      className={`rounded-md border px-1.5 py-0.5 font-bold ${impactColor}`}
                                    >
                                      {item.impact}
                                    </span>
                                  )}
                                  <span className="rounded-md bg-white/5 px-1.5 py-0.5 font-medium text-zinc-300">
                                    {item.category}
                                  </span>
                                  {item.placement && (
                                    <span className="inline-flex items-center gap-1 text-zinc-400">
                                      <MapPin className="h-3 w-3 text-amber-400/80" />
                                      {item.placement}
                                    </span>
                                  )}
                                </div>

                                {item.whyItWorks && (
                                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                                    {item.whyItWorks}
                                  </p>
                                )}

                                {/* Multi-Store Direct Search Buttons */}
                                <div
                                  translate="no"
                                  className="pt-1 flex flex-wrap items-center gap-1.5"
                                >
                                  <a
                                    href={amazonSearchUrl(item.searchQuery)}
                                    target="_blank"
                                    rel={affiliateRel(hasAmazonAffiliate())}
                                    onClick={() =>
                                      trackEvent("affiliate_clicked", {
                                        store: "amazon",
                                        surface: "photo",
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-400/20"
                                  >
                                    Amazon <ExternalLink className="h-3 w-3" />
                                  </a>
                                  <a
                                    href={ikeaSearchUrl(item.searchQuery)}
                                    target="_blank"
                                    rel={affiliateRel(false)}
                                    onClick={() =>
                                      trackEvent("affiliate_clicked", {
                                        store: "ikea",
                                        surface: "photo",
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition hover:bg-white/15"
                                  >
                                    IKEA <ExternalLink className="h-3 w-3" />
                                  </a>
                                  <a
                                    href={googleShopUrl(item.searchQuery)}
                                    target="_blank"
                                    rel={affiliateRel(false)}
                                    onClick={() =>
                                      trackEvent("affiliate_clicked", {
                                        store: "google",
                                        surface: "photo",
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 transition hover:bg-white/15"
                                  >
                                    Google Shop <ExternalLink className="h-3 w-3" />
                                  </a>
                                  {shouldShowCoupang(item.name) && (
                                    <a
                                      href={coupangSearchUrl(item.name)}
                                      target="_blank"
                                      rel={affiliateRel(false)}
                                      onClick={() =>
                                        trackEvent("affiliate_clicked", {
                                          store: "coupang",
                                          surface: "photo",
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition hover:bg-white/15"
                                    >
                                      Coupang <ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Locked Shopping Checklist Upsell Overlay for Free Users */}
                    {lockedItems.length > 0 && (
                      <div className="relative overflow-hidden rounded-2xl border border-amber-400/30 bg-zinc-950/95 p-4">
                        <div
                          aria-hidden="true"
                          className="pointer-events-none select-none space-y-2 opacity-35 blur-[5px]"
                        >
                          {lockedItems.slice(0, 2).map((item, idx) => (
                            <div
                              key={`locked-${idx}`}
                              className="rounded-xl border border-white/10 bg-white/[0.03] p-3"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-zinc-200">
                                  {item.category} Upgrade Item #{FREE_SHOPPING_PREVIEW_COUNT + idx + 1}
                                </span>
                                <span className="text-xs font-bold text-amber-300">
                                  {item.priceRange}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] text-zinc-400">
                                Exact AI Vision product match, placement guide &amp; direct shopping links.
                              </p>
                            </div>
                          ))}
                        </div>

                        <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-t from-zinc-950 via-zinc-950/90 to-zinc-950/75 p-4 text-center">
                          <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-full border border-amber-400/35 bg-amber-400/15 text-amber-300">
                            <Lock className="h-4 w-4" />
                          </div>
                          <p className="text-sm font-bold text-white">
                            <span translate="no">
                              {`Unlock ${lockedItems.length} More AI-Detected Items`}
                            </span>
                          </p>
                          <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-zinc-300">
                            Get the full room shopping blueprint + remove watermark for HD download right now.
                          </p>
                          <button
                            type="button"
                            translate="no"
                            disabled={busy}
                            onClick={() => openPaywall("locked_shopping")}
                            className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-zinc-950 shadow-lg shadow-amber-400/20 transition hover:bg-amber-300"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span translate="no">Unlock Full Checklist &amp; HD — $9.99</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {hasAmazonAffiliate() && (
                      <p className="text-[10px] text-zinc-500">{AMAZON_DISCLOSURE}</p>
                    )}
                  </>
                );
              })()}
            </div>
          </section>
        )}

        {/* SIMPLE TRANSPARENT PRICING FOOTER CARD */}
        <section className="rounded-3xl border border-white/10 bg-gradient-to-b from-white/[0.04] to-transparent p-5 text-center space-y-3">
          <h2 className="text-base font-bold text-white">
            Zero Subscriptions. Pay Only When You Flip.
          </h2>
          <p className="mx-auto max-w-md text-xs text-zinc-400 leading-relaxed">
            Try room flips free right in your browser. Upgrade to 20 HD
            watermark-free flips for a one-time $9.99 pack — built for renters,
            dorm makeovers, and Airbnb hosts.
          </p>
          <button
            type="button"
            translate="no"
            disabled={busy}
            onClick={() => openPaywall("footer_button")}
            className="inline-flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-400/15 px-5 py-2.5 text-xs font-bold text-amber-300 transition hover:bg-amber-400/25"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>View Credit Packs</span>
          </button>
        </section>

        {/* LEGAL & SUPPORT FOOTER (Required for Payment Processor Approval) */}
        <footer className="border-t border-white/10 pt-6 pb-4 text-center text-xs text-zinc-500 space-y-2">
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link href="/terms" className="hover:text-zinc-300 transition">
              Terms of Service
            </Link>
            <Link href="/privacy" className="hover:text-zinc-300 transition">
              Privacy Policy
            </Link>
            <Link href="/refund" className="hover:text-zinc-300 transition">
              Refund Policy
            </Link>
          </div>
          <p className="text-[11px] text-zinc-600">
            © {new Date().getFullYear()} RoomFlip AI. All rights reserved.
          </p>
        </footer>
      </main>

      <PaywallModal
        open={paywallOpen}
        onClose={() => setPaywallOpen(false)}
        onCreditsUnlocked={(totalCredits, isPaid) => {
          updateCredits(totalCredits, isPaid);
          if (result && isPaid) {
            setResult({ ...result, watermarked: false });
            setRevisions(prev => prev.map(rev => ({ ...rev, watermarked: false })));
          }
        }}
      />
    </div>
  );
}
