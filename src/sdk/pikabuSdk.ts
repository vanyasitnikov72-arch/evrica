interface PkbRewardedAd {
  isSupported?: boolean;
  canShow: () => Promise<boolean>;
  show: () => Promise<{ reward?: boolean }>;
}

interface PkbFullscreenAd {
  isSupported?: boolean;
  canShow: () => Promise<boolean>;
  show: () => Promise<{ rendered?: boolean; reason?: string }>;
}

interface PkbSdkInstance {
  gameStarted: () => Promise<void>;
  ads?: {
    rewarded?: PkbRewardedAd;
    fullscreen?: PkbFullscreenAd;
  };
}

declare global {
  interface Window {
    PkbSDK?: {
      init: () => Promise<PkbSdkInstance>;
    };
  }
}

let sdkPromise: Promise<PkbSdkInstance | null> | null = null;
let sdkInstance: PkbSdkInstance | null = null;
let gameStartedSent = false;

function waitForPkbGlobal(timeoutMs = 2500): Promise<typeof window.PkbSDK | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.PkbSDK) return Promise.resolve(window.PkbSDK);

  return new Promise((resolve) => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      if (window.PkbSDK) {
        window.clearInterval(timer);
        resolve(window.PkbSDK);
      } else if (Date.now() - start >= timeoutMs) {
        window.clearInterval(timer);
        resolve(null);
      }
    }, 80);
  });
}

export async function initPikabuSdk(): Promise<PkbSdkInstance | null> {
  if (sdkInstance) return sdkInstance;
  if (sdkPromise) return sdkPromise;

  sdkPromise = (async () => {
    try {
      const pkb = await waitForPkbGlobal();
      if (!pkb || typeof pkb.init !== 'function') return null;
      sdkInstance = await pkb.init();
      return sdkInstance;
    } catch {
      // Expected outside games.pikabu.ru or when blocked by adblocker
      return null;
    }
  })();

  return sdkPromise;
}

export async function notifyGameStarted(): Promise<void> {
  if (gameStartedSent) return;
  try {
    const sdk = await initPikabuSdk();
    if (!sdk || typeof sdk.gameStarted !== 'function') return;
    gameStartedSent = true;
    await sdk.gameStarted();
  } catch {
    // Ignore outside Pikabu host
  }
}

export async function isRewardedAdAvailable(): Promise<boolean> {
  try {
    const sdk = await initPikabuSdk();
    const rewarded = sdk?.ads?.rewarded;
    if (!rewarded || rewarded.isSupported === false) return false;
    return await rewarded.canShow();
  } catch {
    return false;
  }
}

export async function showRewardedAd(
  onPauseAudio: () => void,
  onResumeAudio: () => void
): Promise<boolean> {
  try {
    const sdk = await initPikabuSdk();
    const rewarded = sdk?.ads?.rewarded;
    if (!rewarded || rewarded.isSupported === false) return false;

    const canShow = await rewarded.canShow();
    if (!canShow) return false;

    onPauseAudio();
    try {
      const result = await rewarded.show();
      return Boolean(result?.reward);
    } finally {
      onResumeAudio();
    }
  } catch {
    onResumeAudio();
    return false;
  }
}

export async function showFullscreenAd(
  onPauseAudio: () => void,
  onResumeAudio: () => void
): Promise<boolean> {
  try {
    const sdk = await initPikabuSdk();
    const fullscreen = sdk?.ads?.fullscreen;
    if (!fullscreen || fullscreen.isSupported === false) return false;

    const canShow = await fullscreen.canShow();
    if (!canShow) return false;

    onPauseAudio();
    try {
      const result = await fullscreen.show();
      return Boolean(result?.rendered);
    } finally {
      onResumeAudio();
    }
  } catch {
    onResumeAudio();
    return false;
  }
}
