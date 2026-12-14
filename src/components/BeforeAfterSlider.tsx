"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { MoveHorizontal, Play, Square } from "lucide-react";

interface BeforeAfterSliderProps {
  beforeSrc: string;
  afterSrc: string;
  afterLabel: string;
  afterFilter?: string;
  showWatermark?: boolean;
  compact?: boolean;
}

export function BeforeAfterSlider({
  beforeSrc,
  afterSrc,
  afterLabel,
  afterFilter,
  showWatermark = false,
  compact = false,
}: BeforeAfterSliderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(52);
  const [isDragging, setIsDragging] = useState(false);
  const [isAutoSweeping, setIsAutoSweeping] = useState(false);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const raw = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.max(2, Math.min(98, raw)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsAutoSweeping(false);
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  // Auto-sweep mode for clean 7-second TikTok / Reels screen recording
  useEffect(() => {
    if (!isAutoSweeping) return;
    let rafId = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = (now - start) / 1000;
      // Smooth sine sweep between 12% and 88% over 4.2s cycle
      const nextPos = 50 + Math.sin(elapsed * 1.5) * 38;
      setPosition(nextPos);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isAutoSweeping]);

  return (
    <div className="space-y-2.5">
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        role="slider"
        aria-label="Before and After room comparison slider"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(position)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setPosition((p) => Math.max(2, p - 4));
          if (e.key === "ArrowRight") setPosition((p) => Math.min(98, p + 4));
        }}
        className={`relative w-full select-none overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 shadow-2xl touch-none cursor-ew-resize ${
          compact ? "aspect-[4/3]" : "aspect-[4/3] sm:aspect-[16/11]"
        }`}
      >
        {/* AFTER (Right / Full Base Layer) */}
        <img
          src={afterSrc}
          alt={`After room makeover: ${afterLabel}`}
          draggable={false}
          style={afterFilter ? { filter: afterFilter } : undefined}
          className="absolute inset-0 h-full w-full object-cover"
        />

        {/* BEFORE (Left Clipped Layer) */}
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        >
          <img
            src={beforeSrc}
            alt="Original room before makeover"
            draggable={false}
            className="h-full w-full object-cover"
          />
        </div>

        {/* Labels */}
        <div
          translate="no"
          className="pointer-events-none absolute top-3 left-3 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-zinc-200 backdrop-blur-md border border-white/10"
        >
          BEFORE
        </div>
        <div
          translate="no"
          className="pointer-events-none absolute top-3 right-3 rounded-full bg-amber-400/90 px-2.5 py-1 text-[11px] font-bold tracking-wide text-zinc-950 shadow-md"
        >
          {afterLabel.toUpperCase()}
        </div>

        {/* Optional Free-Tier Watermark */}
        {showWatermark && (
          <div className="pointer-events-none absolute bottom-3 right-3 rounded-lg bg-black/60 px-2.5 py-1 text-[11px] font-semibold tracking-wider text-white/80 backdrop-blur-sm border border-white/15">
            RoomFlip AI • Free Preview
          </div>
        )}

        {/* Divider Line + Handle */}
        <div
          className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white/95 shadow-[0_0_16px_rgba(0,0,0,0.85)]"
          style={{ left: `${position}%` }}
        >
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-zinc-950/90 text-white shadow-xl backdrop-blur-md">
            <MoveHorizontal className="h-4 w-4" />
          </div>
        </div>
      </div>

      {/* Bottom Controls Row (Drag hint + Viral Auto-Sweep Recording Mode) */}
      <div className="flex items-center justify-between px-1 text-xs text-zinc-400">
        <span>Drag slider to compare</span>
        <button
          type="button"
          translate="no"
          onClick={() => setIsAutoSweeping((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition ${
            isAutoSweeping
              ? "bg-amber-400 text-zinc-950"
              : "bg-white/5 text-zinc-300 hover:bg-white/10 border border-white/10"
          }`}
        >
          {isAutoSweeping ? (
            <span key="stop" className="inline-flex items-center gap-1.5">
              <Square className="h-3 w-3 fill-current" />
              <span>Stop Sweep</span>
            </span>
          ) : (
            <span key="play" className="inline-flex items-center gap-1.5">
              <Play className="h-3 w-3 fill-current" />
              <span>Auto-Sweep (Reels Mode)</span>
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
