import { test } from 'node:test';
import assert from 'node:assert/strict';
import { E, G, Bot, card, tiles, hand, seeded } from './helpers.mjs';

const { Game, RuleError } = G;
const K = E.KIND;
const byName = (name) => card.hands.find((h) => h.name === name);
const handSize = (g, s) => E.sumCounts(g.hand(s));

// A game in the middle of play: the given hands, seat `turn` to discard.
function midGame(specs, extra = {}) {
  const g = new Game(card, { random: seeded(1) });
  Object.assign(g.state, {
    phase: 'play', turn: 0, step: 'discard', drewThisTurn: true,
    hands: specs.map(hand), wall: tiles('N E W S F F'), floor: [],
  }, extra);
  return g;
}
const passAll = (g) => { for (const s of g.waitingFor()) g.passClaim(s); };

test('the deal: 14 tiles to the dealer, 13 to the others, 99 left in the wall', () => {
  const g = new Game(card, { random: seeded(3), dealer: 2 });
  assert.deepEqual([0, 1, 2, 3].map((s) => handSize(g, s)), [13, 13, 14, 13]);
  assert.equal(g.wallLeft(), 99);
  assert.equal(g.phase, 'charleston');
  assert.equal(g.tileTotal(), 152);
});

// The three tiles each seat would pass: its first three that are not Jokers.
function firstThree(g, seat) {
  const out = [];
  g.hand(seat).forEach((n, k) => { for (let i = 0; i < n && out.length < 3; i++) if (k !== K.J) out.push(k); });
  return out;
}

test('the first pass goes right, the second across', () => {
  const g = new Game(card, { random: seeded(5) });
  const picks = [0, 1, 2, 3].map((s) => firstThree(g, s));
  let ev = [];
  for (let s = 0; s < 4; s++) ev = g.pass(s, picks[s]);
  assert.equal(ev[0].stage, 'First Right');
  for (let s = 0; s < 4; s++) assert.deepEqual(ev[0].received[(s + 1) % 4], picks[s]);
  const across = [0, 1, 2, 3].map((s) => firstThree(g, s));
  for (let s = 0; s < 4; s++) ev = g.pass(s, across[s]);
  for (let s = 0; s < 4; s++) assert.deepEqual(ev[0].received[(s + 2) % 4], across[s]);
  assert.equal(g.charlestonStage().name, 'First Left');
});

test('Charleston rules: three tiles, no Jokers, blind only on the last pass', () => {
  const g = new Game(card, { random: seeded(5) });
  g.state.hands[0][K.J] = 1;
  assert.throws(() => g.pass(0, [K.J, ...firstThree(g, 0).slice(0, 2)]), /Jokers may not be passed/);
  assert.throws(() => g.pass(0, firstThree(g, 0).slice(0, 2)), /exactly three/);
  assert.throws(() => g.pass(0, firstThree(g, 0).slice(0, 2), 1), /Blind passing is allowed only/);
  g.state.hands[0][K.DR] = 0;
  assert.throws(() => g.pass(0, tiles('DR DR DR')), /do not hold those tiles/);
  assert.ok(new RuleError('x') instanceof Error);
});

test('a blind pass sends on the tiles coming in, unseen', () => {
  const g = new Game(card, { random: seeded(8) });
  g.state.stage = 2; // First Left: tiles go to seat - 1
  const picks = [0, 1, 2, 3].map((s) => firstThree(g, s));
  const before = g.hand(0).slice();
  g.pass(0, [], 3);
  g.pass(1, picks[1]);
  g.pass(2, picks[2]);
  const ev = g.pass(3, picks[3]);
  assert.deepEqual(g.hand(0), before, 'seat 0 kept its own tiles and saw nothing');
  assert.deepEqual(ev[0].received[3], picks[1], "seat 1's tiles went on through seat 0 to seat 3");
  assert.deepEqual(ev[0].received[1], picks[2]);
  assert.equal(g.phase, 'vote');
});

test('blind passes in any mix keep every hand the right size', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const r = seeded(seed);
    const g = new Game(card, { random: r, dealer: seed % 4 });
    g.state.stage = seed % 2 ? 2 : 5;
    const sizes = [0, 1, 2, 3].map((s) => handSize(g, s));
    for (let s = 0; s < 4; s++) {
      const blind = Math.floor(r() * 4);
      g.pass(s, firstThree(g, s).slice(0, 3 - blind), blind);
    }
    assert.deepEqual([0, 1, 2, 3].map((s) => handSize(g, s)), sizes, `seed ${seed}`);
    assert.equal(g.tileTotal(), 152);
  }
});

test('any "no" skips the second Charleston', () => {
  const g = new Game(card, { random: seeded(2) });
  g.state.phase = 'vote';
  g.vote(0, true); g.vote(1, true); g.vote(2, false);
  assert.deepEqual(g.vote(3, true), [{ type: 'vote', again: false, votes: [true, true, false, true] }]);
  assert.equal(g.phase, 'courtesy');
  const h = new Game(card, { random: seeded(2) });
  h.state.phase = 'vote';
  h.state.stage = 3;
  for (let s = 0; s < 4; s++) h.vote(s, true);
  assert.equal(h.phase, 'charleston');
  assert.equal(h.charlestonStage().name, 'Second Left');
});

test('the courtesy pass swaps as many as the smaller offer, then play starts', () => {
  const g = midGame(['B1x3 B2x3 B3x3 B4x5', 'C1x13', 'D1x13', 'Nx4 Ex4 Wx4 S'], { phase: 'courtesy' });
  g.courtesy(0, tiles('B1 B2 B3'));
  g.courtesy(1, []);
  g.courtesy(2, tiles('D1'));
  const ev = g.courtesy(3, tiles('N E'));
  assert.deepEqual(ev[0].received[0], tiles('D1'));
  assert.deepEqual(ev[0].received[2], tiles('B1'));
  assert.deepEqual(ev[0].received[1], []);
  assert.equal(g.phase, 'play');
  assert.equal(g.hand(0)[K.D1], 1);
});

test('turns: draw, then discard, then the next seat to the right', () => {
  const g = midGame(['B1x14', 'C1x13', 'D1x13', 'Nx4 Ex4 Wx4 S']);
  assert.throws(() => g.draw(0), /already drawn/);
  assert.throws(() => g.discard(1, K.C1), /not your turn/);
  assert.throws(() => g.discard(0, K.N), /do not hold a North/);
  g.discard(0, K.B1);
  assert.equal(g.phase, 'claim');
  assert.throws(() => g.draw(1), /Wait for the discard/);
  passAll(g);
  assert.equal(g.state.turn, 1);
  assert.throws(() => g.discard(1, K.C1), /Draw a tile first/);
  assert.deepEqual(g.draw(1), [{ type: 'draw', seat: 1, kind: K.F }]);
  assert.equal(g.state.floor.length, 1);
});

test('Mahjong outranks an exposure; the discarder pays double', () => {
  const g = midGame([
    'B8 N E W S F F C1 C2 C3 C4 C5 C6 C7',
    'B8x2 C2x3 C4x4 D6x2 N E',             // could call a pung of 8 Bam
    'D1x13',
    'B2x3 B4x4 B6x3 B8x3',                 // 2468 #1 waiting on an 8 Bam
  ]);
  g.discard(0, K.B8);
  g.claim(1, { type: 'expose', count: 3 });
  g.passClaim(2);
  const ev = g.claim(3, { type: 'mahjong' });
  assert.equal(ev[0].type, 'mahjong');
  assert.equal(g.phase, 'over');
  const r = g.state.result;
  assert.equal(r.winner, 3);
  assert.equal(r.discarder, 0);
  assert.equal(r.jokerless, true);
  const v = byName('2468 #1').value;
  assert.equal(r.base, 2 * v);
  assert.deepEqual(r.payments, [-4 * v, -2 * v, -2 * v, 8 * v]);
});

test('between two exposure claims, the next in turn wins', () => {
  const g = midGame(['B8 N E W S F F C1 C2 C3 C4 C5 C6 C7', 'D1x13', 'B8x2 C1x11', 'B8x2 D2x11']);
  g.discard(0, K.B8);
  g.passClaim(1);
  g.claim(3, { type: 'expose', count: 3 });
  const ev = g.claim(2, { type: 'expose', count: 3 });
  assert.equal(ev[0].seat, 2);
  assert.equal(g.state.turn, 2);
  assert.equal(g.state.step, 'discard', 'a caller discards without drawing');
  assert.deepEqual(g.state.exposures[2], [{ kind: K.B8, count: 3, jokers: 0, from: 0 }]);
  assert.equal(g.hand(2)[K.B8], 0);
  assert.equal(g.hand(3)[K.B8], 2);
});

test('calls are checked and explained', () => {
  const g = midGame(['B5 B8 N E W S F C1 C2 C3 C4 C5 C6 C7', 'B5 J C1x11', 'B5x2 Jx3 D2x8', 'B8 D2x12']);
  g.discard(0, K.B5);
  assert.throws(() => g.claim(1, { type: 'expose', count: 2 }), /only for a pung, kong or quint, or for Mahjong/);
  assert.throws(() => g.claim(1, { type: 'expose', count: 4 }), /needs 3 more from your hand \(5 Bam or Jokers\); you hold 1 and 1 Joker/);
  assert.throws(() => g.claim(2, { type: 'expose', count: 6 }), /No exposed hand on the card has a sextet of 5 Bam/);
  assert.throws(() => g.claim(3, { type: 'mahjong' }), /does not complete a hand/);
  assert.throws(() => g.claim(0, { type: 'mahjong' }), /your own discard/);
  g.claim(2, { type: 'expose', count: 5 });
  passAll(g);
  assert.deepEqual(g.state.exposures[2], [{ kind: K.B5, count: 5, jokers: 2, from: 0 }]);
  assert.equal(g.hand(2)[K.J], 1);
});

test('a discarded Joker cannot be claimed', () => {
  const g = midGame(['J B1x13', 'Jx3 C1x10', 'D1x13', 'Sx13']);
  g.discard(0, K.J);
  assert.equal(g.phase, 'play');
  assert.equal(g.state.turn, 1);
  assert.equal(g.state.step, 'draw');
});

test('a natural tile can be swapped for a Joker in any exposure', () => {
  const g = midGame(['B8 C1x13', 'D1x10', 'D2x13', 'D3x13'], {
    exposures: [[], [{ kind: K.B8, count: 4, jokers: 2, from: 3 }], [], []],
  });
  assert.deepEqual(g.swapsFor(0), [{ owner: 1, index: 0, kind: K.B8 }]);
  g.swapJoker(0, 1, 0);
  assert.equal(g.hand(0)[K.J], 1);
  assert.equal(g.hand(0)[K.B8], 0);
  assert.equal(g.state.exposures[1][0].jokers, 1);
  assert.throws(() => g.swapJoker(0, 1, 0), /need a 8 Bam/);
});

test('self-drawn Mahjong: everyone pays double; Jokers end the jokerless bonus', () => {
  const g = midGame(['B2x3 B4x4 B6x3 B8x3 J', 'C1x13', 'D1x13', 'D2x13']);
  assert.throws(() => g.declareMahjong(1), /not your turn/);
  const ev = g.declareMahjong(0);
  assert.equal(ev[0].selfDrawn, true);
  const v = byName('2468 #1').value;
  assert.equal(g.state.result.base, v);
  assert.deepEqual(g.state.result.payments, [6 * v, -2 * v, -2 * v, -2 * v]);
  const h = midGame(['B2x3 B4x4 B6x3 B8x2 N', 'C1x13', 'D1x13', 'D2x13']);
  assert.throws(() => h.declareMahjong(0), /do not make a hand/);
});

test('the game is a wall game when the last discard goes unclaimed', () => {
  const g = midGame(['B1x14', 'C1x13', 'D1x13', 'D2x13'], { wall: [] });
  g.discard(0, K.B1);
  passAll(g);
  assert.equal(g.phase, 'over');
  assert.deepEqual(g.state.result, { winner: null, wallGame: true, payments: [0, 0, 0, 0] });
});

test('a hand whose exposures fit no possible card hand is dead', () => {
  // A kong of West appears only in FF NN EEEE WWWW SS; with all four
  // Norths on the floor, its pair of Norths can never be made.
  const g = midGame(['W C1x13', 'Wx3 C2x10', 'D1x13', 'D2x13'], {
    floor: tiles('N N N N').map((kind) => ({ kind, by: 2 })),
  });
  g.discard(0, K.W);
  g.claim(1, { type: 'expose', count: 4 });
  passAll(g);
  assert.ok(g.state.dead[1]);
  assert.equal(g.state.turn, 1);
  g.discard(1, K.C2);
  assert.ok(!g.waitingFor().includes(1), 'a dead hand claims nothing');
});

test('a saved game carries on exactly where it left off', () => {
  const a = new Game(card, { random: seeded(11) });
  for (let i = 0; i < 40 && a.phase !== 'over'; i++) for (const s of Bot.waiting(a)) Bot.act(a, s);
  const b = new Game(card, JSON.parse(JSON.stringify(a.state)));
  Bot.playOut(a);
  Bot.playOut(b);
  assert.deepEqual(b.state, a.state);
});

test('bot games always finish, keep all 152 tiles, and payments balance', () => {
  let wins = 0;
  for (let seed = 1; seed <= 25; seed++) {
    const g = new Game(card, { random: seeded(seed), dealer: seed % 4 });
    const r = Bot.playOut(g, () => assert.equal(g.tileTotal(), 152));
    assert.equal(r.payments.reduce((a, b) => a + b, 0), 0);
    if (r.winner !== null) {
      wins++;
      const h = g.hand(r.winner);
      assert.ok(E.mahjongTarget(card, h, g.state.exposures[r.winner]), 'the winner holds a card hand');
    }
  }
  assert.ok(wins >= 15, `bots won ${wins} of 25`);
});

test('bots never pass Jokers and always take Mahjong when it is there', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = new Game(card, { random: seeded(seed) });
    for (let s = 0; s < 4; s++) {
      g.state.hands[s][K.J] += 2;
      const p = Bot.choosePass(g, s);
      assert.ok(!p.tiles.includes(K.J));
      assert.equal(p.tiles.length + p.blind, 3);
    }
  }
  const g = midGame(['B8 N E W S F F C1 C2 C3 C4 C5 C6 C7', 'D1x13', 'D2x13', 'B2x3 B4x4 B6x3 B8x3']);
  g.discard(0, K.B8);
  assert.deepEqual(Bot.chooseClaim(g, 3), { type: 'mahjong' });
  assert.equal(Bot.chooseClaim(g, 1), null);
});

test('bot levels: a Normal game replays exactly from a save, and bad levels are refused', () => {
  try {
    for (const s of [1, 2, 3]) Bot.setLevel(s, 'normal');
    const a = new Game(card, { random: seeded(21) });
    for (let i = 0; i < 60 && a.phase !== 'over'; i++) for (const s of Bot.waiting(a)) Bot.act(a, s);
    const b = new Game(card, JSON.parse(JSON.stringify(a.state)));
    Bot.playOut(a);
    Bot.playOut(b);
    assert.deepEqual(b.state, a.state);
    assert.throws(() => Bot.setLevel(1, 'impossible'), /no level impossible/);
  } finally {
    for (const s of [0, 1, 2, 3]) Bot.setLevel(s, null);
  }
});

test('weaker levels lose to full strength', () => {
  try {
    let hardPoints = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const hardSeat = seed % 4;
      for (let s = 0; s < 4; s++) Bot.setLevel(s, s === hardSeat ? null : 'easy');
      const r = Bot.playOut(new Game(card, { random: seeded(seed), dealer: seed % 4 }));
      hardPoints += r.payments[hardSeat];
    }
    assert.ok(hardPoints > 0, `full strength scored ${hardPoints} against Easy bots`);
  } finally {
    for (const s of [0, 1, 2, 3]) Bot.setLevel(s, null);
  }
});
