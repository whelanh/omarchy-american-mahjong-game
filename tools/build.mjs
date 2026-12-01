#!/usr/bin/env node
// Copies the engine and the card into index.html, between its BEGIN/END
// markers, so the game stays one file that Game Vibes can open from disk.
//
//   node tools/build.mjs           update index.html
//   node tools/build.mjs --check   fail if index.html is out of date
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const PARTS = [
  ['cards/vibes-2027.card', (text) => `<script type="text/plain" id="card-text">\n${text.trimEnd()}\n</script>`],
  ['engine/mahjong-engine.js', (text) => `<script>\n${text.trimEnd()}\n</script>`],
  ['engine/mahjong-game.js', (text) => `<script>\n${text.trimEnd()}\n</script>`],
  ['engine/mahjong-bot.js', (text) => `<script>\n${text.trimEnd()}\n</script>`],
  ['engine/mahjong-coach.js', (text) => `<script>\n${text.trimEnd()}\n</script>`],
];

export function build(html) {
  for (const [path, wrap] of PARTS) {
    const begin = `<!-- BEGIN ${path} -->`;
    const end = `<!-- END ${path} -->`;
    const a = html.indexOf(begin);
    const b = html.indexOf(end);
    if (a < 0 || b < a) throw new Error(`index.html has no ${begin} ... ${end} markers`);
    const text = read(path);
    if (/<\/script/i.test(text)) throw new Error(`${path} contains </script>`);
    html = `${html.slice(0, a + begin.length)}\n${wrap(text)}\n${html.slice(b)}`;
  }
  return html;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const current = read('index.html');
  const next = build(current);
  if (process.argv.includes('--check')) {
    if (next !== current) {
      console.error('index.html is out of date: run node tools/build.mjs');
      process.exit(1);
    }
    console.log('index.html is up to date');
  } else if (next !== current) {
    writeFileSync(new URL('index.html', root), next);
    console.log('index.html updated');
  } else {
    console.log('index.html already up to date');
  }
}
