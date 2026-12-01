#!/usr/bin/env node
// Plays whole four-bot games and reports how the card and the bots behave:
// how often a game ends in Mahjong, how much calling there is, and which
// card hands win. Games are spread over worker threads.
//
//   node tools/sim.mjs [--games 2000] [--seed 1] [--workers N] [--hands] [--suggest]
//                      [--set CALL_WITHIN=5 ...] [--variant CALL_WITHIN=8 ...]
//                      [--json] [card-file]
// --set changes every bot; --variant changes one seat, to see whether the
// change beats the standard bots. --table LEVEL plays every bot at a
// difficulty level (easy, normal, hard); --hero LEVEL puts one seat at
// another level, to see how a stronger or weaker player fares.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const require = createRequire(import.meta.url);
const E = require('../engine/mahjong-engine.js');
const { Game } = require('../engine/mahjong-game.js');
const Bot = require('../engine/mahjong-bot.js');

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COUNTERS = ['variantWins', 'variantPoints', 'games', 'won', 'self', 'jokerless', 'wall', 'discards', 'exposes', 'swaps', 'dead',
  'secondCharleston', 'courtesy', 'blind', 'points'];

// Play games [from, to) and count what happened.
function play({ cardText, from, to, seed, settings, variant, table, hero }) {
  Object.assign(Bot.settings, settings);
  // A hero (a level and/or a variant) plays in one seat, rotating round the
  // table, against bots at the table's level.
  const hasVariant = Object.keys(variant).length > 0 || !!hero;
  const level = (name) => (name ? Bot.LEVELS[name] : {});
  const card = E.parseCard(cardText);
  const t = Object.fromEntries(COUNTERS.map((c) => [c, 0]));
  t.wins = new Array(card.hands.length).fill(0);
  t.bySeat = [0, 0, 0, 0];
  t.variantWins = 0;
  t.variantPoints = 0;
  for (let g = from; g < to; g++) {
    const vSeat = g % 4 === 0 ? 1 : g % 4 === 1 ? 0 : g % 4; // every seat, East and not
    for (let i = 0; i < 4; i++) Bot.seatSettings[i] = { ...Bot.settings, ...level(table) };
    if (hasVariant) Bot.seatSettings[vSeat] = { ...Bot.settings, ...level(hero || table), ...variant };
    const game = new Game(card, { random: mulberry32(seed * 1000003 + g), dealer: g % 4 });
    const r = Bot.playOut(game, (events) => {
      for (const e of events) {
        if (e.type === 'discard') t.discards++;
        else if (e.type === 'expose') t.exposes++;
        else if (e.type === 'swap') t.swaps++;
        else if (e.type === 'dead') t.dead++;
        else if (e.type === 'vote' && e.again) t.secondCharleston++;
        else if (e.type === 'courtesy') t.courtesy += e.received.reduce((n, q) => n + q.length, 0) / 2;
      }
    });
    if (game.tileTotal() !== 152) throw new Error(`game ${g} lost tiles`);
    t.games++;
    t.variantPoints += r.payments[vSeat];
    if (r.winner === vSeat) t.variantWins++;
    if (r.winner === null) { t.wall++; continue; }
    t.won++;
    if (r.selfDrawn) t.self++;
    if (r.jokerless) t.jokerless++;
    t.points += r.base;
    t.bySeat[(r.winner - (g % 4) + 4) % 4]++;
    t.wins[r.hand]++;
  }
  return t;
}

// A hand's value from how often it wins: the rarer, the more it pays.
// Shares are of all wins, so a card of about 50 hands averages 2%.
function suggestValue(share, concealed) {
  const tiers = [[0.03, 25], [0.012, 30], [0.006, 35], [0.0025, 40], [0.001, 45], [0, 50]];
  let v = tiers.find(([min]) => share >= min)[1];
  if (concealed) v += 25;
  return v;
}

if (!isMainThread) {
  parentPort.postMessage(play(workerData));
} else {
  const args = process.argv.slice(2);
  const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 && args.splice(i, 1).length > 0; };
  const opt = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args.splice(i, 2)[1] : def;
  };
  const readSettings = (name) => {
    const out = {};
    for (let i; (i = args.indexOf(`--${name}`)) >= 0;) {
      const [k, v] = args.splice(i, 2)[1].split('=');
      if (!(k in Bot.settings)) throw new Error(`no bot setting ${k}; try ${Object.keys(Bot.settings).join(', ')}`);
      out[k] = Number(v);
    }
    return out;
  };
  const settings = readSettings('set');
  const variant = readSettings('variant');
  const table = opt('table', null);
  const hero = opt('hero', null);
  for (const l of [table, hero]) if (l && !Bot.LEVELS[l]) throw new Error(`no level ${l}; try ${Object.keys(Bot.LEVELS).join(', ')}`);
  const GAMES = Number(opt('games', 2000));
  const seed = Number(opt('seed', 1));
  const workers = Math.min(GAMES, Number(opt('workers', Math.max(1, availableParallelism() - 2))));
  const SHOW_HANDS = flag('hands');
  const SUGGEST = flag('suggest');
  const JSON_OUT = flag('json');
  const cardFile = args[0] || new URL('../cards/vibes-2027.card', import.meta.url);
  const cardText = readFileSync(cardFile, 'utf8');
  const card = E.parseCard(cardText);

  const t0 = Date.now();
  const parts = await Promise.all(Array.from({ length: workers }, (_, w) => new Promise((resolve, reject) => {
    const from = Math.floor((GAMES * w) / workers);
    const to = Math.floor((GAMES * (w + 1)) / workers);
    const worker = new Worker(new URL(import.meta.url), { workerData: { cardText, from, to, seed, settings, variant, table, hero } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  const t = Object.fromEntries(COUNTERS.map((c) => [c, parts.reduce((n, p) => n + p[c], 0)]));
  t.wins = card.hands.map((_, i) => parts.reduce((n, p) => n + p.wins[i], 0));
  t.bySeat = [0, 1, 2, 3].map((i) => parts.reduce((n, p) => n + p.bySeat[i], 0));

  if (JSON_OUT) {
    console.log(JSON.stringify({ ...t, hands: card.hands.map((h) => ({ name: h.name, value: h.value, text: h.text })) }));
  } else {
    const pct = (n, d) => `${((100 * n) / Math.max(1, d)).toFixed(1)}%`;
    const per = (n) => (n / GAMES).toFixed(1);
    console.log(`${GAMES} games in ${((Date.now() - t0) / 1000).toFixed(1)}s on ${workers} threads, card of ${card.hands.length} hands${table ? `, ${table} bots` : ''}${Object.keys(settings).length ? `, ${JSON.stringify(settings)}` : ''}`);
    console.log(`Mahjong ${pct(t.won, GAMES)} (self-drawn ${pct(t.self, t.won)}, jokerless ${pct(t.jokerless, t.won)}, average base ${(t.points / Math.max(1, t.won)).toFixed(1)}); wall games ${pct(t.wall, GAMES)}`);
    console.log(`Per game: ${per(t.discards)} discards, ${per(t.exposes)} exposures, ${per(t.swaps)} Joker swaps, ${per(t.dead)} dead hands, ${per(t.courtesy)} courtesy tiles`);
    if (Object.keys(variant).length || hero) {
      console.log(`${hero ? `A ${hero} bot` : 'Variant'}${Object.keys(variant).length ? ` ${JSON.stringify(variant)}` : ''} in one seat${table ? ` against ${table} bots` : ''}: wins ${pct(t.variantWins, GAMES)} of games (fair share 25%, or ${pct(t.won / 4, GAMES)} counting wall games), net ${(t.variantPoints / GAMES).toFixed(1)} points a game`);
    }
    console.log(`Second Charleston played in ${pct(t.secondCharleston, GAMES)} of games`);
    console.log(`Wins by seat from the dealer (East, right, across, left): ${t.bySeat.map((n) => pct(n, t.won)).join(', ')}`);
    const bySection = new Map();
    card.hands.forEach((h, i) => bySection.set(h.section, (bySection.get(h.section) || 0) + t.wins[i]));
    console.log('Wins by section: ' + [...bySection].map(([s, n]) => `${s} ${pct(n, t.won)}`).join(', '));
    const never = card.hands.filter((h, i) => !t.wins[i]);
    console.log(`Hands never won: ${never.length}${never.length ? ` (${never.map((h) => h.name).join(', ')})` : ''}`);
    if (SHOW_HANDS || SUGGEST) {
      card.hands.forEach((h, i) => {
        const share = t.wins[i] / Math.max(1, t.won);
        const value = SUGGEST ? suggestValue(share, h.concealed) : h.value;
        const mark = SUGGEST && value !== h.value ? ` (was ${h.value})` : '';
        console.log(`  ${h.name.padEnd(22)} ${String(value).padStart(3)}${h.concealed ? 'C' : 'X'} ${pct(t.wins[i], t.won).padStart(6)}  ${h.text}${mark}`);
      });
    }
  }
}
