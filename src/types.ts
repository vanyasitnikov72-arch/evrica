import type { AchievementDef } from './data/mechanicsData';

export type EpochId = 1 | 2 | 3 | 4 | 5;

export interface EpochMeta {
  id: EpochId;
  name: string;
  shortName: string;
  color: string;
  romans: string;
  unlockBy: number | null;
}

export interface ElementDef {
  id: number;
  code: string;
  name: string;
  epoch: EpochId;
  quote: string;
}

export interface SaveState {
  version: number;
  unlockedIds: number[];
  triedPairs: string[]; // canonical "a_b" where a <= b
  discoveredRecipes: string[]; // canonical "a_b" of recipes that succeeded
  recentDiscoveries?: number[]; // latest discovered element IDs (newest first)
  patentsCompleted?: number;
  currentPatentId?: number | null;
  hintCharges?: number;
  streak?: number;
  maxStreak?: number;
  unlockedAchievements?: string[];
  seenEpochs?: EpochId[];
  chainMode: boolean;
  muted: boolean;
  musicMuted?: boolean;
  audio?: AudioSettings;
  hideCompleted: boolean;
}

export interface AudioChannelSetting {
  volume: number; // 0..100
  muted: boolean;
}

export interface AudioSettings {
  muted: boolean;
  bgm: AudioChannelSetting;
  epochMusic: AudioChannelSetting;
  craftSfx: AudioChannelSetting;
  uiSfx: AudioChannelSetting;
}

export interface ReactionResult {
  status: 'success' | 'fail';
  isNewElement: boolean;
  isNewRecipe: boolean;
  element?: ElementDef;
  unlockedEpoch?: EpochId;
  funnyFail?: string;
  patentCompleted?: ElementDef;
  streakBonus?: boolean;
  newAchievements: AchievementDef[];
  pairKey: string;
}
