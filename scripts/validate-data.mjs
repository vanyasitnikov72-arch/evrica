import { ELEMENTS, ELEMENTS_BY_ID, RECIPES, findRecipe } from '../src/data/gameData.js';
import { ICON_MAP, ICON_NAMES } from '../src/data/iconMap.js';
import { ELEMENT_PALETTE_MAP, ICON_PALETTES } from '../src/data/iconPalettes.js';
import { FUNNY_FAILS } from '../src/data/mechanicsData.js';

let errors = 0;

for (const r of RECIPES) {
  if (!ELEMENTS_BY_ID[r.a]) {
    console.error(`Unknown ingredient a: ${r.a}`);
    errors++;
  }
  if (!ELEMENTS_BY_ID[r.b]) {
    console.error(`Unknown ingredient b: ${r.b}`);
    errors++;
  }
  if (!ELEMENTS_BY_ID[r.result]) {
    console.error(`Unknown result: ${r.result}`);
    errors++;
  }
}

// BFS reachability from starter elements [1, 2, 3, 4]
const unlocked = new Set([1, 2, 3, 4]);
let changed = true;
while (changed) {
  changed = false;
  for (const r of RECIPES) {
    if (unlocked.has(r.a) && unlocked.has(r.b) && !unlocked.has(r.result)) {
      unlocked.add(r.result);
      changed = true;
    }
  }
}

const unreachable = ELEMENTS.filter((e) => !unlocked.has(e.id));
if (unreachable.length > 0) {
  console.error(`Unreachable elements (${unreachable.length}):`, unreachable.map((e) => `${e.id}:${e.name}`).join(', '));
  errors += unreachable.length;
}

const missingIcons = ELEMENTS.filter((e) => !Array.isArray(ICON_MAP[e.id]));
if (missingIcons.length > 0) {
  console.error(`Missing icons (${missingIcons.length}):`, missingIcons.map((e) => `${e.id}:${e.name}`).join(', '));
  errors += missingIcons.length;
}

const iconUsage = new Map();
for (const e of ELEMENTS) {
  const name = ICON_NAMES[e.id];
  const list = iconUsage.get(name) ?? [];
  list.push(`${e.id}:${e.name}`);
  iconUsage.set(name, list);
}
for (const [name, list] of iconUsage.entries()) {
  if (list.length > 1) {
    console.error(`Duplicate icon "${name}": ${list.join(', ')}`);
    errors++;
  }
}

const missingPalettes = ELEMENTS.filter((e) => !ICON_PALETTES[ELEMENT_PALETTE_MAP[e.id]]);
if (missingPalettes.length > 0) {
  console.error(`Missing palettes (${missingPalettes.length}):`, missingPalettes.map((e) => `${e.id}:${e.name}`).join(', '));
  errors += missingPalettes.length;
}

for (const key of Object.keys(FUNNY_FAILS)) {
  const [a, b] = key.split('_').map(Number);
  if (findRecipe(a, b) !== null) {
    console.error(`FUNNY_FAILS collision with real recipe: ${key}`);
    errors++;
  }
}

if (errors > 0) {
  console.error(`Validation failed with ${errors} error(s).`);
  process.exit(1);
}

console.log(`OK: ${ELEMENTS.length} elements, ${RECIPES.length} recipes, ${Object.keys(FUNNY_FAILS).length} funny fails, ${iconUsage.size}/${ELEMENTS.length} unique icons verified!`);
