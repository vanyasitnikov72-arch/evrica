import type { ElementDef } from '../types';

export interface AchievementDef {
  id: string;
  title: string;
  desc: string;
  progress?: (ctx: {
    unlocked: Set<number>;
    patentsCompleted: number;
    maxStreak: number;
  }) => { current: number; total: number };
  check: (ctx: {
    unlocked: Set<number>;
    patentsCompleted: number;
    maxStreak: number;
  }) => boolean;
}

export declare const PATENT_TEXTS: Record<number, string>;
export declare function getPatentPrompt(element: ElementDef): string;
export declare const FUNNY_FAILS: Record<string, string>;
export declare const ACHIEVEMENTS: AchievementDef[];
