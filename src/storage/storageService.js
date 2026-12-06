/**
 * Safe persistence service for EVRIKA.
 * Abstracted so VK Bridge (VKWebAppStorageGet / VKWebAppStorageSet) can be plugged in cleanly.
 */

const SAVE_KEY = 'alchemy_save_v2';
let memoryFallback = null;

export function getDefaultAudioSettings() {
  return {
    muted: false,
    bgm: { volume: 8, muted: false },
    epochMusic: { volume: 60, muted: false },
    craftSfx: { volume: 60, muted: false },
    uiSfx: { volume: 60, muted: false },
  };
}

function clampPercent(val, fallback) {
  return typeof val === 'number' && Number.isFinite(val)
    ? Math.max(0, Math.min(100, Math.round(val)))
    : fallback;
}

function normalizeAudio(rawAudio, fallbackMuted, fallbackMusicMuted) {
  const def = getDefaultAudioSettings();
  if (!rawAudio || typeof rawAudio !== 'object') {
    return {
      ...def,
      muted: Boolean(fallbackMuted),
      bgm: { ...def.bgm, muted: Boolean(fallbackMusicMuted) },
    };
  }
  return {
    muted: typeof rawAudio.muted === 'boolean' ? rawAudio.muted : Boolean(fallbackMuted),
    bgm: {
      volume: clampPercent(rawAudio.bgm?.volume, def.bgm.volume),
      muted: typeof rawAudio.bgm?.muted === 'boolean' ? rawAudio.bgm.muted : Boolean(fallbackMusicMuted),
    },
    epochMusic: {
      volume: clampPercent(rawAudio.epochMusic?.volume, def.epochMusic.volume),
      muted: typeof rawAudio.epochMusic?.muted === 'boolean' ? rawAudio.epochMusic.muted : false,
    },
    craftSfx: {
      volume: clampPercent(rawAudio.craftSfx?.volume, def.craftSfx.volume),
      muted: typeof rawAudio.craftSfx?.muted === 'boolean' ? rawAudio.craftSfx.muted : false,
    },
    uiSfx: {
      volume: clampPercent(rawAudio.uiSfx?.volume, def.uiSfx.volume),
      muted: typeof rawAudio.uiSfx?.muted === 'boolean' ? rawAudio.uiSfx.muted : false,
    },
  };
}

function normalizeSaveState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  if (raw.version !== 1 && raw.version !== 2) {
    return null;
  }

  const muted = typeof raw.muted === 'boolean' ? raw.muted : false;
  const musicMuted = typeof raw.musicMuted === 'boolean' ? raw.musicMuted : false;
  const audio = normalizeAudio(raw.audio, muted, musicMuted);

  return {
    version: 1,
    unlockedIds: Array.isArray(raw.unlockedIds)
      ? raw.unlockedIds.filter((id) => typeof id === 'number' && Number.isFinite(id))
      : [],
    triedPairs: Array.isArray(raw.triedPairs)
      ? raw.triedPairs.filter((p) => typeof p === 'string')
      : [],
    discoveredRecipes: Array.isArray(raw.discoveredRecipes)
      ? raw.discoveredRecipes.filter((r) => typeof r === 'string')
      : [],
    recentDiscoveries: Array.isArray(raw.recentDiscoveries)
      ? raw.recentDiscoveries.filter((id) => typeof id === 'number' && Number.isFinite(id))
      : [],
    patentsCompleted:
      typeof raw.patentsCompleted === 'number' && Number.isFinite(raw.patentsCompleted)
        ? Math.max(0, raw.patentsCompleted)
        : 0,
    currentPatentId:
      typeof raw.currentPatentId === 'number' && Number.isFinite(raw.currentPatentId)
        ? raw.currentPatentId
        : null,
    hintCharges:
      typeof raw.hintCharges === 'number' && Number.isFinite(raw.hintCharges)
        ? Math.max(0, raw.hintCharges)
        : 3,
    streak:
      typeof raw.streak === 'number' && Number.isFinite(raw.streak)
        ? Math.max(0, raw.streak)
        : 0,
    maxStreak:
      typeof raw.maxStreak === 'number' && Number.isFinite(raw.maxStreak)
        ? Math.max(0, raw.maxStreak)
        : 0,
    unlockedAchievements: Array.isArray(raw.unlockedAchievements)
      ? raw.unlockedAchievements.filter((a) => typeof a === 'string')
      : [],
    seenEpochs: Array.isArray(raw.seenEpochs)
      ? raw.seenEpochs.filter((e) => typeof e === 'number' && e >= 1 && e <= 5)
      : [1],
    chainMode: typeof raw.chainMode === 'boolean' ? raw.chainMode : true,
    muted: audio.muted,
    musicMuted: audio.bgm.muted,
    audio,
    hideCompleted: typeof raw.hideCompleted === 'boolean' ? raw.hideCompleted : false,
  };
}

export async function loadProgress() {
  try {
    const rawStr = window.localStorage.getItem(SAVE_KEY);
    if (rawStr) {
      const parsed = JSON.parse(rawStr);
      const normalized = normalizeSaveState(parsed);
      if (normalized) {
        memoryFallback = normalized;
        return normalized;
      }
    }
  } catch {
    // Fallback to session memory if localStorage is blocked in third-party iframe
  }
  return memoryFallback ? normalizeSaveState(memoryFallback) : null;
}

export async function saveProgress(data) {
  const payload = { ...data, version: 1 };
  memoryFallback = payload;
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore SecurityError / QuotaExceededError in incognito or restricted WebViews
  }
}

export async function resetProgress(preserveAudio = true) {
  let savedAudio = getDefaultAudioSettings();
  if (preserveAudio) {
    const existing = await loadProgress();
    if (existing?.audio) {
      savedAudio = existing.audio;
    }
  }

  memoryFallback = null;
  try {
    window.localStorage.removeItem(SAVE_KEY);
  } catch {
    // Ignore storage removal errors
  }

  if (preserveAudio) {
    await saveProgress({
      version: 1,
      unlockedIds: [1, 2, 3, 4],
      triedPairs: [],
      discoveredRecipes: [],
      recentDiscoveries: [],
      patentsCompleted: 0,
      currentPatentId: null,
      hintCharges: 3,
      streak: 0,
      maxStreak: 0,
      unlockedAchievements: [],
      seenEpochs: [1],
      chainMode: true,
      muted: savedAudio.muted,
      musicMuted: savedAudio.bgm.muted,
      audio: savedAudio,
      hideCompleted: false,
    });
  }
}
