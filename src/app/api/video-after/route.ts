import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  checkAndConsumePaidCredits, getPassJti, refundPaidPartialCredit, refundQuota,
  signTourToken, verifyTourToken, type Quota,
} from "@/lib/guard";
import { extractShoppingPlanFromImages, generateGeminiMakeover } from "@/lib/gemini-makeover";
import { claimTourPartialRefund, claimTourSlot, getPassCredits } from "@/lib/store";
import { getStyleById } from "@/lib/styles";
import {
  errorResponse, image, InputError, object, preset, promptText, readJson, room,
} from "@/lib/validation";

export const maxDuration = 60;

const VIDEO_AFTER_COST_CREDITS = 2;
const TOUR_SESSION_TTL_MS = 5 * 60_000;
const TOUR_LOCK_TTL_SEC = 600;

function only(body: Record<string, unknown>, fields: string[]) {
  if (Object.keys(body).some(key => !fields.includes(key))) throw new InputError();
}

function parseFrame(value: unknown, maxBytes = 3_500_000) {
  const frame = object(value);
  only(frame, ["timestampSec", "imageBase64", "mimeType"]);
  const { timestampSec } = frame;
  if (typeof timestampSec !== "number" || !Number.isFinite(timestampSec) || timestampSec < 0 || timestampSec > 30) {
    throw new InputError("Invalid frame timestamp.");
  }
  const photo = image(frame.imageBase64, frame.mimeType, maxBytes);
  return { timestampSec, ...photo };
}

function buildAnchorPrompt(roomType: string, styleId: string, customPrompt: string) {
  const isCustom = styleId === "custom";
  const style = getStyleById(isCustom ? "japandi" : styleId);
  if (isCustom) {
    return `Redesign this exact ${roomType} according to the user's custom interior design concept: "${customPrompt}". Keep the exact same room layout, walls, window position, ceiling, floor perspective, and camera angle. Remove clutter and transform furniture, lighting, colors, textiles, and decor to match the requested concept with magazine-quality photorealism. Establish a clear, cohesive palette of materials, wood tones, and warm lighting that can be matched across other camera angles of this room. Return a single photorealistic redesigned image plus a concise 2-sentence interior designer summary (reply in the same language as the user's concept).`;
  }
  const extraNote = customPrompt ? ` Also incorporate this user request: "${customPrompt}".` : "";
  return `${style.prompt}${extraNote} Room type: ${roomType}. Return a single photorealistic redesigned image preserving exact room walls, floor perspective, window, and camera angle, establishing a cohesive material and lighting palette across the room, plus a concise 2-sentence interior designer summary of the biggest upgrades made.`;
}

function buildFollowupPrompt(roomType: string, styleId: string, customPrompt: string) {
  const isCustom = styleId === "custom";
  const style = getStyleById(isCustom ? "japandi" : styleId);
  const styleSpec = isCustom
    ? `custom concept "${customPrompt}"`
    : `${style.name}${customPrompt ? ` with user request "${customPrompt}"` : ""}`;
  return `You are an expert photorealistic interior designer creating a multi-angle room makeover video tour.
Image 1 is another camera angle of the exact same ${roomType} that needs to be redesigned.
Image 2 is the ALREADY redesigned hero angle of this same room — treat Image 2 as your strict visual style reference.

Redesign Image 1 so it looks like the exact same renovated room seen from Image 1's camera angle:
- Strictly match Image 2's wall color/texture, flooring tone, wood finish, lighting warmth, furniture design language, curtains/textiles, and decor vibe (${styleSpec}).
- Strictly preserve Image 1's exact architecture: walls, windows, doors, ceiling, floor perspective, and camera angle. Do NOT copy Image 2's layout or camera angle — only copy its renovated style, materials, colors, and lighting.
- Remove clutter and make the result look magazine-quality and photorealistic.
Return a single photorealistic redesigned image of Image 1 plus a concise 1-sentence designer note (reply in the same language as the user's request if Korean, otherwise English).`;
}

async function handleStart(req: NextRequest, body: Record<string, unknown>, start: number, deadline: AbortSignal) {
  only(body, ["action", "frame", "roomType", "styleId", "customPrompt", "totalAngles"]);
  const isCustom = body.styleId === "custom";
  const style = getStyleById(isCustom || body.styleId === undefined ? "japandi" : preset(body.styleId));
  const roomType = room(body.roomType);
  const customPrompt = promptText(body.customPrompt);
  const totalAngles = body.totalAngles === undefined ? 3 : body.totalAngles;
  if (typeof totalAngles !== "number" || !Number.isInteger(totalAngles) || totalAngles < 2 || totalAngles > 3) {
    throw new InputError("Choose 2 or 3 angles for a video tour.");
  }
  if (isCustom && !customPrompt) {
    throw new InputError("Please describe the room style or concept you want first.");
  }
  const frame = parseFrame(body.frame);
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return errorResponse("Video After Tour is temporarily unavailable. Please try later.", 503);
  }

  let quota: Quota | undefined;
  let completed = false;
  try {
    quota = await checkAndConsumePaidCredits(req, VIDEO_AFTER_COST_CREDITS);
    if (!quota.allowed) return errorResponse(quota.reason, quota.statusCode);

    const styleId = isCustom ? "custom" : style.id;
    const prompt = buildAnchorPrompt(roomType, styleId, customPrompt);
    const generated = await generateGeminiMakeover({
      apiKey,
      mimeType: frame.mimeType,
      cleanBase64: frame.data,
      prompt,
      deadline,
    });
    if (!generated.ok) return errorResponse(generated.message, generated.status);

    const { outputImageBase64, outputMimeType, designerNote } = generated;
    const visionShopping = await extractShoppingPlanFromImages({
      apiKey,
      start,
      maxDurationSec: maxDuration,
      beforeBase64: frame.data,
      beforeMimeType: frame.mimeType,
      afterBase64: outputImageBase64,
      afterMimeType: outputMimeType,
      roomType,
      conceptHint: customPrompt || style.name,
    });

    const tourToken = signTourToken({
      tourId: randomBytes(16).toString("hex"),
      jti: quota.jti ?? null,
      roomType,
      styleId,
      customPrompt,
      totalAngles,
      globalKey: quota.globalKey,
      exp: Date.now() + TOUR_SESSION_TTL_MS,
    });

    const payload = {
      mode: "live" as const,
      tourToken,
      totalAngles,
      costCredits: VIDEO_AFTER_COST_CREDITS,
      remainingCredits: quota.remainingCredits,
      styleId,
      styleLabel: isCustom ? "Custom Vision" : style.name,
      angle: {
        index: 0,
        timestampSec: frame.timestampSec,
        afterImageUrl: `data:${outputMimeType};base64,${outputImageBase64}`,
        designerNote:
          designerNote ||
          (isCustom
            ? `Applied your custom concept: "${customPrompt}".`
            : `Transformed your ${roomType} into ${style.name} while preserving your exact room architecture.`),
      },
      shoppingItems: visionShopping?.shoppingItems ?? style.shoppingItems,
      estimatedBudget: visionShopping?.estimatedBudget ?? style.estimatedBudget,
      budgetTip:
        visionShopping?.budgetTip ??
        "Prioritize warm lighting, bedding, and curtains first for the biggest immediate visual upgrade.",
      analyzedFromImage: visionShopping?.analyzedFromImage ?? false,
      palette: style.palette,
    };

    const json = JSON.stringify(payload);
    if (Buffer.byteLength(json) >= 4_450_000) {
      return errorResponse("Result too large. Please try again.", 502);
    }
    const response = new NextResponse(json, { headers: { "Content-Type": "application/json" } });
    completed = true;
    return response;
  } finally {
    if (quota?.allowed && !completed) await refundQuota(req, quota);
  }
}

async function handleAngle(req: NextRequest, body: Record<string, unknown>, deadline: AbortSignal) {
  only(body, ["action", "tourToken", "angleIndex", "frame", "referenceImageBase64", "referenceMimeType"]);
  if (typeof body.tourToken !== "string" || !body.tourToken || body.tourToken.length > 2048) {
    throw new InputError("Missing tour session token.");
  }
  const { angleIndex } = body;
  if (typeof angleIndex !== "number" || !Number.isInteger(angleIndex) || angleIndex < 1 || angleIndex > 2) {
    throw new InputError("Invalid angle index.");
  }
  const frame = parseFrame(body.frame, 2_200_000);
  const reference = image(body.referenceImageBase64, body.referenceMimeType, 1_500_000);
  if (frame.size + reference.size > 3_500_000) {
    throw new InputError("Angle frames too large.", 413);
  }

  const session = verifyTourToken(body.tourToken);
  if (!session || angleIndex >= session.totalAngles) {
    return errorResponse("This video tour session has expired. Please start a new tour.", 401);
  }
  if (session.jti !== null && getPassJti(req) !== session.jti) {
    return errorResponse("This video tour session does not match your active pass.", 403);
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return errorResponse("Video After Tour is temporarily unavailable. Please try later.", 503);
  }

  const claimed = await claimTourSlot(session.tourId, angleIndex, TOUR_LOCK_TTL_SEC);
  if (!claimed) {
    return errorResponse("This tour angle has already been generated.", 409);
  }

  let succeeded = false;
  try {
    const prompt = buildFollowupPrompt(session.roomType, session.styleId, session.customPrompt);
    const generated = await generateGeminiMakeover({
      apiKey,
      mimeType: frame.mimeType,
      cleanBase64: frame.data,
      referenceImage: { mimeType: reference.mimeType, cleanBase64: reference.data },
      prompt,
      deadline,
      timeoutMs: 44_000,
    });
    if (!generated.ok) {
      const refundedCredit = await maybePartialRefund(session.tourId, session.jti, session.globalKey);
      const remainingCredits = session.jti ? await getPassCredits(session.jti).catch(() => undefined) : undefined;
      return NextResponse.json(
        { error: generated.message, refundedCredit, remainingCredits },
        { status: generated.status }
      );
    }

    const payload = {
      angle: {
        index: angleIndex,
        timestampSec: frame.timestampSec,
        afterImageUrl: `data:${generated.outputMimeType};base64,${generated.outputImageBase64}`,
        designerNote: generated.designerNote || `Matched angle ${angleIndex + 1} to your redesigned room style.`,
      },
    };
    const json = JSON.stringify(payload);
    if (Buffer.byteLength(json) >= 4_450_000) {
      const refundedCredit = await maybePartialRefund(session.tourId, session.jti, session.globalKey);
      const remainingCredits = session.jti ? await getPassCredits(session.jti).catch(() => undefined) : undefined;
      return NextResponse.json(
        { error: "Angle result too large. Please try again.", refundedCredit, remainingCredits },
        { status: 502 }
      );
    }
    succeeded = true;
    return new NextResponse(json, { headers: { "Content-Type": "application/json" } });
  } catch (error) {
    if (!succeeded) {
      await maybePartialRefund(session.tourId, session.jti, session.globalKey);
    }
    throw error;
  }
}

async function maybePartialRefund(tourId: string, jti: string | null, globalKey: string) {
  try {
    const won = await claimTourPartialRefund(tourId, TOUR_LOCK_TTL_SEC);
    if (!won) return false;
    await refundPaidPartialCredit(jti, globalKey);
    return true;
  } catch {
    console.error("Partial refund lock unavailable");
    return false;
  }
}

export async function POST(req: NextRequest) {
  const start = Date.now();
  const deadline = AbortSignal.timeout(54_000);
  try {
    const body = await readJson(req);
    if (body.action === "start") return await handleStart(req, body, start, deadline);
    if (body.action === "angle") return await handleAngle(req, body, deadline);
    throw new InputError("Unknown video tour action.");
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error.message, error.status);
    console.error("Video after tour failed", error instanceof Error ? error.name : "unknown");
    return errorResponse("Could not generate your After video tour. Please try again.", 503);
  }
}
