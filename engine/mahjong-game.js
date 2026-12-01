// American Mahjong game flow: the deal, the Charleston, turns, calls,
// Joker swaps, dead hands, wall games and payments. Pure logic on a plain
// JSON state (save it with JSON.stringify, restore with new Game(card, state)).
// Seats 0-3; play passes to the right, which is seat + 1.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./mahjong-engine.js'));
  else root.MahjongGame = factory(root.MahjongEngine);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';

  const { JOKER, NUM_KINDS, kindName } = E;
  const right = (s) => (s + 1) % 4;
  const GROUP_NAMES = { 1: 'single', 2: 'pair', 3: 'pung', 4: 'kong', 5: 'quint', 6: 'sextet' };
  const groupName = (n) => GROUP_NAMES[n] || `group of ${n}`;

  // The Charleston: three passes, then (if everyone agrees) three more, then
  // an optional courtesy pass across. dir is how far the tiles travel to the
  // right: 1 right, 2 across, 3 left. The last pass of each Charleston may
  // be blind: tiles about to be received are passed on unseen.
  const CHARLESTON = [
    { name: 'First Right', dir: 1, blind: false },
    { name: 'First Across', dir: 2, blind: false },
    { name: 'First Left', dir: 3, blind: true },
    { name: 'Second Left', dir: 3, blind: false },
    { name: 'Second Across', dir: 2, blind: false },
    { name: 'Second Right', dir: 1, blind: true },
  ];

  class RuleError extends Error {}
  const fail = (msg) => { throw new RuleError(msg); };

  class Game {
    // new Game(card, { random, dealer, charleston }) deals a new game;
    // new Game(card, savedState) carries on a saved one.
    constructor(card, opts = {}) {
      this.card = card;
      if (opts.phase) { this.state = opts; return; }
      const random = opts.random || Math.random;
      const dealer = opts.dealer || 0;
      const wall = E.makeWall(random);
      const hands = [0, 1, 2, 3].map((s) => E.countsOf(wall.splice(0, s === dealer ? 14 : 13)));
      this.state = {
        phase: opts.charleston === false ? 'play' : 'charleston',
        dealer, turn: dealer, step: 'discard', drewThisTurn: false,
        hands, exposures: [[], [], [], []], dead: [false, false, false, false],
        wall, floor: [], lastDiscard: null, drawn: null,
        stage: 0, picks: [null, null, null, null], votes: [null, null, null, null],
        claims: [null, null, null, null], result: null, turns: 0,
      };
    }

    // ------------------------------------------------------------ helpers
    get phase() { return this.state.phase; }
    hand(seat) { return this.state.hands[seat]; }
    charlestonStage() { return this.state.phase === 'charleston' ? CHARLESTON[this.state.stage] : null; }
    wallLeft() { return this.state.wall.length; }

    _counts(tiles) {
      const c = E.emptyCounts();
      for (const k of tiles) {
        if (!Number.isInteger(k) || k < 0 || k >= NUM_KINDS) fail('That is not a tile.');
        c[k]++;
      }
      return c;
    }
    _holds(seat, tiles) {
      const c = this._counts(tiles);
      const h = this.state.hands[seat];
      return c.every((n, k) => n <= h[k]);
    }
    _take(seat, tiles) { for (const k of tiles) this.state.hands[seat][k]--; }
    _give(seat, tiles) { for (const k of tiles) this.state.hands[seat][k]++; }

    // Tiles a seat has not seen: everything but its own hand, the exposures
    // and the discards. For the public view (what anyone at the table could
    // know), pass seat = null: then no hand is subtracted.
    unseen(seat) {
      const u = E.emptyCounts().map((_, k) => E.copiesOf(k));
      if (seat !== null && seat !== undefined) this.state.hands[seat].forEach((n, k) => { u[k] -= n; });
      for (const exp of this.state.exposures) {
        for (const e of exp) { u[e.kind] -= e.count - e.jokers; u[JOKER] -= e.jokers; }
      }
      for (const d of this.state.floor) u[d.kind]--;
      if (this.state.lastDiscard) u[this.state.lastDiscard.kind]--;
      return u;
    }

    // ------------------------------------------------------- the Charleston
    // pass(seat, tiles, blind): give `tiles` (no Jokers) plus `blind` tiles
    // passed on unseen, three in all. Resolves once all four have chosen.
    pass(seat, tiles, blind = 0) {
      const s = this.state;
      if (s.phase !== 'charleston') fail('The Charleston is over.');
      const stage = CHARLESTON[s.stage];
      if (s.picks[seat]) fail('You have already chosen your tiles for this pass.');
      if (blind && !stage.blind) fail(`Blind passing is allowed only on the ${CHARLESTON[2].name} and ${CHARLESTON[5].name} passes.`);
      if (!Number.isInteger(blind) || blind < 0 || blind > 3) fail('Pass from zero to three tiles blind.');
      if (tiles.length + blind !== 3) fail(`Pass exactly three tiles${stage.blind ? ' (counting blind ones)' : ''}.`);
      if (tiles.includes(JOKER)) fail('Jokers may not be passed in the Charleston.');
      if (!this._holds(seat, tiles)) fail('You do not hold those tiles.');
      s.picks[seat] = { tiles: tiles.slice(), blind };
      if (s.picks.every(Boolean)) return this._resolvePass(stage.dir);
      return [];
    }

    _resolvePass(dir) {
      const s = this.state;
      const picks = s.picks;
      const queue = [[], [], [], []];
      picks.forEach((p, i) => { this._take(i, p.tiles); queue[(i + dir) % 4].push(...p.tiles); });
      // Blind passers send on the first tiles that reach them, unseen.
      const fwd = picks.map((p) => p.blind);
      let moved = true;
      while (moved) {
        moved = false;
        for (let i = 0; i < 4; i++) {
          while (fwd[i] > 0 && queue[i].length) {
            queue[(i + dir) % 4].push(queue[i].shift());
            fwd[i]--;
            moved = true;
          }
        }
      }
      queue.forEach((q, i) => this._give(i, q));
      const events = [{ type: 'pass', stage: CHARLESTON[s.stage].name, dir, received: queue }];
      s.picks = [null, null, null, null];
      s.stage++;
      if (s.stage === 3) s.phase = 'vote';
      else if (s.stage === 6) s.phase = 'courtesy';
      return events;
    }

    // After the first Charleston, everyone votes; any "no" skips the second.
    vote(seat, yes) {
      const s = this.state;
      if (s.phase !== 'vote') fail('There is no vote now.');
      if (s.votes[seat] !== null) fail('You have already voted.');
      s.votes[seat] = !!yes;
      if (!s.votes.every((v) => v !== null)) return [];
      const again = s.votes.every(Boolean);
      s.phase = again ? 'charleston' : 'courtesy';
      return [{ type: 'vote', again, votes: s.votes.slice() }];
    }

    // The courtesy pass: partners across offer zero to three tiles; each
    // pair swaps as many as the smaller offer, from the start of each offer.
    courtesy(seat, tiles) {
      const s = this.state;
      if (s.phase !== 'courtesy') fail('There is no courtesy pass now.');
      if (s.picks[seat]) fail('You have already chosen.');
      if (tiles.length > 3) fail('Offer at most three tiles.');
      if (tiles.includes(JOKER)) fail('Jokers may not be passed.');
      if (!this._holds(seat, tiles)) fail('You do not hold those tiles.');
      s.picks[seat] = { tiles: tiles.slice(), blind: 0 };
      if (!s.picks.every(Boolean)) return [];
      const received = [[], [], [], []];
      for (const [a, b] of [[0, 2], [1, 3]]) {
        const n = Math.min(s.picks[a].tiles.length, s.picks[b].tiles.length);
        const ta = s.picks[a].tiles.slice(0, n);
        const tb = s.picks[b].tiles.slice(0, n);
        this._take(a, ta); this._take(b, tb);
        this._give(a, tb); this._give(b, ta);
        received[a] = tb; received[b] = ta;
      }
      s.picks = [null, null, null, null];
      s.phase = 'play';
      return [{ type: 'courtesy', received }];
    }

    // ------------------------------------------------------------- turns
    _myTurn(seat, step) {
      const s = this.state;
      if (s.phase !== 'play') fail(s.phase === 'claim' ? 'Wait for the discard to be claimed or passed.' : 'Play has not started.');
      if (s.turn !== seat) fail('It is not your turn.');
      if (step && s.step !== step) fail(step === 'draw' ? 'You have already drawn; discard a tile.' : 'Draw a tile first.');
    }

    draw(seat) {
      this._myTurn(seat, 'draw');
      const s = this.state;
      if (!s.wall.length) return this._wallGame();
      const k = s.wall.pop();
      s.hands[seat][k]++;
      s.step = 'discard';
      s.drewThisTurn = true;
      s.drawn = k;
      return [{ type: 'draw', seat, kind: k }];
    }

    discard(seat, kind) {
      this._myTurn(seat, 'discard');
      const s = this.state;
      if (!s.hands[seat][kind]) fail(`You do not hold a ${kindName(kind)}.`);
      s.hands[seat][kind]--;
      s.lastDiscard = { kind, by: seat };
      s.drawn = null;
      s.turns++;
      s.phase = 'claim';
      // A discarded Joker cannot be claimed, and dead hands claim nothing.
      s.claims = [0, 1, 2, 3].map((i) => (i === seat || s.dead[i] || kind === JOKER ? 'pass' : null));
      const events = [{ type: 'discard', seat, kind }];
      if (s.claims.every((c) => c !== null)) events.push(...this._resolveClaims());
      return events;
    }

    // Who may still answer the discard on the table.
    waitingFor() {
      const s = this.state;
      return s.phase === 'claim' ? [0, 1, 2, 3].filter((i) => s.claims[i] === null) : [];
    }

    // claim(seat, { type: 'mahjong' }) or
    // claim(seat, { type: 'expose', count, jokers }): count is the group's
    // size with the discard; jokers how many Jokers to use (default: only
    // as many as needed).
    claim(seat, c) {
      const s = this.state;
      if (s.phase !== 'claim') fail('There is no discard to claim.');
      if (s.claims[seat] !== null) fail(s.lastDiscard.by === seat ? 'You cannot claim your own discard.' : 'You have already answered this discard.');
      const kind = s.lastDiscard.kind;
      if (c.type === 'mahjong') {
        if (!this.mahjongWith(seat, kind)) fail(`A ${kindName(kind)} does not complete a hand on the card for you.`);
        s.claims[seat] = { type: 'mahjong' };
      } else if (c.type === 'expose') {
        s.claims[seat] = this._checkExpose(seat, kind, c.count, c.jokers);
      } else fail('Claim for Mahjong or for an exposure.');
      return this._maybeResolve();
    }

    passClaim(seat) {
      const s = this.state;
      if (s.phase !== 'claim') fail('There is no discard to pass on.');
      if (s.claims[seat] !== null) return [];
      s.claims[seat] = 'pass';
      return this._maybeResolve();
    }

    _maybeResolve() {
      return this.state.claims.every((c) => c !== null) ? this._resolveClaims() : [];
    }

    // The target the seat's hand would complete with this extra tile.
    mahjongWith(seat, kind) {
      const s = this.state;
      if (s.dead[seat]) return null;
      const h = s.hands[seat].slice();
      h[kind]++;
      return E.mahjongTarget(this.card, h, s.exposures[seat]);
    }

    // Checks an exposure call and returns the claim, or explains the problem.
    _checkExpose(seat, kind, count, jokers) {
      const s = this.state;
      if (!Number.isInteger(count) || count < 3) fail('A discard can be claimed only for a pung, kong or quint, or for Mahjong.');
      if (count > 6) fail('No group is that big.');
      const h = s.hands[seat];
      if (jokers === undefined || jokers === null) jokers = Math.max(0, count - 1 - h[kind]);
      if (!Number.isInteger(jokers) || jokers < 0) fail('Use a whole number of Jokers.');
      const naturals = count - 1 - jokers;
      if (naturals < 0 || h[kind] < naturals || h[JOKER] < jokers) {
        fail(`A ${groupName(count)} of ${kindName(kind)} needs ${count - 1} more from your hand (${kindName(kind)} or Jokers); you hold ${h[kind]} and ${h[JOKER]} Joker${h[JOKER] === 1 ? '' : 's'}.`);
      }
      const next = s.exposures[seat].concat([{ kind, count, jokers }]);
      const fits = this.card.targets.some((t) => E.distance(t, E.emptyCounts(), next) !== Infinity);
      if (!fits) {
        fail(s.exposures[seat].length
          ? `No hand on the card has a ${groupName(count)} of ${kindName(kind)} alongside your other exposures.`
          : `No exposed hand on the card has a ${groupName(count)} of ${kindName(kind)}.`);
      }
      return { type: 'expose', count, jokers };
    }

    _resolveClaims() {
      const s = this.state;
      const { kind, by } = s.lastDiscard;
      // Mahjong beats an exposure; otherwise the next in turn wins.
      const order = [1, 2, 3].map((d) => (by + d) % 4);
      const winner = order.find((i) => s.claims[i].type === 'mahjong') ??
        order.find((i) => s.claims[i].type === 'expose');
      const claims = s.claims;
      s.claims = [null, null, null, null];
      s.phase = 'play';
      if (winner === undefined) {
        s.floor.push(s.lastDiscard);
        s.lastDiscard = null;
        s.turn = right(by);
        s.step = 'draw';
        s.drewThisTurn = false;
        if (!s.wall.length) return this._wallGame();
        return this._checkDead();
      }
      s.lastDiscard = null;
      if (claims[winner].type === 'mahjong') {
        s.hands[winner][kind]++;
        return this._win(winner, by);
      }
      const { count, jokers } = claims[winner];
      s.hands[winner][kind] -= count - 1 - jokers;
      s.hands[winner][JOKER] -= jokers;
      s.exposures[winner].push({ kind, count, jokers, from: by });
      s.turn = winner;
      s.step = 'discard';
      s.drewThisTurn = false;
      return [{ type: 'expose', seat: winner, from: by, kind, count, jokers }, ...this._checkDead()];
    }

    // Swap a natural tile from your hand for a Joker in any exposure, on
    // your turn before you discard.
    swapJoker(seat, owner, index) {
      this._myTurn(seat, 'discard');
      const s = this.state;
      const e = s.exposures[owner][index];
      if (!e) fail('There is no such exposure.');
      if (!e.jokers) fail('That exposure has no Joker.');
      if (!s.hands[seat][e.kind]) fail(`You need a ${kindName(e.kind)} to swap for that Joker.`);
      s.hands[seat][e.kind]--;
      s.hands[seat][JOKER]++;
      e.jokers--;
      return [{ type: 'swap', seat, owner, index, kind: e.kind }];
    }

    // Every Joker the seat could swap for now: [{ owner, index, kind }].
    swapsFor(seat) {
      const out = [];
      this.state.exposures.forEach((exp, owner) => exp.forEach((e, index) => {
        if (e.jokers && this.state.hands[seat][e.kind]) out.push({ owner, index, kind: e.kind });
      }));
      return out;
    }

    // Declare Mahjong with the 14 tiles you hold, on your turn.
    declareMahjong(seat) {
      this._myTurn(seat, 'discard');
      const s = this.state;
      if (s.dead[seat]) fail('A dead hand cannot go Mahjong.');
      if (!E.mahjongTarget(this.card, s.hands[seat], s.exposures[seat])) fail('Your tiles do not make a hand on the card yet.');
      return this._win(seat, s.drewThisTurn ? null : this._lastCalledFrom(seat));
    }

    _lastCalledFrom(seat) {
      const exp = this.state.exposures[seat];
      return exp.length ? exp[exp.length - 1].from : null;
    }

    _win(seat, discarder) {
      const s = this.state;
      const target = E.mahjongTarget(this.card, s.hands[seat], s.exposures[seat]);
      const selfDrawn = discarder === null;
      const sc = E.score(target, s.hands[seat], s.exposures[seat], { selfDrawn });
      const payments = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        if (i === seat) continue;
        const pay = i === discarder ? sc.fromDiscarder : sc.fromOthers;
        payments[i] -= pay;
        payments[seat] += pay;
      }
      s.phase = 'over';
      s.result = { winner: seat, discarder, selfDrawn, hand: target.hand.id, target: target.key,
        jokerless: sc.jokerless, base: sc.base, payments };
      return [{ type: 'mahjong', ...s.result }];
    }

    _wallGame() {
      const s = this.state;
      s.phase = 'over';
      s.result = { winner: null, wallGame: true, payments: [0, 0, 0, 0] };
      return [{ type: 'wallgame' }];
    }

    // A hand is dead once its exposures fit no card hand that the tiles
    // anyone can see still allow. Dead hands keep playing but cannot win.
    _checkDead() {
      const s = this.state;
      const events = [];
      const unseen = this.unseen(null);
      const zero = E.emptyCounts();
      for (let i = 0; i < 4; i++) {
        if (s.dead[i] || !s.exposures[i].length) continue;
        const alive = this.card.targets.some((t) => E.possible(t, zero, s.exposures[i], unseen));
        if (!alive) { s.dead[i] = true; events.push({ type: 'dead', seat: i }); }
      }
      return events;
    }

    // Call after every discard settles, too: tiles going to the floor can
    // kill a hand.
    checkDead() { return this._checkDead(); }

    // Sanity check used by tests: all 152 tiles are somewhere.
    tileTotal() {
      const s = this.state;
      let n = s.wall.length + s.floor.length + (s.lastDiscard ? 1 : 0);
      for (const h of s.hands) n += E.sumCounts(h);
      for (const exp of s.exposures) for (const e of exp) n += e.count;
      return n;
    }
  }

  return { Game, RuleError, CHARLESTON, groupName, right };
});
