import { test } from 'node:test';
import assert from 'node:assert/strict';
import { E, G, Bot, Coach, card, tiles, hand, seeded } from './helpers.mjs';

const { Game } = G;
const K = E.KIND;

function midGame(specs, extra = {}) {
  const g = new Game(card, { random: seeded(1) });
  Object.assign(g.state, {
    phase: 'play', turn: 0, step: 'discard', drewThisTurn: true,
    hands: specs.map(hand), wall: tiles('N E W S F F'), floor: [],
  }, extra);
  return g;
}

test('the hand layout agrees with the engine on every target', () => {
  const r = seeded(9);
  for (let i = 0; i < 300; i++) {
    const wall = E.makeWall(r);
    const counts = E.countsOf(wall.slice(0, 14));
    for (const t of card.targets) {
      const d = Coach.targetDetail(t, counts, []);
      assert.equal(d.distance, E.distance(t, counts, []), `${t.hand.name} ${t.key}`);
    }
  }
});

test('the layout puts naturals in pairs first and Jokers in the kongs', () => {
  const t = card.hands.find((h) => h.name === '2468 #3').targets.find((x) => x.need[K.D2]); // FF 2222a 44a 66a 8888a
  const d = Coach.targetDetail(t, hand('F J D2x3 D4x2 D6 D8x4'), []);
  const g = (kind) => d.groups.find((x) => x.kind === kind);
  assert.deepEqual([g(K.F).naturals, g(K.F).missing], [1, 1], 'a Joker cannot be the second Flower');
  assert.deepEqual([g(K.D2).naturals, g(K.D2).jokers, g(K.D2).missing], [3, 1, 0]);
  assert.equal(g(K.D6).missing, 1);
  assert.equal(d.distance, 2);
  assert.equal(Coach.missingText(d), 'Flower, 6 Dot');
});

test('exposed groups show as exposed', () => {
  const t = card.hands.find((h) => h.name === '2468 #1').targets.find((x) => x.need[K.B2]);
  const d = Coach.targetDetail(t, hand('B2x3 B4x4 B6x3'), [{ kind: K.B8, count: 4, jokers: 1 }]);
  const kong = d.groups.find((x) => x.kind === K.B8);
  assert.deepEqual([kong.exposed, kong.naturals, kong.jokers], [true, 3, 1]);
  assert.equal(d.distance, 0);
});

test('the Coach calls Mahjong, and explains it', () => {
  const g = midGame(['B8 N E W S F F C1 C2 C3 C4 C5 C6 C7', 'D1x13', 'D2x13', 'B2x3 B4x4 B6x3 B8x3']);
  g.discard(0, K.B8);
  const a = Coach.advise(g, 3);
  assert.deepEqual(a.action, { type: 'mahjong' });
  assert.match(a.text, /^Call Mahjong! East's 8 Bam completes 2468 #1/);
  assert.match(Coach.advise(g, 1).text, /^Let East's 8 Bam go/);
  assert.equal(Coach.advise(g, 0), null, 'the discarder has nothing to decide');
});

test('discard advice names a spare tile, and the review catches a costly discard', () => {
  const g = midGame(['B2x3 B4x4 B6x3 B8x3 N', 'D1x13', 'D2x13', 'D3x13']);
  const a = Coach.advise(g, 0);
  assert.deepEqual(a.action, { type: 'discard', kind: K.N });
  assert.match(a.text, /^Discard North: none of your three nearest hands uses it\./);
  assert.deepEqual(Coach.review(g, 0, { type: 'discard', kind: K.N }), { better: false, text: 'Good discard.' });
  const r = Coach.review(g, 0, { type: 'discard', kind: K.B4 });
  assert.equal(r.better, true);
  assert.match(r.text, /^Keep 4 Bam: .*2468 #1.*; discarding it would take 2468 #1 from 1 tile away to 2 tiles away\. Discard North instead: none of your three nearest hands uses it\./);
});

test('the Coach suggests a Joker swap when it helps', () => {
  const g = midGame(['B8 B2x3 B4x4 B6x3 B8x2 N', 'D1x10', 'D2x13', 'D3x13'], {
    exposures: [[], [{ kind: K.B8, count: 4, jokers: 2, from: 3 }], [], []],
  });
  const a = Coach.advise(g, 0);
  assert.equal(a.action.type, 'swap');
  assert.match(a.text, /^Swap your 8 Bam for the Joker in South's kong/);
});

test('the Coach has advice for every decision of a whole game', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const g = new Game(card, { random: seeded(seed) });
    let asked = 0;
    while (g.phase !== 'over') {
      for (const seat of Bot.waiting(g)) {
        const a = Coach.advise(g, seat);
        assert.ok(a && a.text.length > 10, `advice in ${g.phase}`);
        asked++;
        Bot.act(g, seat);
        if (g.phase === 'over') break;
      }
    }
    assert.ok(asked > 50);
  }
});

test('the nearest hands are listed nearest first, one per card line', () => {
  const g = midGame(['B2x3 B4x4 B6x3 B8x3 N', 'D1x13', 'D2x13', 'D3x13']);
  const near = Coach.nearestHands(g, 0, 3);
  assert.equal(near.length, 3);
  assert.equal(near[0].hand.name, '2468 #1');
  assert.equal(near[0].distance, 1);
  assert.equal(new Set(near.map((n) => n.hand.id)).size, 3);
});

test('the Coach plays at full strength whatever level the bots are at', () => {
  // Collect positions where seat 0 has a decision, from full-strength games.
  const positions = [];
  for (let seed = 1; seed <= 4; seed++) {
    const g = new Game(card, { random: seeded(seed) });
    while (g.phase !== 'over') {
      for (const seat of Bot.waiting(g)) {
        if (seat === 0) positions.push(JSON.stringify(g.state));
        Bot.act(g, seat);
        if (g.phase === 'over') break;
      }
    }
  }
  const adviceOn = () => positions.map((p) => JSON.stringify(Coach.advise(new Game(card, JSON.parse(p)), 0)));
  try {
    const full = adviceOn();
    for (const s of [1, 2, 3]) Bot.setLevel(s, 'easy');
    assert.ok(positions.length > 100);
    assert.deepEqual(adviceOn(), full);
  } finally {
    for (const s of [0, 1, 2, 3]) Bot.setLevel(s, null);
  }
});

test('discard reviews only name hands in the panel, and their numbers point the right way', () => {
  let checked = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const g = new Game(card, { random: seeded(seed) });
    while (g.phase !== 'over') {
      for (const seat of Bot.waiting(g)) {
        if (seat === 0 && g.phase === 'play' && g.state.step === 'discard') {
          const shown = Coach.nearestHands(g, 0, 3).map((d) => d.hand.name);
          const named = (text) => [...text.matchAll(/[A-Z0-9][A-Za-z0-9& ]*? #\d+/g)].map((m) => m[0]);
          for (const n of named(Coach.advise(g, 0).text)) assert.ok(shown.includes(n), `advice names ${n}, not in ${shown}`);
          g.hand(0).forEach((count, kind) => {
            if (!count) return;
            const r = Coach.review(g, 0, { type: 'discard', kind });
            if (!r?.better) return;
            checked++;
            for (const n of named(r.text)) assert.ok(shown.includes(n), `review names ${n}, not in ${shown}: ${r.text}`);
            const m = r.text.match(/would take .+? from (\d+) tiles? away to (\d+) tiles? away/);
            if (m) assert.ok(Number(m[1]) < Number(m[2]), r.text);
          });
        }
        Bot.act(g, seat);
        if (g.phase === 'over') break;
      }
    }
  }
  assert.ok(checked > 20, `only ${checked} reviews checked`);
});

// A small made-up card for the call preview: six Flowers as one group, one
// pung of Flowers, two pungs of Flowers, and a concealed hand.
const previewCard = E.parseCard(`[Test]
X 30  FFFFFF 2222a 3333b
X 25  FFF 2222a 333b 9999c
X 25  FFF 777a FFF 2222b 5c
C 40  FF 22a 33a 444a 555a 66a
`);
function claimGame(spec, exposures, discard) {
  const g = new Game(previewCard, { random: seeded(3) });
  Object.assign(g.state, {
    phase: 'play', turn: 1, step: 'discard', drewThisTurn: true, floor: [], wall: tiles('N E W S'),
    hands: [hand(spec), hand(`${discard} N E W S N E W S N E W`), hand('D1x13'), hand('D2x13')],
    exposures: [exposures, [], [], []],
  });
  g.discard(1, K[discard]);
  return g;
}

test('the call preview counts as the panel does and names the hands a call rules out', () => {
  // Building six Flowers: a pung of Flowers cannot become part of them.
  let g = claimGame('F F J B2x4 C3x4 D9', [], 'F');
  let p = Coach.callPreview(g, 0, 3);
  const panel = Coach.nearestHands(g, 0);
  assert.equal(p.now, panel[0].distance);
  const six = p.lost.find((l) => l.hand.text.startsWith('FFFFFF'));
  assert.ok(six, 'the six-Flower hand is ruled out');
  assert.equal(six.why, 'it needs Flower as a sextet of six, not a pung');
  const hidden = p.lost.find((l) => l.hand.concealed);
  if (hidden) assert.equal(hidden.why, 'a concealed hand, so no calls');

  // One pung of Flowers exposed already: a second rules out the one-pung hand.
  g = claimGame('F J B2x4 C3x3 D9', [{ kind: K.F, count: 3, jokers: 0 }], 'F');
  p = Coach.callPreview(g, 0, 3);
  assert.deepEqual([p.now, p.after, p.jokers], [2, 4, 1]);
  assert.deepEqual(p.lost.map((l) => [l.hand.text, l.why]), [['FFF 2222a 333b 9999c', 'its pung of Flower is already exposed']]);
  const a = Coach.advise(g, 0);
  assert.equal(a.action.type, 'pass');
  assert.match(a.text, /a pung would take you from 2 tiles away to 4 tiles away: it rules out Test #2 \(its pung of Flower is already exposed\)/);

  // After the call, the panel shows what the preview promised.
  g.claim(0, { type: 'expose', count: 3 });
  for (const seat of [2, 3]) g.passClaim(seat);
  assert.equal(Coach.nearestHands(g, 0)[0].distance, 4);
});
