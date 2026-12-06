import type { SaveState } from '../types';
import { loadProgress, resetProgress, saveProgress } from './storageService.js';

/**
 * Abstract storage layer for game progress.
 * Allows swapping localStorage for VK Bridge Storage or cloud saves without touching engine logic.
 */
export interface StorageAdapter {
  load(): Promise<SaveState | null>;
  save(state: SaveState): Promise<void>;
  clear(): Promise<void>;
}

export class LocalStorageAdapter implements StorageAdapter {
  constructor(_key = 'alchemy_save_v2') {}

  async load(): Promise<SaveState | null> {
    return loadProgress();
  }

  async save(state: SaveState): Promise<void> {
    await saveProgress(state);
  }

  async clear(): Promise<void> {
    await resetProgress(true);
  }
}
