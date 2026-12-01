import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const E = require('../engine/mahjong-engine.js');
export const G = require('../engine/mahjong-game.js');
export const Bot = require('../engine/mahjong-bot.js');
export const Coach = require('../engine/mahjong-coach.js');
export const card = E.parseCard(readFileSync(new URL('../cards/vibes-2027.card', import.meta.url), 'utf8'));

// "B2x3 DW J" -> a list of kinds. A trailing xN repeats the tile.
export function tiles(spec) {
  const kinds = [];
  for (const w of spec.trim().split(/\s+/).filter(Boolean)) {
    const [code, n = '1'] = w.split('x');
    if (!(code in E.KIND)) throw new Error(`unknown tile ${code}`);
    for (let i = 0; i < Number(n); i++) kinds.push(E.KIND[code]);
  }
  return kinds;
}
export const hand = (spec) => E.countsOf(tiles(spec));

export function seeded(seed) { // mulberry32
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
