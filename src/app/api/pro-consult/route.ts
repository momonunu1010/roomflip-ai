import { NextRequest, NextResponse } from "next/server";
import { checkAndConsumeQuota, refundQuota, type Quota } from "@/lib/guard";
import type { TourRequest, VoiceRequest } from "@/lib/pro";
import { consult } from "@/lib/pro-engine";
import {
  decodeMedia, errorResponse, image, InputError, object, promptText, readJson, room,
} from "@/lib/validation";

export const maxDuration = 60;

const audioHeaders: Record<string, (bytes: Buffer) => boolean> = {
  "audio/webm": b => b.subarray(0, 4).toString("hex") === "1a45dfa3",
  "audio/mp4": b => b.toString("latin1", 4, 8) === "ftyp",
  "audio/mpeg": b => b.toString("latin1", 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  "audio/wav": b => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WAVE",
  "audio/ogg": b => b.toString("latin1", 0, 4) === "OggS",
};

function only(body: Record<string, unknown>, fields: string[]) {
  if (Object.keys(body).some(key => !fields.includes(key))) throw new InputError();
}

function validate(body: Record<string, unknown>): TourRequest | VoiceRequest {
  const { mode, language, videoDurationSec, audioMimeType, context } = body;
  if (language !== "ko" && language !== "en") throw new InputError();
  const roomType = room(body.roomType);
  const shared = ["mode", "language", "roomType"];
  if (mode === "voice") {
    only(body, [...shared, "audioBase64", "audioMimeType", "context"]);
    if (context !== "concept" && context !== "refine") throw new InputError();
    if (typeof audioMimeType !== "string" || !Object.hasOwn(audioHeaders, audioMimeType)) {
      throw new InputError("Unsupported recording format.");
    }
    const { data, bytes } = decodeMedia(body.audioBase64, audioMimeType, 1.5 * 1024 * 1024);
    if (!audioHeaders[audioMimeType](bytes)) throw new InputError("Invalid audio recording.");
    return { mode, language, roomType, context, audioBase64: data, audioMimeType };
  }

  only(body, [...shared, "frames", "videoDurationSec", "userGoal"]);
  if (mode !== "video-tour" || !Array.isArray(body.frames) || body.frames.length < 2 ||
      body.frames.length > 6 || body.roomType === undefined) throw new InputError();
  if (videoDurationSec !== undefined && (typeof videoDurationSec !== "number" ||
      !Number.isFinite(videoDurationSec) || videoDurationSec < 1 || videoDurationSec > 30)) {
    throw new InputError("Tours must be between 1 and 30 seconds.");
  }

  let remaining = 3 * 1024 * 1024;
  let previous = -1;
  const frames = body.frames.map(value => {
    const frame = object(value);
    only(frame, ["timestampSec", "imageBase64", "mimeType"]);
    const { timestampSec } = frame;
    if (typeof timestampSec !== "number" || !Number.isFinite(timestampSec) || timestampSec < 0 ||
        timestampSec <= previous || timestampSec > (videoDurationSec ?? 30)) {
      throw new InputError("Choose frames in chronological order.");
    }
    const photo = image(frame.imageBase64, frame.mimeType, remaining);
    remaining -= photo.size;
    previous = timestampSec;
    return { timestampSec, imageBase64: photo.data, mimeType: photo.mimeType };
  });
  return { mode, language, roomType, frames, videoDurationSec, userGoal: promptText(body.userGoal) };
}

export async function POST(req: NextRequest) {
  // Leave 5s for concurrent store refunds even when both engines time out.
  const deadline = AbortSignal.timeout(54_000);
  let quota: Quota | undefined;
  let completed = false;
  try {
    const input = validate(await readJson(req));
    if (!process.env.OPENAI_API_KEY?.trim() && !process.env.GEMINI_API_KEY?.trim()) {
      return errorResponse("Consultations are temporarily unavailable. Please try later.", 503);
    }
    quota = await checkAndConsumeQuota(req, input.mode);
    if (!quota.allowed) return errorResponse(quota.reason, quota.statusCode);
    const result = await consult(input, deadline);
    if (result === null) {
      return errorResponse("We couldn't hear a clear design request. Please try speaking a little closer to your microphone.", 422);
    }
    const response = NextResponse.json(result.mode === "video-tour"
      ? { ...result, remainingCredits: quota.remainingCredits }
      : result);
    completed = true;
    return response;
  } catch (error) {
    if (!quota && error instanceof InputError) return errorResponse(error.message, error.status);
    console.error("Consultation unavailable", error instanceof Error ? error.name : "unknown");
    return errorResponse("Could not complete your consultation. Please try again.", quota ? 502 : 503);
  } finally {
    if (quota?.allowed && !completed) await refundQuota(req, quota);
  }
}
