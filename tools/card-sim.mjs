#!/usr/bin/env node
// Rough balance check for a card: one greedy player, dealt 13 tiles, draws
// up to --draws tiles (about a player's share of a four-player wall) and
// discards toward the nearest hands. No Charleston and no calls, so real
// games complete more often; the point is to compare hands with each other.
//
//   node tools/card-sim.mjs [--games 3000] [--draws 24] [--seed 1] [card-file]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../engine/mahjong-engine.js');

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args.splice(i, 2)[1]) : def;
};
const GAMES = opt('games', 3000);
const DRAWS = opt('draws', 24);
let seed = opt('seed', 1) >>> 0;
const cardFile = args[0] || new URL('../cards/vibes-2027.card', import.meta.url);
const card = E.parseCard(readFileSync(cardFile, 'utf8'));

function random() { // mulberry32
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Discard the tile that the nearest targets have least use for.
function chooseDiscard(counts) {
  const ranked = E.rankTargets(card, counts, []);
  const best = ranked[0].distance;
  const near = ranked.filter((r) => r.distance <= best + 1);
  const keep = new Array(E.NUM_KINDS).fill(0);
  for (const r of near) {
    const w = (r.distance === best ? 3 : 1) * (1 + r.hand.value / 100);
    const spare = E.spareTiles(r.target, counts, []);
    for (let k = 0; k < E.NUM_KINDS; k++) if (counts[k] > spare[k]) keep[k] += w;
  }
  let pick = -1;
  for (let k = 0; k < E.NUM_KINDS; k++) {
    if (!counts[k]) continue;
    if (pick < 0 || keep[k] < keep[pick] || (keep[k] === keep[pick] && k !== E.JOKER && pick === E.JOKER)) pick = k;
  }
  return pick;
}

const wins = new Map(card.hands.map((h) => [h.id, 0]));
const startDist = new Map();
let won = 0;
let turnsToWin = 0;
const t0 = Date.now();
for (let g = 0; g < GAMES; g++) {
  const wall = E.makeWall(random);
  const counts = E.countsOf(wall.splice(0, 13));
  const d0 = E.rankTargets(card, counts, [], { limit: 1 })[0].distance;
  startDist.set(d0, (startDist.get(d0) || 0) + 1);
  for (let turn = 1; turn <= DRAWS; turn++) {
    counts[wall.pop()]++;
    const mj = E.mahjongTarget(card, counts, []);
    if (mj) {
      won++;
      turnsToWin += turn;
      wins.set(mj.hand.id, wins.get(mj.hand.id) + 1);
      break;
    }
    counts[chooseDiscard(counts)]--;
  }
}

const pct = (n, d) => `${((100 * n) / d).toFixed(1)}%`;
console.log(`${card.hands.length} hands, ${card.targets.length} tile sets; ${GAMES} games of ${DRAWS} draws in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(`Mahjong in ${pct(won, GAMES)} of games, on draw ${(turnsToWin / Math.max(1, won)).toFixed(1)} on average`);
console.log('Distance of the dealt hand from the nearest card hand:');
for (const d of [...startDist.keys()].sort((a, b) => a - b)) console.log(`  ${String(d).padStart(2)}  ${pct(startDist.get(d), GAMES)}`);
console.log('\nWins by hand (share of all wins):');
let section = '';
for (const h of card.hands) {
  if (h.section !== section) { section = h.section; console.log(`  [${section}]`); }
  const n = wins.get(h.id);
  console.log(`    ${String(h.number).padStart(2)} ${String(h.value).padStart(3)}${h.concealed ? 'C' : 'X'}  ${pct(n, Math.max(1, won)).padStart(6)}  ${h.text}`);
}
