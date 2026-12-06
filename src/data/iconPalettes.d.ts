export type PaletteKey =
  | 'fire'
  | 'water'
  | 'ice'
  | 'earth'
  | 'air'
  | 'nature'
  | 'life'
  | 'metal'
  | 'gold'
  | 'energy'
  | 'tech'
  | 'cosmos'
  | 'craft'
  | 'shadow';

export declare const ICON_PALETTES: Record<PaletteKey, [string, string]>;
export declare const ELEMENT_PALETTE_MAP: Record<number, PaletteKey>;
