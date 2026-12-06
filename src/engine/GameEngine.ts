import {
  ELEMENTS,
  ELEMENTS_BY_ID,
  EPOCHS as DATA_EPOCHS,
  RECIPES,
  findRecipe,
  getRemainingCount,
} from '../data/gameData.js';
import {
  ACHIEVEMENTS,
  FUNNY_FAILS,
  type AchievementDef,
} from '../data/mechanicsData.js';
import type { AudioSettings, ElementDef, EpochId, EpochMeta, ReactionResult, SaveState } from '../types';
import type { StorageAdapter } from '../storage/StorageAdapter';

export const STARTER_IDS: readonly number[] = [1, 2, 3, 4];

const EPOCH_EXTRA: Record<EpochId, { shortName: string; romans: string }> = {
  1: { shortName: 'Зарожд.', romans: 'I' },
  2: { shortName: 'Древн.', romans: 'II' },
  3: { shortName: 'Индустр.', romans: 'III' },
  4: { shortName: 'Соврем.', romans: 'IV' },
  5: { shortName: 'Будущее', romans: 'V' },
};

export const EPOCHS_LIST: EpochMeta[] = ([1, 2, 3, 4, 5] as EpochId[]).map((id) => ({
  id,
  name: DATA_EPOCHS[id].name,
  shortName: EPOCH_EXTRA[id].shortName,
  color: DATA_EPOCHS[id].color,
  romans: EPOCH_EXTRA[id].romans,
  unlockBy: DATA_EPOCHS[id].unlockBy,
}));

export function makePairKey(a: number, b: number): string {
  return a <= b ? `${a}_${b}` : `${b}_${a}`;
}

export class GameEngine {
  private readonly storage: StorageAdapter;
  private readonly epochTotals = new Map<EpochId, number>();

  private unlockedIds = new Set<number>();
  private triedPairs = new Set<string>();
  private discoveredRecipes = new Set<string>();
  private recentDiscoveries: number[] = [];

  public patentsCompleted = 0;
  public currentPatentId: number | null = null;
  public hintCharges = 3;
  public streak = 0;
  public maxStreak = 0;
  private unlockedAchievements = new Set<string>();
  private seenEpochs = new Set<EpochId>([1]);

  public chainMode = true;
  public muted = false;
  public musicMuted = false;
  public audio: AudioSettings = GameEngine.createDefaultAudio();
  public hideCompleted = false;

  static createDefaultAudio(): AudioSettings {
    return {
      muted: false,
      bgm: { volume: 8, muted: false },
      epochMusic: { volume: 60, muted: false },
      craftSfx: { volume: 60, muted: false },
      uiSfx: { volume: 60, muted: false },
    };
  }

  constructor(storage: StorageAdapter) {
    this.storage = storage;

    for (const el of ELEMENTS) {
      this.epochTotals.set(el.epoch, (this.epochTotals.get(el.epoch) ?? 0) + 1);
    }

    this.resetInMemory();
  }

  private resetInMemory(): void {
    this.unlockedIds = new Set<number>(STARTER_IDS);
    this.triedPairs.clear();
    this.discoveredRecipes.clear();
    this.recentDiscoveries = [];
    this.patentsCompleted = 0;
    this.currentPatentId = null;
    this.hintCharges = 3;
    this.streak = 0;
    this.maxStreak = 0;
    this.unlockedAchievements.clear();
    this.seenEpochs = new Set<EpochId>([1]);
  }

  async init(): Promise<void> {
    const saved = await this.storage.load();
    if (saved && (saved.version === 1 || saved.version === 2)) {
      this.unlockedIds = new Set(
        (saved.unlockedIds || []).filter((id) => Boolean(ELEMENTS_BY_ID[id]))
      );
      for (const id of STARTER_IDS) {
        this.unlockedIds.add(id);
      }
      this.triedPairs = new Set(saved.triedPairs || []);
      this.discoveredRecipes = new Set(saved.discoveredRecipes || []);
      this.recentDiscoveries = (saved.recentDiscoveries || []).filter((id) =>
        Boolean(ELEMENTS_BY_ID[id])
      );
      this.patentsCompleted = saved.patentsCompleted ?? 0;
      this.currentPatentId =
        saved.currentPatentId && ELEMENTS_BY_ID[saved.currentPatentId] ? saved.currentPatentId : null;
      this.hintCharges = saved.hintCharges ?? 3;
      this.streak = saved.streak ?? 0;
      this.maxStreak = saved.maxStreak ?? 0;
      this.unlockedAchievements = new Set(saved.unlockedAchievements || []);
      this.seenEpochs = new Set<EpochId>(saved.seenEpochs?.length ? saved.seenEpochs : [1]);
      this.chainMode = saved.chainMode ?? true;
      this.muted = saved.muted ?? false;
      this.musicMuted = saved.musicMuted ?? false;
      const def = GameEngine.createDefaultAudio();
      if (saved.audio) {
        this.audio = {
          muted: saved.audio.muted ?? this.muted,
          bgm: {
            volume: saved.audio.bgm?.volume ?? def.bgm.volume,
            muted: saved.audio.bgm?.muted ?? this.musicMuted,
          },
          epochMusic: {
            volume: saved.audio.epochMusic?.volume ?? def.epochMusic.volume,
            muted: saved.audio.epochMusic?.muted ?? false,
          },
          craftSfx: {
            volume: saved.audio.craftSfx?.volume ?? def.craftSfx.volume,
            muted: saved.audio.craftSfx?.muted ?? false,
          },
          uiSfx: {
            volume: saved.audio.uiSfx?.volume ?? def.uiSfx.volume,
            muted: saved.audio.uiSfx?.muted ?? false,
          },
        };
      } else {
        this.audio = {
          ...def,
          muted: this.muted,
          bgm: { ...def.bgm, muted: this.musicMuted },
        };
      }
      this.muted = this.audio.muted;
      this.hideCompleted = saved.hideCompleted ?? false;
    }
  }

  async persist(): Promise<void> {
    const state: SaveState = {
      version: 1,
      unlockedIds: Array.from(this.unlockedIds),
      triedPairs: Array.from(this.triedPairs),
      discoveredRecipes: Array.from(this.discoveredRecipes),
      recentDiscoveries: this.recentDiscoveries,
      patentsCompleted: this.patentsCompleted,
      currentPatentId: this.currentPatentId,
      hintCharges: this.hintCharges,
      streak: this.streak,
      maxStreak: this.maxStreak,
      unlockedAchievements: Array.from(this.unlockedAchievements),
      seenEpochs: Array.from(this.seenEpochs),
      chainMode: this.chainMode,
      muted: this.audio.muted,
      musicMuted: this.audio.bgm.muted,
      audio: this.audio,
      hideCompleted: this.hideCompleted,
    };
    await this.storage.save(state);
  }

  async resetProgress(): Promise<void> {
    this.resetInMemory();
    await this.storage.clear();
    await this.persist();
  }

  getAllElements(): ElementDef[] {
    return ELEMENTS;
  }

  getUnlockedElements(): ElementDef[] {
    return ELEMENTS.filter((e) => this.unlockedIds.has(e.id));
  }

  getElement(id: number): ElementDef | undefined {
    return ELEMENTS_BY_ID[id];
  }

  isUnlocked(id: number): boolean {
    return this.unlockedIds.has(id);
  }

  hasTried(a: number, b: number): boolean {
    return this.triedPairs.has(makePairKey(a, b));
  }

  isEpochUnlocked(epochId: EpochId): boolean {
    const meta = DATA_EPOCHS[epochId];
    if (!meta) return false;
    if (meta.unlockBy === null) return true;
    return this.unlockedIds.has(meta.unlockBy);
  }

  getHighestUnlockedEpoch(): EpochId {
    let highest: EpochId = 1;
    for (const ep of [2, 3, 4, 5] as EpochId[]) {
      if (this.isEpochUnlocked(ep)) {
        highest = ep;
      }
    }
    return highest;
  }

  getEpochProgress(epochId: EpochId): { unlocked: number; total: number } {
    const total = this.epochTotals.get(epochId) ?? 0;
    let unlocked = 0;
    for (const el of ELEMENTS) {
      if (el.epoch === epochId && this.unlockedIds.has(el.id)) {
        unlocked++;
      }
    }
    return { unlocked, total };
  }

  getRemainingRecipesCount(elementId: number): number {
    return getRemainingCount(elementId, this.unlockedIds);
  }

  isCraftableNow(elementId: number): boolean {
    if (this.unlockedIds.has(elementId)) return false;
    for (const r of RECIPES) {
      if (r.result === elementId && this.unlockedIds.has(r.a) && this.unlockedIds.has(r.b)) {
        return true;
      }
    }
    return false;
  }

  getCraftableCount(): number {
    let count = 0;
    for (const el of ELEMENTS) {
      if (this.isCraftableNow(el.id)) count++;
    }
    return count;
  }

  getPrimaryRecipe(elementId: number): { a: number; b: number } | null {
    for (const r of RECIPES) {
      if (r.result === elementId) {
        return { a: r.a, b: r.b };
      }
    }
    return null;
  }

  getDiscoveredFormulasFor(elementId: number): Array<{ a: ElementDef; b: ElementDef }> {
    const formulas: Array<{ a: ElementDef; b: ElementDef }> = [];
    for (const r of RECIPES) {
      if (r.result === elementId) {
        const key = makePairKey(r.a, r.b);
        if (this.discoveredRecipes.has(key)) {
          const elA = ELEMENTS_BY_ID[r.a];
          const elB = ELEMENTS_BY_ID[r.b];
          if (elA && elB) formulas.push({ a: elA, b: elB });
        }
      }
    }
    return formulas;
  }

  getRecentDiscoveries(limit = 5): ElementDef[] {
    return this.recentDiscoveries
      .slice(0, limit)
      .map((id) => ELEMENTS_BY_ID[id])
      .filter((el): el is ElementDef => Boolean(el));
  }

  /**
   * Finds a random craftable recipe whose ingredients are unlocked and result is still locked.
   */
  getHint(): { a: ElementDef; b: ElementDef; result: ElementDef } | null {
    const candidates = RECIPES.filter(
      (r) =>
        this.unlockedIds.has(r.a) &&
        this.unlockedIds.has(r.b) &&
        !this.unlockedIds.has(r.result)
    );
    if (candidates.length === 0) return null;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    const a = ELEMENTS_BY_ID[pick.a];
    const b = ELEMENTS_BY_ID[pick.b];
    const result = ELEMENTS_BY_ID[pick.result];
    if (!a || !b || !result) return null;
    return { a, b, result };
  }

  useHintCharge(): { ok: boolean; hint?: { a: ElementDef; b: ElementDef; result: ElementDef } | null } {
    if (this.hintCharges <= 0) {
      return { ok: false };
    }
    const hint = this.getHint();
    if (!hint) {
      return { ok: true, hint: null };
    }
    this.hintCharges--;
    void this.persist();
    return { ok: true, hint };
  }

  /**
   * Ensures a valid Patent order is active (1-2 craft steps away from unlocked elements).
   */
  getCurrentPatent(): ElementDef | null {
    if (this.currentPatentId !== null && !this.unlockedIds.has(this.currentPatentId)) {
      return ELEMENTS_BY_ID[this.currentPatentId] ?? null;
    }
    return this.pickNextPatent();
  }

  pickNextPatent(): ElementDef | null {
    // Step 1: elements directly craftable right now
    const step1 = new Set<number>();
    for (const r of RECIPES) {
      if (this.unlockedIds.has(r.a) && this.unlockedIds.has(r.b) && !this.unlockedIds.has(r.result)) {
        step1.add(r.result);
      }
    }

    // Step 2: elements craftable using unlocked + step1
    const withStep1 = new Set<number>([...this.unlockedIds, ...step1]);
    const step2 = new Set<number>();
    for (const r of RECIPES) {
      if (withStep1.has(r.a) && withStep1.has(r.b) && !this.unlockedIds.has(r.result)) {
        step2.add(r.result);
      }
    }

    const poolIds = step2.size > 0 ? Array.from(step2) : Array.from(step1);
    if (poolIds.length === 0) {
      this.currentPatentId = null;
      return null;
    }

    const chosenId = poolIds[Math.floor(Math.random() * poolIds.length)];
    this.currentPatentId = chosenId;
    void this.persist();
    return ELEMENTS_BY_ID[chosenId] ?? null;
  }

  hasSeenEpoch(epochId: EpochId): boolean {
    return this.seenEpochs.has(epochId);
  }

  markEpochSeen(epochId: EpochId): void {
    this.seenEpochs.add(epochId);
    void this.persist();
  }

  isAchievementUnlocked(id: string): boolean {
    return this.unlockedAchievements.has(id);
  }

  getUnlockedAchievementsCount(): number {
    return this.unlockedAchievements.size;
  }

  getAchievementProgress(id: string): { current: number; total: number } | null {
    const ach = ACHIEVEMENTS.find((a) => a.id === id);
    if (!ach?.progress) return null;
    return ach.progress({
      unlocked: this.unlockedIds,
      patentsCompleted: this.patentsCompleted,
      maxStreak: this.maxStreak,
    });
  }

  // --- Testing / Admin helpers ---
  devUnlockEpoch(epochId: EpochId): void {
    for (const el of ELEMENTS) {
      if (el.epoch === epochId) {
        this.unlockedIds.add(el.id);
      }
    }
    this.evaluateAchievements();
    void this.persist();
  }

  devUnlockAll(): void {
    for (const el of ELEMENTS) {
      this.unlockedIds.add(el.id);
    }
    this.evaluateAchievements();
    void this.persist();
  }

  devUnlockElement(id: number): void {
    if (ELEMENTS_BY_ID[id]) {
      this.unlockedIds.add(id);
      this.evaluateAchievements();
      void this.persist();
    }
  }

  devUnlockAllAchievements(): void {
    for (const ach of ACHIEVEMENTS) {
      this.unlockedAchievements.add(ach.id);
    }
    void this.persist();
  }

  devSetStreak(n: number): void {
    this.streak = n;
    if (n > this.maxStreak) this.maxStreak = n;
    this.evaluateAchievements();
    void this.persist();
  }

  devAddHints(n: number): void {
    this.hintCharges += n;
    void this.persist();
  }

  private evaluateAchievements(): AchievementDef[] {
    const newlyUnlocked: AchievementDef[] = [];
    const ctx = {
      unlocked: this.unlockedIds,
      patentsCompleted: this.patentsCompleted,
      maxStreak: this.maxStreak,
    };
    for (const ach of ACHIEVEMENTS) {
      if (!this.unlockedAchievements.has(ach.id) && ach.check(ctx)) {
        this.unlockedAchievements.add(ach.id);
        newlyUnlocked.push(ach);
      }
    }
    return newlyUnlocked;
  }

  getStats(): { unlocked: number; total: number; recipesFound: number; totalRecipes: number } {
    return {
      unlocked: this.unlockedIds.size,
      total: ELEMENTS.length,
      recipesFound: this.discoveredRecipes.size,
      totalRecipes: RECIPES.length,
    };
  }

  combine(idA: number, idB: number): ReactionResult {
    const pairKey = makePairKey(idA, idB);
    this.triedPairs.add(pairKey);

    const resultId = findRecipe(idA, idB);
    if (resultId === null) {
      this.streak = 0;
      void this.persist();
      return {
        status: 'fail',
        isNewElement: false,
        isNewRecipe: false,
        funnyFail: FUNNY_FAILS[pairKey],
        newAchievements: [],
        pairKey,
      };
    }

    const resultEl = ELEMENTS_BY_ID[resultId];
    if (!resultEl) {
      this.streak = 0;
      void this.persist();
      return {
        status: 'fail',
        isNewElement: false,
        isNewRecipe: false,
        newAchievements: [],
        pairKey,
      };
    }

    const isNewElement = !this.unlockedIds.has(resultId);
    const isNewRecipe = !this.discoveredRecipes.has(pairKey);

    this.unlockedIds.add(resultId);
    this.discoveredRecipes.add(pairKey);

    let streakBonus = false;
    if (isNewElement) {
      this.recentDiscoveries = [
        resultId,
        ...this.recentDiscoveries.filter((id) => id !== resultId),
      ].slice(0, 8);
      this.streak++;
      if (this.streak > this.maxStreak) {
        this.maxStreak = this.streak;
      }
      if (this.streak > 0 && this.streak % 5 === 0) {
        this.hintCharges++;
        streakBonus = true;
      }
    }

    let patentCompleted: ElementDef | undefined;
    if (this.currentPatentId === resultId) {
      this.patentsCompleted++;
      this.hintCharges++;
      this.currentPatentId = null;
      patentCompleted = resultEl;
    }

    let unlockedEpoch: EpochId | undefined;
    if (isNewElement) {
      for (const ep of [2, 3, 4, 5] as EpochId[]) {
        if (DATA_EPOCHS[ep].unlockBy === resultId) {
          unlockedEpoch = ep;
          break;
        }
      }
    }

    const newAchievements = this.evaluateAchievements();
    void this.persist();

    return {
      status: 'success',
      isNewElement,
      isNewRecipe,
      element: resultEl,
      unlockedEpoch,
      patentCompleted,
      streakBonus,
      newAchievements,
      pairKey,
    };
  }
}
