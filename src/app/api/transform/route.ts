import { NextRequest, NextResponse } from "next/server";
import { getStyleById } from "@/lib/styles";
import { checkAndConsumeQuota, refundQuota, type Quota } from "@/lib/guard";
import { extractShoppingPlanFromImages, generateGeminiMakeover } from "@/lib/gemini-makeover";
import { errorResponse, image, InputError, preset, promptText, readJson, room } from "@/lib/validation";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const start = Date.now();
  const deadline = AbortSignal.timeout(54_000);
  let quota: Quota | undefined;
  let completed = false;
  try {
    const body = await readJson(req);
    if ((body.isSample !== undefined && typeof body.isSample !== "boolean") ||
        (body.isRefinement !== undefined && typeof body.isRefinement !== "boolean")) throw new InputError();
    const isCustom = body.styleId === "custom";
    const style = getStyleById(isCustom || body.styleId === undefined ? "japandi" : preset(body.styleId));
    const roomType = room(body.roomType);
    const customPrompt = promptText(body.customPrompt);
    const isRefinement = body.isRefinement === true;
    const photo = image(body.imageBase64, body.mimeType);
    const before = body.originalBeforeBase64 !== undefined || body.originalBeforeMimeType !== undefined
      ? image(body.originalBeforeBase64, body.originalBeforeMimeType) : undefined;
    if (photo.size + (before?.size ?? 0) > 4 * 1024 * 1024) throw new InputError("Photos too large.", 413);
    const apiKey = process.env.GEMINI_API_KEY?.trim();

    if ((isCustom || isRefinement) && !customPrompt) {
      return NextResponse.json(
        { error: "Please enter a room concept or modification request." },
        { status: 400 }
      );
    }

    // Instant Demo Mode when no GEMINI_API_KEY is configured yet,
    // or when testing preset styles on the bundled sample without custom prompt.
    if (!apiKey || (body.isSample && !isCustom && !isRefinement && !customPrompt)) {
      return NextResponse.json({
        mode: "demo",
        styleId: isCustom ? "custom" : style.id,
        afterImageUrl: body.isSample ? style.demoImage : null,
        previewFilter: style.previewFilter,
        designerNote: apiKey
          ? "Upload a photo or enter a custom concept for a personalized makeover."
          : "Preview mode. Live makeovers are currently unavailable.",
        shoppingItems: style.shoppingItems,
        estimatedBudget: style.estimatedBudget,
        budgetTip:
          "Upload your own room photo to run a complete AI Vision audit detecting 10–16 real furniture, lighting, textile, and decor items from your exact After photo.",
        analyzedFromImage: false,
        palette: style.palette,
      });
    }

    quota = await checkAndConsumeQuota(req);
    if (!quota.allowed) return errorResponse(quota.reason, quota.statusCode);

    const { data: cleanBase64, mimeType } = photo;
    let fullPrompt = "";
    if (isRefinement) {
      fullPrompt = `You are an expert photorealistic interior designer editing an already redesigned room photo. Apply the user's specific modification request carefully while keeping the exact room geometry, walls, window placement, camera angle, and all unmentioned parts of the room consistent and photorealistic. User request: "${customPrompt}". Return the updated photorealistic room image plus a concise 1-2 sentence designer note explaining the change (reply in the same language as the user's request).`;
    } else if (isCustom) {
      fullPrompt = `Redesign this exact ${roomType} according to the user's custom interior design concept: "${customPrompt}". Keep the exact same room layout, walls, window position, ceiling, floor perspective, and camera angle. Remove clutter and transform furniture, lighting, colors, textiles, and decor to match the requested concept with magazine-quality photorealism. Return a single photorealistic redesigned image plus a concise 2-sentence interior designer summary (reply in the same language as the user's concept).`;
    } else {
      const extraNote = customPrompt
        ? ` Also incorporate this user request: "${customPrompt}".`
        : "";
      fullPrompt = `${style.prompt}${extraNote} Room type: ${roomType}. Return a single photorealistic redesigned image preserving exact room walls, floor perspective, window, and camera angle, plus a concise 2-sentence interior designer summary of the biggest upgrades made.`;
    }

    const generated = await generateGeminiMakeover({
      apiKey,
      mimeType,
      cleanBase64,
      prompt: fullPrompt,
      deadline,
    });
    if (!generated.ok) return errorResponse(generated.message, generated.status);

    const { outputImageBase64, outputMimeType, designerNote } = generated;

    const visionShopping = await extractShoppingPlanFromImages({
      apiKey, start, maxDurationSec: maxDuration,
      beforeBase64: before?.data ?? cleanBase64,
      beforeMimeType: before?.mimeType ?? mimeType,
      afterBase64: outputImageBase64,
      afterMimeType: outputMimeType,
      roomType,
      conceptHint: customPrompt || style.name,
    });

    const response = {
      mode: "live",
      styleId: isCustom ? "custom" : style.id,
      afterImageUrl: `data:${outputMimeType};base64,${outputImageBase64}`,
      designerNote:
        designerNote ||
        (isCustom || isRefinement
          ? `Applied your custom concept: "${customPrompt}".`
          : `Transformed your ${roomType} into ${style.name} while preserving your exact room architecture.`),
      shoppingItems: visionShopping?.shoppingItems ?? style.shoppingItems,
      estimatedBudget: visionShopping?.estimatedBudget ?? style.estimatedBudget,
      budgetTip:
        visionShopping?.budgetTip ??
        "Prioritize warm lighting, bedding, and curtains first for the biggest immediate visual upgrade.",
      analyzedFromImage: visionShopping?.analyzedFromImage ?? false,
      palette: style.palette,
      isPaid: quota.isPaid,
      remainingCredits: quota.remainingCredits,
    };
    const json = JSON.stringify(response);
    if (Buffer.byteLength(json) >= 4_450_000) return errorResponse("Result too large. Please try again.", 502);
    const result = new NextResponse(json, { headers: { "Content-Type": "application/json" } });
    completed = true;
    return result;
  } catch (error) {
    if (error instanceof InputError) return errorResponse(error.message, error.status);
    console.error("Transform request failed", error instanceof Error ? error.name : "unknown");
    return errorResponse("Your makeover could not be completed. Please try again.", 503);
  } finally {
    if (quota?.allowed && !completed) await refundQuota(req, quota);
  }
}
