import { EPOCHS_LIST, type GameEngine } from '../engine/GameEngine';
import type { EpochId } from '../types';

let lastDisplayedEpoch: EpochId | null = null;

/**
 * Vintage engraving "World Window" displaying the active epoch illustration
 * with seamless 0.55s in-place crossfade, Ken Burns breathing, caption, and progress bar.
 */
export function renderDiorama(
  container: HTMLElement,
  engine: GameEngine,
  displayEpoch: EpochId
): void {
  const meta = EPOCHS_LIST.find((e) => e.id === displayEpoch) ?? EPOCHS_LIST[0];
  const progress = engine.getEpochProgress(displayEpoch);
  const pct = progress.total > 0 ? Math.round((progress.unlocked / progress.total) * 100) : 0;

  // Fast in-place update if the 5 stacked layers already exist (seamless CSS transitions!)
  const existingStage = container.querySelector('.diorama-stage');
  if (existingStage) {
    existingStage.querySelectorAll<HTMLImageElement>('.diorama-img').forEach((img) => {
      const ep = Number(img.dataset.epochImg);
      img.classList.toggle('is-active', ep === displayEpoch);
    });
    const titleEl = existingStage.querySelector<HTMLSpanElement>('.diorama-title-text');
    if (titleEl) titleEl.textContent = `${meta.romans}. ${meta.name.toUpperCase()}`;
    const countEl = existingStage.querySelector<HTMLSpanElement>('.diorama-count');
    if (countEl) countEl.textContent = `${progress.unlocked}/${progress.total}`;
    const fillEl = existingStage.querySelector<HTMLDivElement>('.diorama-progress-fill');
    if (fillEl) {
      fillEl.style.width = `${pct}%`;
      fillEl.style.backgroundColor = meta.color;
    }
    lastDisplayedEpoch = displayEpoch;
    return;
  }

  const prevEpoch = lastDisplayedEpoch ?? displayEpoch;
  const shouldCrossfade = lastDisplayedEpoch !== null && lastDisplayedEpoch !== displayEpoch;

  const imgsHtml = ([1, 2, 3, 4, 5] as EpochId[])
    .map((ep) => {
      const isInitialActive = shouldCrossfade ? ep === prevEpoch : ep === displayEpoch;
      return `<img
        class="diorama-img ${isInitialActive ? 'is-active' : ''}"
        data-epoch-img="${ep}"
        src="./epoch-${ep}.jpg"
        alt="${EPOCHS_LIST.find((e) => e.id === ep)?.name ?? ''}"
        decoding="async"
      />`;
    })
    .join('');

  container.innerHTML = `
    <div class="diorama-stage">
      ${imgsHtml}
      <div class="diorama-scrim" aria-hidden="true"></div>
      <div class="diorama-footer">
        <div class="diorama-caption">
          <span class="diorama-title-text">${meta.romans}. ${meta.name.toUpperCase()}</span>
          <span class="diorama-count">${progress.unlocked}/${progress.total}</span>
        </div>
        <div class="diorama-progress-track">
          <div class="diorama-progress-fill" style="width:${pct}%;background-color:${meta.color};"></div>
        </div>
      </div>
    </div>
  `;

  if (shouldCrossfade) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        container.querySelectorAll<HTMLImageElement>('.diorama-img').forEach((img) => {
          const ep = Number(img.dataset.epochImg);
          img.classList.toggle('is-active', ep === displayEpoch);
        });
      });
    });
  }

  lastDisplayedEpoch = displayEpoch;
}
