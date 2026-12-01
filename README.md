# American Mahjong for Omarchy Game Vibes

An original American-style Mahjong game for Omarchy Game Vibes (and any modern browser), in the same mould as [Canasta for Omarchy Game Vibes](https://github.com/whelanh/omarchy-canasta-game): one player against three bots, with the Charleston, Jokers, calling and exposures, a card of hands to play toward, and a Coach.

**Status: early.** The rules engine and the card are in place and tested. The playable table (`index.html`) comes next.

## The card

American Mahjong is played toward a card of hands that changes every year. The National Mah Jongg League's card is copyrighted, so it is **not** included and never will be. This game ships its own original card, [`cards/vibes-2027.card`](cards/vibes-2027.card): 52 hands in the familiar families (year, 2468, like numbers, addition, quints, consecutive runs, 13579, winds and dragons, 369, singles and pairs).

A card is a plain text file, one hand per line, so you can write your own:

```
[2468]
X 25  FF 2222a 44b 66c 8888a          ; three suits
X 25  FF 1111a 2222b 3333c     shift  ; any three in a run
C 50  11a 22a 33a 44a 55a 66a 77a shift
```

- `X` may be exposed; `C` must stay concealed. Then the hand's value.
- Each group is a run of one tile character: `1`–`9` numbers, `0` Soap (White Dragon), `D` the dragon of the group's suit (Craks Red, Bams Green, Dots Soap), `F` Flower, `N E W S` winds. `2222a` is a kong of 2s; `2027a` is four singles.
- Suit letters `a`, `b`, `c` are three different suits, chosen by the player; the same letter means the same suit.
- `shift` lets every number move up or down together ("any run", "any like number"); `shift2` does the same in steps of two, keeping odds odd.
- Text after `;` is a note shown to the player.

Jokers fill groups of three or more, never singles or pairs. A hand with no Jokers scores double, except hands that could never use one.

## The engine

[`engine/mahjong-engine.js`](engine/mahjong-engine.js) has no dependencies and runs in the browser and in Node. It parses a card, expands each hand into every concrete tile set it stands for, and for any hand and its exposures works out how many tiles it is from each card hand, which tiles are spare, whether a hand is still possible given the tiles already seen, whether a discard may be called, Mahjong, and the score. The bots and the Coach are built on these.

```bash
node --test test/                 # engine tests
node tools/card-sim.mjs           # rough balance check of the card
```

`card-sim` plays a single greedy player with no Charleston and no calls. It is for comparing hands with each other, not for real win rates.

## License

MIT. See [LICENSE](LICENSE).
