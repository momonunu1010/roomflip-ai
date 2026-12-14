import { NextResponse } from "next/server";
import { ROOM_STYLES, ROOM_TYPES, type RoomTypeId } from "./styles";

export class InputError extends Error {
  constructor(message = "Please check the submitted details.", readonly status = 400) {
    super(message);
  }
}

export const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error, requiresPayment: status === 402 }, { status });

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new InputError();
  return value as Record<string, unknown>;
}

// Bound chunked requests as well as requests with a declared length.
export async function readJson(req: Request, maxBytes = 4_450_000) {
  const tooLarge = new InputError("Upload too large. Please try a smaller file.", 413);
  if (Number(req.headers.get("content-length")) > maxBytes) throw tooLarge;
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new InputError();
  const reader = req.body?.getReader();
  if (!reader) throw new InputError();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      void reader.cancel().catch(() => undefined);
      throw tooLarge;
    }
    chunks.push(value);
  }
  try {
    return object(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    throw new InputError("Invalid request. Please try again.");
  }
}

export function room(value: unknown = "studio"): RoomTypeId {
  const match = ROOM_TYPES.find(item => item.id === value);
  if (!match) throw new InputError("Choose a room type.");
  return match.id;
}

export function preset(value: unknown): string {
  const match = ROOM_STYLES.find(style => style.id === value);
  if (!match) throw new InputError("Choose a style.");
  return match.id;
}

export function promptText(value: unknown = "") {
  if (typeof value !== "string" || value.length > 500) throw new InputError("Use up to 500 characters.");
  return value.trim();
}

export function decodeMedia(value: unknown, mimeType: string, maxBytes: number) {
  if (typeof value !== "string" || !value) throw new InputError("Please select a valid file.");
  const prefix = `data:${mimeType};base64,`;
  const data = value.startsWith(prefix) ? value.slice(prefix.length) : value;
  if (data.length > Math.ceil(maxBytes / 3) * 4) throw new InputError("File too large.", 413);
  const bytes = Buffer.from(data, "base64");
  if (!bytes.length || bytes.toString("base64") !== data) throw new InputError("Invalid file encoding.");
  if (bytes.length > maxBytes) throw new InputError("File too large.", 413);
  return { data, bytes };
}

export function image(value: unknown, mimeType: unknown, limit = 3 * 1024 * 1024) {
  if (mimeType !== "image/jpeg" && mimeType !== "image/png" && mimeType !== "image/webp") {
    throw new InputError("Choose a JPEG, PNG, or WebP image.");
  }
  const { bytes, data } = decodeMedia(value, mimeType, limit);
  const valid = mimeType === "image/jpeg" ? bytes.subarray(0, 3).toString("hex") === "ffd8ff"
    : mimeType === "image/png" ? bytes.subarray(0, 4).toString("hex") === "89504e47"
    : bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP";
  if (!valid) throw new InputError("Photo format does not match the file.");
  return { data, mimeType, size: bytes.length };
}
