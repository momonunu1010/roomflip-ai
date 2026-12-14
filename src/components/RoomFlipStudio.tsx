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
} from "lucide-react";
import {
  ROOM_STYLES,
  ROOM_TYPES,
  type RoomTypeId,
  type ShoppingItem,
  getStyleById,
} from "@/lib/styles";
import { BeforeAfterSlider } from "./BeforeAfterSlider";
import { PaywallModal } from "./PaywallModal";

interface ChatRevision {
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

async function urlToDataUrl(url: string): Promise<{ dataUrl: string; mimeType: string }> {
  const res = await fetch(url);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read sample image"));
    reader.onload = () =>
      resolve({
        dataUrl: String(reader.result),
        mimeType: blob.type || "image/png",
      });
    reader.readAsDataURL(blob);
  });
}

export function RoomFlipStudio() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultSectionRef = useRef<HTMLDivElement>(null);
  const customInputRef = useRef<HTMLTextAreaElement>(null);

  // Hero showcase style switcher
  const [heroStyleId, setHeroStyleId] = useState("japandi");
  const heroStyle = getStyleById(heroStyleId);

  // User workspace state
  const [credits, setCredits] = useState<number>(5);
  const [hasPaidPack, setHasPaidPack] = useState<boolean>(false);
  const [paywallOpen, setPaywallOpen] = useState<boolean>(false);

  const [beforeImage, setBeforeImage] = useState<string>(SAMPLE_BEFORE_URL);
  const [beforeMimeType, setBeforeMimeType] = useState<string>("image/jpeg");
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

  // Sync credits with server-verified HttpOnly Paid Pass cookie + localStorage fallback
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch("/api/redeem");
        if (res.ok) {
          const data = (await res.json()) as {
            hasPaidPass?: boolean;
            credits?: number | null;
          };
          if (mounted && data.hasPaidPass && typeof data.credits === "number") {
            setCredits(data.credits);
            setHasPaidPack(true);
            return;
          }
        }
      } catch {
        // fallback to localStorage
      }
      try {
        const savedCredits = window.localStorage.getItem("roomflip_credits");
        const savedPaid = window.localStorage.getItem("roomflip_paid");
        if (mounted && savedCredits !== null) setCredits(Number(savedCredits));
        if (mounted && savedPaid === "1") setHasPaidPack(true);
      } catch {
        // ignore storage errors
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const updateCredits = (next: number, paid?: boolean) => {
    setCredits(next);
    if (paid !== undefined) setHasPaidPack(paid);
    try {
      window.localStorage.setItem("roomflip_credits", String(next));
      if (paid !== undefined) {
        window.localStorage.setItem("roomflip_paid", paid ? "1" : "0");
      }
    } catch {
      // ignore storage errors
    }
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

  const compressImageFile = (
    file: File
  ): Promise<{ dataUrl: string; mimeType: string }> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Failed to read file"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Invalid image"));
        img.onload = () => {
          const maxDim = 1280;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve({
              dataUrl: String(reader.result),
              mimeType: file.type || "image/jpeg",
            });
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL("image/jpeg", 0.86);
          resolve({ dataUrl: compressed, mimeType: "image/jpeg" });
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrorMsg("Please select a valid image file (JPG, PNG, or WEBP).");
      return;
    }

    setErrorMsg(null);
    try {
      const { dataUrl, mimeType } = await compressImageFile(file);
      setBeforeImage(dataUrl);
      setBeforeMimeType(mimeType);
      setIsSamplePhoto(false);
      setResult(null);
      setRevisions([]);
    } catch {
      setErrorMsg("Could not process that photo. Try a standard JPG or PNG image.");
    }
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

  const handleTransform = async () => {
    if (credits <= 0) {
      setPaywallOpen(true);
      return;
    }

    const trimmedConcept = customConcept.trim();
    if (isCustomMode && !trimmedConcept) {
      setErrorMsg("Type your desired room concept in the chat box first!");
      customInputRef.current?.focus();
      return;
    }

    setIsTransforming(true);
    setErrorMsg(null);
    setChatErrorMsg(null);

    try {
      let imagePayload: string | undefined = isSamplePhoto ? undefined : beforeImage;
      let mimePayload = beforeMimeType;

      // If user typed a custom concept while still on the sample photo,
      // convert sample PNG to base64 so Gemini actually edits the sample room!
      if (isSamplePhoto && (isCustomMode || trimmedConcept)) {
        const converted = await urlToDataUrl(SAMPLE_BEFORE_URL);
        imagePayload = converted.dataUrl;
        mimePayload = converted.mimeType;
      }

      const res = await fetch("/api/transform", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: imagePayload,
          mimeType: mimePayload,
          styleId: selectedStyleId,
          roomType: selectedRoomType,
          isSample: isSamplePhoto,
          customPrompt: trimmedConcept || undefined,
          isRefinement: false,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (res.status === 402 || data.requiresPayment) {
          updateCredits(0);
          setPaywallOpen(true);
        }
        setErrorMsg(data.error || "Transformation failed. Please try again.");
        setIsTransforming(false);
        return;
      }

      if (data.mode === "demo") {
        await new Promise((r) => setTimeout(r, 900));
      }

      const afterUrl = data.afterImageUrl || beforeImage;
      const previewFilter =
        data.mode === "demo" && !isSamplePhoto ? data.previewFilter : undefined;
      const styleLabel = isCustomMode ? "Custom Concept" : selectedStyle.shortName;

      const initialItems = data.shoppingItems || selectedStyle.shoppingItems;
      const initialBudget = data.estimatedBudget || selectedStyle.estimatedBudget;
      const initialRevision: ChatRevision = {
        id: `rev-${Date.now()}`,
        version: 1,
        promptLabel: isCustomMode
          ? trimmedConcept
          : trimmedConcept
            ? `${selectedStyle.name} + "${trimmedConcept}"`
            : `${selectedStyle.name} preset`,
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
        styleId: isCustomMode ? "custom" : selectedStyle.id,
        styleLabel,
        afterImageUrl: afterUrl,
        previewFilter,
        designerNote: data.designerNote,
        shoppingItems: initialItems,
        estimatedBudget: initialBudget,
        budgetTip: data.budgetTip,
        analyzedFromImage: Boolean(data.analyzedFromImage),
        palette: data.palette || selectedStyle.palette,
        watermarked: !(typeof data.isPaid === "boolean" ? data.isPaid : hasPaidPack),
      });

      const serverPaid = typeof data.isPaid === "boolean" ? data.isPaid : hasPaidPack;
      const nextCredits =
        typeof data.remainingCredits === "number"
          ? data.remainingCredits
          : Math.max(0, credits - 1);
      updateCredits(nextCredits, serverPaid);

      setTimeout(() => {
        resultSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 120);
    } catch {
      setErrorMsg("Network error while transforming your room. Please retry.");
    } finally {
      setIsTransforming(false);
    }
  };

  const handleChatRefine = async (overridePrompt?: string) => {
    const promptText = (overridePrompt ?? refineInput).trim();
    if (!promptText || !result || isRefining) return;

    if (credits <= 0) {
      setPaywallOpen(true);
      return;
    }

    setIsRefining(true);
    setChatErrorMsg(null);

    try {
      const currentRev = revisions[activeRevisionIdx];
      const baseSourceUrl = currentRev?.afterImageUrl || result.afterImageUrl;

      let sourceDataUrl = baseSourceUrl;
      let sourceMime = "image/png";
      if (!baseSourceUrl.startsWith("data:")) {
        const converted = await urlToDataUrl(baseSourceUrl);
        sourceDataUrl = converted.dataUrl;
        sourceMime = converted.mimeType;
      } else {
        const mimeMatch = baseSourceUrl.match(/^data:(image\/\w+);base64,/);
        if (mimeMatch) sourceMime = mimeMatch[1];
      }

      let originalBeforeDataUrl = beforeImage;
      let originalBeforeMime = beforeMimeType;
      if (!beforeImage.startsWith("data:")) {
        const convertedOrig = await urlToDataUrl(beforeImage);
        originalBeforeDataUrl = convertedOrig.dataUrl;
        originalBeforeMime = convertedOrig.mimeType;
      }

      const res = await fetch("/api/transform", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: sourceDataUrl,
          mimeType: sourceMime,
          originalBeforeBase64: originalBeforeDataUrl,
          originalBeforeMimeType: originalBeforeMime,
          styleId: result.styleId,
          roomType: selectedRoomType,
          isSample: false,
          customPrompt: promptText,
          isRefinement: true,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (res.status === 402 || data.requiresPayment) {
          updateCredits(0);
          setPaywallOpen(true);
        }
        setChatErrorMsg(data.error || "Could not apply chat edit. Please try again.");
        setIsRefining(false);
        return;
      }

      const nextAfterUrl = data.afterImageUrl || baseSourceUrl;
      const nextVersion = revisions.length + 1;
      const nextItems = data.shoppingItems || result.shoppingItems;
      const nextBudget = data.estimatedBudget || result.estimatedBudget;
      const nextRev: ChatRevision = {
        id: `rev-${Date.now()}`,
        version: nextVersion,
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
      const serverPaid = typeof data.isPaid === "boolean" ? data.isPaid : hasPaidPack;
      const nextCredits =
        typeof data.remainingCredits === "number"
          ? data.remainingCredits
          : Math.max(0, credits - 1);
      updateCredits(nextCredits, serverPaid);
    } catch {
      setChatErrorMsg("Network error while refining your room. Please retry.");
    } finally {
      setIsRefining(false);
    }
  };

  const handleSelectRevision = (idx: number) => {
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
      setPaywallOpen(true);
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
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-amber-300 to-orange-500 text-zinc-950 shadow-md shadow-amber-500/20">
              <Wand2 className="h-4 w-4" />
            </div>
            <div>
              <span className="text-sm font-extrabold tracking-tight text-white">
                RoomFlip<span className="text-amber-400">AI</span>
              </span>
              <span className="ml-1.5 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                MVP
              </span>
            </div>
          </div>

          <button
            type="button"
            translate="no"
            onClick={() => setPaywallOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-400/20"
          >
            <Coins className="h-3.5 w-3.5" />
            <span>{`${credits} ${credits === 1 ? "Flip" : "Flips"} Left`}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pt-6 space-y-8">
        {/* HERO SECTION */}
        <section className="space-y-4">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-zinc-300">
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            1 Photo → Designer Room in 15 Seconds
          </div>

          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-[1.12]">
            Flip your plain room into a{" "}
            <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-orange-400 bg-clip-text text-transparent">
              scroll-stopping space.
            </span>
          </h1>

          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
            Upload a smartphone photo of your studio, bedroom, or Airbnb — pick
            a designer preset or chat your exact dream concept.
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
              capture="environment"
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
                  onClick={() =>
                    setSelectedStyleId(isCustomMode ? "japandi" : "custom")
                  }
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                    isCustomMode
                      ? "bg-amber-400 text-zinc-950"
                      : "bg-white/10 text-zinc-300 hover:bg-white/20"
                  }`}
                >
                  {isCustomMode ? "Custom Mode ON" : "Use Custom Only"}
                </button>
              </div>

              <textarea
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

              {/* Quick 1-Tap Concept Chips */}
              <div className="mt-2 flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {CUSTOM_CONCEPT_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    translate="no"
                    onClick={() => {
                      setSelectedStyleId("custom");
                      setCustomConcept(chip);
                    }}
                    className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-amber-400/50 hover:bg-amber-400/10 hover:text-amber-200"
                  >
                    + {chip}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {/* Primary CTA Button */}
          <button
            type="button"
            translate="no"
            disabled={isTransforming}
            onClick={handleTransform}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 py-4 text-sm sm:text-base font-extrabold text-zinc-950 shadow-xl shadow-amber-500/20 transition hover:brightness-105 active:scale-[0.99] disabled:opacity-70"
          >
            {isTransforming ? (
              <span key="transforming" className="inline-flex items-center gap-2">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>{PROGRESS_STEPS[progressIdx]}</span>
              </span>
            ) : credits > 0 ? (
              <span key="ready" className="inline-flex items-center gap-2">
                <Wand2 className="h-5 w-5" />
                <span>{activeCtaLabel}</span>
              </span>
            ) : (
              <span key="locked" className="inline-flex items-center gap-2">
                <Lock className="h-4 w-4" />
                <span>Unlock 20 HD Flips ($9.99)</span>
              </span>
            )}
          </button>
        </section>

        {/* RESULT SECTION */}
        {result && (
          <section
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
                <p className="mt-0.5 text-xs text-zinc-300 leading-relaxed">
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
                <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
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
                    disabled={isRefining}
                    onClick={() => handleChatRefine(tweak)}
                    className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-amber-400/40 hover:bg-amber-400/10 hover:text-amber-200 disabled:opacity-50"
                  >
                    + {tweak}
                  </button>
                ))}
              </div>

              {chatErrorMsg && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                  {chatErrorMsg}
                </div>
              )}

              {/* Chat Input Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleChatRefine();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={refineInput}
                  disabled={isRefining}
                  onChange={(e) => setRefineInput(e.target.value)}
                  placeholder='예: "침구를 연베이지로 바꾸고 창문 옆에 스탠드 조명 추가해줘"'
                  className="flex-1 rounded-xl border border-white/15 bg-black/60 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
                />
                <button
                  type="submit"
                  translate="no"
                  disabled={isRefining || !refineInput.trim()}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-50"
                >
                  {isRefining ? (
                    <span key="refining" className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Editing...</span>
                    </span>
                  ) : (
                    <span key="send" className="inline-flex items-center gap-1.5">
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
                onClick={handleDownload}
                className="flex items-center justify-center gap-2 rounded-xl bg-white py-3 text-xs sm:text-sm font-bold text-zinc-950 transition hover:bg-zinc-200"
              >
                {result.watermarked ? (
                  <span key="wm" className="inline-flex items-center gap-2">
                    <Lock className="h-4 w-4" />
                    <span>Remove Watermark &amp; Download HD</span>
                  </span>
                ) : (
                  <span key="hd" className="inline-flex items-center gap-2">
                    <Download className="h-4 w-4" />
                    <span>Download HD Image</span>
                  </span>
                )}
              </button>

              <button
                type="button"
                translate="no"
                onClick={() => {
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

              {/* Category Filter Pills */}
              {result.shoppingItems.length > 4 && (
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
                {result.shoppingItems
                  .map((item, idx) => ({ item, idx }))
                  .filter(
                    ({ item }) =>
                      activeCategory === "All" || item.category === activeCategory
                  )
                  .map(({ item, idx }) => {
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
                              href={`https://www.amazon.com/s?k=${encodeURIComponent(item.searchQuery)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-400/20"
                            >
                              Amazon <ExternalLink className="h-3 w-3" />
                            </a>
                            <a
                              href={`https://www.ikea.com/us/en/search/?q=${encodeURIComponent(item.searchQuery)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition hover:bg-white/15"
                            >
                              IKEA <ExternalLink className="h-3 w-3" />
                            </a>
                            <a
                              href={`https://www.google.com/search?tbm=shop&q=${encodeURIComponent(item.searchQuery)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 transition hover:bg-white/15"
                            >
                              Google Shop <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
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
            onClick={() => setPaywallOpen(true)}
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
          }
        }}
      />
    </div>
  );
}
