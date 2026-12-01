#!/usr/bin/env node
// Plays whole four-bot games and reports how the card and the bots behave:
// how often a game ends in Mahjong, how long games run, how much calling
// there is, and which card hands win.
//
//   node tools/sim.mjs [--games 500] [--seed 1] [--hands] [card-file]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../engine/mahjong-engine.js');
const { Game } = require('../engine/mahjong-game.js');
const Bot = require('../engine/mahjong-bot.js');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 && args.splice(i, 1).length > 0; };
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args.splice(i, 2)[1]) : def;
};
const GAMES = opt('games', 500);
let seed = opt('seed', 1) >>> 0;
const SHOW_HANDS = flag('hands');
const cardFile = args[0] || new URL('../cards/vibes-2027.card', import.meta.url);
const card = E.parseCard(readFileSync(cardFile, 'utf8'));

function random() { // mulberry32
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const wins = new Map(card.hands.map((h) => [h.id, 0]));
const bySeat = [0, 0, 0, 0];
const totals = { won: 0, self: 0, jokerless: 0, wall: 0, discards: 0, exposes: 0, swaps: 0, dead: 0,
  secondCharleston: 0, courtesy: 0 };
const t0 = Date.now();
for (let g = 0; g < GAMES; g++) {
  const game = new Game(card, { random, dealer: g % 4 });
  const r = Bot.playOut(game, (events) => {
    for (const e of events) {
      if (e.type === 'discard') totals.discards++;
      else if (e.type === 'expose') totals.exposes++;
      else if (e.type === 'swap') totals.swaps++;
      else if (e.type === 'dead') totals.dead++;
      else if (e.type === 'vote' && e.again) totals.secondCharleston++;
      else if (e.type === 'courtesy') totals.courtesy += e.received.reduce((n, q) => n + q.length, 0) / 2;
    }
  });
  if (game.tileTotal() !== 152) throw new Error(`game ${g} lost tiles`);
  if (r.winner === null) { totals.wall++; continue; }
  totals.won++;
  if (r.selfDrawn) totals.self++;
  if (r.jokerless) totals.jokerless++;
  bySeat[(r.winner - (g % 4) + 4) % 4]++;
  wins.set(r.hand, wins.get(r.hand) + 1);
}

const pct = (n, d) => `${((100 * n) / Math.max(1, d)).toFixed(1)}%`;
const per = (n) => (n / GAMES).toFixed(1);
console.log(`${GAMES} games in ${((Date.now() - t0) / 1000).toFixed(1)}s, card of ${card.hands.length} hands`);
console.log(`Mahjong ${pct(totals.won, GAMES)} (self-drawn ${pct(totals.self, totals.won)}, jokerless ${pct(totals.jokerless, totals.won)}); wall games ${pct(totals.wall, GAMES)}`);
console.log(`Per game: ${per(totals.discards)} discards, ${per(totals.exposes)} exposures, ${per(totals.swaps)} Joker swaps, ${per(totals.dead)} dead hands, ${per(totals.courtesy)} courtesy tiles`);
console.log(`Second Charleston played in ${pct(totals.secondCharleston, GAMES)} of games`);
console.log(`Wins by seat from the dealer (East, right, across, left): ${bySeat.map((n) => pct(n, totals.won)).join(', ')}`);
const bySection = new Map();
for (const h of card.hands) bySection.set(h.section, (bySection.get(h.section) || 0) + wins.get(h.id));
console.log('Wins by section: ' + [...bySection].map(([s, n]) => `${s} ${pct(n, totals.won)}`).join(', '));
const never = card.hands.filter((h) => !wins.get(h.id));
console.log(`Hands never won: ${never.length}${never.length ? ` (${never.map((h) => h.name).join(', ')})` : ''}`);
if (SHOW_HANDS) {
  for (const h of card.hands) {
    console.log(`  ${h.name.padEnd(22)} ${String(h.value).padStart(3)}${h.concealed ? 'C' : 'X'} ${pct(wins.get(h.id), totals.won).padStart(6)}  ${h.text}`);
  }
}
