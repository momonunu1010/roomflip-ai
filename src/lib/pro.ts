import type { RoomTypeId } from "./styles";

export type Language = "ko" | "en";
export type EngineTier = "pro-astra" | "gemini-multimodal";

export interface Keyframe {
  timestampSec: number;
  imageBase64: string;
  mimeType: string;
}

export interface TourRequest {
  mode: "video-tour";
  frames: Keyframe[];
  videoDurationSec?: number;
  roomType: RoomTypeId;
  language: Language;
  userGoal?: string;
}

export interface VoiceRequest {
  mode: "voice";
  audioBase64: string;
  audioMimeType: string;
  context: "concept" | "refine";
  language: Language;
  roomType?: RoomTypeId;
}

export interface TourReport {
  mode: "video-tour";
  summary: string;
  spatialDiagnosis: {
    lighting: string;
    flowScore: number;
    focalPointAdvice: string;
    layoutBottlenecks: string[];
  };
  furnitureUpgrades: {
    area: string;
    currentIssue: string;
    recommendation: string;
    estimatedBudgetUsd: string;
  }[];
  budgetPlan: {
    starterUsd: string;
    balancedUsd: string;
    luxuryUsd: string;
    topPriorityAction: string;
  };
  recommendedStyleId: string;
  customRedesignPrompt: string;
  bestFrameIndex: number;
  engineTier: EngineTier;
  remainingCredits?: number;
}

export interface VoiceResult {
  mode: "voice";
  transcript: string;
  refinedInstruction: string;
  detectedLanguage: Language;
  suggestedStyleId?: string;
  engineTier: EngineTier;
}
