// American Mahjong rules engine: tiles, the card format, hand matching,
// distance to Mahjong, and scoring. No dependencies, no DOM.
// Works as a browser global (MahjongEngine) and as a CommonJS module.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MahjongEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- tiles
  // Kinds are small integers so hands can be count arrays.
  //   0-8  Bams 1-9    9-17 Craks 1-9    18-26 Dots 1-9
  //   27 N  28 E  29 W  30 S   31 Red  32 Green  33 White (Soap)
  //   34 Flower  35 Joker
  const SUITS = ['B', 'C', 'D'];
  const SUIT_NAMES = { B: 'Bam', C: 'Crak', D: 'Dot' };
  const WINDS = ['N', 'E', 'W', 'S'];
  const KIND_CODES = [
    ...SUITS.flatMap((s) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => s + n)),
    'N', 'E', 'W', 'S', 'DR', 'DG', 'DW', 'F', 'J',
  ];
  const NUM_KINDS = KIND_CODES.length; // 36
  const KIND = Object.fromEntries(KIND_CODES.map((c, i) => [c, i]));
  const FLOWER = KIND.F;
  const JOKER = KIND.J;
  const WHITE = KIND.DW;
  // Each suit's dragon: Craks go with Red, Bams with Green, Dots with White.
  const DRAGON_OF = { B: KIND.DG, C: KIND.DR, D: KIND.DW };

  const copiesOf = (k) => (k === FLOWER || k === JOKER ? 8 : 4);
  const suitOf = (k) => (k < 27 ? SUITS[Math.floor(k / 9)] : null);
  const rankOf = (k) => (k < 27 ? (k % 9) + 1 : null);
  const numberKind = (suit, n) => SUITS.indexOf(suit) * 9 + (n - 1);

  const KIND_NAMES = KIND_CODES.map((c, k) => {
    if (k < 27) return `${rankOf(k)} ${SUIT_NAMES[suitOf(k)]}`;
    return { N: 'North', E: 'East', W: 'West', S: 'South', DR: 'Red Dragon',
      DG: 'Green Dragon', DW: 'Soap', F: 'Flower', J: 'Joker' }[c];
  });
  const kindName = (k) => KIND_NAMES[k];

  function emptyCounts() { return new Array(NUM_KINDS).fill(0); }
  function countsOf(kinds) {
    const c = emptyCounts();
    for (const k of kinds) c[k]++;
    return c;
  }
  function sumCounts(c) { let s = 0; for (const v of c) s += v; return s; }

  // The full 152-tile set, shuffled with the caller's random() in [0, 1).
  function makeWall(random) {
    const wall = [];
    for (let k = 0; k < NUM_KINDS; k++) for (let i = 0; i < copiesOf(k); i++) wall.push(k);
    for (let i = wall.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [wall[i], wall[j]] = [wall[j], wall[i]];
    }
    return wall;
  }

  // ------------------------------------------------------------- the card
  // A card is plain text. One hand per line:
  //
  //   [Section name]
  //   X 25  FF 2222a 44b 66b 8888a     shift ; note shown to the player
  //
  // First comes X (may be exposed) or C (concealed), then the value, then the
  // groups, then any options, then an optional "; note". Blank lines and lines
  // starting with # are ignored.
  //
  // A group token is a run of tile characters with an optional suit letter.
  // Runs of the same character are one group, so "2222a" is a kong of 2s and
  // "2027a" is four singles (2, Soap, 2, 7):
  //   1-9   numbers in the token's suit          0  Soap (White Dragon)
  //   D     the dragon of the token's suit       F  Flower
  //   N E W S  winds
  // Suit letters a, b and c stand for three different suits, chosen by the
  // player; the same letter means the same suit. Options:
  //   shift   the numbers may all move up or down together ("any run")
  //   shift2  the same, in steps of two (keeps odd numbers odd)
  // Jokers may fill groups of three or more, never singles or pairs.

  class CardError extends Error {}

  function parseCard(text) {
    const hands = [];
    let section = 'Hands';
    let sectionIndex = 0;
    text.split(/\r?\n/).forEach((raw, i) => {
      const lineNo = i + 1;
      const line = raw.trim();
      if (!line || line.startsWith('#')) return;
      const fail = (msg) => { throw new CardError(`card line ${lineNo}: ${msg}: ${line}`); };
      const sec = line.match(/^\[(.+)\]$/);
      if (sec) { section = sec[1].trim(); sectionIndex = 0; return; }

      const [body, ...noteParts] = line.split(';');
      const note = noteParts.join(';').trim();
      const words = body.trim().split(/\s+/);
      const kind = words.shift();
      if (kind !== 'X' && kind !== 'C') fail('a hand starts with X (exposed) or C (concealed)');
      const value = Number(words.shift());
      if (!Number.isInteger(value) || value <= 0) fail('the value must be a whole number');

      const groups = [];
      let shift = 0;
      for (const w of words) {
        if (w === 'shift') { shift = 1; continue; }
        if (w === 'shift2') { shift = 2; continue; }
        const m = w.match(/^([0-9FNEWSD]+)([abc]?)$/);
        if (!m) fail(`"${w}" is not a group`);
        const [, chars, tag] = m;
        for (let j = 0; j < chars.length;) {
          let n = 1;
          while (chars[j + n] === chars[j]) n++;
          const ch = chars[j];
          if (/[1-9D]/.test(ch) && !tag) fail(`"${w}" needs a suit letter (a, b or c)`);
          const g = { ch, count: n, tag: /[1-9D]/.test(ch) ? tag : '' };
          groups.push(g);
          j += n;
        }
      }
      const total = groups.reduce((s, g) => s + g.count, 0);
      if (total !== 14) fail(`a hand has 14 tiles, this one has ${total}`);
      if (shift && !groups.some((g) => /[1-9]/.test(g.ch))) fail('shift needs numbers to move');
      sectionIndex++;
      const hand = {
        id: hands.length, section, number: sectionIndex,
        name: `${section} #${sectionIndex}`,
        concealed: kind === 'C', value, groups, shift, note,
        text: words.filter((w) => !/^shift2?$/.test(w)).join(' '),
      };
      hand.targets = expandHand(hand);
      if (!hand.targets.length) fail('no tile set can make this hand');
      hands.push(hand);
    });
    if (!hands.length) throw new CardError('the card has no hands');
    const targets = hands.flatMap((h) => h.targets);
    return { hands, targets };
  }

  function permutations(items, n) {
    if (n === 0) return [[]];
    const out = [];
    items.forEach((it, i) => {
      const rest = items.slice(0, i).concat(items.slice(i + 1));
      for (const p of permutations(rest, n - 1)) out.push([it, ...p]);
    });
    return out;
  }

  // Every concrete tile set a hand can stand for: one per choice of suits
  // and shift, with duplicates (from symmetric suit letters) removed.
  function expandHand(hand) {
    const tags = [...new Set(hand.groups.map((g) => g.tag).filter(Boolean))].sort();
    const digits = hand.groups.filter((g) => /[1-9]/.test(g.ch)).map((g) => Number(g.ch));
    let shifts = [0];
    if (hand.shift) {
      shifts = [];
      const lo = 1 - Math.min(...digits);
      const hi = 9 - Math.max(...digits);
      for (let s = lo; s <= hi; s++) if (s % hand.shift === 0) shifts.push(s);
    }
    const seen = new Set();
    const targets = [];
    for (const perm of permutations(SUITS, tags.length)) {
      const suitOfTag = Object.fromEntries(tags.map((t, i) => [t, perm[i]]));
      for (const s of shifts) {
        const groups = hand.groups.map((g) => {
          let k;
          if (/[1-9]/.test(g.ch)) k = numberKind(suitOfTag[g.tag], Number(g.ch) + s);
          else if (g.ch === 'D') k = DRAGON_OF[suitOfTag[g.tag]];
          else if (g.ch === '0') k = WHITE;
          else if (g.ch === 'F') k = FLOWER;
          else k = KIND[g.ch];
          return { kind: k, count: g.count, jokers: g.count >= 3 };
        });
        const target = makeTarget(hand, groups);
        if (!target || seen.has(target.key)) continue;
        seen.add(target.key);
        targets.push(target);
      }
    }
    return targets;
  }

  // need[k]: tiles of kind k the hand holds in all; fixed[k]: how many of
  // them sit in singles or pairs, where no Joker may stand in.
  function makeTarget(hand, groups) {
    const need = emptyCounts();
    const fixed = emptyCounts();
    for (const g of groups) {
      need[g.kind] += g.count;
      if (!g.jokers) fixed[g.kind] += g.count;
    }
    for (let k = 0; k < NUM_KINDS; k++) if (fixed[k] > copiesOf(k)) return null;
    const kinds = [];
    for (let k = 0; k < NUM_KINDS; k++) if (need[k]) kinds.push(k);
    const sorted = groups.map((g) => `${g.kind}x${g.count}`).sort();
    return {
      hand, groups, need, fixed, kinds,
      key: `${hand.id}:${sorted.join(',')}`,
      jokerable: groups.some((g) => g.jokers),
    };
  }

  // -------------------------------------------------------------- matching
  // An exposure is { kind, count, jokers }: a group laid face up, `jokers` of
  // its `count` tiles being Jokers. It fits a target that has a group of the
  // same kind and size that takes Jokers. Exposures use up distinct groups.
  // Returns the target's need and fixed arrays for what is still concealed,
  // or null when the exposures cannot belong to this target.
  function remainingNeed(target, exposures) {
    if (!exposures || !exposures.length) return target;
    if (target.hand.concealed) return null;
    const used = new Array(target.groups.length).fill(false);
    const need = target.need.slice();
    for (const e of exposures) {
      const i = target.groups.findIndex((g, j) => !used[j] && g.jokers &&
        g.kind === e.kind && g.count === e.count);
      if (i < 0) return null;
      used[i] = true;
      need[e.kind] -= e.count;
    }
    return { need, fixed: target.fixed, kinds: target.kinds };
  }

  // How many tiles a hand still has to get to complete `target`: the count
  // of tiles it would have to swap. `counts` is the concealed hand as a
  // count array, Jokers included; `exposures` its exposed groups.
  // Returns Infinity when the exposures rule the target out.
  function distance(target, counts, exposures) {
    const r = remainingNeed(target, exposures);
    if (!r) return Infinity;
    let missingFixed = 0;
    let missingFree = 0;
    for (const k of r.kinds) {
      const need = r.need[k];
      if (need <= 0) continue;
      const have = counts[k];
      const fixed = Math.min(r.fixed[k], need);
      if (have < fixed) missingFixed += fixed - have;
      const spare = Math.max(0, have - fixed);
      const free = need - fixed;
      if (spare < free) missingFree += free - spare;
    }
    return missingFixed + Math.max(0, missingFree - counts[JOKER]);
  }

  // How many of the missing tiles are for singles and pairs, where only the
  // tile itself will do.
  function missingFixed(target, counts, exposures) {
    const r = remainingNeed(target, exposures);
    if (!r) return Infinity;
    let n = 0;
    for (const k of r.kinds) {
      const fixed = Math.min(r.fixed[k], Math.max(0, r.need[k]));
      if (counts[k] < fixed) n += fixed - counts[k];
    }
    return n;
  }

  // The tiles of `counts` that `target` has no use for (Jokers count as
  // useful only while the target still has room for them).
  function spareTiles(target, counts, exposures) {
    const r = remainingNeed(target, exposures);
    const spare = emptyCounts();
    if (!r) return counts.slice();
    let jokerRoom = 0;
    for (let k = 0; k < NUM_KINDS; k++) {
      if (k === JOKER) continue;
      const need = Math.max(0, r.need[k]);
      spare[k] = Math.max(0, counts[k] - need);
      const fixed = Math.min(r.fixed[k], need);
      const free = need - fixed;
      jokerRoom += Math.max(0, free - Math.max(0, counts[k] - fixed));
    }
    spare[JOKER] = Math.max(0, counts[JOKER] - jokerRoom);
    return spare;
  }

  // Is a target still possible? `unseen[k]` is how many tiles of kind k the
  // player has not seen (not in their hand, not on the table). A missing
  // single or pair tile needs that many unseen; a missing tile in a bigger
  // group can also come from an unseen Joker.
  function possible(target, counts, exposures, unseen) {
    const r = remainingNeed(target, exposures);
    if (!r) return false;
    let shortFree = 0;
    for (const k of r.kinds) {
      const need = r.need[k];
      if (need <= 0) continue;
      const fixed = Math.min(r.fixed[k], need);
      const lackFixed = Math.max(0, fixed - counts[k]);
      if (lackFixed > unseen[k]) return false;
      const free = need - fixed;
      const lackFree = Math.max(0, free - Math.max(0, counts[k] - fixed));
      const fromNaturals = Math.min(lackFree, unseen[k] - lackFixed);
      shortFree += lackFree - fromNaturals;
    }
    return shortFree <= counts[JOKER] + unseen[JOKER];
  }

  // Rank every target of the card for a hand: nearest first, then the more
  // valuable. Each entry is { target, hand, distance }.
  function rankTargets(card, counts, exposures, opts = {}) {
    const out = [];
    for (const t of card.targets) {
      const d = distance(t, counts, exposures);
      if (d === Infinity) continue;
      if (opts.unseen && !possible(t, counts, exposures, opts.unseen)) continue;
      out.push({ target: t, hand: t.hand, distance: d });
    }
    out.sort((a, b) => a.distance - b.distance || b.hand.value - a.hand.value);
    return opts.limit ? out.slice(0, opts.limit) : out;
  }

  // The best target per card hand (one line on the card), nearest first.
  function rankHands(card, counts, exposures, opts = {}) {
    const best = new Map();
    for (const r of rankTargets(card, counts, exposures, { unseen: opts.unseen })) {
      if (!best.has(r.hand.id)) best.set(r.hand.id, r);
    }
    const out = [...best.values()];
    return opts.limit ? out.slice(0, opts.limit) : out;
  }

  // The target a 14-tile hand completes, or null. When several fit, the
  // most valuable wins.
  function mahjongTarget(card, counts, exposures) {
    const exposed = (exposures || []).reduce((s, e) => s + e.count, 0);
    if (sumCounts(counts) + exposed !== 14) return null;
    let best = null;
    for (const t of card.targets) {
      if (distance(t, counts, exposures) === 0 && (!best || t.hand.value > best.hand.value)) best = t;
    }
    return best;
  }

  // Can a group be called from a discard? Only for an exposure of three or
  // more that some still-open target of the player's could use, unless it
  // completes Mahjong (handled by mahjongTarget).
  function canCallFor(card, counts, exposures, kind, count) {
    if (count < 3 || counts[kind] + counts[JOKER] < count - 1) return false;
    const next = (exposures || []).concat([{ kind, count, jokers: 0 }]);
    return card.targets.some((t) => remainingNeed(t, next) !== null);
  }

  // A Joker in an exposure can be swapped for the real tile it stands for.
  function canSwapJoker(exposure, kind) {
    return exposure.jokers > 0 && exposure.kind === kind;
  }

  // ---------------------------------------------------------------- scoring
  // The hand's value doubles when it uses no Jokers (unless it is a hand
  // that could never use one). On a discard, the discarder pays double and
  // the others single; on a self-drawn tile, everyone pays double.
  function score(target, counts, exposures, { selfDrawn = false } = {}) {
    const jokersUsed = counts[JOKER] + (exposures || []).reduce((s, e) => s + (e.jokers || 0), 0);
    const jokerless = jokersUsed === 0 && target.jokerable;
    const base = target.hand.value * (jokerless ? 2 : 1);
    return {
      base, jokerless, selfDrawn,
      fromDiscarder: base * 2,
      fromOthers: selfDrawn ? base * 2 : base,
    };
  }

  return {
    SUITS, SUIT_NAMES, WINDS, KIND, KIND_CODES, NUM_KINDS, FLOWER, JOKER, WHITE, DRAGON_OF,
    copiesOf, suitOf, rankOf, numberKind, kindName,
    emptyCounts, countsOf, sumCounts, makeWall,
    CardError, parseCard, expandHand,
    distance, missingFixed, spareTiles, possible, rankTargets, rankHands, mahjongTarget,
    canCallFor, canSwapJoker, score,
  };
});
