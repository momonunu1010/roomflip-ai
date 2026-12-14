import type { RoomTypeId, ShoppingItem } from "./styles";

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

export interface VideoAfterAngle {
  index: number;
  timestampSec: number;
  beforeImageUrl: string;
  afterImageUrl: string;
  designerNote: string;
}

export interface VideoAfterStartResponse {
  mode: "live";
  tourToken: string;
  totalAngles: number;
  costCredits: number;
  remainingCredits: number;
  styleId: string;
  styleLabel: string;
  angle: {
    index: number;
    timestampSec: number;
    afterImageUrl: string;
    designerNote: string;
  };
  shoppingItems: ShoppingItem[];
  estimatedBudget: string;
  budgetTip: string;
  analyzedFromImage: boolean;
  palette: [string, string, string, string];
}

export interface VideoAfterAngleResponse {
  angle: {
    index: number;
    timestampSec: number;
    afterImageUrl: string;
    designerNote: string;
  };
}
