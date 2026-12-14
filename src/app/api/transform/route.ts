import { NextRequest, NextResponse } from "next/server";
import { getStyleById, type ItemImpact, type ShoppingItem } from "@/lib/styles";
import { PASS_COOKIE_NAME, checkAndConsumeQuota } from "@/lib/guard";

export const maxDuration = 60;

interface TransformRequestBody {
  imageBase64?: string;
  mimeType?: string;
  originalBeforeBase64?: string;
  originalBeforeMimeType?: string;
  styleId?: string;
  roomType?: string;
  isSample?: boolean;
  customPrompt?: string;
  isRefinement?: boolean;
}

interface ExtractedShoppingPlan {
  estimatedBudget: string;
  budgetTip: string;
  shoppingItems: ShoppingItem[];
  analyzedFromImage: boolean;
  visionModel?: string;
}

async function callGeminiImageModel(params: {
  apiKey: string;
  model: string;
  mimeType: string;
  cleanBase64: string;
  prompt: string;
}) {
  return fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                inlineData: {
                  mimeType: params.mimeType,
                  data: params.cleanBase64,
                },
              },
              { text: params.prompt },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"],
        },
      }),
    }
  );
}

async function extractShoppingPlanFromImages(params: {
  apiKey: string;
  beforeBase64: string;
  beforeMimeType: string;
  afterBase64: string;
  afterMimeType: string;
  roomType: string;
  conceptHint: string;
}): Promise<ExtractedShoppingPlan | null> {
  const configuredVision = process.env.GEMINI_VISION_MODEL?.trim();
  const visionModels = Array.from(
    new Set(
      [
        configuredVision,
        "gemini-3-flash-preview",
        "gemini-3.5-flash-lite",
      ].filter(Boolean) as string[]
    )
  );

  const hasKorean = /[가-힣]/.test(params.conceptHint);
  const langInstruction = hasKorean
    ? "Write item names, placement, whyItWorks, and budgetTip in natural Korean, while keeping `category` strictly one of the English enum values and `searchQuery` in precise English keywords for global Amazon/IKEA shopping."
    : "Write all fields in crisp, natural English.";

  const prompt = `You are a meticulous interior architect & personal shopper doing a COMPLETE visual audit.
Compare Image 1 (Original BEFORE room) and Image 2 (Final AFTER redesigned room).

Scan Image 2 systematically from top to bottom, left to right, and extract EVERY distinct buyable product or DIY material visible in Image 2 that is needed to transform Image 1 into Image 2:
1. Surfaces & Prep: wall paint/peel-and-stick wallpaper/wood slat panels/molding, area rug or floor mat, cable management/storage boxes if clutter was hidden.
2. Core Furniture: bed frame/headboard, desk, chair, nightstand, shelving, sofa/armchair, side table.
3. Lighting: ceiling pendant/recessed lights, wall sconces, floor lamp, desk lamp, LED strips, warm bulbs.
4. Textiles & Windows: curtains + curtain rod/blinds, duvet/bedding set, throw blanket/bed runner, accent pillows.
5. Decor & Accents: framed wall art/mirrors, plants + planters, vases/books/trays/lampshades/baskets.

Return ONLY valid JSON matching this exact schema:
{
  "estimatedBudget": "$XXX – $YYY DIY",
  "budgetTip": "One concise 80/20 advice sentence naming the exact 3 highest-impact items from Image 2 to buy first if on a tight budget.",
  "shoppingItems": [
    {
      "name": "Exact specific product matching the material, color, shape, and style visible in Image 2",
      "category": "Surfaces | Furniture | Lighting | Textiles | Decor",
      "placement": "Exact visual location in Image 2 (e.g., Above bed on left wall, Centered over back window, Right desk corner)",
      "impact": "Must-Have | High Impact | Finishing Touch",
      "priceRange": "$XX – $YY",
      "whyItWorks": "Short 1-sentence reason why this exact item makes Image 2 look so much better than Image 1",
      "searchQuery": "4 to 8 precise product search keywords for Amazon or IKEA"
    }
  ]
}

Strict rules:
- Extract 10 to 16 distinct, concrete, buyable items — do NOT skip major furniture, curtains, rugs, lighting, wall art, plants, or surface upgrades that are visibly different between Image 1 and Image 2.
- ONLY list items actually visible in Image 2 (or directly required to achieve the visible wall/curtain/lighting change in Image 2).
- Order items by impact: Must-Have first, then High Impact, then Finishing Touch.
- Room type: ${params.roomType}. Concept: ${params.conceptHint}.
- ${langInstruction}`;

  for (const visionModel of visionModels) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(visionModel)}:generateContent?key=${encodeURIComponent(params.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    inlineData: {
                      mimeType: params.beforeMimeType,
                      data: params.beforeBase64,
                    },
                  },
                  {
                    inlineData: {
                      mimeType: params.afterMimeType,
                      data: params.afterBase64,
                    },
                  },
                  { text: prompt },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.25,
            },
          }),
        }
      );

      if (!res.ok) {
        console.error(
          `Vision shopping extraction failed (${visionModel}):`,
          res.status
        );
        if (res.status === 404 || res.status === 503) continue;
        return null;
      }

      const data = await res.json();
      const rawText: string =
        data?.candidates?.[0]?.content?.parts
          ?.map((p: { text?: string }) => p.text || "")
          .join("")
          .trim() || "";

      if (!rawText) continue;

      const cleanedJson = rawText
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();

      const parsed = JSON.parse(cleanedJson) as {
        estimatedBudget?: string;
        budgetTip?: string;
        shoppingItems?: Array<Partial<ShoppingItem>>;
      };

      const validImpacts: ItemImpact[] = [
        "Must-Have",
        "High Impact",
        "Finishing Touch",
      ];

      const normalizeCategory = (raw?: string): string => {
        const val = (raw || "").toLowerCase();
        if (val.includes("surface") || val.includes("wall") || val.includes("floor") || val.includes("paint") || val.includes("rug")) return "Surfaces";
        if (val.includes("furn") || val.includes("bed") || val.includes("desk") || val.includes("chair") || val.includes("sofa") || val.includes("storage")) return "Furniture";
        if (val.includes("light") || val.includes("lamp")) return "Lighting";
        if (val.includes("textile") || val.includes("curtain") || val.includes("bedding") || val.includes("pillow") || val.includes("window")) return "Textiles";
        return "Decor";
      };

      const items: ShoppingItem[] = (parsed.shoppingItems || [])
        .filter((item) => item && item.name && item.searchQuery)
        .slice(0, 16)
        .map((item) => ({
          name: String(item.name),
          category: normalizeCategory(item.category),
          placement: item.placement ? String(item.placement) : undefined,
          impact: validImpacts.includes(item.impact as ItemImpact)
            ? (item.impact as ItemImpact)
            : "High Impact",
          priceRange: String(item.priceRange || "$35 – $75"),
          whyItWorks: item.whyItWorks ? String(item.whyItWorks) : undefined,
          searchQuery: String(item.searchQuery),
        }));

      if (items.length === 0) continue;

      return {
        estimatedBudget: String(parsed.estimatedBudget || "$450 – $950 DIY"),
        budgetTip: String(
          parsed.budgetTip ||
            "Start with lighting, bedding, and curtains first — those 3 upgrades deliver 80% of this visual shift."
        ),
        shoppingItems: items,
        analyzedFromImage: true,
        visionModel,
      };
    } catch (err) {
      console.error(`Vision shopping parse error (${visionModel}):`, err);
    }
  }

  return null;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as TransformRequestBody;
    const isCustom = body.styleId === "custom";
    const style = getStyleById(isCustom ? "japandi" : body.styleId || "japandi");
    const roomType = body.roomType || "studio";
    const customPrompt = body.customPrompt?.trim() || "";
    const isRefinement = Boolean(body.isRefinement);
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
          ? "Upload a real photo of your room (or enter a custom concept) to run Live Gemini AI + full visual product audit!"
          : customPrompt
            ? `Demo Mode active (no GEMINI_API_KEY set). Requested concept: "${customPrompt}".`
            : `Demo Mode active (no GEMINI_API_KEY set). Showing ${style.name} style preview & curated DIY blueprint.`,
        shoppingItems: style.shoppingItems,
        estimatedBudget: style.estimatedBudget,
        budgetTip:
          "Upload your own room photo to run a complete AI Vision audit detecting 10–16 real furniture, lighting, textile, and decor items from your exact After photo.",
        analyzedFromImage: false,
        palette: style.palette,
      });
    }

    if (!body.imageBase64) {
      return NextResponse.json(
        { error: "Please upload a room photo first." },
        { status: 400 }
      );
    }

    // Enforce server-side IP rate limit / Paid Pass cookie / Daily global cost circuit breaker
    const quota = checkAndConsumeQuota(req);
    if (!quota.allowed) {
      return NextResponse.json(
        {
          error: quota.reason,
          requiresPayment: quota.statusCode === 402,
          remainingCredits: 0,
        },
        { status: quota.statusCode || 402 }
      );
    }

    const primaryModel =
      process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-3.1-flash-image-preview";
    const candidateModels = Array.from(
      new Set([primaryModel, "gemini-2.5-flash-image"])
    );

    const cleanBase64 = body.imageBase64.replace(/^data:image\/\w+;base64,/, "");
    const mimeType = body.mimeType || "image/jpeg";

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

    let lastStatus = 500;
    let lastErrorText = "";
    let successData: Record<string, unknown> | null = null;
    let usedModel = primaryModel;

    for (const model of candidateModels) {
      const res = await callGeminiImageModel({
        apiKey,
        model,
        mimeType,
        cleanBase64,
        prompt: fullPrompt,
      });

      if (res.ok) {
        successData = (await res.json()) as Record<string, unknown>;
        usedModel = model;
        break;
      }

      lastStatus = res.status;
      lastErrorText = await res.text();
      console.error(`Gemini API error (${model}):`, res.status, lastErrorText);

      if (res.status !== 404 && res.status !== 503) {
        break;
      }
    }

    if (!successData) {
      if (lastStatus === 429) {
        return NextResponse.json(
          {
            error:
              "Gemini Image API quota/billing error (429). In Google AI Studio, enable Pay-as-you-go billing on your project to unlock native image editing (~$0.03/image).",
          },
          { status: 429 }
        );
      }
      if (lastStatus === 400 || lastStatus === 403) {
        return NextResponse.json(
          {
            error: `Gemini API key rejected (${lastStatus}). Please verify GEMINI_API_KEY in .env.local.`,
          },
          { status: lastStatus }
        );
      }
      return NextResponse.json(
        {
          error: `AI transformation failed (${lastStatus}). Please retry or check GEMINI_IMAGE_MODEL in .env.local.`,
        },
        { status: 502 }
      );
    }

    const candidates =
      (successData.candidates as Array<{
        content?: {
          parts?: Array<{
            inlineData?: { data?: string; mimeType?: string };
            text?: string;
          }>;
        };
      }>) ?? [];
    const parts = candidates[0]?.content?.parts ?? [];

    let outputImageBase64: string | null = null;
    let outputMimeType = "image/png";
    let designerNote = "";

    for (const part of parts) {
      if (part?.inlineData?.data) {
        outputImageBase64 = part.inlineData.data;
        outputMimeType = part.inlineData.mimeType || "image/png";
      } else if (typeof part?.text === "string" && part.text.trim()) {
        designerNote += (designerNote ? " " : "") + part.text.trim();
      }
    }

    if (!outputImageBase64) {
      return NextResponse.json(
        {
          error: `Model (${usedModel}) replied with text only and no image. Try describing visual decor changes more clearly.`,
        },
        { status: 502 }
      );
    }

    // Always compare ORIGINAL BEFORE room against the NEW AFTER room so even v2/v3 chat edits
    // list the complete set of products needed to recreate the final After photo!
    const auditBeforeBase64 = body.originalBeforeBase64
      ? body.originalBeforeBase64.replace(/^data:image\/\w+;base64,/, "")
      : cleanBase64;
    const auditBeforeMimeType = body.originalBeforeMimeType || mimeType;

    const visionShopping = await extractShoppingPlanFromImages({
      apiKey,
      beforeBase64: auditBeforeBase64,
      beforeMimeType: auditBeforeMimeType,
      afterBase64: outputImageBase64,
      afterMimeType: outputMimeType,
      roomType,
      conceptHint: customPrompt || style.name,
    });

    const response = NextResponse.json({
      mode: "live",
      model: usedModel,
      visionModel: visionShopping?.visionModel,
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
    });

    if (quota.updatedPassToken) {
      response.cookies.set(PASS_COOKIE_NAME, quota.updatedPassToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 180,
      });
    }

    return response;
  } catch (err) {
    console.error("Transform route error:", err);
    return NextResponse.json(
      { error: "Unexpected error while transforming your room." },
      { status: 500 }
    );
  }
}
