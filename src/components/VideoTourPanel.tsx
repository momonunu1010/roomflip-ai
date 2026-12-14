"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check, Film, Focus, Loader2, MessageSquareText, MoveRight, Sparkles, Sun, Upload, Wand2,
} from "lucide-react";
import { ApiError, compressPhoto, jpeg, postJson, type StudioRequest } from "@/lib/client";
import { trackEvent } from "@/lib/analytics";
import { getStyleById, ROOM_STYLES, ROOM_TYPES, type RoomTypeId } from "@/lib/styles";
import type {
  Keyframe, Language, TourReport, TourRequest, VideoAfterAngle, VideoAfterAngleResponse,
  VideoAfterStartResponse,
} from "@/lib/pro";
import { VoicePromptButton } from "./VoicePromptButton";
import { VideoAfterPlayer, type VideoAfterTourData } from "./VideoAfterPlayer";

export interface HeroFrame {
  photo: string;
  styleId: string;
  prompt: string;
  roomType: RoomTypeId;
}

interface Props {
  request: StudioRequest;
  initialRoom: RoomTypeId;
  hasPaidPack: boolean;
  onBalance: (remaining: number, paid?: boolean) => void;
  onFlip: (hero: HeroFrame) => void;
}

const videoError = "Cannot play this video. Try an MP4 with H.264 video.";
const frameUrl = (frame: Keyframe) => `data:${frame.mimeType};base64,${frame.imageBase64}`;

const TOUR_IDEA_CHIPS = [
  "따뜻한 우드톤과 간접조명이 있는 성수동 카페 감성",
  "Cozy Japandi with warm oak, linen & soft floor lamps",
  "깔끔한 화이트 미니멀 데스크 & 호텔식 침구",
  "Modern boutique hotel with warm mood lighting",
];

function waitFor(video: HTMLVideoElement, event: "loadedmetadata" | "seeked" | "loadeddata") {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener(event, fail);
    };
    const ready = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new ApiError(videoError)); };
    const timer = window.setTimeout(fail, 8000);
    video.addEventListener(event, ready);
    video.addEventListener("error", fail);
  });
}

function blankFrame(video: HTMLVideoElement) {
  const sample = document.createElement("canvas");
  sample.width = sample.height = 16;
  const ctx = sample.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new ApiError(videoError);
  ctx.drawImage(video, 0, 0, 16, 16);
  const pixels = ctx.getImageData(0, 0, 16, 16).data;
  let luminance = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    luminance += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
  }
  return luminance / 256 < 3;
}

async function extract(file: File) {
  if (!["video/mp4", "video/quicktime", "video/webm"].includes(file.type) || file.size > 50 * 1024 * 1024) {
    throw new ApiError("Choose an MP4, MOV or WebM video up to 50 MB.");
  }
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  try {
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    await waitFor(video, "loadedmetadata");
    // Chrome may omit the duration of MediaRecorder WebM until it seeks to the end.
    if (video.duration === Infinity) {
      video.currentTime = 1e7;
      await waitFor(video, "seeked");
    }
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration < 1 || duration > 30) {
      throw new ApiError("Choose a 1–30 second tour. A slow 5–10 second pan works best.");
    }
    // A muted playback kick starts the decoder on iOS Safari. Autoplay may still be blocked.
    let playTimer: number | undefined;
    try {
      await Promise.race([
        video.play().catch(() => {}),
        new Promise<void>(resolve => { playTimer = window.setTimeout(resolve, 1500); }),
      ]);
    } catch {
      // Seeking can still work without playback.
    } finally {
      window.clearTimeout(playTimer);
      video.pause();
    }
    const frames: Keyframe[] = [];
    const span = Math.min(duration, 10);
    // Stay inside the playable timeline on devices that cannot seek to the last frame.
    for (let i = 0; i < 5; i++) {
      let timestampSec = Number((0.05 + i * (span - 0.1) / 4).toFixed(3));
      video.currentTime = timestampSec;
      await waitFor(video, "seeked");
      if (video.readyState < 2) await waitFor(video, "loadeddata");
      // Retry slightly later if the very first frame is a black fade-in
      if (blankFrame(video) && i === 0 && span > 0.6) {
        timestampSec = Number(Math.min(0.35, span * 0.12).toFixed(3));
        video.currentTime = timestampSec;
        await waitFor(video, "seeked");
        if (video.readyState < 2) await waitFor(video, "loadeddata");
      }
      if (blankFrame(video)) throw new ApiError("A frame came out black. Try a brighter tour or export it as MP4.");
      const dataUrl = jpeg(video, video.videoWidth, video.videoHeight, 960, 0.78, 235_000);
      frames.push({ timestampSec, imageBase64: dataUrl.split(",")[1], mimeType: "image/jpeg" });
    }
    return { frames, duration };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export function VideoTourPanel({ request, initialRoom, hasPaidPack, onBalance, onFlip }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const reportRef = useRef<HTMLDivElement>(null);
  const afterRef = useRef<HTMLDivElement>(null);
  const goalInputRef = useRef<HTMLTextAreaElement>(null);

  const [tour, setTour] = useState<Awaited<ReturnType<typeof extract>>>();
  const [selectedAngles, setSelectedAngles] = useState<number[]>([0, 2, 4]);
  const [previewIdx, setPreviewIdx] = useState<number>(0);
  const [report, setReport] = useState<TourReport>();
  const [afterTour, setAfterTour] = useState<VideoAfterTourData>();
  const [stage, setStage] = useState<"extract" | "analyze" | "render-anchor" | "render-angles">();
  const [renderStatus, setRenderStatus] = useState("");
  const [error, setError] = useState("");

  const [selectedStyleId, setSelectedStyleId] = useState<string>("japandi");
  const [goal, setGoal] = useState("");
  const [chosenRoom, setRoomType] = useState<RoomTypeId>();
  const roomType = chosenRoom ?? initialRoom;
  const [language, setLanguage] = useState<Language>("en");

  const { busy, beginRequest, endRequest, handleRequestError } = request;
  const isCustomMode = selectedStyleId === "custom";
  const hero = report ? report.bestFrameIndex : previewIdx;

  useEffect(() => {
    if (navigator.language.startsWith("ko")) setLanguage("ko");
  }, []);

  const choose = async (file?: File) => {
    if (!file || !beginRequest()) return;
    setStage("extract");
    setError("");
    setReport(undefined);
    setAfterTour(undefined);
    setTour(undefined);
    setSelectedAngles([0, 2, 4]);
    setPreviewIdx(0);
    try {
      setTour(await extract(file));
    } catch (err) {
      setError(handleRequestError(err));
    } finally {
      setStage(undefined);
      endRequest();
    }
  };

  const toggleAngle = (idx: number) => {
    setPreviewIdx(idx);
    setSelectedAngles(prev => {
      if (prev.includes(idx)) {
        if (prev.length <= 2) return prev; // Keep at least 2 angles for a tour
        return prev.filter(i => i !== idx);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), idx].sort((a, b) => a - b);
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const analyze = async () => {
    if (!tour || !beginRequest()) return;
    setStage("analyze");
    setError("");
    try {
      const payload: TourRequest = {
        mode: "video-tour", frames: tour.frames, videoDurationSec: tour.duration,
        userGoal: goal.trim(), roomType, language,
      };
      const data = await postJson<TourReport>("/api/pro-consult", payload, 1_200_000);
      setRoomType(roomType);
      setReport(data);
      setPreviewIdx(data.bestFrameIndex);
      if (data.remainingCredits !== undefined) onBalance(data.remainingCredits);
      trackEvent("video_tour_completed", { tier: hasPaidPack ? "paid" : "free" });
      requestAnimationFrame(() => reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err) {
      setError(handleRequestError(err));
    } finally {
      setStage(undefined);
      endRequest();
    }
  };

  const generateAfterTour = async (override?: { styleId: string; prompt: string }) => {
    if (!tour) return;
    const styleId = override?.styleId ?? selectedStyleId;
    const trimmedGoal = (override?.prompt ?? goal).trim();
    if (styleId === "custom" && !trimmedGoal) {
      setError("원하는 공간 특징이나 스타일을 먼저 입력(또는 음성 녹음)해 주세요.");
      goalInputRef.current?.focus();
      return;
    }
    if (!beginRequest()) return;

    const orderedIndices = [...selectedAngles].sort((a, b) => a - b).slice(0, 3);
    const activeFrames = orderedIndices.map(i => tour.frames[i]).filter(Boolean);
    if (activeFrames.length < 2) {
      endRequest();
      setError("Select at least 2 angles from your video.");
      return;
    }

    setStage("render-anchor");
    setRenderStatus(`Angle 1/${activeFrames.length} 메인 앵글 리디자인 및 쇼핑 목록 분석 중…`);
    setError("");
    setAfterTour(undefined);

    try {
      const startData = await postJson<VideoAfterStartResponse>(
        "/api/video-after",
        {
          action: "start",
          frame: activeFrames[0],
          roomType,
          styleId,
          customPrompt: trimmedGoal,
          totalAngles: activeFrames.length,
        },
        2_400_000,
      );

      onBalance(startData.remainingCredits, true);

      const anchorAngle: VideoAfterAngle = {
        index: 0,
        timestampSec: startData.angle.timestampSec,
        beforeImageUrl: frameUrl(activeFrames[0]),
        afterImageUrl: startData.angle.afterImageUrl,
        designerNote: startData.angle.designerNote,
      };

      const initialTour: VideoAfterTourData = {
        styleId: startData.styleId,
        styleLabel: startData.styleLabel,
        angles: [anchorAngle],
        shoppingItems: startData.shoppingItems,
        estimatedBudget: startData.estimatedBudget,
        budgetTip: startData.budgetTip,
        analyzedFromImage: startData.analyzedFromImage,
        palette: startData.palette,
      };
      setAfterTour(initialTour);
      requestAnimationFrame(() => afterRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));

      // Compress Angle 0 After image to lightweight JPEG reference for visual consistency
      setStage("render-angles");
      setRenderStatus(
        `Angle 1/${activeFrames.length} 완료! 나머지 ${activeFrames.length - 1}개 각도를 동일 스타일로 변환 중…`,
      );

      const refDataUrl = await compressPhoto(startData.angle.afterImageUrl);
      const refBase64 = refDataUrl.split(",")[1];
      const refMimeType = "image/jpeg";

      const followupFrames = activeFrames.slice(1);
      const settled = await Promise.allSettled(
        followupFrames.map((frame, offset) =>
          postJson<VideoAfterAngleResponse>(
            "/api/video-after",
            {
              action: "angle",
              tourToken: startData.tourToken,
              angleIndex: offset + 1,
              frame,
              referenceImageBase64: refBase64,
              referenceMimeType: refMimeType,
            },
            2_800_000,
          ).then(res => ({
            index: res.angle.index,
            timestampSec: res.angle.timestampSec,
            beforeImageUrl: frameUrl(frame),
            afterImageUrl: res.angle.afterImageUrl,
            designerNote: res.angle.designerNote,
          }))
        )
      );

      const completedAngles: VideoAfterAngle[] = [anchorAngle];
      let failedCount = 0;
      for (const item of settled) {
        if (item.status === "fulfilled") completedAngles.push(item.value);
        else failedCount++;
      }
      completedAngles.sort((a, b) => a.index - b.index);

      if (failedCount > 0) {
        // Re-sync credit balance since the server automatically refunded 1 credit on partial failure
        fetch("/api/redeem", { cache: "no-store" })
          .then(r => r.ok ? r.json() : null)
          .then(status => {
            if (status && typeof status.credits === "number") {
              onBalance(status.hasPass ? status.credits : status.freeRemaining, status.hasPass);
            }
          })
          .catch(() => {});
      }

      setAfterTour({
        ...initialTour,
        angles: completedAngles,
        partialWarning:
          failedCount > 0
            ? `${failedCount}개 추가 각도 변환이 일시적으로 지연되어 1크레딧을 자동 환불해 드렸습니다. 완료된 ${completedAngles.length}개 각도는 바로 감상·다운로드하실 수 있습니다.`
            : undefined,
      });
      trackEvent("video_after_completed", { angles: completedAngles.length });
    } catch (err) {
      setError(handleRequestError(err));
    } finally {
      setStage(undefined);
      setRenderStatus("");
      endRequest();
    }
  };

  return (
    <div translate="no" className="space-y-5">
      <input
        ref={input} type="file" className="hidden" accept="video/mp4,video/quicktime,video/webm"
        disabled={busy} onChange={e => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {/* Step 1: Upload Video */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span translate="no" className="text-xs font-bold uppercase tracking-wider text-amber-400">
            Step 1 • Your Room Video
          </span>
          <span translate="no" className="text-[11px] text-zinc-400">
            1–30s · MP4 / MOV / WebM
          </span>
        </div>
        <button
          type="button" translate="no" disabled={busy} onClick={() => input.current?.click()}
          className="flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-amber-400/50 bg-amber-400/5 p-5 text-sm font-semibold text-amber-200 hover:bg-amber-400/10 disabled:opacity-60"
        >
          {stage === "extract" ? <Loader2 className="animate-spin" /> : <Upload size={22} />}
          <span translate="no">
            {stage === "extract"
              ? "Extracting room angles…"
              : tour
                ? "Upload another room video"
                : "Upload a room tour video"}
          </span>
          <span translate="no" className="text-xs font-normal text-zinc-400">
            Pan slowly across your room for 5–10s · Max 50 MB
          </span>
        </button>
        <p className="text-xs leading-relaxed text-zinc-400">
          Your video stays on your device — we extract 3 key angles to build a style-consistent Before → After tour video &amp; shopping list.
        </p>
      </div>

      {tour && (
        <>
          {/* Angle Picker Filmstrip */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span translate="no" className="inline-flex items-center gap-1 font-bold text-amber-300">
                <Film size={15} /> Tour Angles ({selectedAngles.length}/3 selected)
              </span>
              <span translate="no" className="text-zinc-400">
                Tap frames to include in After video
              </span>
            </div>
            <div className="relative overflow-hidden rounded-2xl bg-black">
              <img
                className="h-52 w-full object-contain sm:h-64"
                alt="Selected room angle preview"
                src={frameUrl(tour.frames[previewIdx])}
              />
              <span translate="no" className="absolute bottom-2 left-2 rounded-lg bg-black/75 px-2 py-1 text-xs font-medium text-white">
                Angle {previewIdx + 1}/5 · {tour.frames[previewIdx].timestampSec.toFixed(1)}s
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {tour.frames.map((frame, i) => {
                const order = selectedAngles.indexOf(i);
                const selected = order !== -1;
                return (
                  <button
                    key={frame.timestampSec}
                    type="button"
                    translate="no"
                    disabled={busy}
                    aria-label={`Toggle angle ${i + 1}`}
                    aria-pressed={selected}
                    onClick={() => toggleAngle(i)}
                    className={`relative aspect-square overflow-hidden rounded-lg border-2 transition ${
                      selected ? "border-amber-400" : "border-transparent opacity-55 hover:opacity-85"
                    }`}
                  >
                    <img alt="" src={frameUrl(frame)} className="size-full object-cover" />
                    <span translate="no" className="absolute inset-x-0 bottom-0 bg-black/75 text-[10px]">
                      {frame.timestampSec.toFixed(1)}s
                    </span>
                    {selected && (
                      <span
                        translate="no"
                        className="absolute right-0 top-0 inline-flex items-center gap-0.5 rounded-bl-md bg-amber-400 px-1 py-0.5 text-[10px] font-extrabold text-zinc-950"
                      >
                        #{order + 1}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Room Type & Language */}
          <div className="space-y-2">
            <span translate="no" className="text-xs font-bold uppercase tracking-wider text-amber-400">
              Step 2 • Room Type &amp; Style
            </span>
            <div className="grid grid-cols-[1fr_auto] gap-2 text-xs">
              <select
                aria-label="Room type"
                disabled={busy}
                value={roomType}
                onChange={e => setRoomType(e.target.value as RoomTypeId)}
                className="min-w-0 rounded-xl border border-white/10 bg-zinc-950 p-3 text-white"
              >
                {ROOM_TYPES.map(rt => <option key={rt.id} value={rt.id}>{rt.label}</option>)}
              </select>
              <select
                aria-label="Language"
                disabled={busy}
                value={language}
                onChange={e => setLanguage(e.target.value as Language)}
                className="rounded-xl border border-white/10 bg-zinc-950 p-3 text-white"
              >
                <option value="en">English</option>
                <option value="ko">한국어</option>
              </select>
            </div>
          </div>

          {/* Style Preset Grid + Custom Concept Option */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {ROOM_STYLES.map(style => {
                const active = selectedStyleId === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    translate="no"
                    disabled={busy}
                    onClick={() => setSelectedStyleId(style.id)}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                      active
                        ? "border-amber-400 bg-amber-400/15 text-amber-100"
                        : "border-white/10 bg-zinc-950/70 text-zinc-300 hover:bg-white/5"
                    }`}
                  >
                    <span translate="no" className="truncate">{style.shortName}</span>
                    {active && <Check size={14} className="shrink-0 text-amber-300" />}
                  </button>
                );
              })}
              <button
                type="button"
                translate="no"
                disabled={busy}
                onClick={() => {
                  setSelectedStyleId("custom");
                  requestAnimationFrame(() => goalInputRef.current?.focus());
                }}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                  isCustomMode
                    ? "border-amber-400 bg-amber-400/15 text-amber-100"
                    : "border-white/10 bg-zinc-950/70 text-zinc-300 hover:bg-white/5"
                }`}
              >
                <span translate="no" className="inline-flex items-center gap-1 truncate">
                  <MessageSquareText size={13} className="text-amber-300" /> Custom Prompt
                </span>
                {isCustomMode && <Check size={14} className="shrink-0 text-amber-300" />}
              </button>
            </div>

            {/* Desired Space Characteristics Input + Voice Button */}
            <div className="space-y-2 rounded-2xl border border-white/10 bg-zinc-950/80 p-3">
              <label htmlFor="video-tour-goal" className="block text-xs font-semibold text-zinc-200">
                {isCustomMode
                  ? "Describe your dream space (Required)"
                  : "Space characteristics & special requests (Optional)"}
              </label>
              <div className="grid grid-cols-[1fr_auto] items-start gap-2">
                <textarea
                  id="video-tour-goal"
                  ref={goalInputRef}
                  rows={2}
                  maxLength={500}
                  disabled={busy}
                  value={goal}
                  onChange={e => setGoal(e.target.value)}
                  placeholder="예: 따뜻한 우드톤과 간접조명이 있는 아늑한 서재 느낌, 책상 공간 확보 / e.g. Cozy Seoul cafe vibe with warm oak & plants"
                  className="w-full resize-none rounded-xl border border-white/10 bg-black/50 p-3 text-xs text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
                />
                <VoicePromptButton
                  request={request}
                  context="concept"
                  roomType={roomType}
                  onInstruction={instruction => {
                    setGoal(instruction);
                    setSelectedStyleId("custom");
                  }}
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                {TOUR_IDEA_CHIPS.map(chip => (
                  <button
                    key={chip}
                    type="button"
                    translate="no"
                    disabled={busy}
                    onClick={() => {
                      setGoal(chip);
                      setSelectedStyleId("custom");
                    }}
                    className="shrink-0 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10"
                  >
                    <span translate="no">{chip}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Primary CTA: Generate Multi-Angle After Video Tour */}
          <div className="space-y-2.5">
            <button
              type="button"
              translate="no"
              disabled={busy}
              onClick={() => void generateAfterTour()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 p-3.5 text-sm font-extrabold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:brightness-105 disabled:opacity-60"
            >
              {stage === "render-anchor" || stage === "render-angles" ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <Sparkles size={18} />
              )}
              <span translate="no">
                {stage === "render-anchor"
                  ? "Redesigning Angle 1/3…"
                  : stage === "render-angles"
                    ? "Matching Angles 2 & 3…"
                    : `Generate ${selectedAngles.length}-Angle After Video Tour (2 Credits)`}
              </span>
            </button>

            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span translate="no">Paid pass · 2 credits for {selectedAngles.length} style-matched angles + downloadable video</span>
              <button
                type="button"
                translate="no"
                disabled={busy}
                onClick={() => void analyze()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-50"
              >
                {stage === "analyze" ? <Loader2 size={13} className="animate-spin" /> : <Focus size={13} />}
                <span translate="no">{stage === "analyze" ? "Analyzing…" : "360° Diagnosis (1 Flip)"}</span>
              </button>
            </div>
          </div>

          {/* Multi-Angle After Video Tour Player */}
          {afterTour && (
            <div ref={afterRef} className="scroll-mt-20">
              <VideoAfterPlayer
                tour={afterTour}
                isRenderingMore={stage === "render-angles"}
                progressText={renderStatus}
              />
            </div>
          )}

          {/* Optional Spatial Diagnosis Report */}
          {report && (
            <div ref={reportRef} className="scroll-mt-20 space-y-3">
              <Report report={report} />
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  translate="no"
                  disabled={busy}
                  onClick={() => {
                    setSelectedStyleId(report.recommendedStyleId);
                    setGoal(report.customRedesignPrompt);
                    void generateAfterTour({
                      styleId: report.recommendedStyleId,
                      prompt: report.customRedesignPrompt,
                    });
                  }}
                  className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-300 to-orange-400 p-3 text-xs font-extrabold text-zinc-950 disabled:opacity-60"
                >
                  <Sparkles size={15} />
                  <span translate="no">Generate {selectedAngles.length}-Angle After Tour (2 Credits)</span>
                </button>
                <button
                  type="button"
                  translate="no"
                  disabled={busy}
                  onClick={() =>
                    onFlip({
                      photo: frameUrl(tour.frames[hero]),
                      roomType,
                      styleId: report.recommendedStyleId,
                      prompt: report.customRedesignPrompt,
                    })
                  }
                  className="flex items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-xs font-bold text-amber-200 hover:bg-amber-400/20 disabled:opacity-60"
                >
                  <Wand2 size={15} />
                  <span translate="no">Single Hero Photo Flip (1 Flip)</span>
                </button>
              </div>
              <p className="text-center text-xs text-zinc-400">
                Recommended: {getStyleById(report.recommendedStyleId).name} · Hero Angle #{hero + 1}
              </p>
            </div>
          )}
        </>
      )}

      {error && (
        <p role="alert" translate="no" className="rounded-lg bg-red-400/10 p-3 text-xs text-red-200">
          {error}
        </p>
      )}
    </div>
  );
}

function Report({ report }: { report: TourReport }) {
  const { spatialDiagnosis: diagnosis, budgetPlan: budget } = report;
  return (
    <article translate="no" className="space-y-4 rounded-2xl border border-white/10 bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-300 [overflow-wrap:anywhere] sm:p-5 sm:text-sm">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-bold leading-tight text-white">Spatial Diagnosis Report</h3>
        <div className="shrink-0 rounded-xl border border-emerald-300/25 bg-emerald-400/10 px-3 py-2 text-center text-emerald-300">
          <span translate="no" className="block text-[10px] uppercase tracking-wider">Flow score</span>
          <span translate="no" className="text-xl font-bold">{diagnosis.flowScore}<small className="text-xs"> / 100</small></span>
        </div>
      </div>
      <p>{report.summary}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {([
          [Sun, "Lighting", diagnosis.lighting],
          [Focus, "Focal point", diagnosis.focalPointAdvice],
        ] as const).map(([Icon, title, detail]) => (
          <div key={title} className="rounded-xl bg-white/5 p-3">
            <h4 className="mb-1 flex items-center gap-2 font-bold text-amber-200"><Icon size={16} />{title}</h4>
            <p>{detail}</p>
          </div>
        ))}
      </div>
      <div>
        <h4 className="mb-1 font-bold text-white">Layout bottlenecks</h4>
        <ul className="list-disc space-y-1 pl-4 marker:text-amber-400">
          {diagnosis.layoutBottlenecks.map((issue, i) => <li key={i}>{issue}</li>)}
        </ul>
        {!diagnosis.layoutBottlenecks.length && <p>No obvious obstructions in these views.</p>}
      </div>
      <div className="space-y-2 border-t border-white/10 pt-3">
        <h4 className="font-bold text-white">Furniture placement upgrades</h4>
        {report.furnitureUpgrades.map((item, i) => (
          <div key={i} className="rounded-xl border border-white/10 p-3">
            <div className="flex flex-wrap justify-between gap-1 font-semibold text-white">
              <span translate="no">{item.area}</span><span translate="no" className="text-amber-300">{item.estimatedBudgetUsd}</span>
            </div>
            <p className="text-zinc-400">{item.currentIssue}</p>
            <p className="mt-1 flex gap-2"><MoveRight className="mt-0.5 shrink-0 text-amber-300" size={15} />{item.recommendation}</p>
          </div>
        ))}
      </div>
      <div>
        <h4 className="mb-2 font-bold text-white">Budget plan · USD</h4>
        <div className="grid grid-cols-3 gap-1.5">
          {[["Starter", budget.starterUsd], ["Balanced", budget.balancedUsd], ["Luxury", budget.luxuryUsd]].map(([title, price]) => (
            <div key={title} className="rounded-xl bg-white/5 px-1 py-2 text-center">
              <span translate="no" className="block text-[11px] text-zinc-400">{title}</span>
              <span translate="no" className="font-bold text-white">{price}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="rounded-xl bg-amber-400/10 p-3 text-amber-100">
        <h4 className="font-bold text-amber-300">Top priority</h4>
        <p>{budget.topPriorityAction}</p>
      </div>
    </article>
  );
}
