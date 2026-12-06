import './style.css';
import { EPOCHS_LIST, GameEngine } from './engine/GameEngine';
import { LocalStorageAdapter } from './storage/StorageAdapter';
import { SoundEngine } from './audio/SoundEngine';
import { MusicManager } from './audio/MusicManager';
import { notifyGameStarted, showFullscreenAd, showRewardedAd } from './sdk/pikabuSdk';
import { BlueprintIcon, UiIcon } from './ui/icons';
import { renderDiorama } from './ui/Diorama';
import { mountAtlasOverlay } from './ui/AtlasTree';
import { ACHIEVEMENTS, PATENT_TEXTS } from './data/mechanicsData.js';
import { ELEMENT_PALETTE_MAP } from './data/iconPalettes.js';
import type { ElementDef, EpochId } from './types';

const IS_DEV = import.meta.env.DEV;

const storage = new LocalStorageAdapter('alchemy_save_v2');
const engine = new GameEngine(storage);
const sound = new SoundEngine();
const music = new MusicManager(1);

let slotA: number | null = null;
let slotB: number | null = null;
let selectedEpoch: EpochId | 'all' = 'all';
let searchQuery = '';
let statusText = '';
let statusKind: 'neutral' | 'success' | 'fail' | 'hint' = 'neutral';
let statusFadeTimer: number | null = null;
let lastResult: {
  element: ElementDef;
  isNew: boolean;
  formulaA: string;
  formulaB: string;
  stampId: number;
} | null = null;
let lastCraftedId: number | null = null;
let dossierState: { element: ElementDef; isNew: boolean; unlockedEpoch?: EpochId } | null = null;
let achievementsModalOpen = false;
let resetModalOpen = false;
let finaleModalOpen = false;
let audioMixerOpen = false;
let mainMenuOpen = true;
let mainMenuClosing = false;
let menuAudioOpen = false;
let menuHowToPlayOpen = false;
let menuConfirmReset = false;
let mainMenuCloseTimer: number | null = null;
let epochPostcardId: EpochId | null = null;
let epochPostcardTimer: number | null = null;

const EPOCH_POSTCARD_DESCS: Record<number, { title: string; desc: string }> = {
  2: {
    title: 'II. ДРЕВНИЙ МИР',
    desc: 'От первых искр — к городам, ремёслам и великим открытиям.',
  },
  3: {
    title: 'III. ИНДУСТРИАЛИЗАЦИЯ',
    desc: 'Пар, сталь и шестерни меняют облик цивилизации.',
  },
  4: {
    title: 'IV. СОВРЕМЕННОСТЬ',
    desc: 'Электричество, кремний и сети связывают весь мир.',
  },
  5: {
    title: 'V. БУДУЩЕЕ',
    desc: 'Границы планеты пройдены. Впереди — звёзды и новые законы материи.',
  },
};
let completedPatentElement: ElementDef | null = null;
let patentClearTimer: number | null = null;
let epochToast: { badge: string; text: string; color: string } | null = null;
let epochToastTimer: number | null = null;
let achievementToast: { title: string; desc: string } | null = null;
let achievementToastTimer: number | null = null;
let phaseTimers: number[] = [];
let isReacting = false;
let stampSeq = 0;
let persistentDioramaMount: HTMLDivElement | null = null;

function clearPhaseTimers(): void {
  for (const id of phaseTimers) {
    window.clearTimeout(id);
  }
  phaseTimers = [];
}

function getEpochColor(epochId: EpochId): string {
  return EPOCHS_LIST.find((e) => e.id === epochId)?.color ?? '#C85A32';
}

function getEpochName(epochId: EpochId): string {
  return EPOCHS_LIST.find((e) => e.id === epochId)?.name ?? '';
}

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function syncSlotStatus(): void {
  const nameA = slotA !== null ? engine.getElement(slotA)?.name : undefined;
  const nameB = slotB !== null ? engine.getElement(slotB)?.name : undefined;
  statusKind = 'neutral';
  if (nameA && !nameB) {
    statusText = `В Слот А: «${nameA}»`;
  } else if (!nameA && nameB) {
    statusText = `В Слот Б: «${nameB}»`;
  } else {
    statusText = '';
  }
}

function showTopToast(badge: string, text: string, color: string): void {
  epochToast = { badge, text, color };
  if (epochToastTimer !== null) window.clearTimeout(epochToastTimer);
  epochToastTimer = window.setTimeout(() => {
    epochToast = null;
    document.getElementById('epoch-toast')?.remove();
  }, 3600);
}

function isAllAudioMuted(): boolean {
  const a = engine.audio;
  if (a.muted) return true;
  return (
    (a.bgm.muted || a.bgm.volume <= 0) &&
    (a.epochMusic.muted || a.epochMusic.volume <= 0) &&
    (a.craftSfx.muted || a.craftSfx.volume <= 0) &&
    (a.uiSfx.muted || a.uiSfx.volume <= 0)
  );
}

function syncAudioSystems(): void {
  sound.applySettings(engine.audio);
  music.applySettings(engine.audio);
}

function pauseAllAudioForAd(): void {
  sound.pauseForAd();
  music.pauseForAd();
}

function resumeAllAudioAfterAd(): void {
  sound.resumeAfterAd();
  music.resumeAfterAd();
}

type AudioChannelKey = 'bgm' | 'epochMusic' | 'craftSfx' | 'uiSfx';

const AUDIO_CHANNELS: {
  key: AudioChannelKey;
  label: string;
  icon: 'music' | 'compass' | 'sparkles' | 'stamp';
}[] = [
  { key: 'bgm', label: 'Фоновая музыка', icon: 'music' },
  { key: 'epochMusic', label: 'Темы эпох (открытки)', icon: 'compass' },
  { key: 'craftSfx', label: 'Звуки стихий и крафта', icon: 'sparkles' },
  { key: 'uiSfx', label: 'Интерфейс и печати', icon: 'stamp' },
];

function renderAudioMixerBody(): string {
  const masterMuted = engine.audio.muted;

  return `
    <div class="mixer-channels">
      ${AUDIO_CHANNELS.map((ch) => {
        const st = engine.audio[ch.key];
        const chMuted = masterMuted || st.muted || st.volume <= 0;
        return `
          <div class="mixer-row">
            <div class="mixer-row-head">
              <button
                class="mixer-ch-btn ${chMuted ? 'is-muted' : ''}"
                type="button"
                data-mixer-toggle="${ch.key}"
                title="${st.muted ? 'Включить канал' : 'Выключить канал'}"
              >${UiIcon(ch.icon, 14)}</button>
              <span class="mixer-ch-label">${ch.label}</span>
              <span class="mixer-ch-val" data-mixer-val="${ch.key}">${st.muted ? '0' : st.volume}%</span>
            </div>
            <input
              class="mixer-slider ${chMuted ? 'is-muted' : ''}"
              type="range"
              min="0"
              max="100"
              value="${st.volume}"
              data-mixer-slider="${ch.key}"
              aria-label="${ch.label}"
              style="--pct: ${st.volume}%"
            />
          </div>
        `;
      }).join('')}
    </div>
    <div class="mixer-footer">
      <button class="mixer-foot-btn" id="btn-mixer-mute-all" type="button">
        ${masterMuted ? 'Вкл. всё' : 'Выкл. всё'}
      </button>
      <button class="mixer-foot-btn" id="btn-mixer-reset" type="button">По умолчанию</button>
    </div>
  `;
}

const MENU_SPARKS = Array.from({ length: 18 }, (_, i) => {
  const left = ((i * 37 + 11) % 94) + 3;
  const size = 2 + (i % 3);
  const dur = 9 + (i % 7) * 2.1;
  const delay = -((i * 1.9) % dur);
  const drift = ((i % 5) - 2) * 14;
  const op = (0.25 + (i % 4) * 0.1).toFixed(2);
  return `<span class="menu-spark" style="left:${left}%;width:${size}px;height:${size}px;animation-duration:${dur.toFixed(1)}s;animation-delay:${delay.toFixed(1)}s;--spark-drift:${drift}px;--spark-op:${op}"></span>`;
}).join('');

function renderMainMenuModal(): string {
  if (!mainMenuOpen) return '';
  const stats = engine.getStats();
  const highestEpoch = engine.getHighestUnlockedEpoch();
  const achUnlockedCount = engine.getUnlockedAchievementsCount();
  const hasProgress = stats.unlocked > 4;

  return `
    <div class="main-menu-backdrop ${mainMenuClosing ? 'is-closing' : ''}" id="main-menu-backdrop" role="dialog" aria-modal="true" aria-label="Главное меню ЭВРИКА">
      <img class="menu-bg-img" src="./epoch-${highestEpoch}.jpg" alt="${escapeHtml(getEpochName(highestEpoch))}" />
      <div class="menu-bg-vignette" aria-hidden="true"></div>
      <div class="menu-sparks" aria-hidden="true">${MENU_SPARKS}</div>

      <div class="menu-stage">
        <div class="menu-title-block">
          <h2 class="menu-title">ЭВРИКА</h2>
          <div class="menu-subtitle-line">
            <span class="menu-kicker">АЛХИМИЯ ЦИВИЛИЗАЦИИ</span>
          </div>
          ${
            hasProgress
              ? `<p class="menu-meta-line">Эпоха: ${escapeHtml(getEpochName(highestEpoch))} &nbsp;•&nbsp; ${stats.unlocked} / ${stats.total} &nbsp;•&nbsp; Печати ${achUnlockedCount}/${ACHIEVEMENTS.length}</p>`
              : `<p class="menu-meta-line is-quote">«От первой искры огня — до Вселенной в колбе»</p>`
          }
        </div>

        <nav class="menu-nav" aria-label="Меню игры">
          <button type="button" class="menu-primary-btn" id="btn-menu-start">
            ${hasProgress ? 'Продолжить' : 'Начать игру'}
          </button>

          <div class="menu-links-col">
            <button
              type="button"
              class="menu-text-link ${menuAudioOpen ? 'is-active' : ''}"
              id="btn-menu-audio"
            >Настройки звука</button>
            <button
              type="button"
              class="menu-text-link ${menuHowToPlayOpen ? 'is-active' : ''}"
              id="btn-menu-guide"
            >Как играть</button>
            ${
              hasProgress
                ? `<button type="button" class="menu-text-link ${menuConfirmReset ? 'is-active' : ''}" id="btn-menu-newgame">Новая игра</button>`
                : ''
            }
          </div>
        </nav>
      </div>

      ${
        menuAudioOpen
          ? `<div class="menu-modal-backdrop" id="menu-submodal-backdrop">
              <div class="menu-modal-card" role="dialog" aria-modal="true" aria-label="Настройки звука">
                <button type="button" class="menu-modal-close" id="btn-menu-submodal-close" title="Закрыть">×</button>
                <h3 class="menu-modal-title">Настройки звука</h3>
                ${renderAudioMixerBody()}
              </div>
            </div>`
          : menuHowToPlayOpen
            ? `<div class="menu-modal-backdrop" id="menu-submodal-backdrop">
                <div class="menu-modal-card" role="dialog" aria-modal="true" aria-label="Как играть">
                  <button type="button" class="menu-modal-close" id="btn-menu-submodal-close" title="Закрыть">×</button>
                  <h3 class="menu-modal-title">Как играть</h3>
                  <div class="menu-guide-steps">
                    <div class="menu-guide-step">
                      <span class="menu-guide-num">1</span>
                      <span>Соединяй элементы в Круге синтеза, чтобы открывать новые изобретения.</span>
                    </div>
                    <div class="menu-guide-step">
                      <span class="menu-guide-num">2</span>
                      <span>Выполняй заказы Патентного бюро — за каждый патент ты получаешь подсказку.</span>
                    </div>
                    <div class="menu-guide-step">
                      <span class="menu-guide-num">3</span>
                      <span>Открой все 5 эпох цивилизации и собери «Вселенную в колбе».</span>
                    </div>
                  </div>
                  <div class="menu-modal-actions">
                    <button type="button" class="menu-modal-btn" id="btn-menu-guide-ok">Понятно</button>
                  </div>
                </div>
              </div>`
            : hasProgress && menuConfirmReset
              ? `<div class="menu-modal-backdrop" id="menu-submodal-backdrop">
                  <div class="menu-modal-card" role="dialog" aria-modal="true" aria-label="Начать заново?">
                    <button type="button" class="menu-modal-close" id="btn-menu-submodal-close" title="Закрыть">×</button>
                    <h3 class="menu-modal-title">Начать заново?</h3>
                    <p class="menu-modal-text">Весь текущий прогресс, открытые элементы и печати будут сброшены.</p>
                    <div class="menu-modal-actions">
                      <button type="button" class="menu-modal-btn" id="btn-menu-cancel-reset">Отмена</button>
                      <button type="button" class="menu-modal-btn is-danger" id="btn-menu-confirm-reset">Сбросить</button>
                    </div>
                  </div>
                </div>`
              : ''
      }
    </div>
  `;
}

function renderAudioMixerPopover(): string {
  if (!audioMixerOpen) return '';
  return `
    <div class="audio-mixer-popover" id="audio-mixer-popover" role="dialog" aria-label="Настройки звука">
      <div class="mixer-title">Настройки звука</div>
      ${renderAudioMixerBody()}
    </div>
  `;
}

function showAchievementToast(title: string, desc: string): void {
  achievementToast = { title, desc };
  sound.playStamp(0.65);
  if (achievementToastTimer !== null) window.clearTimeout(achievementToastTimer);
  achievementToastTimer = window.setTimeout(() => {
    achievementToast = null;
    document.getElementById('ach-toast')?.remove();
  }, 3200);
}

function scheduleStatusFade(delayMs = 3500): void {
  if (statusFadeTimer !== null) window.clearTimeout(statusFadeTimer);
  statusFadeTimer = window.setTimeout(() => {
    statusFadeTimer = null;
    const statusSpan = document.querySelector<HTMLSpanElement>('.console-status > span');
    if (statusSpan) {
      statusSpan.classList.add('is-fading');
      window.setTimeout(() => {
        statusText = '';
        statusKind = 'neutral';
        const s = document.querySelector<HTMLSpanElement>('.console-status > span');
        if (s) {
          s.textContent = '';
          s.classList.remove('is-fading');
        }
      }, 350);
    }
  }, delayMs);
}

function getFilteredElements(): ElementDef[] {
  const unlocked = engine.getUnlockedElements();
  const q = searchQuery.trim().toLowerCase();

  return unlocked.filter((el) => {
    if (selectedEpoch !== 'all' && el.epoch !== selectedEpoch) return false;
    if (engine.hideCompleted && engine.getRemainingRecipesCount(el.id) === 0) return false;
    if (q && !el.name.toLowerCase().includes(q) && !el.code.includes(q)) return false;
    return true;
  });
}

function renderInventoryCardsHtml(filtered: ElementDef[]): string {
  if (filtered.length === 0) {
    return `<div class="empty-inventory">Нет элементов по текущему фильтру.</div>`;
  }

  return filtered
    .map((el) => {
      const epochColor = getEpochColor(el.epoch);
      const rem = engine.getRemainingRecipesCount(el.id);
      const isDone = rem === 0;
      const isSelected = slotA === el.id || slotB === el.id;
      const isTriedWithA = Boolean(slotA !== null && slotB === null && engine.hasTried(slotA, el.id));
      const isLastCrafted = lastCraftedId === el.id;
      return `
        <div
          class="el-card ${isSelected ? 'is-selected' : ''} ${isTriedWithA ? 'is-tried' : ''} ${isDone ? 'is-completed' : ''} ${isLastCrafted ? 'card-last-crafted' : ''}"
          data-id="${el.id}"
          title="${isDone ? 'Все рецепты с этим элементом открыты' : escapeHtml(el.name)}"
        >
          ${isDone ? '<span class="el-done-mark" aria-hidden="true">✓</span>' : ''}
          ${BlueprintIcon(el.id, epochColor)}
          <div class="el-name">${escapeHtml(el.name)}</div>
        </div>
      `;
    })
    .join('');
}

function renderSocketRingSvg(isFilled: boolean): string {
  const stroke = isFilled ? '#9E5322' : '#5C3D22';
  const ticks: string[] = [];
  for (let i = 0; i < 24; i++) {
    const angle = (i * 15 * Math.PI) / 180;
    const r1 = i % 3 === 0 ? 44 : 46;
    const r2 = 49;
    const x1 = (50 + r1 * Math.cos(angle)).toFixed(1);
    const y1 = (50 + r1 * Math.sin(angle)).toFixed(1);
    const x2 = (50 + r2 * Math.cos(angle)).toFixed(1);
    const y2 = (50 + r2 * Math.sin(angle)).toFixed(1);
    ticks.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
  return `
    <svg class="socket-ring-svg" viewBox="0 0 100 100" aria-hidden="true">
      <g class="socket-outer-ring" stroke="${stroke}" stroke-width="1.1" opacity="${isFilled ? '0.85' : '0.45'}" fill="none">
        <circle cx="50" cy="50" r="46" stroke-dasharray="3 2"/>
        ${ticks.join('')}
      </g>
      <circle cx="50" cy="50" r="41" stroke="${stroke}" stroke-width="${isFilled ? '2' : '1.4'}" stroke-dasharray="${isFilled ? 'none' : '4 3'}" fill="none" opacity="${isFilled ? '0.95' : '0.65'}"/>
    </svg>
  `;
}

function spawnCenterBurst(stageEl: HTMLElement | null): void {
  if (!stageEl) return;
  const flash = document.createElement('div');
  flash.className = 'center-flash';
  stageEl.appendChild(flash);

  const ring = document.createElement('div');
  ring.className = 'shockwave-ring';
  stageEl.appendChild(ring);

  const particles = document.createElement('div');
  particles.className = 'center-particles';
  for (let i = 0; i < 14; i++) {
    const angle = (i * Math.PI * 2) / 14 + (Math.random() - 0.5) * 0.25;
    const dist = 36 + Math.random() * 34;
    const tx = Math.round(Math.cos(angle) * dist);
    const ty = Math.round(Math.sin(angle) * dist);
    const isGold = i % 2 === 0;
    const dot = document.createElement('span');
    dot.className = 'particle-dot';
    dot.style.setProperty('--tx', `${tx}px`);
    dot.style.setProperty('--ty', `${ty}px`);
    dot.style.color = isGold ? '#E8A838' : '#2D1E12';
    dot.textContent = isGold ? '✦' : '•';
    particles.appendChild(dot);
  }
  stageEl.appendChild(particles);

  window.setTimeout(() => {
    flash.remove();
    ring.remove();
    particles.remove();
  }, 620);
}

function renderSunburstSvg(): string {
  const rays: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i * 30 * Math.PI) / 180;
    const x1 = (48 + 18 * Math.cos(a)).toFixed(1);
    const y1 = (48 + 18 * Math.sin(a)).toFixed(1);
    const x2 = (48 + 46 * Math.cos(a)).toFixed(1);
    const y2 = (48 + 46 * Math.sin(a)).toFixed(1);
    rays.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
  return `
    <svg class="showcase-sunburst" viewBox="0 0 96 96" aria-hidden="true">
      <g stroke="#D99B38" stroke-width="1.6" stroke-linecap="round">
        ${rays.join('')}
      </g>
    </svg>
  `;
}

function renderPatentCardHtml(): string {
  const displayEl = completedPatentElement ?? engine.getCurrentPatent();
  const isCompleted = completedPatentElement !== null;

  return `
    <section class="patent-card ${isCompleted ? 'is-completed' : ''}" id="patent-card" aria-label="Текущий заказ">
      <div class="patent-seal" aria-hidden="true">
        ${UiIcon('scroll', 16)}
      </div>
      <div class="patent-main">
        <span class="patent-kicker">ЗАКАЗ</span>
        ${
          displayEl
            ? PATENT_TEXTS[displayEl.id]
              ? `<span class="patent-text"><strong class="patent-target">${escapeHtml(displayEl.name)}</strong> — ${escapeHtml(PATENT_TEXTS[displayEl.id])}</span>`
              : `<span class="patent-text">Патентное бюро запрашивает чертёж: <strong class="patent-target">${escapeHtml(displayEl.name)}</strong></span>`
            : `<span class="patent-text">Все чертежи атласа уже запатентованы!</span>`
        }
      </div>
      <div class="patent-right">
        <span class="patent-reward-pill">+1 подсказка</span>
        <span class="patent-count">Выдано: ${engine.patentsCompleted}</span>
      </div>
      ${
        isCompleted
          ? `<div class="patent-stamp-overlay">
               <span class="patent-stamp">ПАТЕНТ ВЫДАН</span>
             </div>`
          : ''
      }
    </section>
  `;
}

function render(): void {
  const root = document.querySelector<HTMLDivElement>('#app');
  if (!root) return;

  const stats = engine.getStats();
  const highestEpoch = engine.getHighestUnlockedEpoch();
  const achUnlockedCount = engine.getUnlockedAchievementsCount();

  const elA = slotA !== null ? engine.getElement(slotA) : undefined;
  const elB = slotB !== null ? engine.getElement(slotB) : undefined;
  const recentList = engine.getRecentDiscoveries(5).slice(0, 5);
  const filtered = getFilteredElements();

  const resultColor = lastResult ? getEpochColor(lastResult.element.epoch) : '#D99B38';
  const hasOne = Boolean(elA || elB);
  const isInsight = engine.streak >= 3;

  root.innerHTML = `
    <div class="app-shell">
      <header class="top-bar">
        <div
          class="brand is-clickable"
          id="brand-home-btn"
          role="button"
          tabindex="0"
          title="Главное меню"
        >
          <span class="brand-kicker">Алхимия Цивилизации</span>
          <h1 class="brand-title">ЭВРИКА</h1>
        </div>
        <div class="top-controls">
          <div class="stat-pill" title="Открыто элементов / рецептов">
            ${stats.unlocked}/${stats.total} • ${stats.recipesFound}/${stats.totalRecipes}
          </div>
          <button
            class="desk-btn"
            id="btn-open-atlas"
            type="button"
            title="Открыть Атлас Эволюции (Древо крафтов)"
          >${UiIcon('tree', 15)}<span>Древо</span></button>
          <button
            class="desk-btn"
            id="btn-open-achievements"
            type="button"
            title="Печати Атласа (Достижения)"
          >${UiIcon('award', 15)}<span>Печати ${achUnlockedCount}/${ACHIEVEMENTS.length}</span></button>
          ${
            IS_DEV
              ? `<button class="desk-btn" id="btn-dev-admin" type="button" title="Админ-панель DEV (F9)">${UiIcon('terminal', 15)}<span>Админ</span></button>`
              : ''
          }
          <div class="audio-mixer-wrap" id="audio-mixer-wrap">
            <button
              class="desk-btn"
              id="btn-audio-mixer"
              type="button"
              aria-expanded="${audioMixerOpen}"
              title="Настройки звука"
            >${UiIcon(isAllAudioMuted() ? 'volumeOff' : 'volumeOn', 16)}<span>Звук</span></button>
            ${renderAudioMixerPopover()}
          </div>
          <button
            class="desk-btn"
            id="btn-reset"
            type="button"
            title="Сбросить прогресс"
          >${UiIcon('reset', 15)}</button>
        </div>
      </header>

      <div class="workbench-layout">
        <aside class="workbench-left">
          <section class="diorama-box" id="diorama-open-atlas" title="Нажмите, чтобы открыть Атлас Эволюции">
            <div id="diorama-mount" style="width:100%;height:100%;"></div>
          </section>

          <section
            class="synthesis-console ${hasOne ? 'has-one' : ''} ${isReacting ? 'is-reacting' : ''} ${isInsight ? 'is-insight' : ''}"
            id="synthesis-console"
          >
            <div class="console-header">
              <div class="console-title-wrap">
                <span class="console-title">Круг Синтеза</span>
                ${
                  isInsight
                    ? `<span class="insight-badge" title="Серия открытий без ошибок">✦ Озарение ×${engine.streak}</span>`
                    : ''
                }
              </div>
              <div class="toggle-row">
                <button
                  type="button"
                  class="brass-switch"
                  id="btn-hint"
                  title="Подсказать доступную комбинацию (зарядов: ${engine.hintCharges})"
                >
                  <span class="brass-led"></span>
                  Подсказка (${engine.hintCharges})
                </button>
                <button
                  type="button"
                  class="brass-switch ${engine.chainMode ? 'is-on' : ''}"
                  id="btn-chain"
                  title="Результат остаётся в Слоте А"
                >
                  <span class="brass-led"></span>
                  Цепочка
                </button>
              </div>
            </div>

            <div class="circle-stage" id="circle-stage">
              <div class="brass-socket ${elA ? 'is-filled' : ''}" id="slot-a" data-slot="a" tabindex="0">
                ${renderSocketRingSvg(Boolean(elA))}
                ${
                  elA
                    ? `<span class="socket-clear" title="Очистить">✕</span>
                       <div class="socket-payload">
                         ${BlueprintIcon(elA.id, getEpochColor(elA.epoch))}
                         <span class="socket-el-name">${escapeHtml(elA.name)}</span>
                       </div>`
                    : `<span class="socket-label">Слот А</span>`
                }
              </div>

              <div class="arc-bridge" aria-hidden="true">
                <svg class="arc-svg" viewBox="0 0 68 44">
                  <line class="arc-line" x1="2" y1="22" x2="66" y2="22"/>
                  <line class="arc-pulse" x1="2" y1="22" x2="66" y2="22"/>
                  <g class="arc-gear" stroke="#5C3D22" stroke-width="1.3" fill="#DEC7A1">
                    <circle cx="34" cy="22" r="8"/>
                    <circle cx="34" cy="22" r="2.5" fill="#5C3D22"/>
                    <path d="M34 11v3M34 30v3M23 22h3M42 22h3M26.5 14.5l2 2M39.5 27.5l2 2M41.5 14.5l-2 2M28.5 27.5l-2 2" fill="none"/>
                  </g>
                  <g class="arc-fail-cross">
                    <line x1="24" y1="12" x2="44" y2="32"/>
                    <line x1="44" y1="12" x2="24" y2="32"/>
                  </g>
                </svg>
              </div>

              <div class="brass-socket ${elB ? 'is-filled' : ''}" id="slot-b" data-slot="b" tabindex="0">
                ${renderSocketRingSvg(Boolean(elB))}
                ${
                  elB
                    ? `<span class="socket-clear" title="Очистить">✕</span>
                       <div class="socket-payload">
                         ${BlueprintIcon(elB.id, getEpochColor(elB.epoch))}
                         <span class="socket-el-name">${escapeHtml(elB.name)}</span>
                       </div>`
                    : `<span class="socket-label">Слот Б</span>`
                }
              </div>
            </div>

            <div
              class="result-pedestal ${lastResult ? 'is-lit' : ''} ${lastResult?.isNew ? 'is-new' : ''}"
              id="result-pedestal"
            >
              ${
                lastResult
                  ? `
                    <div class="showcase-formula">
                      ${escapeHtml(lastResult.formulaA)} + ${escapeHtml(lastResult.formulaB)}
                    </div>
                    <div class="showcase-stage">
                      ${lastResult.isNew ? renderSunburstSvg() : ''}
                      <div
                        class="showcase-icon-wrap is-clickable"
                        id="pedestal-token"
                        role="button"
                        tabindex="0"
                        title="Нажмите, чтобы поместить в Слот А"
                      >
                        ${BlueprintIcon(lastResult.element.id, resultColor)}
                      </div>
                      ${
                        lastResult.isNew
                          ? `<span class="showcase-stamp-open" id="showcase-stamp">ОТКРЫТО</span>`
                          : ''
                      }
                    </div>
                    <div class="pedestal-name">${escapeHtml(lastResult.element.name)}</div>
                    ${
                      lastResult.isNew
                        ? `<div class="pedestal-quote">«${escapeHtml(lastResult.element.quote)}»</div>`
                        : `<div class="showcase-repeat-note">Уже в атласе</div>`
                    }
                  `
                  : `<div class="pedestal-empty">Соедините два элемента для открытия</div>`
              }
            </div>

            <div class="console-status is-${statusKind}">
              <span>${statusKind === 'fail' || statusKind === 'hint' ? escapeHtml(statusText) : ''}</span>
              ${
                slotA !== null || slotB !== null
                  ? `<button type="button" class="desk-btn" style="padding:2px 8px;min-height:22px;font-size:10px;" id="btn-clear-slots">Очистить</button>`
                  : ''
              }
            </div>
          </section>

          <section class="recent-feed" aria-label="Последние открытия">
            <div class="recent-title">Последние открытия</div>
            ${
              recentList.length === 0
                ? `<div class="pedestal-empty" style="padding:2px 0;">Пока нет новых открытий</div>`
                : `<div class="recent-strip">
                    ${recentList
                      .map(
                        (el) => `
                        <button
                          type="button"
                          class="recent-chip"
                          data-recent="${el.id}"
                          title="${escapeHtml(el.name)} — в Слот А"
                        >
                          ${BlueprintIcon(el.id, getEpochColor(el.epoch))}
                          <span class="recent-chip-name">${escapeHtml(el.name)}</span>
                        </button>
                      `
                      )
                      .join('')}
                  </div>`
            }
          </section>
        </aside>

        <div class="workbench-right">
          <section class="controls-bar">
            <div class="epoch-tabs" role="tablist">
              <button
                type="button"
                class="epoch-tab ${selectedEpoch === 'all' ? 'is-active' : ''}"
                data-epoch="all"
              >Все (${stats.unlocked})</button>
              ${EPOCHS_LIST.map((ep) => {
                const isUnlocked = engine.isEpochUnlocked(ep.id);
                const epProg = engine.getEpochProgress(ep.id);
                const unlockName = ep.unlockBy !== null ? engine.getElement(ep.unlockBy)?.name : '';
                return `
                  <button
                    type="button"
                    class="epoch-tab ${selectedEpoch === ep.id ? 'is-active' : ''} ${!isUnlocked ? 'is-locked' : ''}"
                    data-epoch="${ep.id}"
                    ${!isUnlocked ? 'disabled' : ''}
                    title="${!isUnlocked && unlockName ? `Откроется при создании: ${unlockName}` : `${ep.name} (${epProg.unlocked}/${epProg.total})`}"
                  >
                    <span class="epoch-dot" style="background:${ep.color}"></span>
                    ${ep.romans}. ${ep.shortName}
                    <span style="opacity:0.7;">${epProg.unlocked}/${epProg.total}</span>
                  </button>
                `;
              }).join('')}
            </div>

            <div class="search-row">
              <div class="search-input-wrap">
                <input
                  type="search"
                  class="search-input"
                  id="search-input"
                  placeholder="Поиск элемента..."
                  value="${escapeHtml(searchQuery)}"
                />
                <button
                  type="button"
                  class="search-clear-btn ${searchQuery ? '' : 'is-hidden'}"
                  id="btn-search-clear"
                  title="Очистить поиск"
                  aria-label="Очистить поиск"
                >${UiIcon('clear', 14)}</button>
              </div>
              <button
                type="button"
                class="desk-btn"
                id="btn-archive"
                aria-pressed="${engine.hideCompleted}"
                title="Переключить: Все карты / Только с неоткрытыми рецептами"
              >${engine.hideCompleted ? 'Активные' : 'Все карты'}</button>
            </div>
          </section>

          ${renderPatentCardHtml()}

          <main class="inventory-grid" id="inventory-grid">
            ${renderInventoryCardsHtml(filtered)}
          </main>
        </div>
      </div>
    </div>

    ${
      epochToast
        ? `<div class="epoch-toast" id="epoch-toast">
            <span class="epoch-toast-badge" style="background:${epochToast.color}">${escapeHtml(epochToast.badge)}</span>
            <span>${escapeHtml(epochToast.text)}</span>
          </div>`
        : ''
    }

    ${
      achievementToast
        ? `<div class="ach-toast" id="ach-toast">
            <span class="ach-toast-seal">${UiIcon('award', 20)}</span>
            <div>
              <div class="ach-toast-title">Печать получена: ${escapeHtml(achievementToast.title)}</div>
              <div class="ach-toast-desc">${escapeHtml(achievementToast.desc)}</div>
            </div>
          </div>`
        : ''
    }

    ${renderMainMenuModal()}
    ${renderDossierModal()}
    ${renderAchievementsModal()}
    ${renderResetModal()}
    ${renderEpochPostcardModal()}
    ${renderFinaleDiplomaModal()}
    <div id="atlas-modal-mount"></div>
    ${IS_DEV ? '<div id="dev-modal-mount"></div>' : ''}
  `;

  const dioramaBox = document.getElementById('diorama-open-atlas');
  if (dioramaBox) {
    if (!persistentDioramaMount) {
      persistentDioramaMount = document.createElement('div');
      persistentDioramaMount.id = 'diorama-mount';
      persistentDioramaMount.style.width = '100%';
      persistentDioramaMount.style.height = '100%';
    }
    const placeholder = document.getElementById('diorama-mount');
    if (placeholder && placeholder !== persistentDioramaMount) {
      placeholder.replaceWith(persistentDioramaMount);
    } else if (!dioramaBox.contains(persistentDioramaMount)) {
      dioramaBox.appendChild(persistentDioramaMount);
    }
    const displayEpoch: EpochId = selectedEpoch === 'all' ? highestEpoch : selectedEpoch;
    renderDiorama(persistentDioramaMount, engine, displayEpoch);
  }

  bindEvents();
}

function renderAchievementsModal(): string {
  if (!achievementsModalOpen) return '';
  const unlockedCount = engine.getUnlockedAchievementsCount();

  return `
    <div class="modal-backdrop" id="ach-backdrop">
      <div class="ach-modal" role="dialog" aria-modal="true" aria-label="Печати Атласа">
        <div class="ach-modal-head">
          <div>
            <div class="brand-kicker">Заслуги исследователя</div>
            <h2 class="ach-modal-title">Печати Атласа (${unlockedCount}/${ACHIEVEMENTS.length})</h2>
          </div>
          <button type="button" class="atlas-close-btn" id="btn-close-ach">×</button>
        </div>

        <div class="ach-grid">
          ${ACHIEVEMENTS.map((ach) => {
            const isOpen = engine.isAchievementUnlocked(ach.id);
            const prog = !isOpen ? engine.getAchievementProgress(ach.id) : null;
            return `
              <div class="ach-item ${isOpen ? 'is-unlocked' : 'is-locked'}">
                <div class="ach-seal">${isOpen ? '★' : '•'}</div>
                <div class="ach-info">
                  <div class="ach-name">${escapeHtml(ach.title)}</div>
                  <div class="ach-desc">${escapeHtml(ach.desc)}</div>
                </div>
                ${
                  isOpen
                    ? `<span class="ach-status is-done" title="Получено">✓</span>`
                    : prog
                      ? `<span class="ach-progress">${prog.current}/${prog.total}</span>`
                      : ''
                }
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderFinaleDiplomaModal(): string {
  if (!finaleModalOpen) return '';
  const stats = engine.getStats();
  const achCount = engine.getUnlockedAchievementsCount();

  return `
    <div class="epoch-postcard-backdrop" id="finale-backdrop">
      <div class="epoch-postcard finale-card" role="dialog" aria-modal="true" aria-labelledby="finale-title">
        <span class="epoch-postcard-stamp">ТОРЖЕСТВЕННЫЙ ДИПЛОМ</span>
        <div class="finale-icon-ring">
          ${BlueprintIcon(300, '#5C4B8A')}
        </div>
        <h2 class="epoch-postcard-title" id="finale-title">АТЛАС ЦИВИЛИЗАЦИИ ЗАВЕРШЁН</h2>
        <p class="epoch-postcard-desc">
          «От первой искры огня до замкнутого цикла творения — вы собрали Вселенную в колбе на своём верстаке.»
        </p>
        <div class="finale-stats-grid">
          <div class="finale-stat-box">
            <strong>${stats.unlocked}/${stats.total}</strong>
            <span>Элементов</span>
          </div>
          <div class="finale-stat-box">
            <strong>${stats.recipesFound}/${stats.totalRecipes}</strong>
            <span>Рецептов</span>
          </div>
          <div class="finale-stat-box">
            <strong>${engine.patentsCompleted}</strong>
            <span>Патентов</span>
          </div>
          <div class="finale-stat-box">
            <strong>${achCount}/${ACHIEVEMENTS.length}</strong>
            <span>Печатей</span>
          </div>
        </div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
          <button type="button" class="desk-btn" id="btn-share-finale">
            Поделиться результатом
          </button>
          <button type="button" class="epoch-postcard-btn" id="btn-close-finale">
            Продолжить свободную игру
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderEpochPostcardModal(): string {
  if (epochPostcardId === null) return '';
  const info = EPOCH_POSTCARD_DESCS[epochPostcardId];
  if (!info) return '';

  return `
    <div class="epoch-postcard-backdrop" id="epoch-postcard-backdrop">
      <div class="epoch-postcard" role="dialog" aria-modal="true" aria-labelledby="epoch-postcard-title">
        <span class="epoch-postcard-stamp">ОТКРЫТА НОВАЯ ЭПОХА</span>
        <div class="epoch-postcard-frame">
          <img src="./epoch-${epochPostcardId}.jpg" alt="${escapeHtml(info.title)}" />
        </div>
        <h2 class="epoch-postcard-title" id="epoch-postcard-title">${escapeHtml(info.title)}</h2>
        <p class="epoch-postcard-desc">«${escapeHtml(info.desc)}»</p>
        <button type="button" class="epoch-postcard-btn" id="btn-close-epoch-postcard">
          Продолжить исследования
        </button>
      </div>
    </div>
  `;
}

function renderResetModal(): string {
  if (!resetModalOpen) return '';
  return `
    <div class="confirm-backdrop" id="reset-backdrop">
      <div class="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="reset-title">
        <div class="confirm-head">
          <svg class="confirm-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
            <path d="M3 3v5h5"/>
          </svg>
          <h2 class="confirm-title" id="reset-title">СБРОСИТЬ ПРОГРЕСС?</h2>
        </div>
        <p class="confirm-text">
          Все открытые элементы, патенты и печати будут удалены, а атлас вернётся к 4 базовым стихиям.
        </p>
        <div class="confirm-actions">
          <button type="button" class="confirm-btn confirm-cancel" id="btn-reset-cancel">Отмена</button>
          <button type="button" class="confirm-btn confirm-danger" id="btn-reset-confirm">Сбросить</button>
        </div>
      </div>
    </div>
  `;
}

function renderDossierModal(): string {
  if (!dossierState) return '';
  const { element, isNew, unlockedEpoch } = dossierState;
  const color = getEpochColor(element.epoch);
  const formulas = engine.getDiscoveredFormulasFor(element.id);

  return `
    <div class="modal-backdrop" id="dossier-backdrop">
      <div class="dossier-card" style="border-top-color:${color}" role="dialog" aria-modal="true">
        <div class="dossier-header">
          <span class="dossier-stamp" style="background:${color}">
            ${unlockedEpoch ? 'НОВАЯ ЭПОХА' : isNew ? 'НОВЫЙ ЧЕРТЁЖ' : 'ДОСЬЕ ОБЪЕКТА'}
          </span>
          <span class="el-code">№${element.code} • Эпоха ${element.epoch}</span>
        </div>

        <div class="dossier-body">
          <div class="dossier-icon-wrap">
            ${BlueprintIcon(element.id, color)}
          </div>
          <div>
            <h2 class="dossier-title">${escapeHtml(element.name)}</h2>
            <div class="dossier-meta">
              Раздел: ${escapeHtml(getEpochName(element.epoch))}<br/>
              Осталось рецептов: ${engine.getRemainingRecipesCount(element.id)}
            </div>
          </div>
        </div>

        <blockquote class="dossier-quote">«${escapeHtml(element.quote)}»</blockquote>

        ${
          unlockedEpoch
            ? `<div class="dossier-epoch-banner">★ ОТКРЫТА НОВАЯ ЭПОХА: ${escapeHtml(
                getEpochName(unlockedEpoch).toUpperCase()
              )}!</div>`
            : ''
        }

        <div class="dossier-formulas">
          ${
            formulas.length > 0
              ? `<strong>Известные формулы:</strong><br/>${formulas
                  .map((f) => `${escapeHtml(f.a.name)} + ${escapeHtml(f.b.name)}`)
                  .join(' • ')}`
              : '<strong>Базовый элемент природы</strong>'
          }
        </div>

        <button type="button" class="dossier-close-btn" id="btn-close-dossier">
          ПРИНЯТЬ В АРХИВ
        </button>
      </div>
    </div>
  `;
}

function placeInSlot(elementId: number, targetSlot?: 'a' | 'b'): void {
  if (isReacting) return;
  clearPhaseTimers();

  let seatedSlot: 'a' | 'b' = 'a';
  if (targetSlot === 'a') {
    slotA = elementId;
    seatedSlot = 'a';
    sound.playSlot();
  } else if (targetSlot === 'b') {
    slotB = elementId;
    seatedSlot = 'b';
    sound.playSlot();
  } else if (slotA === null) {
    slotA = elementId;
    seatedSlot = 'a';
    sound.playSlot();
  } else if (slotB === null) {
    slotB = elementId;
    seatedSlot = 'b';
    sound.playSlot();
  } else {
    slotA = elementId;
    slotB = null;
    seatedSlot = 'a';
    sound.playSelect();
  }

  if (slotA !== null && slotB !== null) {
    executeReaction(slotA, slotB, seatedSlot);
  } else {
    syncSlotStatus();
    render();
    document.getElementById(seatedSlot === 'a' ? 'slot-a' : 'slot-b')?.classList.add('anim-seat');
  }
}

function executeReaction(idA: number, idB: number, seatedSlot: 'a' | 'b'): void {
  isReacting = true;
  clearPhaseTimers();

  const nameA = engine.getElement(idA)?.name ?? '';
  const nameB = engine.getElement(idB)?.name ?? '';

  // Phase 1 (0–90 ms): Seat Slot B, hide × buttons, spin central gear + clockwork ticks
  statusKind = 'neutral';
  statusText = '';
  sound.playCraftStart();
  render();
  document.getElementById(seatedSlot === 'a' ? 'slot-a' : 'slot-b')?.classList.add('anim-seat');
  document.getElementById('synthesis-console')?.classList.add('is-phase-capture');

  // Phase 2 (90–350 ms): 260ms magnetic flight straight into the central gear
  const tCollide = window.setTimeout(() => {
    const consoleEl = document.getElementById('synthesis-console');
    consoleEl?.classList.remove('is-phase-capture');
    consoleEl?.classList.add('is-phase-collide');
  }, 90);

  // Phase 3 (350 ms): Exact impact
  const tResolve = window.setTimeout(() => {
    const res = engine.combine(idA, idB);

    if (res.status === 'success' && res.element) {
      lastCraftedId = res.element.id;
      statusKind = 'success';
      statusText = '';
      stampSeq++;
      lastResult = {
        element: res.element,
        isNew: res.isNewElement,
        formulaA: nameA,
        formulaB: nameB,
        stampId: stampSeq,
      };

      const resultPalette = ELEMENT_PALETTE_MAP[res.element.id];
      if (res.isNewElement) {
        const playedSfx = sound.playElementSfx(resultPalette, 0.48);
        if (playedSfx) {
          sound.playDiscoveryChord();
        } else {
          sound.playDiscovery();
        }
        window.setTimeout(() => sound.playStamp(0.55), 120);
        if (res.unlockedEpoch) {
          showTopToast(
            `ЭПОХА ${res.unlockedEpoch}`,
            `Открыт новый раздел: ${getEpochName(res.unlockedEpoch)}!`,
            getEpochColor(res.unlockedEpoch)
          );
          setTimeout(() => sound.playEpochUnlock(), 220);
        } else if (res.streakBonus) {
          showTopToast('ОЗАРЕНИЕ ×' + engine.streak, 'Гениальная серия! +1 подсказка', '#C98A2E');
        }
      } else {
        if (!sound.playElementSfx(resultPalette, 0.28)) {
          sound.playAlreadyFound();
        }
      }

      // Finale Diploma on crafting #300, or Epoch Postcard when first discovering Epoch II..V
      const discoveredEpoch = res.element.epoch;
      if (res.element.id === 300 && res.isNewElement) {
        if (discoveredEpoch > 1 && !engine.hasSeenEpoch(discoveredEpoch)) {
          engine.markEpochSeen(discoveredEpoch);
        }
        if (epochPostcardTimer !== null) window.clearTimeout(epochPostcardTimer);
        epochPostcardTimer = window.setTimeout(() => {
          epochPostcardTimer = null;
          finaleModalOpen = true;
          sound.playEpochCard();
          sound.playStamp(0.65);
          render();
        }, 650);
      } else if (discoveredEpoch > 1 && !engine.hasSeenEpoch(discoveredEpoch)) {
        engine.markEpochSeen(discoveredEpoch);
        music.switchBgmEpoch(selectedEpoch === 'all' ? engine.getHighestUnlockedEpoch() : selectedEpoch);
        if (epochPostcardTimer !== null) window.clearTimeout(epochPostcardTimer);
        epochPostcardTimer = window.setTimeout(() => {
          epochPostcardTimer = null;
          epochPostcardId = discoveredEpoch;
          music.playPostcard(discoveredEpoch);
          render();
        }, 650);
      }

      if (res.patentCompleted) {
        completedPatentElement = res.patentCompleted;
        sound.playStamp(0.65);
        setTimeout(() => sound.playEpochUnlock(), 180);
        if (patentClearTimer !== null) window.clearTimeout(patentClearTimer);
        patentClearTimer = window.setTimeout(() => {
          patentClearTimer = null;
          completedPatentElement = null;
          engine.pickNextPatent();
          render();
        }, 1500);
      }

      if (res.newAchievements.length > 0) {
        const firstAch = res.newAchievements[0];
        showAchievementToast(firstAch.title, firstAch.desc);
      }

      if (engine.chainMode) {
        slotA = res.element.id;
        slotB = null;
      } else {
        slotA = null;
        slotB = null;
      }
      isReacting = false;
      syncSlotStatus();
      render();

      spawnCenterBurst(document.getElementById('circle-stage'));
      document.querySelector('#circle-stage .arc-gear')?.classList.add('anim-gear-pop');
      document.getElementById('pedestal-token')?.classList.add('anim-result-pop');
      if (res.isNewElement) {
        document.getElementById('showcase-stamp')?.classList.add('anim-slam');
        document.getElementById('synthesis-console')?.classList.add('anim-panel-thud');
      }
      if (engine.chainMode) {
        document.getElementById('slot-a')?.classList.add('anim-seat');
      }
    } else {
      lastCraftedId = null;
      sound.playFail();
      statusKind = 'fail';
      statusText = res.funnyFail ?? `Нет реакции: ${nameA} + ${nameB}`;

      render();
      document.getElementById('circle-stage')?.classList.add('anim-fail');
      document.getElementById('synthesis-console')?.classList.add('is-fail-flash');

      const tFailClear = window.setTimeout(() => {
        slotB = null;
        if (!engine.chainMode) {
          slotA = null;
        }
        isReacting = false;
        render();
        if (res.funnyFail) {
          scheduleStatusFade(3500);
        } else {
          scheduleStatusFade(1400);
        }
      }, 280);
      phaseTimers.push(tFailClear);
    }
  }, 350);

  phaseTimers.push(tCollide, tResolve);
}

interface PointerDragState {
  sourceId: number;
  sourceEl: HTMLElement;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  isDragging: boolean;
  ghostEl: HTMLElement | null;
  hoverSlot: 'a' | 'b' | null;
  hoverCardEl: HTMLElement | null;
}

let activeDrag: PointerDragState | null = null;

function cleanupDragVisuals(): void {
  if (!activeDrag) return;
  activeDrag.ghostEl?.remove();
  activeDrag.sourceEl.classList.remove('is-dragging-source');
  document.getElementById('slot-a')?.classList.remove('is-drag-over');
  document.getElementById('slot-b')?.classList.remove('is-drag-over');
  activeDrag.hoverCardEl?.classList.remove('is-drop-target');
  activeDrag = null;
}

function handlePointerDragMove(e: PointerEvent): void {
  if (!activeDrag) return;
  const dx = e.clientX - activeDrag.startX;
  const dy = e.clientY - activeDrag.startY;

  if (!activeDrag.isDragging) {
    if (Math.hypot(dx, dy) < 6) return;
    activeDrag.isDragging = true;
    sound.playClick();
    activeDrag.sourceEl.classList.add('is-dragging-source');

    const rect = activeDrag.sourceEl.getBoundingClientRect();
    const ghost = activeDrag.sourceEl.cloneNode(true) as HTMLElement;
    ghost.classList.remove('is-dragging-source', 'is-selected');
    ghost.classList.add('drag-ghost');
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.left = `${e.clientX - activeDrag.offsetX}px`;
    ghost.style.top = `${e.clientY - activeDrag.offsetY}px`;
    document.body.appendChild(ghost);
    activeDrag.ghostEl = ghost;
  }

  if (activeDrag.ghostEl) {
    activeDrag.ghostEl.style.left = `${e.clientX - activeDrag.offsetX}px`;
    activeDrag.ghostEl.style.top = `${e.clientY - activeDrag.offsetY}px`;
  }

  // Hit-test drop targets underneath pointer
  const els = document.elementsFromPoint(e.clientX, e.clientY);
  let nextSlot: 'a' | 'b' | null = null;
  let nextCard: HTMLElement | null = null;

  for (const node of els) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.id === 'slot-a') {
      nextSlot = 'a';
      break;
    }
    if (node.id === 'slot-b') {
      nextSlot = 'b';
      break;
    }
    const card = node.closest('.el-card') as HTMLElement | null;
    if (card && card !== activeDrag.sourceEl) {
      nextCard = card;
      break;
    }
  }

  if (activeDrag.hoverSlot !== nextSlot) {
    document.getElementById('slot-a')?.classList.toggle('is-drag-over', nextSlot === 'a');
    document.getElementById('slot-b')?.classList.toggle('is-drag-over', nextSlot === 'b');
    activeDrag.hoverSlot = nextSlot;
  }

  if (activeDrag.hoverCardEl !== nextCard) {
    activeDrag.hoverCardEl?.classList.remove('is-drop-target');
    nextCard?.classList.add('is-drop-target');
    activeDrag.hoverCardEl = nextCard;
  }
}

function handlePointerDragEnd(): void {
  if (!activeDrag) return;
  const drag = activeDrag;
  cleanupDragVisuals();

  if (!drag.isDragging) {
    placeInSlot(drag.sourceId);
    return;
  }

  if (isReacting) return;

  if (drag.hoverSlot) {
    placeInSlot(drag.sourceId, drag.hoverSlot);
  } else if (drag.hoverCardEl) {
    const targetId = Number(drag.hoverCardEl.dataset.id);
    if (Number.isFinite(targetId) && engine.isUnlocked(targetId)) {
      clearPhaseTimers();
      slotA = drag.sourceId;
      slotB = targetId;
      sound.playSlot();
      executeReaction(slotA, slotB, 'b');
    }
  }
}

function bindInventoryCardEvents(): void {
  document.querySelectorAll<HTMLDivElement>('.el-card').forEach((card) => {
    const id = Number(card.dataset.id);
    if (!Number.isFinite(id)) return;

    card.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || isReacting) return;
      cleanupDragVisuals();
      const rect = card.getBoundingClientRect();
      activeDrag = {
        sourceId: id,
        sourceEl: card,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        isDragging: false,
        ghostEl: null,
        hoverSlot: null,
        hoverCardEl: null,
      };
    });
  });
}

function openAtlas(): void {
  const mount = document.getElementById('atlas-modal-mount');
  if (!mount) return;
  sound.playClick();
  mountAtlasOverlay(mount, engine, {
    onClose: () => {
      mount.innerHTML = '';
      sound.playClick();
    },
    onSelectForSlotA: (elementId: number) => {
      mount.innerHTML = '';
      placeInSlot(elementId, 'a');
    },
  });
}

function openDevAdminPanel(): void {
  if (!IS_DEV) return;
  const mount = document.getElementById('dev-modal-mount');
  if (!mount) return;
  if (mount.innerHTML.trim() !== '') {
    mount.innerHTML = '';
    sound.playClick();
    return;
  }

  sound.playClick();
  void import('./ui/DevAdminPanel').then(({ mountDevAdminPanel }) => {
    const refreshAdmin = () => openDevAdminPanel();
    mountDevAdminPanel(mount, engine, {
      onClose: () => {
        mount.innerHTML = '';
        sound.playClick();
      },
      onPreviewEpochCard: (ep) => {
        mount.innerHTML = '';
        epochPostcardId = ep;
        music.playPostcard(ep);
        render();
      },
      onPreviewFinale: () => {
        mount.innerHTML = '';
        finaleModalOpen = true;
        sound.playEpochCard();
        sound.playStamp(0.65);
        render();
      },
      onUnlockEpoch: (ep) => {
        engine.devUnlockEpoch(ep);
        sound.playDiscovery();
        music.switchBgmEpoch(selectedEpoch === 'all' ? engine.getHighestUnlockedEpoch() : selectedEpoch);
        render();
        refreshAdmin();
      },
      onUnlockAll: () => {
        engine.devUnlockAll();
        sound.playDiscovery();
        music.switchBgmEpoch(selectedEpoch === 'all' ? engine.getHighestUnlockedEpoch() : selectedEpoch);
        render();
        refreshAdmin();
      },
      onUnlockOnly300: () => {
        engine.devUnlockElement(300);
        sound.playDiscovery();
        render();
        refreshAdmin();
      },
      onResetInstant: () => {
        clearPhaseTimers();
        if (patentClearTimer !== null) window.clearTimeout(patentClearTimer);
        if (epochPostcardTimer !== null) window.clearTimeout(epochPostcardTimer);
        isReacting = false;
        slotA = null;
        slotB = null;
        lastResult = null;
        lastCraftedId = null;
        completedPatentElement = null;
        epochPostcardId = null;
        finaleModalOpen = false;
        selectedEpoch = 'all';
        searchQuery = '';
        epochToast = null;
        achievementToast = null;
        sound.playClick();
        void engine.resetProgress().then(() => {
          music.stopPostcard();
          music.switchBgmEpoch(1);
          render();
          refreshAdmin();
        });
      },
      onCompleteCurrentPatent: () => {
        const cur = engine.getCurrentPatent();
        if (!cur) return;
        engine.devUnlockElement(cur.id);
        engine.patentsCompleted++;
        engine.hintCharges++;
        engine.currentPatentId = null;
        completedPatentElement = cur;
        void engine.persist();
        sound.playStamp(0.65);
        sound.playEpochUnlock();
        if (patentClearTimer !== null) window.clearTimeout(patentClearTimer);
        patentClearTimer = window.setTimeout(() => {
          patentClearTimer = null;
          completedPatentElement = null;
          engine.pickNextPatent();
          render();
        }, 1500);
        mount.innerHTML = '';
        render();
      },
      onSetStreak: (n) => {
        engine.devSetStreak(n);
        sound.playHint();
        render();
        refreshAdmin();
      },
      onAddHints: (n) => {
        engine.devAddHints(n);
        sound.playHint();
        render();
        refreshAdmin();
      },
      onTestAchievementToast: () => {
        const sample = ACHIEVEMENTS[0];
        sound.playDiscovery();
        showAchievementToast(sample.title, sample.desc);
        render();
      },
      onUnlockAllAchievements: () => {
        engine.devUnlockAllAchievements();
        sound.playEpochUnlock();
        render();
        refreshAdmin();
      },
    });
  });
}

function bindEvents(): void {
  document.getElementById('btn-open-atlas')?.addEventListener('click', openAtlas);
  document.getElementById('diorama-open-atlas')?.addEventListener('click', openAtlas);

  document.getElementById('btn-open-achievements')?.addEventListener('click', () => {
    sound.playClick();
    achievementsModalOpen = true;
    render();
  });

  document.getElementById('btn-close-ach')?.addEventListener('click', () => {
    sound.playClick();
    achievementsModalOpen = false;
    render();
  });

  document.getElementById('ach-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      achievementsModalOpen = false;
      render();
    }
  });

  if (IS_DEV) {
    document.getElementById('btn-dev-admin')?.addEventListener('click', openDevAdminPanel);
  }

  const brandBtn = document.getElementById('brand-home-btn');
  if (brandBtn) {
    const openMenu = () => {
      if (mainMenuCloseTimer !== null) {
        window.clearTimeout(mainMenuCloseTimer);
        mainMenuCloseTimer = null;
      }
      audioMixerOpen = false;
      mainMenuClosing = false;
      mainMenuOpen = true;
      menuAudioOpen = false;
      menuHowToPlayOpen = false;
      menuConfirmReset = false;
      sound.playClick();
      render();
    };
    brandBtn.addEventListener('click', openMenu);
    brandBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
    });
  }

  document.getElementById('btn-menu-start')?.addEventListener('click', () => {
    if (mainMenuClosing) return;
    sound.preloadAllSfx();
    sound.playClick();
    music.switchBgmEpoch(selectedEpoch === 'all' ? engine.getHighestUnlockedEpoch() : selectedEpoch);
    mainMenuClosing = true;
    document.getElementById('main-menu-backdrop')?.classList.add('is-closing');
    if (mainMenuCloseTimer !== null) window.clearTimeout(mainMenuCloseTimer);
    mainMenuCloseTimer = window.setTimeout(() => {
      mainMenuCloseTimer = null;
      mainMenuOpen = false;
      mainMenuClosing = false;
      menuAudioOpen = false;
      menuHowToPlayOpen = false;
      menuConfirmReset = false;
      render();
    }, 450);
  });

  document.getElementById('btn-menu-audio')?.addEventListener('click', () => {
    menuAudioOpen = !menuAudioOpen;
    if (menuAudioOpen) menuHowToPlayOpen = false;
    sound.playClick();
    render();
  });

  document.getElementById('btn-menu-guide')?.addEventListener('click', () => {
    menuHowToPlayOpen = !menuHowToPlayOpen;
    if (menuHowToPlayOpen) menuAudioOpen = false;
    sound.playClick();
    render();
  });

  document.getElementById('btn-menu-newgame')?.addEventListener('click', () => {
    menuConfirmReset = true;
    menuAudioOpen = false;
    menuHowToPlayOpen = false;
    sound.playClick();
    render();
  });

  const closeMenuSubmodal = () => {
    menuAudioOpen = false;
    menuHowToPlayOpen = false;
    menuConfirmReset = false;
    sound.playClick();
    render();
  };

  document.getElementById('btn-menu-submodal-close')?.addEventListener('click', closeMenuSubmodal);
  document.getElementById('btn-menu-guide-ok')?.addEventListener('click', closeMenuSubmodal);
  document.getElementById('btn-menu-cancel-reset')?.addEventListener('click', closeMenuSubmodal);
  document.getElementById('menu-submodal-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      closeMenuSubmodal();
    }
  });

  document.getElementById('btn-menu-confirm-reset')?.addEventListener('click', () => {
    sound.playClick();
    menuConfirmReset = false;
    clearPhaseTimers();
    if (patentClearTimer !== null) window.clearTimeout(patentClearTimer);
    if (epochPostcardTimer !== null) window.clearTimeout(epochPostcardTimer);
    isReacting = false;
    slotA = null;
    slotB = null;
    lastResult = null;
    lastCraftedId = null;
    completedPatentElement = null;
    epochPostcardId = null;
    selectedEpoch = 'all';
    searchQuery = '';
    epochToast = null;
    achievementToast = null;
    syncSlotStatus();
    void engine.resetProgress().then(() => {
      music.stopPostcard();
      music.switchBgmEpoch(1);
      render();
    });
  });

  document.getElementById('btn-audio-mixer')?.addEventListener('click', (e) => {
    e.stopPropagation();
    audioMixerOpen = !audioMixerOpen;
    sound.playClick();
    render();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-mixer-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.mixerToggle as AudioChannelKey | undefined;
      if (!key) return;
      engine.audio[key].muted = !engine.audio[key].muted;
      syncAudioSystems();
      sound.playClick();
      void engine.persist();
      render();
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-mixer-slider]').forEach((slider) => {
    slider.addEventListener('input', () => {
      const key = slider.dataset.mixerSlider as AudioChannelKey | undefined;
      if (!key) return;
      const val = Math.max(0, Math.min(100, Number(slider.value)));
      engine.audio[key].volume = val;
      if (val > 0 && engine.audio[key].muted) {
        engine.audio[key].muted = false;
      }
      slider.style.setProperty('--pct', `${val}%`);
      slider.classList.toggle('is-muted', engine.audio.muted || val <= 0);
      const valEl = document.querySelector<HTMLSpanElement>(`[data-mixer-val="${key}"]`);
      if (valEl) valEl.textContent = `${val}%`;
      const chBtn = document.querySelector<HTMLButtonElement>(`[data-mixer-toggle="${key}"]`);
      chBtn?.classList.toggle('is-muted', engine.audio.muted || val <= 0);
      syncAudioSystems();
    });

    slider.addEventListener('change', () => {
      const key = slider.dataset.mixerSlider as AudioChannelKey | undefined;
      if (!key) return;
      void engine.persist();
      if (key === 'craftSfx') {
        sound.playElementSfx('water', 0.45);
      } else if (key === 'uiSfx') {
        sound.playStamp(0.55);
      }
      const mainBtn = document.getElementById('btn-audio-mixer');
      if (mainBtn) {
        mainBtn.innerHTML = `${UiIcon(isAllAudioMuted() ? 'volumeOff' : 'volumeOn', 16)}<span>Звук</span>`;
      }
    });
  });

  document.getElementById('btn-mixer-mute-all')?.addEventListener('click', () => {
    engine.audio.muted = !engine.audio.muted;
    syncAudioSystems();
    if (!engine.audio.muted) {
      sound.playClick();
    }
    void engine.persist();
    render();
  });

  document.getElementById('btn-mixer-reset')?.addEventListener('click', () => {
    engine.audio = GameEngine.createDefaultAudio();
    syncAudioSystems();
    sound.playClick();
    void engine.persist();
    render();
  });

  document.getElementById('btn-reset')?.addEventListener('click', () => {
    sound.playClick();
    resetModalOpen = true;
    render();
  });

  document.getElementById('btn-reset-cancel')?.addEventListener('click', () => {
    sound.playClick();
    resetModalOpen = false;
    render();
  });

  document.getElementById('reset-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      sound.playClick();
      resetModalOpen = false;
      render();
    }
  });

  document.getElementById('btn-reset-confirm')?.addEventListener('click', () => {
    sound.playClick();
    resetModalOpen = false;
    clearPhaseTimers();
    if (patentClearTimer !== null) window.clearTimeout(patentClearTimer);
    if (epochPostcardTimer !== null) window.clearTimeout(epochPostcardTimer);
    isReacting = false;
    slotA = null;
    slotB = null;
    lastResult = null;
    lastCraftedId = null;
    completedPatentElement = null;
    epochPostcardId = null;
    selectedEpoch = 'all';
    searchQuery = '';
    epochToast = null;
    achievementToast = null;
    syncSlotStatus();
    void engine.resetProgress().then(() => {
      music.stopPostcard();
      music.switchBgmEpoch(1);
      render();
    });
  });

  document.getElementById('btn-close-epoch-postcard')?.addEventListener('click', () => {
    sound.playClick();
    epochPostcardId = null;
    music.stopPostcard();
    render();
    void showFullscreenAd(pauseAllAudioForAd, resumeAllAudioAfterAd);
  });

  document.getElementById('epoch-postcard-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      sound.playClick();
      epochPostcardId = null;
      music.stopPostcard();
      render();
      void showFullscreenAd(pauseAllAudioForAd, resumeAllAudioAfterAd);
    }
  });

  document.getElementById('btn-share-finale')?.addEventListener('click', () => {
    const stats = engine.getStats();
    const text = `Я открыл ${stats.unlocked}/${stats.total} элементов и собрал «Вселенную в колбе» в игре «ЭВРИКА — Алхимия цивилизации»!`;
    sound.playClick();
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
    }
    const btn = document.getElementById('btn-share-finale');
    if (btn) btn.textContent = 'Скопировано!';
  });

  document.getElementById('btn-close-finale')?.addEventListener('click', () => {
    sound.playClick();
    finaleModalOpen = false;
    render();
  });

  document.getElementById('finale-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      sound.playClick();
      finaleModalOpen = false;
      render();
    }
  });

  document.getElementById('btn-hint')?.addEventListener('click', async () => {
    if (engine.hintCharges <= 0) {
      const gotReward = await showRewardedAd(pauseAllAudioForAd, resumeAllAudioAfterAd);
      if (gotReward) {
        engine.hintCharges += 1;
        void engine.persist();
        sound.playHint();
        statusKind = 'success';
        statusText = 'Получена +1 подсказка за просмотр рекламы!';
        render();
        scheduleStatusFade(3200);
        return;
      }
      sound.playHint();
      statusKind = 'fail';
      statusText = 'Нет зарядов подсказки — выполните Патент!';
      render();
      scheduleStatusFade(3000);
      return;
    }

    const result = engine.useHintCharge();
    sound.playHint();
    if (!result.ok) {
      statusKind = 'fail';
      statusText = 'Нет зарядов подсказки — выполните Патент!';
      render();
      scheduleStatusFade(3000);
      return;
    }
    if (result.hint) {
      statusKind = 'hint';
      statusText = `Подсказка: «${result.hint.a.name}» + ???`;
      render();
      scheduleStatusFade(4500);
    } else {
      statusKind = 'success';
      statusText = 'Все доступные рецепты уже открыты!';
      render();
    }
  });

  document.getElementById('btn-chain')?.addEventListener('click', () => {
    engine.chainMode = !engine.chainMode;
    sound.playClick();
    void engine.persist();
    render();
  });

  document.getElementById('btn-clear-slots')?.addEventListener('click', () => {
    if (isReacting) return;
    slotA = null;
    slotB = null;
    syncSlotStatus();
    sound.playClick();
    render();
  });

  document.getElementById('slot-a')?.addEventListener('click', () => {
    if (slotA !== null && !isReacting) {
      slotA = null;
      syncSlotStatus();
      sound.playClick();
      render();
    }
  });

  document.getElementById('slot-b')?.addEventListener('click', () => {
    if (slotB !== null && !isReacting) {
      slotB = null;
      syncSlotStatus();
      sound.playClick();
      render();
    }
  });

  (['slot-a', 'slot-b'] as const).forEach((slotId) => {
    const slotEl = document.getElementById(slotId);
    if (!slotEl) return;

    slotEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      slotEl.classList.add('is-drag-over');
    });

    slotEl.addEventListener('dragleave', () => {
      slotEl.classList.remove('is-drag-over');
    });

    slotEl.addEventListener('drop', (e) => {
      e.preventDefault();
      slotEl.classList.remove('is-drag-over');
      const id = Number(e.dataTransfer?.getData('text/plain'));
      if (Number.isFinite(id) && engine.isUnlocked(id)) {
        placeInSlot(id, slotId === 'slot-a' ? 'a' : 'b');
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-recent]').forEach((item) => {
    item.addEventListener('click', () => {
      const id = Number(item.dataset.recent);
      if (Number.isFinite(id) && engine.isUnlocked(id)) {
        placeInSlot(id, 'a');
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.epoch-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.epoch;
      if (!val) return;
      const nextEpoch: EpochId | 'all' = val === 'all' ? 'all' : (Number(val) as EpochId);
      if (nextEpoch === selectedEpoch) return;
      selectedEpoch = nextEpoch;
      sound.playClick();
      music.switchBgmEpoch(selectedEpoch === 'all' ? engine.getHighestUnlockedEpoch() : selectedEpoch);

      document.querySelectorAll<HTMLButtonElement>('.epoch-tab').forEach((t) => {
        t.classList.toggle('is-active', t.dataset.epoch === val);
      });

      const dioramaMount = document.getElementById('diorama-mount');
      if (dioramaMount) {
        const displayEpoch: EpochId =
          selectedEpoch === 'all' ? engine.getHighestUnlockedEpoch() : selectedEpoch;
        renderDiorama(dioramaMount, engine, displayEpoch);
      }

      const gridEl = document.getElementById('inventory-grid');
      if (gridEl) {
        gridEl.classList.remove('anim-grid-fade');
        gridEl.innerHTML = renderInventoryCardsHtml(getFilteredElements());
        void gridEl.offsetWidth;
        gridEl.classList.add('anim-grid-fade');
        bindInventoryCardEvents();
      }
    });
  });

  const pedestalEl = document.getElementById('pedestal-token');
  if (pedestalEl && lastResult) {
    const putResultToSlotA = () => {
      if (!lastResult || isReacting) return;
      slotA = lastResult.element.id;
      slotB = null;
      sound.playSlot();
      syncSlotStatus();
      render();
      document.getElementById('slot-a')?.classList.add('anim-seat');
    };
    pedestalEl.addEventListener('click', putResultToSlotA);
    pedestalEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        putResultToSlotA();
      }
    });
  }

  const searchEl = document.getElementById('search-input') as HTMLInputElement | null;
  const searchClearBtn = document.getElementById('btn-search-clear');
  if (searchEl) {
    searchEl.addEventListener('input', () => {
      searchQuery = searchEl.value;
      searchClearBtn?.classList.toggle('is-hidden', searchQuery.length === 0);
      const gridEl = document.getElementById('inventory-grid');
      if (gridEl) {
        gridEl.innerHTML = renderInventoryCardsHtml(getFilteredElements());
        bindInventoryCardEvents();
      }
    });
  }
  searchClearBtn?.addEventListener('click', () => {
    searchQuery = '';
    if (searchEl) {
      searchEl.value = '';
      searchEl.focus();
    }
    searchClearBtn.classList.add('is-hidden');
    sound.playClick();
    const gridEl = document.getElementById('inventory-grid');
    if (gridEl) {
      gridEl.innerHTML = renderInventoryCardsHtml(getFilteredElements());
      bindInventoryCardEvents();
    }
  });

  document.getElementById('btn-archive')?.addEventListener('click', () => {
    engine.hideCompleted = !engine.hideCompleted;
    sound.playClick();
    void engine.persist();

    const btn = document.getElementById('btn-archive');
    if (btn) {
      btn.setAttribute('aria-pressed', String(engine.hideCompleted));
      btn.textContent = engine.hideCompleted ? 'Активные' : 'Все карты';
    }

    const gridEl = document.getElementById('inventory-grid');
    if (gridEl) {
      gridEl.classList.remove('anim-grid-fade');
      gridEl.innerHTML = renderInventoryCardsHtml(getFilteredElements());
      void gridEl.offsetWidth;
      gridEl.classList.add('anim-grid-fade');
      bindInventoryCardEvents();
    }
  });

  bindInventoryCardEvents();

  document.getElementById('btn-close-dossier')?.addEventListener('click', () => {
    dossierState = null;
    sound.playClick();
    render();
  });

  document.getElementById('dossier-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      dossierState = null;
      render();
    }
  });
}

async function bootstrap(): Promise<void> {
  await engine.init();
  syncAudioSystems();
  music.switchBgmEpoch(selectedEpoch === 'all' ? engine.getHighestUnlockedEpoch() : selectedEpoch);
  syncSlotStatus();

  window.addEventListener('pointerdown', (e) => {
    if (!audioMixerOpen) return;
    const target = e.target as HTMLElement | null;
    if (target && !target.closest('#audio-mixer-wrap')) {
      audioMixerOpen = false;
      render();
    }
  });

  window.addEventListener('pointermove', handlePointerDragMove);
  window.addEventListener('pointerup', handlePointerDragEnd);
  window.addEventListener('pointercancel', cleanupDragVisuals);
  window.addEventListener('contextmenu', (e) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    e.preventDefault();
  });

  window.addEventListener('keydown', (e) => {
    if (IS_DEV && (e.key === 'F9' || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd'))) {
      e.preventDefault();
      openDevAdminPanel();
      return;
    }

    const activeEl = document.activeElement as HTMLElement | null;
    const isTypingInInput =
      activeEl?.tagName === 'INPUT' ||
      activeEl?.tagName === 'TEXTAREA' ||
      activeEl?.isContentEditable;
    const hasModalOpen =
      mainMenuOpen ||
      finaleModalOpen ||
      epochPostcardId !== null ||
      resetModalOpen ||
      achievementsModalOpen ||
      Boolean(dossierState) ||
      Boolean(document.getElementById('atlas-mount')?.innerHTML);

    if (
      !hasModalOpen &&
      ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' ||
        (e.key === '/' && !isTypingInInput))
    ) {
      e.preventDefault();
      const searchEl = document.getElementById('search-input') as HTMLInputElement | null;
      if (searchEl) {
        searchEl.focus();
        searchEl.select();
      }
      return;
    }

    if (e.key === 'Escape') {
      const searchEl = document.getElementById('search-input') as HTMLInputElement | null;
      if (searchEl && document.activeElement === searchEl) {
        searchQuery = '';
        searchEl.value = '';
        document.getElementById('btn-search-clear')?.classList.add('is-hidden');
        const gridEl = document.getElementById('inventory-grid');
        if (gridEl) {
          gridEl.innerHTML = renderInventoryCardsHtml(getFilteredElements());
          bindInventoryCardEvents();
        }
        searchEl.blur();
        return;
      }
      if (mainMenuOpen && (menuAudioOpen || menuHowToPlayOpen || menuConfirmReset)) {
        menuAudioOpen = false;
        menuHowToPlayOpen = false;
        menuConfirmReset = false;
        sound.playClick();
        render();
      } else if (audioMixerOpen) {
        audioMixerOpen = false;
        sound.playClick();
        render();
      } else if (finaleModalOpen) {
        finaleModalOpen = false;
        sound.playClick();
        render();
      } else if (epochPostcardId !== null) {
        epochPostcardId = null;
        music.stopPostcard();
        sound.playClick();
        render();
        void showFullscreenAd(pauseAllAudioForAd, resumeAllAudioAfterAd);
      } else if (resetModalOpen) {
        resetModalOpen = false;
        sound.playClick();
        render();
      } else if (achievementsModalOpen) {
        achievementsModalOpen = false;
        sound.playClick();
        render();
      } else if (dossierState) {
        dossierState = null;
        sound.playClick();
        render();
      }
    }
  });

  render();
  void notifyGameStarted();
}

void bootstrap();
