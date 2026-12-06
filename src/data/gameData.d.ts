import type { EpochId } from '../types';

export interface GameEpochInfo {
  id: EpochId;
  name: string;
  color: string;
  unlockBy: number | null;
}

export interface GameElementInfo {
  id: number;
  code: string;
  name: string;
  epoch: EpochId;
  quote: string;
}

export interface GameRecipeInfo {
  a: number;
  b: number;
  result: number;
}

export declare const EPOCHS: Record<EpochId, GameEpochInfo>;
export declare const ELEMENTS: GameElementInfo[];
export declare const ELEMENTS_BY_ID: Record<number, GameElementInfo>;
export declare const RECIPES: GameRecipeInfo[];

export declare function findRecipe(idA: number, idB: number): number | null;
export declare function getRemainingCount(elementId: number, discoveredSet: Set<number>): number;
