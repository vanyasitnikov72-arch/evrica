import { Award, BookOpen, Compass, GitBranch, Music, Play, RotateCcw, ScrollText, Sparkles, Stamp, Terminal, Volume2, VolumeX, X } from 'lucide';
import { FALLBACK_ICON, ICON_MAP, type LucideIconNode } from '../data/iconMap.js';
import { ELEMENT_PALETTE_MAP, ICON_PALETTES } from '../data/iconPalettes.js';

export const UI_ICONS = {
  tree: GitBranch as LucideIconNode,
  award: Award as LucideIconNode,
  volumeOn: Volume2 as LucideIconNode,
  volumeOff: VolumeX as LucideIconNode,
  music: Music as LucideIconNode,
  compass: Compass as LucideIconNode,
  sparkles: Sparkles as LucideIconNode,
  stamp: Stamp as LucideIconNode,
  reset: RotateCcw as LucideIconNode,
  terminal: Terminal as LucideIconNode,
  scroll: ScrollText as LucideIconNode,
  clear: X as LucideIconNode,
  play: Play as LucideIconNode,
  book: BookOpen as LucideIconNode,
} as const;

export function UiIcon(name: keyof typeof UI_ICONS, size = 15): string {
  const nodes = UI_ICONS[name];
  const inner = nodes
    .map(([tag, attrs]) => {
      const attrStr = Object.entries(attrs)
        .filter(([k]) => k !== 'key')
        .map(([k, v]) => `${k}="${String(v)}"`)
        .join(' ');
      return `<${tag} ${attrStr}/>`;
    })
    .join('');
  return `<svg class="ui-svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

let gradSeq = 0;

/**
 * Custom 48x48 blueprint SVGs preserved for the 4 base elements (1..4).
 */
const BASE_ELEMENT_SVGS: Record<number, { guide: string; fill: string; stroke: string }> = {
  1: {
    guide: '<line x1="24" y1="6" x2="24" y2="42"/><circle cx="24" cy="27" r="13"/>',
    fill: '<path d="M24 8c5 7 11 12 11 20a11 11 0 1 1-22 0c0-5 3-10 6-13 0 4 2 6 4 6-1-5 1-10 1-13z"/>',
    stroke:
      '<path d="M24 8c5 7 11 12 11 20a11 11 0 1 1-22 0c0-5 3-10 6-13 0 4 2 6 4 6-1-5 1-10 1-13z"/><path d="M24 23c2.5 3 4 5 4 8a4 4 0 1 1-8 0c0-2.5 2-5 4-8z"/>',
  },
  2: {
    guide: '<line x1="8" y1="30" x2="40" y2="30"/><line x1="24" y1="7" x2="24" y2="41"/>',
    fill: '<path d="M24 9C17 19 13 24 13 30a11 11 0 0 0 22 0c0-6-4-11-11-21z"/>',
    stroke:
      '<path d="M24 9C17 19 13 24 13 30a11 11 0 0 0 22 0c0-6-4-11-11-21z"/><path d="M18 31a6 6 0 0 0 6 5"/>',
  },
  3: {
    guide: '<line x1="6" y1="34" x2="42" y2="34"/><line x1="24" y1="10" x2="24" y2="38"/>',
    fill: '<polygon points="8,34 18,16 26,26 32,19 40,34"/>',
    stroke:
      '<polygon points="8,34 18,16 26,26 32,19 40,34"/><line x1="6" y1="34" x2="42" y2="34"/><line x1="12" y1="38" x2="36" y2="38"/>',
  },
  4: {
    guide: '<line x1="8" y1="24" x2="40" y2="24"/>',
    fill: '<path d="M10 19h18a4 4 0 1 0-4-4M8 25h25a4 4 0 1 1-4 4M13 31h14a3 3 0 1 1-3 3"/>',
    stroke:
      '<path d="M10 19h18a4 4 0 1 0-4-4"/><path d="M8 25h25a4 4 0 1 1-4 4"/><path d="M13 31h14a3 3 0 1 1-3 3"/>',
  },
};

function serializeLucideNodes(nodes: LucideIconNode): string {
  return nodes
    .map(([tag, attrs]) => {
      const attrStr = Object.entries(attrs)
        .filter(([k]) => k !== 'key')
        .map(([k, v]) => `${k}="${String(v)}"`)
        .join(' ');
      return `<${tag} ${attrStr}/>`;
    })
    .join('');
}

/**
 * Universal BlueprintIcon renderer with characteristic two-tone watercolor gradients:
 * 1) Background layer: dashed technical crosshair & frame (opacity 0.12)
 * 2) Watercolor gradient layer: offset (+1.5px, +1.5px) filled with element's semantic palette (opacity 0.85)
 * 3) Main contour layer: #2D1E12 sepia ink, strokeWidth 1.75, fill none
 */
export function BlueprintIcon(elementId: number, fallbackColor = '#C79A63'): string {
  const paletteKey = ELEMENT_PALETTE_MAP[elementId];
  const [c1, c2] = paletteKey ? ICON_PALETTES[paletteKey] : [fallbackColor, fallbackColor];
  const gradId = `bp-grad-${elementId}-${++gradSeq}`;

  const defs = `
    <defs>
      <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
    </defs>
  `;

  const baseDef = BASE_ELEMENT_SVGS[elementId];
  if (baseDef) {
    const guide = `<g stroke="#2D1E12" stroke-width="0.75" stroke-dasharray="2 2" opacity="0.16" fill="none">${baseDef.guide}</g>`;
    const watercolor = `<g transform="translate(1.5, 1.5)" fill="url(#${gradId})" stroke="url(#${gradId})" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" opacity="0.85">${baseDef.fill}</g>`;
    const contour = `<g stroke="#2D1E12" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" fill="none">${baseDef.stroke}</g>`;
    return `<svg class="el-svg" viewBox="0 0 48 48" aria-hidden="true">${defs}${guide}${watercolor}${contour}</svg>`;
  }

  const iconNodes = ICON_MAP[elementId] ?? FALLBACK_ICON;
  const innerSvg = serializeLucideNodes(iconNodes);

  const guideLayer = `
    <g stroke="#2D1E12" stroke-width="0.8" stroke-dasharray="2 2" opacity="0.12" fill="none">
      <circle cx="24" cy="24" r="17"/>
      <line x1="5" y1="24" x2="43" y2="24"/>
      <line x1="24" y1="5" x2="24" y2="43"/>
    </g>
  `;

  const watercolorLayer = `
    <g transform="translate(9.5, 9.5) scale(1.3333)" fill="url(#${gradId})" stroke="url(#${gradId})" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" opacity="0.85">
      ${innerSvg}
    </g>
  `;

  const contourLayer = `
    <g transform="translate(8, 8) scale(1.3333)" fill="none" stroke="#2D1E12" stroke-width="1.3125" stroke-linecap="round" stroke-linejoin="round">
      ${innerSvg}
    </g>
  `;

  return `<svg class="el-svg" viewBox="0 0 48 48" aria-hidden="true">${defs}${guideLayer}${watercolorLayer}${contourLayer}</svg>`;
}

export const renderElementIcon = BlueprintIcon;
