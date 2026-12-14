export interface QuotaStatus {
  hasPass: boolean;
  credits: number;
  plan: "starter" | "creator" | "vip" | null;
  freeRemaining: number;
  freeDailyLimit: number;
  freeWindowDays?: number;
}

export interface Redemption {
  success: true;
  totalCredits: number;
  addedCredits: number;
  plan: NonNullable<QuotaStatus["plan"]>;
}

export class ApiError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : "Connection issue. Please try again.";
}

export async function parseApiJson<T>(res: Response): Promise<T> {
  if (res.status === 413) throw new ApiError("Upload too large. Try a smaller file.", 413);
  if (res.status === 504) throw new ApiError("The request timed out. Please try again.", 504);
  const invalid = new ApiError("Unexpected server response. Please try again.", res.status);
  if (!res.headers.get("content-type")?.includes("application/json")) throw invalid;
  const data: unknown = await res.json().catch(() => null);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw invalid;
  if (!res.ok) {
    if ("error" in data && typeof data.error === "string") throw new ApiError(data.error, res.status);
    throw invalid;
  }
  return data as T;
}

export async function postJson<T>(path: string, payload: object, maxBytes = 4_400_000) {
  const body = JSON.stringify(payload);
  if (new Blob([body]).size >= maxBytes) throw new ApiError("Upload too large. Try a smaller file.", 413);
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return parseApiJson<T>(res);
}

export function jpeg(
  source: HTMLImageElement | HTMLVideoElement, width: number, height: number,
  maxDimension: number, quality: number, maxCharacters: number,
) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx || !width || !height) throw new ApiError("This browser cannot prepare images. Try another browser.");
  let scale = Math.min(1, maxDimension / Math.max(width, height));
  for (let attempt = 0; attempt < 5; attempt++, scale *= 0.8) {
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.startsWith("data:image/jpeg;base64,") && url.length < maxCharacters) return url;
  }
  throw new ApiError("Unable to compress this image. Try a different file.");
}

export async function compressPhoto(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode().catch(() => { throw new ApiError("Unable to read this photo. Try JPEG or PNG."); });
  return jpeg(img, img.naturalWidth, img.naturalHeight, 1280, 0.84, 2_000_000);
}

export interface StudioRequest {
  busy: boolean;
  beginRequest: () => boolean;
  endRequest: () => void;
  handleRequestError: (error: unknown) => string;
}
