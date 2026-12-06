import { EPOCHS_LIST, type GameEngine } from '../engine/GameEngine';
import { ELEMENTS, EPOCHS as DATA_EPOCHS, RECIPES } from '../data/gameData.js';
import { BlueprintIcon } from './icons';
import type { ElementDef, EpochId } from '../types';

interface NodePos {
  x: number;
  y: number;
  el: ElementDef;
  tier: number;
}

const KEY_GOALS_BY_EPOCH: Record<EpochId, number> = {
  1: DATA_EPOCHS[2].unlockBy ?? 28,  // Человек -> Эпоха 2
  2: DATA_EPOCHS[3].unlockBy ?? 52,  // Наука -> Эпоха 3
  3: DATA_EPOCHS[4].unlockBy ?? 62,  // Электричество -> Эпоха 4
  4: DATA_EPOCHS[5].unlockBy ?? 89,  // ИИ -> Эпоха 5
  5: 300,                            // Вселенная в колбе (Финал)
};

// Precompute global BFS depth from starters [1, 2, 3, 4]
const GLOBAL_DEPTH = new Map<number, number>([
  [1, 0],
  [2, 0],
  [3, 0],
  [4, 0],
]);
{
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of RECIPES) {
      const da = GLOBAL_DEPTH.get(r.a);
      const db = GLOBAL_DEPTH.get(r.b);
      if (da !== undefined && db !== undefined) {
        const next = Math.max(da, db) + 1;
        const cur = GLOBAL_DEPTH.get(r.result);
        if (cur === undefined || next < cur) {
          GLOBAL_DEPTH.set(r.result, next);
          changed = true;
        }
      }
    }
  }
}

function buildEpochLayout(epochId: EpochId): {
  nodes: Map<number, NodePos>;
  width: number;
  height: number;
} {
  const epEls = ELEMENTS.filter((e) => e.epoch === epochId);
  const keyGoalId = KEY_GOALS_BY_EPOCH[epochId];

  // Bucket into 4-5 clean tiers by relative craft depth
  let minD = Infinity;
  let maxD = 0;
  for (const el of epEls) {
    const d = GLOBAL_DEPTH.get(el.id) ?? 0;
    if (d < minD) minD = d;
    if (d > maxD) maxD = d;
  }

  const tierCount = 5;
  const tiers: ElementDef[][] = Array.from({ length: tierCount }, () => []);
  const span = Math.max(1, maxD - minD);

  for (const el of epEls) {
    if (el.id === keyGoalId) {
      tiers[tierCount - 1].push(el);
      continue;
    }
    const d = GLOBAL_DEPTH.get(el.id) ?? minD;
    const norm = (d - minD) / span;
    const tIdx = Math.min(tierCount - 2, Math.floor(norm * (tierCount - 1)));
    tiers[tIdx].push(el);
  }

  // Split any overly tall tier into balanced sub-columns (max 9 items per column)
  const columns: Array<{ els: ElementDef[]; tier: number }> = [];
  tiers.forEach((list, tierIdx) => {
    list.sort((a, b) => (GLOBAL_DEPTH.get(a.id) ?? 0) - (GLOBAL_DEPTH.get(b.id) ?? 0) || a.id - b.id);
    if (list.length === 0) return;
    const maxPerCol = 9;
    const subCount = Math.ceil(list.length / maxPerCol);
    const perSub = Math.ceil(list.length / subCount);
    for (let s = 0; s < subCount; s++) {
      columns.push({ els: list.slice(s * perSub, (s + 1) * perSub), tier: tierIdx });
    }
  });

  const colStep = 148;
  const rowStep = 94;
  const padX = 90;
  const padY = 82;

  const maxRows = Math.max(...columns.map((c) => c.els.length), 1);
  const width = Math.max(820, padX * 2 + (columns.length - 1) * colStep);
  const height = Math.max(620, padY * 2 + (maxRows - 1) * rowStep);

  const nodes = new Map<number, NodePos>();
  columns.forEach((col, cIdx) => {
    const x = padX + cIdx * colStep;
    const colH = (col.els.length - 1) * rowStep;
    const startY = (height - colH) / 2;
    col.els.forEach((el, rIdx) => {
      nodes.set(el.id, {
        x,
        y: Math.round(startY + rIdx * rowStep),
        el,
        tier: col.tier,
      });
    });
  });

  return { nodes, width, height };
}

export interface AtlasCallbacks {
  onClose: () => void;
  onSelectForSlotA: (elementId: number) => void;
}

export function mountAtlasOverlay(
  container: HTMLElement,
  engine: GameEngine,
  callbacks: AtlasCallbacks
): void {
  let activeEpoch: EpochId = engine.getHighestUnlockedEpoch();
  let selectedNodeId: number | null = null;
  let hoveredNodeId: number | null = null;

  let zoom = window.innerWidth < 768 ? 0.68 : 0.88;
  let panX = 0;
  let panY = 0;
  let currentLayout = buildEpochLayout(activeEpoch);

  function escapeHtml(str: string): string {
    return str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function getEpochColor(epochId: EpochId): string {
    return EPOCHS_LIST.find((e) => e.id === epochId)?.color ?? '#C85A32';
  }

  function centerOnEpochStart(): void {
    const viewport = container.querySelector<HTMLDivElement>('#atlas-viewport');
    const vw = viewport?.clientWidth ?? window.innerWidth;
    const vh = viewport?.clientHeight ?? window.innerHeight - 96;
    // Position left-most tier comfortably in view and center vertically
    panX = Math.round(Math.max(24, (vw - currentLayout.width * zoom) / 2));
    if (currentLayout.width * zoom > vw) {
      panX = 28;
    }
    panY = Math.round((vh - currentLayout.height * zoom) / 2);
  }

  function applyTransform(): void {
    const world = container.querySelector<HTMLDivElement>('#atlas-world');
    if (world) {
      world.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;
    }
  }

  /**
   * Computes unlocked parent & child connections ONLY for an unlocked focus node.
   */
  function getFocusConnections(focusId: number | null): {
    relatedIds: Set<number>;
    edges: Array<{ from: NodePos; to: NodePos }>;
  } {
    const relatedIds = new Set<number>();
    const edges: Array<{ from: NodePos; to: NodePos }> = [];
    if (focusId === null || !engine.isUnlocked(focusId)) {
      return { relatedIds, edges };
    }

    const focusPos = currentLayout.nodes.get(focusId);
    if (!focusPos) return { relatedIds, edges };

    relatedIds.add(focusId);
    const seenEdge = new Set<string>();

    for (const r of RECIPES) {
      // Unlocked parents -> focusId
      if (r.result === focusId && engine.isUnlocked(r.a) && engine.isUnlocked(r.b)) {
        for (const pid of [r.a, r.b]) {
          const pPos = currentLayout.nodes.get(pid);
          if (pPos) {
            relatedIds.add(pid);
            const k = `${pid}->${focusId}`;
            if (!seenEdge.has(k)) {
              seenEdge.add(k);
              edges.push({ from: pPos, to: focusPos });
            }
          }
        }
      }
      // focusId -> unlocked children
      if ((r.a === focusId || r.b === focusId) && engine.isUnlocked(r.result)) {
        const cPos = currentLayout.nodes.get(r.result);
        if (cPos && r.result !== focusId) {
          relatedIds.add(r.result);
          const k = `${focusId}->${r.result}`;
          if (!seenEdge.has(k)) {
            seenEdge.add(k);
            edges.push({ from: focusPos, to: cPos });
          }
        }
      }
    }

    return { relatedIds, edges };
  }

  function updateFocusVisuals(): void {
    const focusId = hoveredNodeId ?? selectedNodeId;
    const hasUnlockedFocus = focusId !== null && engine.isUnlocked(focusId);
    const { relatedIds, edges } = getFocusConnections(hasUnlockedFocus ? focusId : null);

    const edgesLayer = container.querySelector<SVGSVGElement>('#atlas-edges-layer');
    if (edgesLayer) {
      edgesLayer.innerHTML = edges
        .map(({ from, to }) => {
          const dx = to.x - from.x;
          const c1x = from.x + dx * 0.45;
          const c2x = to.x - dx * 0.45;
          return `<path d="M ${from.x} ${from.y} C ${c1x} ${from.y}, ${c2x} ${to.y}, ${to.x} ${to.y}" class="atlas-edge is-lit" />`;
        })
        .join('');
    }

    container.querySelectorAll<HTMLButtonElement>('.atlas-node').forEach((btn) => {
      const id = Number(btn.dataset.nodeId);
      btn.classList.toggle('is-selected', id === selectedNodeId);
      if (hasUnlockedFocus) {
        btn.classList.toggle('is-dimmed', !relatedIds.has(id));
        btn.classList.toggle('is-related', relatedIds.has(id) && id !== focusId);
      } else {
        btn.classList.remove('is-dimmed', 'is-related');
      }
    });
  }

  function renderInspector(): string {
    if (selectedNodeId === null) return '';
    const el = engine.getElement(selectedNodeId);
    if (!el) return '';

    const unlocked = engine.isUnlocked(el.id);
    const craftable = !unlocked && engine.isCraftableNow(el.id);
    const epName = EPOCHS_LIST.find((e) => e.id === el.epoch)?.name ?? '';
    const color = getEpochColor(el.epoch);
    const isKeyGoal = KEY_GOALS_BY_EPOCH[el.epoch] === el.id;

    if (unlocked) {
      const formulas = engine.getDiscoveredFormulasFor(el.id);
      return `
        <div class="atlas-inspector">
          <button type="button" class="atlas-insp-close" id="atlas-insp-close">×</button>
          <div class="atlas-insp-head">
            <div class="atlas-insp-icon">${BlueprintIcon(el.id, color)}</div>
            <div>
              <div class="atlas-insp-title">${escapeHtml(el.name)}</div>
              <div class="atlas-insp-meta">№${el.code} • ${escapeHtml(epName)}</div>
            </div>
          </div>
          <div class="atlas-insp-quote">«${escapeHtml(el.quote)}»</div>
          <div class="atlas-insp-formula">
            ${
              formulas.length > 0
                ? `Формула: ${formulas.map((f) => `${escapeHtml(f.a.name)} + ${escapeHtml(f.b.name)}`).join(' • ')}`
                : 'Базовая стихия'
            }
          </div>
          <button type="button" class="atlas-insp-btn" id="atlas-put-slot-a">
            Положить в Слот А
          </button>
        </div>
      `;
    }

    if (craftable) {
      return `
        <div class="atlas-inspector">
          <button type="button" class="atlas-insp-close" id="atlas-insp-close">×</button>
          <div class="atlas-insp-title" style="color:#8A4A18;">Доступно к синтезу!</div>
          <div class="atlas-insp-quote" style="margin-top:6px;">
            ${isKeyGoal ? '★ Ключевой элемент эпохи! ' : ''}Неизвестный элемент (${escapeHtml(epName)}) — у вас уже есть нужные компоненты для синтеза!
          </div>
        </div>
      `;
    }

    return `
      <div class="atlas-inspector">
        <button type="button" class="atlas-insp-close" id="atlas-insp-close">×</button>
        <div class="atlas-insp-title" style="color:#634930;">${isKeyGoal ? '★ Ключевой узел эпохи' : 'Неизвестный узел'}</div>
        <div class="atlas-insp-quote" style="margin-top:6px;">
          ${escapeHtml(epName)} — сначала откройте более ранние элементы этой ветви.
        </div>
      </div>
    `;
  }

  function updateInspector(): void {
    const slot = container.querySelector<HTMLDivElement>('#atlas-inspector-mount');
    if (slot) {
      slot.innerHTML = renderInspector();
      slot.querySelector('#atlas-insp-close')?.addEventListener('click', () => {
        selectedNodeId = null;
        updateFocusVisuals();
        updateInspector();
      });
      slot.querySelector('#atlas-put-slot-a')?.addEventListener('click', () => {
        if (selectedNodeId !== null) {
          callbacks.onSelectForSlotA(selectedNodeId);
        }
      });
    }
  }

  function renderEpochCanvas(): void {
    currentLayout = buildEpochLayout(activeEpoch);
    selectedNodeId = null;
    hoveredNodeId = null;

    const world = container.querySelector<HTMLDivElement>('#atlas-world');
    if (!world) return;

    world.style.width = `${currentLayout.width}px`;
    world.style.height = `${currentLayout.height}px`;

    const keyGoalId = KEY_GOALS_BY_EPOCH[activeEpoch];
    const nodesHtml: string[] = [];

    for (const [id, { x, y, el }] of currentLayout.nodes.entries()) {
      const unlocked = engine.isUnlocked(id);
      const craftable = !unlocked && engine.isCraftableNow(id);
      const isKeyGoal = id === keyGoalId;
      const stateClass = unlocked ? 'is-unlocked' : craftable ? 'is-craftable' : 'is-locked';
      const color = getEpochColor(el.epoch);

      nodesHtml.push(`
        <button
          type="button"
          class="atlas-node ${stateClass} ${isKeyGoal ? 'is-key-goal' : ''}"
          data-node-id="${id}"
          style="left:${x}px;top:${y}px;"
          title="${unlocked ? escapeHtml(el.name) : craftable ? 'Доступно к созданию!' : 'Заблокировано'}"
        >
          ${isKeyGoal ? '<span class="atlas-goal-crown" title="Ключевая цель эпохи">★</span>' : ''}
          ${
            unlocked
              ? `${BlueprintIcon(id, color)}<span class="atlas-node-label">${escapeHtml(el.name)}</span>`
              : craftable
                ? `<span class="atlas-node-q">?</span>`
                : `<span class="atlas-node-lock">•</span>`
          }
        </button>
      `);
    }

    world.innerHTML = `
      <svg id="atlas-edges-layer" class="atlas-edges-svg" width="${currentLayout.width}" height="${currentLayout.height}" viewBox="0 0 ${currentLayout.width} ${currentLayout.height}"></svg>
      ${nodesHtml.join('')}
    `;

    // Update active tab styles
    container.querySelectorAll<HTMLButtonElement>('[data-atlas-epoch]').forEach((btn) => {
      const ep = Number(btn.dataset.atlasEpoch) as EpochId;
      btn.classList.toggle('is-active', ep === activeEpoch);
    });

    centerOnEpochStart();
    applyTransform();
    updateInspector();
    bindNodeEvents();
  }

  let movedDist = 0;

  function bindNodeEvents(): void {
    container.querySelectorAll<HTMLButtonElement>('.atlas-node').forEach((btn) => {
      const id = Number(btn.dataset.nodeId);
      if (!Number.isFinite(id)) return;

      btn.addEventListener('pointerenter', () => {
        hoveredNodeId = id;
        updateFocusVisuals();
      });

      btn.addEventListener('pointerleave', () => {
        if (hoveredNodeId === id) {
          hoveredNodeId = null;
          updateFocusVisuals();
        }
      });

      btn.addEventListener('click', () => {
        if (movedDist > 5) return;
        selectedNodeId = id;
        updateFocusVisuals();
        updateInspector();
      });
    });
  }

  const stats = engine.getStats();
  const craftableNow = engine.getCraftableCount();

  container.innerHTML = `
    <div class="atlas-overlay" role="dialog" aria-modal="true" aria-label="Атлас Эволюции">
      <header class="atlas-toolbar">
        <div class="atlas-toolbar-left">
          <span class="atlas-title">АТЛАС ЭВОЛЮЦИИ</span>
          <span class="atlas-stats">
            Открыто: <strong>${stats.unlocked}/${stats.total}</strong> • Доступно сейчас: <strong style="color:#E8A848;">${craftableNow}</strong>
          </span>
        </div>

        <div class="atlas-toolbar-right">
          <button type="button" class="atlas-tool-btn" id="atlas-zoom-out" title="Уменьшить">−</button>
          <button type="button" class="atlas-tool-btn" id="atlas-zoom-in" title="Увеличить">+</button>
          <button type="button" class="atlas-tool-btn" id="atlas-reset-view">Сброс</button>
          <button type="button" class="atlas-close-btn" id="atlas-close" title="Закрыть Атлас">×</button>
        </div>
      </header>

      <nav class="atlas-chapters" aria-label="Главы эпох">
        ${EPOCHS_LIST.map((ep) => {
          const prog = engine.getEpochProgress(ep.id);
          return `
            <button
              type="button"
              class="atlas-chapter-tab ${ep.id === activeEpoch ? 'is-active' : ''}"
              data-atlas-epoch="${ep.id}"
            >
              <span class="epoch-dot" style="background:${ep.color}"></span>
              ${ep.romans}. ${ep.shortName} (${prog.unlocked}/${prog.total})
            </button>
          `;
        }).join('')}
      </nav>

      <div class="atlas-viewport" id="atlas-viewport">
        <div class="atlas-world" id="atlas-world"></div>
        <div id="atlas-inspector-mount"></div>
      </div>
    </div>
  `;

  renderEpochCanvas();

  const viewport = container.querySelector<HTMLDivElement>('#atlas-viewport');
  if (!viewport) return;

  let isDragging = false;
  let startX = 0;
  let startY = 0;
  let startPanX = panX;
  let startPanY = panY;

  viewport.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('.atlas-inspector')) return;
    isDragging = true;
    movedDist = 0;
    startX = e.clientX;
    startY = e.clientY;
    startPanX = panX;
    startPanY = panY;
  });

  window.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    movedDist = Math.hypot(dx, dy);
    if (movedDist > 4) {
      panX = startPanX + dx;
      panY = startPanY + dy;
      applyTransform();
    }
  });

  window.addEventListener('pointerup', () => {
    isDragging = false;
  });

  viewport.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = Math.min(1.6, Math.max(0.45, zoom * factor));
      const scaleChange = nextZoom / zoom;

      panX = mx - (mx - panX) * scaleChange;
      panY = my - (my - panY) * scaleChange;
      zoom = nextZoom;
      applyTransform();
    },
    { passive: false }
  );

  container.querySelectorAll<HTMLButtonElement>('[data-atlas-epoch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeEpoch = Number(btn.dataset.atlasEpoch) as EpochId;
      zoom = window.innerWidth < 768 ? 0.68 : 0.88;
      renderEpochCanvas();
    });
  });

  container.querySelector('#atlas-close')?.addEventListener('click', callbacks.onClose);
  container.querySelector('#atlas-zoom-in')?.addEventListener('click', () => {
    zoom = Math.min(1.6, zoom * 1.18);
    applyTransform();
  });
  container.querySelector('#atlas-zoom-out')?.addEventListener('click', () => {
    zoom = Math.max(0.45, zoom * 0.84);
    applyTransform();
  });
  container.querySelector('#atlas-reset-view')?.addEventListener('click', () => {
    zoom = window.innerWidth < 768 ? 0.68 : 0.88;
    centerOnEpochStart();
    applyTransform();
  });
}
