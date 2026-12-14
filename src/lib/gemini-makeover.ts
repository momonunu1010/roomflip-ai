import { type ItemImpact, type ShoppingItem } from "@/lib/styles";
import { image } from "@/lib/validation";

export interface ExtractedShoppingPlan {
  estimatedBudget: string;
  budgetTip: string;
  shoppingItems: ShoppingItem[];
  analyzedFromImage: boolean;
}

export async function callGeminiImageModel(params: {
  apiKey: string;
  model: string;
  signal: AbortSignal;
  mimeType: string;
  cleanBase64: string;
  prompt: string;
  referenceImage?: {
    mimeType: string;
    cleanBase64: string;
  };
}) {
  const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [
    {
      inlineData: {
        mimeType: params.mimeType,
        data: params.cleanBase64,
      },
    },
  ];
  if (params.referenceImage) {
    parts.push({
      inlineData: {
        mimeType: params.referenceImage.mimeType,
        data: params.referenceImage.cleanBase64,
      },
    });
  }
  parts.push({ text: params.prompt });

  return fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": params.apiKey },
      signal: params.signal,
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"],
        },
      }),
    }
  );
}

export async function generateGeminiMakeover(params: {
  apiKey: string;
  mimeType: string;
  cleanBase64: string;
  prompt: string;
  deadline: AbortSignal;
  timeoutMs?: number;
  referenceImage?: {
    mimeType: string;
    cleanBase64: string;
  };
}): Promise<
  | { ok: true; outputImageBase64: string; outputMimeType: string; designerNote: string }
  | { ok: false; status: 429 | 502; message: string }
> {
  const primaryModel =
    process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-3.1-flash-image-preview";
  const candidateModels = Array.from(
    new Set([primaryModel, "gemini-2.5-flash-image"])
  );

  let successData: Record<string, unknown> | undefined;
  const signal = AbortSignal.any([
    params.deadline,
    AbortSignal.timeout(params.timeoutMs ?? 38_000),
  ]);

  for (const model of candidateModels) {
    const res = await callGeminiImageModel({
      apiKey: params.apiKey,
      model,
      mimeType: params.mimeType,
      cleanBase64: params.cleanBase64,
      prompt: params.prompt,
      signal,
      referenceImage: params.referenceImage,
    });
    if (res.ok) {
      successData = await res.json();
      break;
    }
    console.error("Image generation failed", model, res.status);
    if (res.status === 429) {
      return { ok: false, status: 429, message: "We're busy. Please try again later." };
    }
    if (res.status !== 404 && res.status !== 503) break;
  }

  if (!successData) {
    return {
      ok: false,
      status: 502,
      message: "Could not create your makeover. Please try again.",
    };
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
    return {
      ok: false,
      status: 502,
      message: "No image returned. Try a different instruction.",
    };
  }

  try {
    image(outputImageBase64, outputMimeType, 3_300_000);
  } catch {
    return {
      ok: false,
      status: 502,
      message: "No usable image was returned. Please try another photo or instruction.",
    };
  }

  return { ok: true, outputImageBase64, outputMimeType, designerNote };
}

export async function extractShoppingPlanFromImages(params: {
  apiKey: string;
  beforeBase64: string;
  beforeMimeType: string;
  afterBase64: string;
  afterMimeType: string;
  roomType: string;
  conceptHint: string;
  start: number;
  maxDurationSec?: number;
}): Promise<ExtractedShoppingPlan | null> {
  const maxDurationSec = params.maxDurationSec ?? 60;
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
    if (maxDurationSec * 1000 - (Date.now() - params.start) < 15_000) break;
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(visionModel)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": params.apiKey },
          signal: AbortSignal.timeout(12000),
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
      };
    } catch {
      console.error(`Vision shopping unavailable (${visionModel})`);
    }
  }

  return null;
}
