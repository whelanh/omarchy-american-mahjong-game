// The Coach: says what the bots' reasoning would do in the player's seat,
// and why, in plain words; reviews the move the player is about to make;
// and lays out the player's nearest card hands tile by tile for the card
// panel. It sees only what the player can: their hand and the table.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./mahjong-engine.js'), require('./mahjong-game.js'), require('./mahjong-bot.js'));
  } else root.MahjongCoach = factory(root.MahjongEngine, root.MahjongGame, root.MahjongBot);
})(typeof self !== 'undefined' ? self : this, function (E, G, Bot) {
  'use strict';

  const { JOKER, NUM_KINDS, kindName } = E;
  const WIND_NAMES = ['East', 'South', 'West', 'North'];

  // The seat's wind this game: the dealer is East, then South to East's
  // right, and so on.
  const seatWind = (game, seat) => WIND_NAMES[(seat - game.state.dealer + 4) % 4];
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const away = (d) => (d === 0 ? 'complete' : `${plural(d, 'tile')} away`);
  const handLabel = (hand) => `${hand.name} (${hand.text})`;
  const listOf = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

  // ----------------------------------------------------------- hand detail
  // A target laid out group by group against a hand: for each group, how
  // many of its tiles are exposed, held as naturals, covered by Jokers, or
  // still missing. Naturals go to singles and pairs first, since Jokers
  // cannot stand in there; then Jokers fill the bigger groups.
  function targetDetail(target, counts, exposures) {
    const groups = target.groups.map((g) => ({ kind: g.kind, count: g.count, jokersOk: g.jokers,
      exposed: false, naturals: 0, jokers: 0, missing: 0 }));
    for (const e of exposures || []) {
      const g = groups.find((x) => !x.exposed && x.jokersOk && x.kind === e.kind && x.count === e.count);
      if (!g) return null;
      g.exposed = true;
      g.jokers = e.jokers;
      g.naturals = e.count - e.jokers;
    }
    const avail = counts.slice();
    const open = groups.filter((g) => !g.exposed);
    for (const pass of [false, true]) {
      for (const g of open) {
        if (g.jokersOk !== pass) continue;
        g.naturals = Math.min(g.count, avail[g.kind]);
        avail[g.kind] -= g.naturals;
      }
    }
    for (const g of open) {
      const short = g.count - g.naturals;
      if (g.jokersOk) {
        g.jokers = Math.min(short, avail[JOKER]);
        avail[JOKER] -= g.jokers;
      }
      g.missing = short - g.jokers;
    }
    const distance = open.reduce((n, g) => n + g.missing, 0);
    return { target, hand: target.hand, groups, distance };
  }

  // What a target still needs, in words: "8 Dot x2 (or Jokers), Flower".
  function missingText(detail) {
    const parts = [];
    for (const g of detail.groups) {
      if (!g.missing) continue;
      parts.push(`${kindName(g.kind)}${g.missing > 1 ? ` x${g.missing}` : ''}${g.jokersOk ? ' (or Jokers)' : ''}`);
    }
    return parts.join(', ');
  }

  // The player's nearest card hands, one target per card line, laid out.
  function nearestHands(game, seat, n = 3) {
    const s = game.state;
    const counts = game.hand(seat);
    const ranked = E.rankHands(game.card, counts, s.exposures[seat], { unseen: game.unseen(seat), limit: n });
    return ranked.map((r) => targetDetail(r.target, counts, s.exposures[seat]));
  }

  const bestDistance = (game, seat, counts, exposures) => {
    const r = Bot.rank(game, seat, counts, exposures);
    return r.length ? r[0].distance : Infinity;
  };

  function nearestSummary(game, seat, counts = game.hand(seat), exposures = game.state.exposures[seat]) {
    const r = E.rankHands(game.card, counts, exposures, { unseen: game.unseen(seat), limit: 2 });
    return r.map((x) => `${x.hand.name}, ${away(x.distance)}`).join('; ');
  }

  // --------------------------------------------------------------- advice
  // What the Coach would do now: { action, text } or null when the seat has
  // nothing to decide. action has the same shape the game takes.
  function advise(game, seat) {
    const s = game.state;
    switch (s.phase) {
      case 'charleston': {
        if (s.picks[seat]) return null;
        const p = Bot.choosePass(game, seat);
        const names = p.tiles.map(kindName);
        let text = p.tiles.length
          ? `Pass ${listOf(names)}: your nearest hands have the least use for ${p.tiles.length === 1 ? 'it' : 'them'}.`
          : '';
        if (p.blind) text += `${text ? ' ' : ''}Pass ${plural(p.blind, 'tile')} blind, so you keep the tiles your hands need.`;
        return { action: { type: 'pass', tiles: p.tiles, blind: p.blind }, text: `${text} Nearest: ${nearestSummary(game, seat)}.` };
      }
      case 'vote': {
        if (s.votes[seat] !== null) return null;
        const yes = Bot.chooseVote(game, seat);
        const d = bestDistance(game, seat, game.hand(seat), []);
        return { action: { type: 'vote', yes },
          text: yes
            ? `Yes: your nearest hand is ${away(d)}, so three more passes are worth it.`
            : `No: you are already ${away(d)} (${nearestSummary(game, seat)}); stop here and keep your tiles.` };
      }
      case 'courtesy': {
        if (s.picks[seat]) return null;
        const tiles = Bot.chooseCourtesy(game, seat);
        return { action: { type: 'courtesy', tiles },
          text: tiles.length
            ? `Offer ${listOf(tiles.map(kindName))} across: none of your nearest hands need ${tiles.length === 1 ? 'it' : 'them'}.`
            : 'Offer nothing: every tile you hold helps one of your nearest hands.' };
      }
      case 'claim': {
        if (s.claims[seat] !== null) return null;
        return adviseClaim(game, seat);
      }
      case 'play': {
        if (s.turn !== seat) return null;
        if (s.step === 'draw') return { action: { type: 'draw' }, text: 'Draw a tile from the wall.' };
        return adviseTurn(game, seat);
      }
      default: return null;
    }
  }

  function adviseClaim(game, seat) {
    const s = game.state;
    const kind = s.lastDiscard.kind;
    const from = seatWind(game, s.lastDiscard.by);
    const c = Bot.chooseClaim(game, seat);
    if (c && c.type === 'mahjong') {
      const t = game.mahjongWith(seat, kind);
      return { action: c, text: `Call Mahjong! ${from}'s ${kindName(kind)} completes ${handLabel(t.hand)}.` };
    }
    const h = game.hand(seat);
    const now = bestDistance(game, seat, h, s.exposures[seat]);
    if (c) {
      const h2 = h.slice();
      h2[kind] -= c.count - 1 - c.jokers;
      h2[JOKER] -= c.jokers;
      const exps2 = s.exposures[seat].concat([{ kind, count: c.count, jokers: c.jokers }]);
      const after = bestDistance(game, seat, h2, exps2);
      return { action: c,
        text: `Call ${from}'s ${kindName(kind)} for a ${G.groupName(c.count)}${c.jokers ? ` with ${plural(c.jokers, 'Joker')}` : ''}: it takes you from ${away(now)} to ${away(after)} (${nearestSummary(game, seat, h2, exps2)}).` };
    }
    let why = 'none of your nearest hands needs it';
    if (kind === JOKER) why = 'a discarded Joker cannot be claimed';
    else if (s.dead[seat]) why = 'your hand is dead';
    else if (h[kind] + h[JOKER] >= 2) why = 'exposing it would not bring you closer, and would tell the table what you are making';
    return { action: { type: 'pass' }, text: `Let ${from}'s ${kindName(kind)} go: ${why}.` };
  }

  function adviseTurn(game, seat) {
    const s = game.state;
    const t = Bot.chooseTurn(game, seat);
    if (t.type === 'mahjong') {
      const target = E.mahjongTarget(game.card, game.hand(seat), s.exposures[seat]);
      return { action: t, text: `Declare Mahjong: you hold ${handLabel(target.hand)}.` };
    }
    if (t.type === 'swap') {
      const e = s.exposures[t.owner][t.index];
      const whose = t.owner === seat ? 'your own' : `${seatWind(game, t.owner)}'s`;
      return { action: t,
        text: `Swap your ${kindName(e.kind)} for the Joker in ${whose} ${G.groupName(e.count)}: a Joker can stand in for any tile in your pungs, kongs and quints.` };
    }
    return { action: t, text: discardReason(game, seat, t.kind) };
  }

  function discardReason(game, seat, kind) {
    const s = game.state;
    const counts = game.hand(seat);
    const after = counts.slice();
    after[kind]--;
    const before = bestDistance(game, seat, counts, s.exposures[seat]);
    const d = bestDistance(game, seat, after, s.exposures[seat]);
    const name = kindName(kind);
    let why;
    if (kind === JOKER) why = 'every other tile matters more, and nobody can claim a Joker';
    else if (d <= before) why = 'none of your nearest hands needs it';
    else why = `every tile you hold helps a near hand, and this one costs the least (discarding it takes your nearest hand from ${away(before)} to ${away(d)})`;
    return `Discard ${name}: ${why}. Nearest: ${nearestSummary(game, seat)}.`;
  }

  // ---------------------------------------------------------------- review
  // Compare the move the player has staged with the Coach's. Returns
  // { better: bool, text }: better is true when the Coach would do
  // something else that it rates clearly higher.
  function review(game, seat, move) {
    const advice = advise(game, seat);
    if (!advice) return null;
    const s = game.state;
    if (move.type === 'discard' && advice.action.type === 'discard') {
      if (move.kind === advice.action.kind) return { better: false, text: 'Good discard.' };
      const sc = Bot.letGoScores(game, seat, game.hand(seat), s.exposures[seat], true);
      if (sc[move.kind] <= sc[advice.action.kind] + 0.05) return { better: false, text: 'That discard is as good as any.' };
      const counts = game.hand(seat);
      const mine = counts.slice(); mine[move.kind]--;
      const theirs = counts.slice(); theirs[advice.action.kind]--;
      const dMine = bestDistance(game, seat, mine, s.exposures[seat]);
      const dTheirs = bestDistance(game, seat, theirs, s.exposures[seat]);
      const risk = Bot.danger(game, seat);
      // Always say what discarding does, so the sentence cannot be read backwards.
      const name = kindName(move.kind), alt = kindName(advice.action.kind);
      let text;
      if (dMine > dTheirs) {
        text = `Keep ${name}: discarding it would leave you ${away(dMine)}, but discarding ${alt} instead leaves you ${away(dTheirs)}.`;
      } else if (risk[move.kind] > risk[advice.action.kind] + 0.05) {
        text = `Keep ${name}: a player with exposures could use it, and ${alt} is safer to discard.`;
      } else {
        text = `Keep ${name}: more of your nearest hands use it than use ${alt}. Discard ${alt} instead.`;
      }
      return { better: true, text: `${text} Nearest: ${nearestSummary(game, seat)}.` };
    }
    if (move.type === 'discard' && advice.action.type !== 'discard') return { better: true, text: advice.text };
    if (move.type === 'pass' && advice.action.type === 'pass') {
      const keep = Bot.keepScores(game, seat, game.hand(seat), [], Bot.rank(game, seat, game.hand(seat), []));
      const wanted = move.tiles.filter((k) => keep[k] > 0.34);
      if (!wanted.length) return { better: false, text: 'Good pass.' };
      const keepNames = [...new Set(wanted)].map(kindName);
      return { better: true, text: `Keep ${listOf(keepNames)}: your nearest hands use ${keepNames.length === 1 ? 'it' : 'them'}. ${advice.text}` };
    }
    if (move.type === 'claim' || move.type === 'pass-claim') {
      const coachClaims = advice.action.type !== 'pass';
      const playerClaims = move.type === 'claim';
      if (coachClaims === playerClaims) return { better: false, text: 'Agreed.' };
      return { better: true, text: advice.text };
    }
    return { better: false, text: advice.text };
  }

  return { seatWind, targetDetail, missingText, nearestHands, advise, review, WIND_NAMES };
});
