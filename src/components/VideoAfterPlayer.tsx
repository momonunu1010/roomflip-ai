"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  Grid2x2,
  Lightbulb,
  Loader2,
  MapPin,
  Pause,
  Play,
  ScanSearch,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { BeforeAfterSlider } from "./BeforeAfterSlider";
import {
  AMAZON_DISCLOSURE, affiliateRel, amazonSearchUrl, coupangSearchUrl,
  googleShopUrl, hasAmazonAffiliate, ikeaSearchUrl, shouldShowCoupang,
} from "@/lib/affiliate";
import { trackEvent } from "@/lib/analytics";
import type { VideoAfterAngle } from "@/lib/pro";
import type { ShoppingItem } from "@/lib/styles";

export interface VideoAfterTourData {
  styleId: string;
  styleLabel: string;
  angles: VideoAfterAngle[];
  shoppingItems: ShoppingItem[];
  estimatedBudget: string;
  budgetTip: string;
  analyzedFromImage: boolean;
  palette: [string, string, string, string];
  partialWarning?: string;
}

interface Props {
  tour: VideoAfterTourData;
  isRenderingMore?: boolean;
  progressText?: string;
}

type ViewMode = "reel" | "slider" | "gallery";

const ANGLE_DURATION_MS = 3800;

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function wipeProgressFor(angleElapsedMs: number): number {
  const beforeHold = 750;
  const wipeDuration = 1400;
  if (angleElapsedMs <= beforeHold) return 0;
  if (angleElapsedMs >= beforeHold + wipeDuration) return 1;
  return easeInOutCubic((angleElapsedMs - beforeHold) / wipeDuration);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load image for export."));
    img.src = src;
  });
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  zoom = 1,
  panX = 0,
) {
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const canvasRatio = w / h;
  let drawW = w;
  let drawH = h;
  if (imgRatio > canvasRatio) {
    drawH = h * zoom;
    drawW = drawH * imgRatio;
  } else {
    drawW = w * zoom;
    drawH = drawW / imgRatio;
  }
  const offsetX = (w - drawW) / 2 + panX;
  const offsetY = (h - drawH) / 2;
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
}

function pickRecorderMime(): { mimeType: string; ext: string } | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = [
    { mimeType: "video/mp4;codecs=avc1.42E01E", ext: "mp4" },
    { mimeType: "video/mp4", ext: "mp4" },
    { mimeType: "video/webm;codecs=vp9", ext: "webm" },
    { mimeType: "video/webm;codecs=vp8", ext: "webm" },
    { mimeType: "video/webm", ext: "webm" },
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate.mimeType)) return candidate;
  }
  return null;
}

export function VideoAfterPlayer({ tour, isRenderingMore = false, progressText }: Props) {
  const [viewMode, setViewMode] = useState<ViewMode>("reel");
  const [activeIdx, setActiveIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [wipePercent, setWipePercent] = useState(0);
  const [panRatio, setPanRatio] = useState(0);
  const [exportState, setExportState] = useState<{ active: boolean; percent: number; label: string }>({
    active: false,
    percent: 0,
    label: "",
  });
  const [exportError, setExportError] = useState("");
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [activeCategory, setActiveCategory] = useState("All");

  const startTimeRef = useRef<number>(0);
  const anglesCount = tour.angles.length;
  const safeIdx = Math.min(activeIdx, Math.max(0, anglesCount - 1));
  const currentAngle = tour.angles[safeIdx];

  // Auto-play smooth Before -> After wipe reel across all angles
  useEffect(() => {
    if (viewMode !== "reel" || !playing || anglesCount === 0) return;
    let frameId = 0;
    startTimeRef.current = performance.now() - safeIdx * ANGLE_DURATION_MS;

    const tick = (now: number) => {
      const totalDuration = anglesCount * ANGLE_DURATION_MS;
      const elapsed = (now - startTimeRef.current) % totalDuration;
      const idx = Math.floor(elapsed / ANGLE_DURATION_MS);
      const localElapsed = elapsed - idx * ANGLE_DURATION_MS;
      setActiveIdx(idx);
      setWipePercent(wipeProgressFor(localElapsed) * 100);
      setPanRatio(localElapsed / ANGLE_DURATION_MS);
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [viewMode, playing, anglesCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const jumpToAngle = (idx: number) => {
    setActiveIdx(idx);
    startTimeRef.current = performance.now() - idx * ANGLE_DURATION_MS;
    if (!playing) {
      setWipePercent(100);
      setPanRatio(0.5);
    }
  };

  const downloadImage = (dataUrl: string, filename: string) => {
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const exportStoryboardPng = async () => {
    const pairs = await Promise.all(
      tour.angles.map(async angle => ({
        angle,
        before: await loadImage(angle.beforeImageUrl),
        after: await loadImage(angle.afterImageUrl),
      }))
    );
    const cellW = 540;
    const cellH = 405;
    const pad = 16;
    const headerH = 54;
    const canvas = document.createElement("canvas");
    canvas.width = cellW * 2 + pad * 3;
    canvas.height = headerH + pairs.length * (cellH + pad) + pad;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");

    ctx.fillStyle = "#0A0A0C";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#FDE68A";
    ctx.font = "bold 22px system-ui, sans-serif";
    ctx.fillText(`RoomFlip AI · ${tour.styleLabel} (${pairs.length}-Angle Tour)`, pad, 36);

    pairs.forEach(({ angle, before, after }, row) => {
      const y = headerH + row * (cellH + pad);
      ctx.save();
      ctx.beginPath();
      ctx.rect(pad, y, cellW, cellH);
      ctx.clip();
      ctx.translate(pad, y);
      drawCover(ctx, before, cellW, cellH);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(pad * 2 + cellW, y, cellW, cellH);
      ctx.clip();
      ctx.translate(pad * 2 + cellW, y);
      drawCover(ctx, after, cellW, cellH);
      ctx.restore();

      ctx.fillStyle = "rgba(0,0,0,0.72)";
      ctx.fillRect(pad + 10, y + 10, 125, 28);
      ctx.fillRect(pad * 2 + cellW + 10, y + 10, 125, 28);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 13px system-ui, sans-serif";
      ctx.fillText(`BEFORE · ${angle.timestampSec.toFixed(1)}s`, pad + 18, y + 29);
      ctx.fillStyle = "#FBBF24";
      ctx.fillText(`AFTER · #${row + 1}`, pad * 2 + cellW + 18, y + 29);
    });

    downloadImage(canvas.toDataURL("image/png"), `roomflip-after-tour-${tour.styleId}.png`);
  };

  const handleExportVideo = async () => {
    if (exportState.active || tour.angles.length === 0) return;
    setExportError("");
    setExportState({ active: true, percent: 5, label: "Preparing frames…" });

    try {
      const recorderChoice = pickRecorderMime();
      const canvas = document.createElement("canvas");
      const supportsStream = typeof canvas.captureStream === "function";

      if (!recorderChoice || !supportsStream) {
        setExportState({ active: true, percent: 60, label: "Saving storyboard…" });
        await exportStoryboardPng();
        return;
      }

      const loaded = await Promise.all(
        tour.angles.map(async angle => ({
          angle,
          before: await loadImage(angle.beforeImageUrl),
          after: await loadImage(angle.afterImageUrl),
        }))
      );

      const first = loaded[0].after;
      const ratio = first.naturalWidth / Math.max(1, first.naturalHeight);
      const maxDim = 960;
      const rawW = ratio >= 1 ? maxDim : Math.round(maxDim * ratio);
      const rawH = ratio >= 1 ? Math.round(maxDim / ratio) : maxDim;
      // Ensure even pixel dimensions for H.264/VP9 encoders
      const width = Math.max(320, rawW - (rawW % 2));
      const height = Math.max(320, rawH - (rawH % 2));
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable.");

      const fps = 30;
      const msPerAngle = 3200;
      const totalMs = loaded.length * msPerAngle;
      const stream = canvas.captureStream(fps);
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream, {
        mimeType: recorderChoice.mimeType,
        videoBitsPerSecond: 3_500_000,
      });

      const finished = new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = e => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        recorder.onerror = () => reject(new Error("Video recording failed."));
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorderChoice.mimeType }));
      });

      recorder.start(250);
      const recordStart = performance.now();

      await new Promise<void>(resolve => {
        const render = (now: number) => {
          const elapsed = now - recordStart;
          if (elapsed >= totalMs) {
            resolve();
            return;
          }
          const idx = Math.min(loaded.length - 1, Math.floor(elapsed / msPerAngle));
          const localMs = elapsed - idx * msPerAngle;
          const progress = localMs / msPerAngle;
          const wipe = wipeProgressFor((localMs / msPerAngle) * ANGLE_DURATION_MS);
          const { before, after, angle } = loaded[idx];

          const zoom = 1.0 + progress * 0.05;
          const panX = (progress - 0.5) * -18;

          ctx.fillStyle = "#0A0A0C";
          ctx.fillRect(0, 0, width, height);

          // Draw Before full-frame
          drawCover(ctx, before, width, height, zoom, panX);

          // Draw After clipped from left up to wipeX
          const wipeX = Math.round(width * wipe);
          if (wipeX > 0) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, wipeX, height);
            ctx.clip();
            drawCover(ctx, after, width, height, zoom, panX);
            ctx.restore();
          }

          // Glowing golden divider line during wipe
          if (wipe > 0.01 && wipe < 0.99) {
            ctx.fillStyle = "#FBBF24";
            ctx.fillRect(wipeX - 2, 0, 4, height);
          }

          // Top badges
          ctx.fillStyle = "rgba(0,0,0,0.68)";
          ctx.fillRect(18, 18, 220, 34);
          ctx.fillStyle = wipe >= 0.5 ? "#FBBF24" : "#E4E4E7";
          ctx.font = "bold 15px system-ui, sans-serif";
          ctx.fillText(
            `${wipe >= 0.5 ? "AFTER" : "BEFORE"} · Angle ${idx + 1}/${loaded.length} (${angle.timestampSec.toFixed(1)}s)`,
            28,
            40,
          );

          // Bottom brand pill
          ctx.fillStyle = "rgba(0,0,0,0.65)";
          ctx.fillRect(width - 175, height - 46, 157, 30);
          ctx.fillStyle = "#FFFFFF";
          ctx.font = "bold 13px system-ui, sans-serif";
          ctx.fillText(`RoomFlip AI · ${tour.styleLabel.slice(0, 12)}`, width - 165, height - 26);

          setExportState({
            active: true,
            percent: Math.min(98, Math.round((elapsed / totalMs) * 100)),
            label: `Rendering video ${Math.min(98, Math.round((elapsed / totalMs) * 100))}%…`,
          });
          requestAnimationFrame(render);
        };
        requestAnimationFrame(render);
      });

      recorder.stop();
      stream.getTracks().forEach(track => track.stop());
      const blob = await finished;
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = `roomflip-after-tour-${tour.styleId}.${recorderChoice.ext}`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
    } catch {
      setExportError("Could not encode video on this browser. Try saving individual angles in Gallery view.");
    } finally {
      setExportState({ active: false, percent: 0, label: "" });
    }
  };

  const categories = useMemo(() => {
    const order = ["All", "Surfaces", "Furniture", "Lighting", "Textiles", "Decor"];
    const present = new Set(tour.shoppingItems.map(item => item.category));
    return order.filter(cat => cat === "All" || present.has(cat));
  }, [tour.shoppingItems]);

  const filteredItems = useMemo(() => {
    if (activeCategory === "All") return tour.shoppingItems;
    return tour.shoppingItems.filter(item => item.category === activeCategory);
  }, [tour.shoppingItems, activeCategory]);

  const checkedCount = useMemo(
    () => tour.shoppingItems.filter(item => checkedItems[item.name]).length,
    [tour.shoppingItems, checkedItems]
  );

  if (!currentAngle) return null;

  return (
    <div translate="no" className="space-y-5 rounded-3xl border border-amber-400/25 bg-zinc-950/90 p-4 sm:p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
            <Sparkles size={13} />
            <span translate="no">After Video Tour · {tour.styleLabel}</span>
          </div>
          <h3 className="text-lg font-extrabold text-white">
            {tour.angles.length}-Angle Redesigned Room
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          {tour.palette.map(hex => (
            <span
              key={hex}
              className="h-5 w-5 rounded-full border border-white/20"
              style={{ backgroundColor: hex }}
              title={hex}
            />
          ))}
        </div>
      </div>

      {/* Live streaming progress banner while follow-up angles render */}
      {isRenderingMore && progressText && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          <Loader2 size={14} className="shrink-0 animate-spin" />
          <span translate="no">{progressText}</span>
        </div>
      )}

      {tour.partialWarning && (
        <p role="status" className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
          {tour.partialWarning}
        </p>
      )}

      {/* Mode Switcher */}
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1 text-xs">
        {([
          ["reel", Film, "Tour Reel"],
          ["slider", SlidersHorizontal, "Slider"],
          ["gallery", Grid2x2, "All Angles"],
        ] as const).map(([mode, Icon, label]) => (
          <button
            key={mode}
            type="button"
            translate="no"
            onClick={() => setViewMode(mode)}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-semibold transition ${
              viewMode === mode
                ? "bg-amber-400 text-zinc-950"
                : "text-zinc-300 hover:bg-white/5"
            }`}
          >
            <Icon size={14} />
            <span translate="no">{label}</span>
          </button>
        ))}
      </div>

      {/* View 1: Cinematic Auto-Playing Before -> After Wipe Tour Reel */}
      {viewMode === "reel" && (
        <div className="space-y-3">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/15 bg-black">
            {/* Before layer */}
            <img
              src={currentAngle.beforeImageUrl}
              alt={`Before angle ${safeIdx + 1}`}
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-150"
              style={{
                transform: `scale(${(1 + panRatio * 0.04).toFixed(4)}) translateX(${((panRatio - 0.5) * -1.8).toFixed(2)}%)`,
              }}
            />
            {/* After clipped layer */}
            <img
              src={currentAngle.afterImageUrl}
              alt={`After angle ${safeIdx + 1}`}
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-150"
              style={{
                clipPath: `inset(0 ${(100 - wipePercent).toFixed(2)}% 0 0)`,
                transform: `scale(${(1 + panRatio * 0.04).toFixed(4)}) translateX(${((panRatio - 0.5) * -1.8).toFixed(2)}%)`,
              }}
            />
            {/* Golden sweep line */}
            {wipePercent > 1 && wipePercent < 99 && (
              <div
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.95)]"
                style={{ left: `${wipePercent}%` }}
              />
            )}

            {/* Corner status badges */}
            <span
              translate="no"
              className="absolute left-3 top-3 rounded-lg bg-black/75 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-sm"
            >
              {wipePercent >= 50 ? "AFTER" : "BEFORE"} · Angle {safeIdx + 1}/{anglesCount} ({currentAngle.timestampSec.toFixed(1)}s)
            </span>
            <button
              type="button"
              translate="no"
              onClick={() => setPlaying(prev => !prev)}
              aria-label={playing ? "Pause tour reel" : "Play tour reel"}
              className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/80 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-black"
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
              <span translate="no">{playing ? "Pause" : "Play"}</span>
            </button>

            {/* Bottom segmented timeline */}
            <div className="absolute inset-x-3 bottom-3 mr-24 flex gap-1.5">
              {tour.angles.map((angle, idx) => (
                <button
                  key={angle.index}
                  type="button"
                  translate="no"
                  aria-label={`Jump to angle ${idx + 1}`}
                  onClick={() => jumpToAngle(idx)}
                  className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25"
                >
                  <div
                    className="h-full bg-amber-400 transition-[width] duration-75"
                    style={{
                      width: idx < safeIdx ? "100%" : idx === safeIdx ? `${Math.round(panRatio * 100)}%` : "0%",
                    }}
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* View 2: Interactive Touch Slider */}
      {viewMode === "slider" && (
        <BeforeAfterSlider
          beforeSrc={currentAngle.beforeImageUrl}
          afterSrc={currentAngle.afterImageUrl}
          afterLabel={`Angle ${safeIdx + 1} · ${tour.styleLabel}`}
        />
      )}

      {/* Angle Selector Strip (shared for Reel & Slider) */}
      {viewMode !== "gallery" && (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            {tour.angles.map((angle, idx) => (
              <button
                key={angle.index}
                type="button"
                translate="no"
                onClick={() => jumpToAngle(idx)}
                className={`relative overflow-hidden rounded-xl border-2 text-left transition ${
                  safeIdx === idx
                    ? "border-amber-400 bg-amber-400/10"
                    : "border-white/10 opacity-75 hover:opacity-100"
                }`}
              >
                <img
                  src={angle.afterImageUrl}
                  alt={`Redesigned angle ${idx + 1}`}
                  className="h-20 w-full object-cover"
                />
                <span
                  translate="no"
                  className="absolute inset-x-0 bottom-0 bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-white"
                >
                  Angle {idx + 1} · {angle.timestampSec.toFixed(1)}s
                </span>
              </button>
            ))}
          </div>
          {currentAngle.designerNote && (
            <p className="rounded-xl bg-white/[0.04] p-3 text-xs leading-relaxed text-zinc-300">
              {currentAngle.designerNote}
            </p>
          )}
        </div>
      )}

      {/* View 3: Gallery of All Angles */}
      {viewMode === "gallery" && (
        <div className="space-y-3">
          {tour.angles.map((angle, idx) => (
            <div key={angle.index} className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span translate="no" className="font-bold text-amber-300">
                  Angle {idx + 1} · {angle.timestampSec.toFixed(1)}s
                </span>
                <button
                  type="button"
                  translate="no"
                  onClick={() => downloadImage(angle.afterImageUrl, `roomflip-angle-${idx + 1}.png`)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-white/10"
                >
                  <Download size={12} />
                  <span translate="no">Save Photo</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="relative overflow-hidden rounded-xl bg-black">
                  <img src={angle.beforeImageUrl} alt={`Before angle ${idx + 1}`} className="aspect-[4/3] w-full object-cover" />
                  <span translate="no" className="absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200">BEFORE</span>
                </div>
                <div className="relative overflow-hidden rounded-xl bg-black">
                  <img src={angle.afterImageUrl} alt={`After angle ${idx + 1}`} className="aspect-[4/3] w-full object-cover" />
                  <span translate="no" className="absolute bottom-1.5 left-1.5 rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950">AFTER</span>
                </div>
              </div>
              {angle.designerNote && (
                <p className="text-xs leading-relaxed text-zinc-400">{angle.designerNote}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Export Action Buttons */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          translate="no"
          disabled={exportState.active || isRenderingMore}
          onClick={() => void handleExportVideo()}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-300 to-orange-400 px-4 py-3 text-sm font-extrabold text-zinc-950 transition hover:brightness-105 disabled:opacity-60"
        >
          {exportState.active ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
          <span translate="no">
            {exportState.active ? exportState.label : "Download Before → After Tour Video"}
          </span>
        </button>
        <button
          type="button"
          translate="no"
          disabled={exportState.active}
          onClick={() => void exportStoryboardPng()}
          className="flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-xs font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-60"
        >
          <Grid2x2 size={15} />
          <span translate="no">Save Storyboard PNG</span>
        </button>
      </div>

      {exportError && (
        <p role="alert" className="rounded-lg bg-red-400/10 p-2.5 text-xs text-red-200">
          {exportError}
        </p>
      )}

      {/* Integrated Vision Shopping Checklist */}
      {tour.shoppingItems.length > 0 && (
        <div className="space-y-3 border-t border-white/10 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShoppingBag size={16} className="text-amber-400" />
              <h4 className="text-sm font-bold text-white">Room Makeover Shopping List</h4>
            </div>
            <div className="flex items-center gap-2 text-xs">
              {tour.analyzedFromImage && (
                <span translate="no" className="inline-flex items-center gap-1 rounded-full bg-emerald-400/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                  <ScanSearch size={12} /> Vision Audited
                </span>
              )}
              <span translate="no" className="font-bold text-amber-300">{tour.estimatedBudget}</span>
            </div>
          </div>

          {tour.budgetTip && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-3 text-xs text-amber-100">
              <Lightbulb size={15} className="mt-0.5 shrink-0 text-amber-300" />
              <p>{tour.budgetTip}</p>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {categories.map(cat => (
                <button
                  key={cat}
                  type="button"
                  translate="no"
                  onClick={() => setActiveCategory(cat)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    activeCategory === cat
                      ? "bg-white text-zinc-950"
                      : "bg-white/5 text-zinc-400 hover:bg-white/10"
                  }`}
                >
                  <span translate="no">{cat}</span>
                </button>
              ))}
            </div>
            <span translate="no" className="shrink-0 text-[11px] text-zinc-400">
              {checkedCount}/{tour.shoppingItems.length}
            </span>
          </div>

          <div className="space-y-2">
            {filteredItems.map(item => {
              const checked = !!checkedItems[item.name];
              return (
                <div
                  key={`${item.name}-${item.category}`}
                  className={`rounded-xl border p-3 transition ${
                    checked
                      ? "border-emerald-400/30 bg-emerald-400/[0.06]"
                      : "border-white/10 bg-white/[0.03]"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      translate="no"
                      aria-label={`Toggle ${item.name}`}
                      onClick={() => setCheckedItems(prev => ({ ...prev, [item.name]: !prev[item.name] }))}
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        checked
                          ? "border-emerald-400 bg-emerald-400 text-zinc-950"
                          : "border-white/25 text-transparent"
                      }`}
                    >
                      {checked ? <Check size={13} /> : <CheckCircle2 size={13} />}
                    </button>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className={`text-xs font-bold ${checked ? "line-through text-zinc-400" : "text-white"}`}>
                          {item.name}
                        </span>
                        <span translate="no" className="text-xs font-semibold text-amber-300">{item.priceRange}</span>
                      </div>
                      {item.placement && (
                        <p className="flex items-center gap-1 text-[11px] text-zinc-400">
                          <MapPin size={11} className="shrink-0 text-amber-400/80" />
                          <span>{item.placement}</span>
                        </p>
                      )}
                      {item.whyItWorks && (
                        <p className="text-[11px] leading-relaxed text-zinc-400">{item.whyItWorks}</p>
                      )}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <a
                          href={amazonSearchUrl(item.searchQuery)}
                          target="_blank"
                          rel={affiliateRel(hasAmazonAffiliate())}
                          onClick={() => trackEvent("affiliate_clicked", { store: "amazon", surface: "video" })}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-400/25 bg-amber-400/10 px-2 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-400/20"
                        >
                          Amazon <ExternalLink size={10} />
                        </a>
                        <a
                          href={ikeaSearchUrl(item.searchQuery)}
                          target="_blank"
                          rel={affiliateRel(false)}
                          onClick={() => trackEvent("affiliate_clicked", { store: "ikea", surface: "video" })}
                          className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/20"
                        >
                          IKEA <ExternalLink size={10} />
                        </a>
                        <a
                          href={googleShopUrl(item.searchQuery)}
                          target="_blank"
                          rel={affiliateRel(false)}
                          onClick={() => trackEvent("affiliate_clicked", { store: "google", surface: "video" })}
                          className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-white/20"
                        >
                          Google Shop <ExternalLink size={10} />
                        </a>
                        {shouldShowCoupang(item.name) && (
                          <a
                            href={coupangSearchUrl(item.name)}
                            target="_blank"
                            rel={affiliateRel(false)}
                            onClick={() => trackEvent("affiliate_clicked", { store: "coupang", surface: "video" })}
                            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/20"
                          >
                            Coupang <ExternalLink size={10} />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {hasAmazonAffiliate() && (
            <p className="text-[10px] text-zinc-500">{AMAZON_DISCLOSURE}</p>
          )}
        </div>
      )}
    </div>
  );
}
