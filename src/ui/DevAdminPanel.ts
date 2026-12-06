import type { GameEngine } from '../engine/GameEngine';
import type { EpochId } from '../types';
import { UiIcon } from './icons';

export interface DevAdminActions {
  onClose: () => void;
  onPreviewEpochCard: (ep: EpochId) => void;
  onPreviewFinale: () => void;
  onUnlockEpoch: (ep: EpochId) => void;
  onUnlockAll: () => void;
  onUnlockOnly300: () => void;
  onResetInstant: () => void;
  onCompleteCurrentPatent: () => void;
  onSetStreak: (n: number) => void;
  onAddHints: (n: number) => void;
  onTestAchievementToast: () => void;
  onUnlockAllAchievements: () => void;
}

export function mountDevAdminPanel(
  container: HTMLElement,
  engine: GameEngine,
  actions: DevAdminActions
): void {
  const stats = engine.getStats();

  container.innerHTML = `
    <div class="admin-backdrop" id="admin-backdrop">
      <aside class="admin-drawer" role="dialog" aria-modal="true" aria-label="Админ-панель DEV">
        <header class="admin-header">
          <div class="admin-title-wrap">
            ${UiIcon('terminal', 16)}
            <span>АДМИН-ПАНЕЛЬ (DEV)</span>
          </div>
          <span class="admin-hotkey-hint">F9 / Ctrl+Shift+D</span>
          <button type="button" class="atlas-close-btn" id="admin-close">×</button>
        </header>

        <div class="admin-status-line">
          Элементы: <strong>${stats.unlocked}/${stats.total}</strong> •
          Озарение: <strong>×${engine.streak}</strong> •
          Подсказки: <strong>${engine.hintCharges}</strong> •
          Патенты: <strong>${engine.patentsCompleted}</strong>
        </div>

        <div class="admin-groups">
          <section class="admin-group">
            <h3 class="admin-group-title">1. Просмотр экранов и концовки</h3>
            <div class="admin-btn-grid">
              <button type="button" class="admin-btn" data-preview-epoch="2">Открытка: Эпоха II</button>
              <button type="button" class="admin-btn" data-preview-epoch="3">Открытка: Эпоха III</button>
              <button type="button" class="admin-btn" data-preview-epoch="4">Открытка: Эпоха IV</button>
              <button type="button" class="admin-btn" data-preview-epoch="5">Открытка: Эпоха V</button>
              <button type="button" class="admin-btn is-accent is-full" id="adm-preview-finale">
                Показать концовку (Финал)
              </button>
            </div>
          </section>

          <section class="admin-group">
            <h3 class="admin-group-title">2. Управление прогрессом и элементами</h3>
            <div class="admin-btn-row">
              <button type="button" class="admin-btn" data-unlock-epoch="1">+ Эпоха I</button>
              <button type="button" class="admin-btn" data-unlock-epoch="2">+ Эпоха II</button>
              <button type="button" class="admin-btn" data-unlock-epoch="3">+ Эпоха III</button>
              <button type="button" class="admin-btn" data-unlock-epoch="4">+ Эпоха IV</button>
              <button type="button" class="admin-btn" data-unlock-epoch="5">+ Эпоха V</button>
            </div>
            <div class="admin-btn-grid">
              <button type="button" class="admin-btn is-accent" id="adm-unlock-all">Открыть все 300 элементов</button>
              <button type="button" class="admin-btn" id="adm-unlock-300">Открыть только #300</button>
              <button type="button" class="admin-btn is-danger is-full" id="adm-reset-instant">
                Сбросить прогресс (мгновенно)
              </button>
            </div>
          </section>

          <section class="admin-group">
            <h3 class="admin-group-title">3. Тест механик (Патенты, Озарение, Подсказки)</h3>
            <div class="admin-btn-grid">
              <button type="button" class="admin-btn is-full" id="adm-complete-patent">Выполнить текущий патент</button>
              <button type="button" class="admin-btn" id="adm-streak-3">Озарение ×3</button>
              <button type="button" class="admin-btn" id="adm-streak-5">Озарение ×5</button>
              <button type="button" class="admin-btn is-full" id="adm-add-hints">+10 подсказок</button>
            </div>
          </section>

          <section class="admin-group">
            <h3 class="admin-group-title">4. Тест печатей (достижений)</h3>
            <div class="admin-btn-grid">
              <button type="button" class="admin-btn" id="adm-test-ach-toast">Тест тоста печати</button>
              <button type="button" class="admin-btn is-accent" id="adm-unlock-all-ach">Открыть все печати (10/10)</button>
            </div>
          </section>
        </div>
      </aside>
    </div>
  `;

  container.querySelector('#admin-close')?.addEventListener('click', actions.onClose);
  container.querySelector('#admin-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) actions.onClose();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-preview-epoch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.onPreviewEpochCard(Number(btn.dataset.previewEpoch) as EpochId);
    });
  });

  container.querySelector('#adm-preview-finale')?.addEventListener('click', actions.onPreviewFinale);

  container.querySelectorAll<HTMLButtonElement>('[data-unlock-epoch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.onUnlockEpoch(Number(btn.dataset.unlockEpoch) as EpochId);
    });
  });

  container.querySelector('#adm-unlock-all')?.addEventListener('click', actions.onUnlockAll);
  container.querySelector('#adm-unlock-300')?.addEventListener('click', actions.onUnlockOnly300);
  container.querySelector('#adm-reset-instant')?.addEventListener('click', actions.onResetInstant);
  container.querySelector('#adm-complete-patent')?.addEventListener('click', actions.onCompleteCurrentPatent);
  container.querySelector('#adm-streak-3')?.addEventListener('click', () => actions.onSetStreak(3));
  container.querySelector('#adm-streak-5')?.addEventListener('click', () => actions.onSetStreak(5));
  container.querySelector('#adm-add-hints')?.addEventListener('click', () => actions.onAddHints(10));
  container.querySelector('#adm-test-ach-toast')?.addEventListener('click', actions.onTestAchievementToast);
  container.querySelector('#adm-unlock-all-ach')?.addEventListener('click', actions.onUnlockAllAchievements);
}
