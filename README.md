# American Mahjong for Omarchy Game Vibes

An original American-style Mahjong game for Omarchy Game Vibes (and any modern browser), in the same mould as [Canasta for Omarchy Game Vibes](https://github.com/whelanh/omarchy-canasta-game): one player against three bots, with the Charleston, Jokers, calling and exposures, a card of hands to play toward, and a Coach.

![The table](screenshot-dark.png)

## Play in your browser

No Omarchy install needed. Play the hosted version at:

**https://whelanh.github.io/omarchy-american-mahjong-game/**

The browser version follows your OS or browser light/dark preference. It needs WebGL and a physical keyboard (the mouse works for choosing tiles and pressing buttons).

## Install for Omarchy

```bash
omarchy games vibes install https://github.com/whelanh/omarchy-american-mahjong-game.git
```

Or open the Game Vibes menu, choose **Install > Gaming > Game Vibes**, and paste the URL. The game installs as `american-mahjong`.

## Playing

A match is four games; the deal passes to the right each game, and your points carry across the match. Choose the bots' level on the title screen: **Easy**, **Normal** (the default, about as strong as a club player) or **Hard** (full strength). A match in progress is saved, so you can leave and come back.

- `←` `→`: move along your rack · `Space`, `Enter` or click: choose a tile
- `X` or the Discard button: pass the chosen tiles in the Charleston, or discard the chosen tile. Choosing a chosen tile again puts it back, so a click never discards by itself.
- `B`: blind pass (on the last pass of each Charleston): the tiles you have chosen, plus the rest passed on unseen
- `Y` / `N`: a second Charleston or not; `N` also lets a discard go
- `C`, or `3` `4` `5`: call the discard for a pung, kong or quint · `O`: Mahjong. With the Coach on, each call button shows what the call does to your nearest hand, counted as the panel counts ("5 → 8 away").
- `J`: swap a tile from your hand for a Joker in any exposure
- `U` or `Backspace`: Back, which takes back your last move (press again for the one before). The other players then replay exactly as before, so only what you change changes.
- `K`: the whole card · `H`: Coach on or off
- `Esc` / `P`: pause · `Q` (paused): back to Game Vibes (or the previous page in a browser) · `M`: sound · `?`: help
- `L` (on the title screen): load your own card

You draw automatically, and you are only asked about a discard when you could call it.

## Your own card

The game comes with its own card. To play with another, press `L` on the title screen (or **Change card**): paste a card into the box or open a card file, and the game checks it as you type, saying which line has a problem and why. **Use this card** starts a new match with it; **Put back the built-in card** returns to the original; **Save as a file** keeps a copy to edit later. The format is below and in the loader's own help. A card you load is kept in that browser on that computer and is never sent anywhere, so if you own a National Mah Jongg League card you can type its hands in for your own play.

## The Coach

The Coach plays at full strength whatever level the bots are at. While it is on, the panel at the right shows your three nearest card hands tile by tile: tiles you still need are faded, tiles a Joker covers have a gold edge, and exposed groups are underlined. The bulb lights up when the Coach has something that matters to say (Mahjong, a call worth making, a Joker swap) or when the tile under your cursor, or the pass you have chosen, is clearly worse than its pick; then it says **BETTER MOVE**. Hover over the bulb, or click it, to read its advice and the reason. The Coach sees only what you can see.

## The card

American Mahjong is played toward a card of hands that changes every year. The National Mah Jongg League's card is copyrighted, so it is **not** included and never will be. This game ships its own original card, [`cards/vibes-2027.card`](cards/vibes-2027.card): 52 hands in the familiar families (year, 2468, like numbers, addition, quints, consecutive runs, 13579, winds and dragons, 369, singles and pairs).

A card is plain text, one hand per line, so you can write your own and load it in the game (press `L` on the title screen):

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

### Making a card from a photo

If you own a printed card, the quickest way to play it is to have an AI assistant that can read images (Claude Code, for one) type it out for you. This works much better than OCR, because it can see which tiles are green, red or dark.

1. Photograph the card flat, in good light, one panel at a time on a dark background if you can (close photos are easiest to read), and keep the photos on your own computer. The card's text is copyrighted: `my-cards/` and `*.jpg` are ignored by git so they stay out of your copy of the repository.
2. Give the photos to the assistant and ask it to write a `.card` file in `my-cards/`, in the format described above and in [`cards/vibes-2027.card`](cards/vibes-2027.card). Tell it the colour rule: **the first ink colour on a hand is suit `a`, the next is `b`, then `c`; a dragon the same colour as the numbers is a matching dragon; `0` (Soap) and the flowers and winds take no suit letter.** Ask it to write a line of its own for each "-or-" alternative, and for every tile set a hand stands for ("kong 2, 4, 6 or 8", "any wind", "any dragon", "pair any odd number"), since a line can only say one.
3. Ask it to check the file with the game's own parser: `node -e "console.log(require('./engine/mahjong-engine.js').parseCard(require('fs').readFileSync('my-cards/2026.card','utf8')).hands.length)"` (it names the line that fails).
4. Proofread it against your card. A misread 3 for an 8 still adds up to 14 tiles, so the game cannot catch it.
5. Press `L` in the game and open the file.

**Fallback: OCR with no AI.** `tools/card_from_image.py` reads a photo with Tesseract and writes a rough draft. It is much less accurate and needs careful editing by hand.

```
sudo pacman -S tesseract tesseract-data-eng python-pillow python-numpy   # Omarchy; on Debian/Ubuntu: tesseract-ocr python3-pil python3-numpy
mkdir -p my-cards
python3 tools/card_from_image.py ~/Downloads/card.jpg my-cards/2026.card
```

Give it one photo of the whole card lying flat (a slight tilt is fine), or three photos of the panels, left to right, before the output file. On a test card the single photo read 59 of about 70 hands and the three panel photos only 46, so the single photo is the better first try. It finds the card, straightens it, reads it ten times at different sizes, lets the readings vote, and gives each group a suit from its ink colour. In the file, lines marked `# FIX ME:` could not be read, and lines under `# CHECK` are ones the readings disagreed about. Some of the rest will be wrong while still adding up to 14 tiles, hands that stand for several tile sets are written as just the one printed, and rows may be missing, so count each section against the card.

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
node tools/build.mjs                       # copy engine/ and the built-in card into index.html after changing them
node --test test/                          # engine, game, Coach and build tests
node tools/sim.mjs --hands                 # four-bot games across all CPU cores
node tools/sim.mjs --suggest               # value each hand by how often it wins
node tools/sim.mjs --variant DANGER=0      # one seat with a changed bot setting
node tools/sim.mjs --table normal --hero hard   # one full-strength seat among Normal bots
```

The simulator reports how often games end in Mahjong, how much calling and Joker swapping goes on, and which card hands win. The card's values come from `--suggest`: the rarer a hand wins, the more it pays (25 for the most common exposed hands up to 50 for quints, and 25 more for concealed hands). `--variant` plays one seat, round the table, with a changed bot setting against standard bots and reports its share of wins and points, which is how the bots are tuned.

## How it is built

`index.html` is the whole game: the Game Vibes frame, the 3D table (three.js 0.180, from the `three.min.js` Game Vibes keeps beside its games, or the copy in this repository when hosted on its own), the tile faces drawn on canvases, the panels, and the engine and card copied in by `tools/build.mjs`. A test fails if the copy is out of date. No network access or `fetch()` is used, and the tile designs are original.

## License

MIT. See [LICENSE](LICENSE).
