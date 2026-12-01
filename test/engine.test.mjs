import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../engine/mahjong-engine.js');
const CARD_TEXT = readFileSync(new URL('../cards/vibes-2027.card', import.meta.url), 'utf8');
const card = E.parseCard(CARD_TEXT);

// "B2x3 DW J F2" -> counts. A trailing xN repeats the tile.
function hand(spec) {
  const kinds = [];
  for (const w of spec.trim().split(/\s+/)) {
    const [code, n = '1'] = w.split('x');
    if (!(code in E.KIND)) throw new Error(`unknown tile ${code}`);
    for (let i = 0; i < Number(n); i++) kinds.push(E.KIND[code]);
  }
  return E.countsOf(kinds);
}
const one = (text) => E.parseCard(`[T]\n${text}`).hands[0];
const byName = (name) => card.hands.find((h) => h.name === name);
const distTo = (h, counts, exp) => Math.min(...h.targets.map((t) => E.distance(t, counts, exp)));

test('the wall holds all 152 tiles', () => {
  const wall = E.makeWall(Math.random);
  assert.equal(wall.length, 152);
  const c = E.countsOf(wall);
  assert.equal(c[E.KIND.J], 8);
  assert.equal(c[E.KIND.F], 8);
  assert.equal(c[E.KIND.B5], 4);
  assert.equal(c[E.KIND.DW], 4);
});

test('every card hand is 14 tiles and has at least one target', () => {
  assert.ok(card.hands.length >= 50);
  for (const h of card.hands) {
    assert.equal(h.groups.reduce((s, g) => s + g.count, 0), 14, h.name);
    assert.ok(h.targets.length > 0, h.name);
    for (const t of h.targets) assert.equal(E.sumCounts(t.need), 14, h.name);
  }
});

test('bad card lines are reported with their line number', () => {
  assert.throws(() => E.parseCard('X 25 222a 4444a 666a 888a'), /line 1: a hand has 14 tiles, this one has 13/);
  assert.throws(() => E.parseCard('[S]\nX 25 222 4444a 666a 8888a'), /line 2: "222" needs a suit letter/);
  assert.throws(() => E.parseCard('Q 25 222a 4444a 666a 8888a'), /starts with X/);
  assert.throws(() => E.parseCard('X 25 22a 22a 22a 2222b FFFF'), /no tile set/);
});

test('suit letters stand for different suits; shift moves every number', () => {
  const h = one('X 25 FF 1111a 2222b 3333c shift');
  assert.equal(h.targets.length, 7 * 6);
  const t = h.targets.find((x) => x.need[E.KIND.C7] === 4 && x.need[E.KIND.B8] === 4);
  assert.ok(t, '7 Crak, 8 Bam, 9 Dot is one of the runs');
  assert.equal(t.need[E.KIND.D9], 4);
  const odd = one('X 25 111a 3333a 333b 5555b shift2');
  for (const x of odd.targets) {
    for (let k = 0; k < 27; k++) if (x.need[k]) assert.equal(E.rankOf(k) % 2, 1);
  }
});

test('a dragon follows its suit and 0 is always Soap', () => {
  const h = one('X 25 FF 2027a DDDDa 2222b');
  const t = h.targets.find((x) => x.need[E.KIND.C2] === 2);
  assert.equal(t.need[E.KIND.DR], 4, 'Craks go with Red');
  assert.equal(t.need[E.KIND.DW], 1);
});

test('a complete hand is Mahjong, with Jokers in pungs and kongs', () => {
  const natural = hand('B2x3 B4x4 B6x3 B8x4');
  assert.equal(E.mahjongTarget(card, natural, []).hand.name, '2468 #1');
  const jokered = hand('B2x2 J B4x3 J B6x3 B8x2 Jx2');
  assert.equal(E.mahjongTarget(card, jokered, []).hand.name, '2468 #1');
  assert.equal(E.mahjongTarget(card, hand('B2x3 B4x4 B6x3 B8x3'), []), null, '13 tiles is not Mahjong');
});

test('Jokers never fill singles or pairs', () => {
  const h = byName('2468 #3'); // FF 2222a 44a 66a 8888a
  assert.equal(distTo(h, hand('F J D2x4 D4x2 D6x2 D8x4'), []), 1, 'a Joker cannot be a Flower in a pair');
  assert.equal(distTo(h, hand('Fx2 D2x3 J D4x2 D6x2 D8x4'), []), 0, 'a Joker can be in the kong');
  assert.equal(distTo(h, hand('Fx2 D2x4 D4 J D6x2 D8x4'), []), 1);
});

test('distance counts the tiles still to swap', () => {
  const h = byName('2468 #1');
  assert.equal(distTo(h, hand('B2x3 B4x4 B6x3 B8x3 N'), []), 1);
  assert.equal(distTo(h, hand('B2x3 B4x4 B6x3 B8 N E W S'), []), 3);
  assert.equal(distTo(h, hand('B2x3 B4x4 B6x3 B8 N E W J'), []), 2);
  assert.equal(distTo(h, hand('Nx4 Ex4 Wx4 S F'), []), 14);
});

test('exposures must fit a group that takes Jokers', () => {
  const h = byName('2468 #2'); // 222a 4444a 666b 8888b
  const exposed = [{ kind: E.KIND.C8, count: 4, jokers: 1 }];
  assert.equal(distTo(h, hand('C2x3 C4x4 B6x3'), exposed), 10, 'the 8s must share a suit with the 6s: start over');
  assert.equal(distTo(h, hand('B2x3 B4x4 C6x3'), exposed), 0);
  assert.equal(distTo(h, hand('C2x3 C4x4 D6x3'), [{ kind: E.KIND.D8, count: 3, jokers: 0 }]), Infinity, 'a pung is not a kong');
  const sp = byName('Singles & Pairs #3');
  assert.equal(distTo(sp, hand('B1x2 B2x2 B3x2 B4x2 B5x2 B6x2 B7'), [{ kind: E.KIND.D1, count: 3, jokers: 0 }]),
    Infinity, 'a concealed hand allows no exposures');
});

test('spare tiles are the ones a target has no use for', () => {
  const t = byName('2468 #1').targets.find((x) => x.need[E.KIND.B2]);
  const spare = E.spareTiles(t, hand('B2x4 B4x4 B6x3 B8x2 N'), []);
  assert.equal(spare[E.KIND.B2], 1);
  assert.equal(spare[E.KIND.N], 1);
  assert.equal(spare[E.KIND.B8], 0);
  const full = E.spareTiles(t, hand('B2x3 B4x4 B6x3 B8x3 J'), []);
  assert.equal(full[E.KIND.J], 0, 'the Joker fills the last 8');
});

test('a hand is impossible when the tiles it lacks are all gone', () => {
  const t = byName('2468 #3').targets.find((x) => x.need[E.KIND.D2]);
  const counts = hand('F D2x4 D4x2 D6x2 D8x4 N');
  const unseen = E.emptyCounts().map((_, k) => E.copiesOf(k) - counts[k]);
  assert.ok(E.possible(t, counts, [], unseen));
  unseen[E.KIND.F] = 0;
  assert.ok(!E.possible(t, counts, [], unseen), 'no Flower left for the pair, and Jokers cannot help');
});

test('calls are for groups of three or more that a hand on the card could use', () => {
  const counts = hand('B2x2 B4x4 B6x3 B8x3 N');
  assert.ok(E.canCallFor(card, counts, [], E.KIND.B2, 3));
  assert.ok(!E.canCallFor(card, counts, [], E.KIND.B2, 2), 'no calling for a pair');
  assert.ok(!E.canCallFor(card, hand('B2 B4x4 B6x3 B8x3 N E'), [], E.KIND.B2, 3), 'needs two of the tile or a Joker');
});

test('scoring doubles jokerless hands that could have used Jokers', () => {
  const t = E.mahjongTarget(card, hand('B2x3 B4x4 B6x3 B8x4'), []);
  assert.deepEqual(E.score(t, hand('B2x3 B4x4 B6x3 B8x4'), []),
    { base: 50, jokerless: true, selfDrawn: false, fromDiscarder: 100, fromOthers: 50 });
  const j = E.score(t, hand('B2x3 B4x4 B6x3 B8x3 J'), [], { selfDrawn: true });
  assert.equal(j.base, 25);
  assert.equal(j.fromOthers, 50);
  const sp = E.mahjongTarget(card, hand('B1x2 B2x2 B3x2 B4x2 B5x2 B6x2 B7x2'), []);
  assert.equal(E.score(sp, hand('B1x2 B2x2 B3x2 B4x2 B5x2 B6x2 B7x2'), []).base, 50, 'no Joker bonus without Joker groups');
});

test('rankHands lists the nearest card hands first', () => {
  const r = E.rankHands(card, hand('B2x3 B4x4 B6x3 B8x2 N'), [], { limit: 3 });
  assert.equal(r[0].hand.name, '2468 #1');
  assert.equal(r[0].distance, 2);
  assert.ok(r[1].distance >= r[0].distance);
});
