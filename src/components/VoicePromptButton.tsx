"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { ApiError, postJson, type StudioRequest } from "@/lib/client";
import type { VoiceRequest, VoiceResult } from "@/lib/pro";
import type { RoomTypeId } from "@/lib/styles";

interface Props {
  context: VoiceRequest["context"];
  roomType: RoomTypeId;
  request: StudioRequest;
  onInstruction: (instruction: string) => void;
}

const MAX_AUDIO = 1.5 * 1024 * 1024;
const formats = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
const stopTracks = (stream?: MediaStream) => stream?.getTracks().forEach(track => track.stop());

const sampleRate = 16_000;

async function prepareAudio(original: Blob) {
  let context: AudioContext | undefined;
  let mono: AudioBuffer;
  try {
    context = new AudioContext();
    const decoded = await context.decodeAudioData(await original.arrayBuffer());
    // Web Audio mixes all channels and resamples. Cap late recorder events at 20s.
    const frames = Math.min(20 * sampleRate, Math.ceil(decoded.duration * sampleRate));
    const offline = new OfflineAudioContext(1, frames, sampleRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    mono = await offline.startRendering();
  } catch {
    // Some browsers can record a container they cannot decode.
    return original;
  } finally {
    void context?.close().catch(() => undefined);
  }

  const samples = mono.getChannelData(0);
  const bytes = samples.length * 2;
  const wav = new DataView(new ArrayBuffer(44 + bytes));
  const tag = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) wav.setUint8(offset + i, value.charCodeAt(i));
  };
  tag(0, "RIFF");
  wav.setUint32(4, 36 + bytes, true);
  tag(8, "WAVEfmt ");
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true); // PCM
  wav.setUint16(22, 1, true); // mono
  wav.setUint32(24, sampleRate, true);
  wav.setUint32(28, sampleRate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  tag(36, "data");
  wav.setUint32(40, bytes, true);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    wav.setInt16(44 + i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return new Blob([wav.buffer], { type: "audio/wav" });
}

function encode(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new ApiError("Cannot read this recording. Try again."));
    reader.readAsDataURL(blob);
  });
}

// Place in a grid beside the text input. Status and transcript occupy the next row.
export function VoicePromptButton({ context, roomType, request, onInstruction }: Props) {
  const [stage, setStage] = useState<"ready" | "permission" | "recording" | "sending">("ready");
  const [seconds, setSeconds] = useState(0);
  const [hint, setHint] = useState("");
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const cleanup = useRef<(() => void) | undefined>(undefined);
  const recording = stage === "recording";

  useEffect(() => () => cleanup.current?.(), []);
  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(""), 9000);
    return () => clearTimeout(timer);
  }, [hint]);

  const stop = () => {
    const active = recorder.current;
    if (active?.state === "recording") {
      active.stop();
      stopTracks(active.stream);
    }
  };

  const start = async () => {
    setError("");
    setHint("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice needs a supported browser and a secure connection. You can still type.");
      return;
    }
    if (!request.beginRequest()) return;
    let stream: MediaStream | undefined;
    let interval: number | undefined;
    let timer: number | undefined;
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      window.clearInterval(interval);
      window.clearTimeout(timer);
      const active = recorder.current;
      if (active) {
        active.onstop = active.onerror = active.ondataavailable = null;
        if (active.state === "recording") active.stop();
      }
      stopTracks(stream);
      recorder.current = null;
      cleanup.current = undefined;
      request.endRequest();
    };
    cleanup.current = dispose;
    const finish = (message = "") => {
      if (disposed) return;
      dispose();
      setStage("ready");
      setError(message);
    };

    setStage("permission");
    try {
      const mimeType = formats.find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) return finish("Recording is unavailable here. Try a different browser or type your idea.");
      timer = window.setTimeout(() => finish("Microphone permission timed out. Tap the mic to try again."), 20_000);
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (disposed) return stopTracks(stream);
      window.clearTimeout(timer);
      const active = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
      recorder.current = active;
      const chunks: Blob[] = [];
      let size = 0;
      active.ondataavailable = event => {
        size += event.data.size;
        if (size > MAX_AUDIO) return finish("Recording exceeds 1.5 MB. Try a shorter message.");
        chunks.push(event.data);
      };
      active.onerror = () => finish("Recording stopped unexpectedly. Try again or type your idea.");
      active.onstop = async () => {
        window.clearInterval(interval);
        window.clearTimeout(timer);
        stopTracks(stream);
        if (!size) return finish("No audio captured. Please try again.");
        setStage("sending");
        const recordedType = (active.mimeType || mimeType).split(";")[0].toLowerCase();
        try {
          const audio = await prepareAudio(new Blob(chunks, { type: recordedType }));
          if (disposed) return;
          const audioMimeType = audio.type;
          const audioBase64 = await encode(audio);
          if (disposed) return;
          const payload: VoiceRequest = {
            mode: "voice", audioMimeType, audioBase64, roomType, context,
            language: navigator.language.startsWith("ko") ? "ko" : "en",
          };
          const data = await postJson<VoiceResult>("/api/pro-consult", payload);
          if (disposed) return;
          onInstruction(data.refinedInstruction);
          setHint(data.transcript);
          finish();
        } catch (err) {
          if (!disposed) finish(request.handleRequestError(err));
        }
      };
      active.start(500);
      const started = Date.now();
      setSeconds(0);
      setStage("recording");
      interval = window.setInterval(() => setSeconds(Math.min(20, Math.floor((Date.now() - started) / 1000))), 250);
      timer = window.setTimeout(stop, 20_000);
    } catch (err) {
      finish(err instanceof DOMException && err.name === "NotAllowedError"
        ? "Microphone access denied. Allow it in browser settings or type your idea."
        : "Cannot start the microphone. Check your input device or type your idea.");
    }
  };

  const pending = stage === "permission" || stage === "sending";
  return (
    <>
      <button
        type="button" translate="no" aria-label={recording ? "Stop recording" : "Dictate design instructions"}
        title={recording ? "Stop recording" : "Voice designer · 20s max"}
        disabled={request.busy && !recording}
        onClick={recording ? stop : start}
        className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl border disabled:opacity-50 ${
          recording ? "border-red-400/60 bg-red-400/20 text-red-300" : "border-amber-400/25 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20"
        }`}
      >
        {recording ? <Square size={16} fill="currentColor" /> : pending ? <Loader2 size={18} className="animate-spin" /> : <Mic size={18} />}
      </button>
      {(recording || pending || error || hint) && (
        <span
          translate="no" role={error ? "alert" : "status"}
          className={`col-span-full row-start-2 break-words text-xs ${error ? "text-red-300" : recording ? "text-amber-200" : "text-zinc-400"}`}
        >
          {error || (recording ? `0:${String(seconds).padStart(2, "0")} / 0:20 · Tap stop to transcribe`
            : stage === "permission" ? "Waiting for microphone permission…"
            : stage === "sending" ? "Transcribing…" : `Heard “${hint}”`)}
        </span>
      )}
    </>
  );
}
