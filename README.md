# American Mahjong for Omarchy Game Vibes

An original American-style Mahjong game for Omarchy Game Vibes (and any modern browser), in the same mould as [Canasta for Omarchy Game Vibes](https://github.com/whelanh/omarchy-canasta-game): one player against three bots, with the Charleston, Jokers, calling and exposures, a card of hands to play toward, and a Coach.

**Status: early.** The rules, the game flow, the bots and the Coach are in place and tested; four bots play whole games. The playable table (`index.html`) comes next.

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

Three dependency-free files in [`engine/`](engine/), each working in the browser and in Node:

- **`mahjong-engine.js`**: tiles, the card format, and hand analysis. It expands each card hand into every concrete tile set it stands for, and for any hand and its exposures works out how many tiles it is from each card hand, which tiles are spare, whether a hand is still possible given the tiles already seen, Mahjong, and the score.
- **`mahjong-game.js`**: the game itself, on a plain JSON state that can be saved and restored at any point. The deal (14 tiles to East, 13 to the others), the Charleston (First Right, Across, Left with an optional blind pass; a vote on the Second Left, Across, Right, again with a blind pass; then the courtesy pass across), turns, calling a discard for an exposure or for Mahjong (Mahjong first, then whoever is next in turn), Joker swaps, dead hands, wall games and payments. An illegal move throws a `RuleError` that explains the rule.
- **`mahjong-bot.js`**: the bots, which the Coach shares. They play toward the card hands nearest their tiles, keep what those hands need, pass and discard the rest, avoid feeding an exposed opponent, call a discard when exposing brings them closer, and swap for Jokers when it helps. They see only what a player at the table could. They play at three levels:

  | Level | Plays like | Games ending in Mahjong (four bots) | A full-strength player against them |
  |---|---|---|---|
  | Easy | a beginner: keeps three hands in mind, misjudges tiles, misses half its calls and some Mahjongs | 71% | wins 33% of games, +25 points a game |
  | **Normal** (default) | a club player: keeps a few hands in mind, sometimes lets a useful tile go, misses some calls and Joker swaps | 82% | wins 31%, +16 points a game |
  | Hard | full strength, the level the Coach plays at | 96% | an even match |

  Their mistakes are drawn from the game state itself, not a random generator, so a saved game replays exactly.
- **`mahjong-coach.js`**: the Coach. For every decision (each Charleston pass, the vote, the courtesy pass, a discard to call or let go, a Joker swap, the tile to throw) it says what it would do and why, in plain words: *"Call West's 5 Bam for a pung: it takes you from 3 tiles away to 2 tiles away"*. It reviews the move you have staged and speaks up only when it rates another clearly higher, and it lays out your nearest card hands tile by tile (held, covered by a Joker, or still missing) for the card panel.

Rules as played here: Jokers fill pungs, kongs, quints and sextets but never singles or pairs, and cannot be passed; a discarded Joker cannot be claimed; a discard can be called for a group of three or more, or for Mahjong with any group; a caller exposes the group and discards without drawing; a natural tile may be swapped for a Joker in any exposure on your turn; a hand whose exposures no longer fit any possible card hand is dead and cannot win. A hand without Jokers scores double (unless it could never use one). On a discard the discarder pays double and the others the hand's value; on a self-drawn win everyone pays double.

```bash
node --test test/                          # engine, game and Coach tests
node tools/sim.mjs --hands                 # four-bot games across all CPU cores
node tools/sim.mjs --suggest               # value each hand by how often it wins
node tools/sim.mjs --variant DANGER=0      # one seat with a changed bot setting
node tools/sim.mjs --table normal --hero hard   # one full-strength seat among Normal bots
```

The simulator reports how often games end in Mahjong, how much calling and Joker swapping goes on, and which card hands win. The card's values come from `--suggest`: the rarer a hand wins, the more it pays (25 for the most common exposed hands up to 50 for quints, and 25 more for concealed hands). `--variant` plays one seat, round the table, with a changed bot setting against standard bots and reports its share of wins and points, which is how the bots are tuned.

## License

MIT. See [LICENSE](LICENSE).
