// Bot players for American Mahjong, and the reasoning the Coach shares.
// A bot plays toward the card hands nearest its tiles, keeps what those
// hands need, passes and discards the rest, avoids feeding an exposed
// opponent, and calls a discard when exposing gets it closer.
// Bots see only what a player could: their own hand and the table.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./mahjong-engine.js'), require('./mahjong-game.js'));
  } else root.MahjongBot = factory(root.MahjongEngine, root.MahjongGame);
})(typeof self !== 'undefined' ? self : this, function (E, G) {
  'use strict';

  const { JOKER, NUM_KINDS } = E;
  // Tunable from tools/sim.mjs with --set NAME=value.
  const S = {
    NEAR: 1,          // targets this much farther than the best still count
    MAX_NEAR: 80,     // and at most this many of them
    CALL_WITHIN: 6,   // expose only when the hand is then this close
    VOTE_STOP: 3,     // vote against a second Charleston this close
    DANGER: 2,        // how much to fear feeding an exposed opponent
    VALUE: 1,         // how much a hand's value counts in choosing targets
    FIXED: 0,         // discount for each missing single or pair tile
  };
  // Per-seat overrides, for trying a change against standard bots.
  const seatSettings = [null, null, null, null];
  const cfg = (seat) => seatSettings[seat] || S;

  // The card targets still open to a hand, nearest first.
  function rank(game, seat, counts, exposures) {
    const unseen = game.unseen(seat);
    let ranked = E.rankTargets(game.card, counts, exposures, { unseen });
    if (!ranked.length) ranked = E.rankTargets(game.card, counts, exposures);
    return ranked;
  }

  // How much the hand wants to keep one tile of each kind: the share of
  // its near targets (weighted toward the nearest and most valuable) that
  // would move farther away if one of that kind left the hand.
  function keepScores(game, seat, counts, exposures, ranked) {
    const keep = new Array(NUM_KINDS).fill(0);
    if (!ranked.length) return keep;
    const best = ranked[0].distance;
    const near = ranked.filter((r) => r.distance <= best + cfg(seat).NEAR).slice(0, cfg(seat).MAX_NEAR);
    let total = 0;
    for (const r of near) {
      const c = cfg(seat);
      let w = (r.distance === best ? 3 : 1) * (1 + c.VALUE * r.hand.value / 100);
      if (c.FIXED) w *= Math.exp(-c.FIXED * E.missingFixed(r.target, counts, exposures));
      total += w;
      const spare = E.spareTiles(r.target, counts, exposures);
      for (let k = 0; k < NUM_KINDS; k++) if (counts[k] && !spare[k]) keep[k] += w;
    }
    for (let k = 0; k < NUM_KINDS; k++) keep[k] /= total;
    return keep;
  }

  // How likely a discard is to give an exposed opponent Mahjong or a call:
  // for each live opponent with exposures, the share of the card hands
  // their exposures still allow that need the tile, weighted by how much of
  // their hand is already on the table.
  function danger(game, seat) {
    const s = game.state;
    const out = new Array(NUM_KINDS).fill(0);
    const unseen = game.unseen(null);
    const zero = E.emptyCounts();
    for (let o = 0; o < 4; o++) {
      if (o === seat || s.dead[o] || !s.exposures[o].length) continue;
      const shown = s.exposures[o].reduce((n, e) => n + e.count, 0);
      const weight = (shown / 14) ** 2 * cfg(seat).DANGER;
      const fits = game.card.targets.filter((t) => E.possible(t, zero, s.exposures[o], unseen));
      if (!fits.length) continue;
      const needs = new Array(NUM_KINDS).fill(0);
      for (const t of fits) {
        const left = t.need.slice();
        for (const e of s.exposures[o]) left[e.kind] -= e.count;
        for (const k of t.kinds) if (left[k] > 0) needs[k]++;
      }
      for (let k = 0; k < NUM_KINDS; k++) out[k] += weight * needs[k] / fits.length;
    }
    return out;
  }

  // Lower is a better tile to let go. Jokers go last.
  function letGoScores(game, seat, counts, exposures, withDanger) {
    const ranked = rank(game, seat, counts, exposures);
    const keep = keepScores(game, seat, counts, exposures, ranked);
    const risk = withDanger ? danger(game, seat) : null;
    const unseen = game.unseen(seat);
    return keep.map((v, k) => {
      if (!counts[k]) return Infinity;
      let score = v;
      if (risk) score += risk[k];
      if (k === JOKER) score += 2;
      // Between equals, let go of tiles others are less likely to want:
      // ones with fewer copies still out.
      score += unseen[k] * 0.001;
      return score;
    });
  }

  function argmin(scores, skip) {
    let best = -1;
    for (let k = 0; k < scores.length; k++) {
      if (skip && skip(k)) continue;
      if (scores[k] === Infinity) continue;
      if (best < 0 || scores[k] < scores[best]) best = k;
    }
    return best;
  }

  // Pick `n` tiles to let go of, one at a time, rethinking after each.
  function pickTiles(game, seat, n, { jokers = false, maxKeep = Infinity } = {}) {
    const counts = game.hand(seat).slice();
    const exposures = game.state.exposures[seat];
    const out = [];
    for (let i = 0; i < n; i++) {
      const sc = letGoScores(game, seat, counts, exposures, false);
      const k = argmin(sc, (x) => !jokers && x === JOKER);
      if (k < 0 || sc[k] > maxKeep) break;
      out.push(k);
      counts[k]--;
    }
    return out;
  }

  // ------------------------------------------------------------ decisions
  function choosePass(game, seat) {
    const stage = game.charlestonStage();
    if (!stage.blind) return { tiles: pickTiles(game, seat, 3), blind: 0 };
    // On a blind pass, pass on unseen tiles instead of giving up ones the
    // hand wants.
    const tiles = pickTiles(game, seat, 3, { maxKeep: 0.34 });
    return { tiles, blind: 3 - tiles.length };
  }

  function chooseVote(game, seat) {
    const ranked = rank(game, seat, game.hand(seat), []);
    return !ranked.length || ranked[0].distance > cfg(seat).VOTE_STOP;
  }

  function chooseCourtesy(game, seat) {
    return pickTiles(game, seat, 3, { maxKeep: 0.05 });
  }

  function bestDistance(game, seat, counts, exposures) {
    const r = rank(game, seat, counts, exposures);
    return r.length ? r[0].distance : Infinity;
  }

  // Answer the discard on the table: a claim, or null to pass.
  function chooseClaim(game, seat) {
    const s = game.state;
    const kind = s.lastDiscard.kind;
    if (game.mahjongWith(seat, kind)) return { type: 'mahjong' };
    if (s.dead[seat] || kind === JOKER) return null;
    const h = game.hand(seat);
    const exps = s.exposures[seat];
    const now = bestDistance(game, seat, h, exps);
    let best = null;
    for (let count = 3; count <= 6; count++) {
      const needed = count - 1;
      if (h[kind] + h[JOKER] < needed) break;
      const jokers = Math.max(0, needed - h[kind]);
      const h2 = h.slice();
      h2[kind] -= needed - jokers;
      h2[JOKER] -= jokers;
      const exps2 = exps.concat([{ kind, count, jokers }]);
      const d = bestDistance(game, seat, h2, exps2);
      if (d === Infinity || d >= now || d > cfg(seat).CALL_WITHIN) continue;
      if (!best || d < best.d) best = { d, claim: { type: 'expose', count, jokers } };
    }
    return best ? best.claim : null;
  }

  // On the bot's turn after drawing (or calling): Mahjong, a Joker swap,
  // or a discard. Call again after a swap.
  function chooseTurn(game, seat) {
    const s = game.state;
    const h = game.hand(seat);
    const exps = s.exposures[seat];
    if (!s.dead[seat] && E.mahjongTarget(game.card, h, exps)) return { type: 'mahjong' };
    const before = bestDistance(game, seat, h, exps);
    for (const sw of game.swapsFor(seat)) {
      const h2 = h.slice();
      h2[sw.kind]--;
      h2[JOKER]++;
      if (bestDistance(game, seat, h2, exps) <= before) return { type: 'swap', owner: sw.owner, index: sw.index };
    }
    return { type: 'discard', kind: chooseDiscard(game, seat) };
  }

  function chooseDiscard(game, seat) {
    const sc = letGoScores(game, seat, game.hand(seat), game.state.exposures[seat], true);
    return argmin(sc);
  }

  // ---------------------------------------------------------------- driving
  // The seats that must act before the game can move on.
  function waiting(game) {
    const s = game.state;
    switch (s.phase) {
      case 'charleston':
      case 'courtesy': return [0, 1, 2, 3].filter((i) => !s.picks[i]);
      case 'vote': return [0, 1, 2, 3].filter((i) => s.votes[i] === null);
      case 'play': return [s.turn];
      case 'claim': return game.waitingFor();
      default: return [];
    }
  }

  // Let the bot in `seat` take its next action. Returns the events.
  function act(game, seat) {
    const s = game.state;
    switch (s.phase) {
      case 'charleston': { const p = choosePass(game, seat); return game.pass(seat, p.tiles, p.blind); }
      case 'vote': return game.vote(seat, chooseVote(game, seat));
      case 'courtesy': return game.courtesy(seat, chooseCourtesy(game, seat));
      case 'claim': {
        const c = chooseClaim(game, seat);
        return c ? game.claim(seat, c) : game.passClaim(seat);
      }
      case 'play': {
        if (s.step === 'draw') return game.draw(seat);
        const t = chooseTurn(game, seat);
        if (t.type === 'mahjong') return game.declareMahjong(seat);
        if (t.type === 'swap') return game.swapJoker(seat, t.owner, t.index);
        return game.discard(seat, t.kind);
      }
      default: return [];
    }
  }

  // Play a whole game with bots in every seat (for tests and simulation).
  function playOut(game, onEvents) {
    let guard = 0;
    while (game.phase !== 'over') {
      for (const seat of waiting(game)) {
        const ev = act(game, seat);
        if (onEvents && ev.length) onEvents(ev);
        if (game.phase === 'over') break;
      }
      if (++guard > 5000) throw new Error('game did not finish');
    }
    return game.state.result;
  }

  return {
    rank, keepScores, danger, letGoScores, pickTiles,
    choosePass, chooseVote, chooseCourtesy, chooseClaim, chooseTurn, chooseDiscard,
    waiting, act, playOut,
    settings: S, seatSettings,
  };
});
