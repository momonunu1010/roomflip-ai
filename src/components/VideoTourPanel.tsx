"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Film, Focus, Loader2, MoveRight, Sun, Upload, Wand2 } from "lucide-react";
import { ApiError, jpeg, postJson, type StudioRequest } from "@/lib/client";
import { getStyleById, ROOM_TYPES, type RoomTypeId } from "@/lib/styles";
import type { Keyframe, Language, TourReport, TourRequest } from "@/lib/pro";

export interface HeroFrame {
  photo: string;
  styleId: string;
  prompt: string;
  roomType: RoomTypeId;
}

interface Props {
  request: StudioRequest;
  initialRoom: RoomTypeId;
  onBalance: (remaining: number) => void;
  onFlip: (hero: HeroFrame) => void;
}

const videoError = "Cannot play this video. Try an MP4 with H.264 video.";
const frameUrl = (frame: Keyframe) => `data:${frame.mimeType};base64,${frame.imageBase64}`;

function waitFor(video: HTMLVideoElement, event: "loadedmetadata" | "seeked" | "loadeddata") {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener("error", fail);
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
      const timestampSec = Number((0.05 + i * (span - 0.1) / 4).toFixed(3));
      video.currentTime = timestampSec;
      await waitFor(video, "seeked");
      if (video.readyState < 2) await waitFor(video, "loadeddata");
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

export function VideoTourPanel({ request, initialRoom, onBalance, onFlip }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const reportRef = useRef<HTMLDivElement>(null);
  const [tour, setTour] = useState<Awaited<ReturnType<typeof extract>>>();
  const [selection, setSelection] = useState<number>();
  const [report, setReport] = useState<TourReport>();
  const [stage, setStage] = useState<"extract" | "analyze">();
  const [error, setError] = useState("");
  const [goal, setGoal] = useState("");
  const [chosenRoom, setRoomType] = useState<RoomTypeId>();
  const roomType = chosenRoom ?? initialRoom;
  const [language, setLanguage] = useState<Language>("en");
  const { busy, beginRequest, endRequest, handleRequestError } = request;
  const hero = selection ?? report?.bestFrameIndex ?? 0;

  useEffect(() => {
    if (navigator.language.startsWith("ko")) setLanguage("ko");
  }, []);

  const choose = async (file?: File) => {
    if (!file || !beginRequest()) return;
    setStage("extract");
    setError("");
    setReport(undefined);
    setTour(undefined);
    setSelection(undefined);
    try {
      setTour(await extract(file));
    } catch (err) {
      setError(handleRequestError(err));
    } finally {
      setStage(undefined);
      endRequest();
    }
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
      if (data.remainingCredits !== undefined) onBalance(data.remainingCredits);
      requestAnimationFrame(() => reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err) {
      setError(handleRequestError(err));
    } finally {
      setStage(undefined);
      endRequest();
    }
  };

  return (
    <div translate="no" className="space-y-4">
      <input
        ref={input} type="file" className="hidden" accept="video/mp4,video/quicktime,video/webm"
        disabled={busy} onChange={e => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <button
        type="button" translate="no" disabled={busy} onClick={() => input.current?.click()}
        className="flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-amber-400/50 bg-amber-400/5 p-5 text-sm font-semibold text-amber-200 hover:bg-amber-400/10 disabled:opacity-60"
      >
        {stage === "extract" ? <Loader2 className="animate-spin" /> : <Upload size={22} />}
        <span translate="no">{stage === "extract" ? "Finding five angles…" : tour ? "Choose another tour" : "Upload a room tour"}</span>
        <span translate="no" className="text-xs font-normal text-zinc-400">Pan slowly for 5–10s · MP4, MOV or WebM · 50 MB max</span>
      </button>
      <p className="text-xs leading-relaxed text-zinc-400">
        Only five stills from the first 10 seconds go to the designer when you analyze. The video and its audio stay on your device.
      </p>

      {tour && (
        <>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span translate="no" className="inline-flex items-center gap-1 font-bold text-amber-300"><Film size={15} /> Keyframe Filmstrip</span>
              <span translate="no" className="text-zinc-400">{report && hero === report.bestFrameIndex ? "Designer’s pick" : "Tap to pick a hero"}</span>
            </div>
            <div className="relative overflow-hidden rounded-2xl bg-black">
              <img className="h-56 w-full object-contain sm:h-72" alt="Selected room angle" src={frameUrl(tour.frames[hero])} />
              <span translate="no" className="absolute bottom-2 left-2 rounded-lg bg-black/75 px-2 py-1 text-xs font-medium text-white">
                {report || selection !== undefined ? "Hero" : "Preview"} · {hero + 1}/5
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {tour.frames.map((frame, i) => (
                <button
                  key={frame.timestampSec} type="button" translate="no" disabled={busy}
                  aria-label={`Select angle ${i + 1}`} aria-pressed={hero === i} onClick={() => setSelection(i)}
                  className={`relative aspect-square overflow-hidden rounded-lg border-2 ${hero === i ? "border-amber-400" : "border-transparent opacity-70"}`}
                >
                  <img alt="" src={frameUrl(frame)} className="size-full object-cover" />
                  <span translate="no" className="absolute inset-x-0 bottom-0 bg-black/70 text-[10px]">{frame.timestampSec.toFixed(1)}s</span>
                  {hero === i && <Check size={15} className="absolute right-0 top-0 rounded-bl-md bg-amber-400 text-black" />}
                </button>
              ))}
            </div>
          </div>

          {!report && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <select aria-label="Room type" disabled={busy} value={roomType} onChange={e => setRoomType(e.target.value as RoomTypeId)}
                  className="min-w-0 rounded-xl border border-white/10 bg-zinc-950 p-3">
                  {ROOM_TYPES.map(rt => <option key={rt.id} value={rt.id}>{rt.label}</option>)}
                </select>
                <select aria-label="Report language" disabled={busy} value={language} onChange={e => setLanguage(e.target.value as Language)}
                  className="rounded-xl border border-white/10 bg-zinc-950 p-3">
                  <option value="en">English</option><option value="ko">한국어</option>
                </select>
              </div>
              <textarea
                aria-label="Tour design goal" rows={2} maxLength={500} disabled={busy} value={goal}
                onChange={e => setGoal(e.target.value)} placeholder="Optional goal, e.g. make space for a work desk under $300"
                className="w-full resize-none rounded-xl border border-white/10 bg-zinc-950 p-3 focus:border-amber-400 focus:outline-none"
              />
              <button type="button" translate="no" disabled={busy} onClick={analyze}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 p-3 text-sm font-bold text-zinc-950 disabled:opacity-60">
                {stage === "analyze" ? <Loader2 size={18} className="animate-spin" /> : <Focus size={18} />}
                <span translate="no">{stage === "analyze" ? "Analyzing room…" : "Analyze 360° Room Tour"}</span>
              </button>
              <p className="text-center text-zinc-400">1 flip for analysis · 1 more for an optional makeover</p>
            </div>
          )}
          {report && (
            <div ref={reportRef} className="scroll-mt-20">
              <Report report={report} />
              <button
                type="button" translate="no" disabled={busy}
                onClick={() => onFlip({ photo: frameUrl(tour.frames[hero]), roomType, styleId: report.recommendedStyleId, prompt: report.customRedesignPrompt })}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-300 to-orange-400 p-3 text-sm font-extrabold text-zinc-950 disabled:opacity-60"
              >
                <Wand2 size={17} /><span translate="no">Use Hero Frame &amp; Flip Room</span>
              </button>
              <p className="mt-2 text-center text-xs text-zinc-400">Angle {hero + 1} · {getStyleById(report.recommendedStyleId).name} · 1 flip</p>
            </div>
          )}
        </>
      )}
      {error && <p role="alert" translate="no" className="rounded-lg bg-red-400/10 p-3 text-xs text-red-200">{error}</p>}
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
