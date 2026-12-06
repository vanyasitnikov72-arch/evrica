import type { AudioSettings, SaveState } from '../types';

export declare function getDefaultAudioSettings(): AudioSettings;
export declare function loadProgress(): Promise<SaveState | null>;
export declare function saveProgress(data: SaveState): Promise<void>;
export declare function resetProgress(preserveAudio?: boolean): Promise<void>;
