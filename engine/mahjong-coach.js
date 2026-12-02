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
        const p = visiblePass(game, seat);
        const names = p.tiles.map(kindName);
        let text = p.tiles.length
          ? `Pass ${listOf(names)}: ${p.unused ? 'none of your three nearest hands uses' : 'your three nearest hands have the least use for'} ${p.tiles.length === 1 ? 'it' : 'them'}.`
          : '';
        if (p.blind) text += `${text ? ' ' : ''}Pass ${plural(p.blind, 'tile')} blind, so you keep the tiles your nearest hands need.`;
        return { action: { type: 'pass', tiles: p.tiles, blind: p.blind }, text };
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

  // ---------------------------------------------------------- call preview
  // What calling the discard on the table for a group of `count` would do,
  // counted the way the nearest-hands panel counts: { count, jokers, now,
  // after, lost }. now and after are tiles away (Infinity: no hand left);
  // lost lists the panel's hands (as shown now) that the exposure would
  // rule out, each with why: { hand, why }. Null if the seat cannot make
  // that group.
  function callPreview(game, seat, count) {
    const s = game.state;
    if (!s.lastDiscard) return null;
    const kind = s.lastDiscard.kind;
    const h = game.hand(seat), exps = s.exposures[seat];
    if (count < 3 || kind === JOKER || h[kind] + h[JOKER] < count - 1) return null;
    const jokers = Math.max(0, count - 1 - h[kind]);
    const h2 = h.slice();
    h2[kind] -= count - 1 - jokers;
    h2[JOKER] -= jokers;
    const exps2 = exps.concat([{ kind, count, jokers }]);
    const unseen = game.unseen(seat);
    const before = E.rankHands(game.card, h, exps, { unseen, limit: 3 });
    const afterAll = E.rankHands(game.card, h2, exps2, { unseen });
    const still = new Set(afterAll.map((r) => r.hand.id));
    const lost = before.filter((r) => !still.has(r.hand.id))
      .map((r) => ({ hand: r.hand, why: ruledOutWhy(r.target, kind, count, exps) }));
    return { count, jokers, now: before.length ? before[0].distance : Infinity,
      after: afterAll.length ? afterAll[0].distance : Infinity, lost };
  }

  const NUMBER_WORDS = { 3: 'three', 4: 'four', 5: 'five', 6: 'six' };
  // Why an exposure of `count` tiles of `kind` does not fit a panel hand.
  function ruledOutWhy(target, kind, count, exposures) {
    if (target.hand.concealed) return 'a concealed hand, so no calls';
    const sizes = target.groups.filter((g) => g.kind === kind).map((g) => g.count);
    const name = kindName(kind);
    if (!sizes.length) return `it has no ${name}`;
    const open = sizes.filter((n) => n === count).length -
      exposures.filter((e) => e.kind === kind && e.count === count).length;
    if (sizes.includes(count) && open <= 0) return `its ${G.groupName(count)} of ${name} is already exposed`;
    if (!sizes.includes(count)) {
      const as = [...new Set(sizes)].map((n) => (n < 3 ? `a ${G.groupName(n)}` : `a ${G.groupName(n)} of ${NUMBER_WORDS[n] || n}`));
      return `it needs ${name} as ${listOf(as)}, not a ${G.groupName(count)}`;
    }
    return 'it cannot take this exposure with your others';
  }

  // "rules out 13579 #18 (a concealed hand, so no calls) and ..."
  const lostText = (lost) => `rules out ${listOf(lost.map((l) => `${l.hand.name} (${l.why})`))}`;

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
    else if (h[kind] + h[JOKER] >= 2) {
      why = 'exposing it would not bring you closer, and would tell the table what you are making';
      const p = callPreview(game, seat, 3);
      if (p && p.after > p.now) {
        why = `a pung would take you from ${away(p.now)} to ${p.after === Infinity ? 'no hand at all' : away(p.after)}`;
        if (p.lost.length) why += `: it ${lostText(p.lost)}`;
      }
    }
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
    const v = Bot.visibleDiscard(game, seat, 3);
    return { action: { type: 'discard', kind: v.kind }, text: `Discard ${kindName(v.kind)}: ${discardWhy(game, seat, v, v.kind)}.` };
  }

  // The Coach reasons about discards and passes from the same three nearest
  // hands its panel shows, and says which of them use a tile.
  const usersOf = (v, kind) => v.uses[kind].map((i) => v.hands[i].hand.name);
  function discardWhy(game, seat, v, kind) {
    if (kind === JOKER) return 'every other tile matters more to your nearest hands, and nobody can claim a Joker';
    const users = usersOf(v, kind);
    if (!users.length) return 'none of your three nearest hands uses it';
    return `every tile you hold is used by one of your nearest hands, and this one costs the least (only ${listOf(users)} ${users.length === 1 ? 'uses' : 'use'} it)`;
  }
  // How far a discard would set back the nearest hand that uses the tile.
  function setback(game, seat, v, kind) {
    const i = v.uses[kind][0];
    if (i === undefined) return '';
    const r = v.hands[i], counts = game.hand(seat), after = counts.slice();
    after[kind]--;
    const exps = game.state.exposures[seat];
    return `; discarding it would take ${r.hand.name} from ${away(E.distance(r.target, counts, exps))} to ${away(E.distance(r.target, after, exps))}`;
  }
  // Three tiles to pass, chosen one at a time as a discard would be; on a
  // blind pass, the tiles the bots' reasoning would rather pass on unseen.
  function visiblePass(game, seat) {
    const stage = game.charlestonStage();
    const blind = stage.blind ? Bot.choosePass(game, seat).blind : 0;
    const counts = game.hand(seat).slice();
    const tiles = [];
    let unused = true;
    for (let i = 0; i < 3 - blind; i++) {
      const v = Bot.visibleDiscard(game, seat, 3, counts);
      if (v.kind < 0 || v.kind === JOKER) break;
      if (v.uses[v.kind].length) unused = false;
      tiles.push(v.kind);
      counts[v.kind]--;
    }
    return { tiles, blind: 3 - tiles.length, unused };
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
      const alt = advice.action.kind;
      if (move.kind === alt) return { better: false, text: 'Good discard.' };
      // Judge only by the three nearest hands the panel shows, so every
      // reason given can be checked there; then by safety.
      const v = Bot.visibleDiscard(game, seat, 3);
      const weight = (k) => (k === JOKER ? 100 : 0) + v.uses[k].reduce((a, i) => a + [4, 2, 1][i], 0);
      const name = kindName(move.kind), altName = kindName(alt);
      if (weight(move.kind) > weight(alt)) {
        const users = usersOf(v, move.kind);
        const why = move.kind === JOKER ? 'a Joker can fill any pung, kong or quint in your nearest hands'
          : `${listOf(users)} ${users.length === 1 ? 'uses' : 'use'} it${setback(game, seat, v, move.kind)}`;
        return { better: true, text: `Keep ${name}: ${why}. Discard ${altName} instead: ${discardWhy(game, seat, v, alt)}.` };
      }
      const risk = Bot.danger(game, seat);
      if (risk[move.kind] > risk[alt] + 0.15) {
        return { better: true, text: `Careful with ${name}: a player with exposures could use it. ${altName} serves your nearest hands just as well and is safer to discard.` };
      }
      return { better: false, text: 'That discard is as good as any for your nearest hands.' };
    }
    if (move.type === 'discard' && advice.action.type !== 'discard') return { better: true, text: advice.text };
    if (move.type === 'pass' && advice.action.type === 'pass') {
      // Speak up only for tiles one of the three nearest hands uses, when
      // the Coach's own pass gives up fewer of them.
      const v = Bot.visibleDiscard(game, seat, 3);
      const wanted = [...new Set(move.tiles)].filter((k) => v.uses[k].length);
      const coachGivesUp = advice.action.tiles.filter((k) => v.uses[k].length).length;
      if (wanted.length <= coachGivesUp) return { better: false, text: 'Good pass.' };
      const parts = wanted.map((k) => `${kindName(k)} (${listOf(usersOf(v, k))})`);
      return { better: true, text: `Keep ${listOf(parts)}: your nearest hands use ${wanted.length === 1 ? 'it' : 'them'}. ${advice.text}` };
    }
    if (move.type === 'claim' || move.type === 'pass-claim') {
      const coachClaims = advice.action.type !== 'pass';
      const playerClaims = move.type === 'claim';
      if (coachClaims === playerClaims) return { better: false, text: 'Agreed.' };
      return { better: true, text: advice.text };
    }
    return { better: false, text: advice.text };
  }

  return { seatWind, targetDetail, missingText, nearestHands, callPreview, advise, review, WIND_NAMES };
});
