export type FeedbackLevel = "good" | "warn" | "bad";

export interface FeedbackState {
  message: string;
  level: FeedbackLevel;
}

export interface SpeedResult {
  speed: number; // 0-100
  optimalSail: number; // degrees, 0-90
  feedback: FeedbackState;
  isOptimalBeamReach: boolean;
}
