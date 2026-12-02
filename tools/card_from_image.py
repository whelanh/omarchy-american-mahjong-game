#!/usr/bin/env python3
"""Turn a photo of a three-panel American Mahjong card into a .card file.

For your own use with a card you own: the card's text is copyrighted, so keep
the photo and the result on your own computer and do not put them in a
repository. This script reads the photo with OCR, so it is a first draft that
you then proofread against the card (see "Proofreading" in the README).

    python3 tools/card_from_image.py card.jpg my-card.card
    python3 tools/card_from_image.py card.jpg my-card.card --panels /tmp/panels

Needs: tesseract (the program), and Python's Pillow and numpy.
    Arch / Omarchy:  sudo pacman -S tesseract tesseract-data-eng python-pillow python-numpy
    Debian / Ubuntu: sudo apt install tesseract-ocr python3-pil python3-numpy

How it works
  1. Finds the card in the photo (the coloured red and green ink gives it
     away), straightens it, and cuts it into its three panels.
  2. Reads every panel several times at different sizes. A line is accepted
     from the first reading that makes sense: 14 tiles in every alternative,
     a value that is a multiple of 5.
  3. Looks at the ink colour of each group of tiles to decide which suit it is:
     the first colour on a line becomes suit a, the next b, then c. Dragons
     take the colour of their suit, so a dragon the same colour as the numbers
     is a matching dragon. "-or-" lines become two hands.
  4. Writes the card. Lines it could not read are written as "# FIX ME" comments
     with its best guess, so the game still loads and you can repair them.

What it cannot see: the small print under each hand ("Any 3 Suits" and the
like) is only used to decide whether a hand may shift up and down the numbers,
and "Like Kongs" style hands that stand for several tile sets are written as
the one tile set printed. Check those against the card.
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile

try:
    import numpy as np
    from PIL import Image, ImageOps
except ImportError:
    sys.exit('This needs Pillow and numpy: pip install pillow numpy (or your distribution\'s python-pillow and python-numpy).')


# ------------------------------------------------------------ finding the card

def coloured_ink(a):
    """Mask of the card's red and green ink (not the pale table, the chair or the dark clothes)."""
    R, G, B = a[..., 0], a[..., 1], a[..., 2]
    return ((R > G + 60) & (R > B + 45)) | ((G > R + 40) & (G > B + 10) & (G > 70))


def straighten(im):
    """Rotate the photo so the text lines are level; return (image, ink mask)."""
    small = im.resize((900, round(im.height * 900 / im.width)))
    a = np.asarray(small).astype(int)
    mask = Image.fromarray((coloured_ink(a) * 255).astype('uint8'))
    best = (-1, 0.0)
    for ang in np.arange(-8, 8.01, 0.2):
        r = np.asarray(mask.rotate(ang, resample=Image.BILINEAR)) > 127
        s = float((r.sum(1).astype(float) ** 2).sum())
        if s > best[0]:
            best = (s, float(ang))
    angle = best[1]
    out = im.rotate(angle, resample=Image.BICUBIC, fillcolor=(255, 255, 255))
    return out, angle


def card_box(im):
    """Bounding box of the coloured ink on the straightened photo."""
    ys, xs = np.nonzero(coloured_ink(np.asarray(im).astype(int)))
    if len(xs) < 1000:
        sys.exit('Could not find the card in the photo (no red or green ink). Is it the right picture?')
    x0, x1 = np.percentile(xs, [0.3, 99.7])
    y0, y1 = np.percentile(ys, [0.3, 99.7])
    padx, pady = 0.04 * (x1 - x0), 0.03 * (x1 - x0)
    return (int(max(0, x0 - padx)), int(max(0, y0 - pady)),
            int(min(im.width, x1 + padx)), int(min(im.height, y1 + pady)))


def bright_box(im, frac=0.25):
    """Bounding box of the white card against a dark background."""
    small = im.resize((600, round(im.height * 600 / im.width)))
    a = np.asarray(small).astype(int)
    mn = a.min(2)
    cut = max(110, (np.percentile(mn, 5) + np.percentile(mn, 95)) / 2)
    m = mn > cut
    rows, cols = m.sum(1), m.sum(0)
    ys = np.where(rows > frac * rows.max())[0]
    xs = np.where(cols > frac * cols.max())[0]
    if len(ys) < 10 or len(xs) < 10:
        sys.exit('Could not find the white card in the photo. Put it on a dark background.')
    k = im.width / 600
    return tuple(int(v * k) for v in (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))


def turn_upright(im):
    """Rotate by 0, 90, 180 or 270 degrees so the text reads left to right, using Tesseract's
    orientation detection (it needs the osd language data that ships with tesseract)."""
    small = im.copy()
    small.thumbnail((1600, 1600))
    with tempfile.TemporaryDirectory() as d:
        pth = os.path.join(d, 'o.png')
        small.save(pth)
        r = subprocess.run(['tesseract', pth, 'stdout', '--psm', '0'], capture_output=True, text=True)
    m = re.search(r'Rotate:\s*(\d+)', r.stdout)
    deg = int(m.group(1)) if m else 0
    return im.rotate(-deg, expand=True) if deg else im, deg


def prepare_photo(im):
    """A photo of one panel on a dark background -> the straightened panel, cropped to the card."""
    im = im.crop(bright_box(im))
    im, deg = turn_upright(im)
    # level the text lines: rows of dark ink are sharpest when it is straight
    small = im.resize((900, round(im.height * 900 / im.width)))
    a = np.asarray(small).astype(int)
    ink = Image.fromarray(((a.min(2) < 110) * 255).astype('uint8'))
    best = (-1, 0.0)
    for ang in np.arange(-6, 6.01, 0.2):
        r = np.asarray(ink.rotate(ang, resample=Image.BILINEAR)) > 127
        sc = float((r.sum(1).astype(float) ** 2).sum())
        if sc > best[0]:
            best = (sc, float(ang))
    im = im.rotate(best[1], resample=Image.BICUBIC, fillcolor=(255, 255, 255))
    # trim what is left of the background and the card's own edge
    b = bright_box(im, 0.5)
    w, h = b[2] - b[0], b[3] - b[1]
    mx, my = int(0.015 * w), int(0.015 * h)
    return im.crop((b[0] + mx, b[1] + my, b[2] - mx, b[3] - my)), deg, best[1]


def panels(im, box):
    """Cut the card into three panels at the quietest columns near the thirds."""
    x0, y0, x1, y1 = box
    a = np.asarray(im.crop(box)).astype(int)
    ink = coloured_ink(a).sum(0)       # red and green ink only: the folds are empty of it
    w = x1 - x0
    cuts = [0]
    for k in (1, 2):
        mid = int(w * k / 3)
        lo, hi = max(1, mid - int(w * 0.05)), min(w - 1, mid + int(w * 0.05))
        # the middle of the widest ink-free stretch near the third
        best, run = (0, mid), 0
        for x in range(lo, hi):
            run = run + 1 if ink[x] == 0 else 0
            if run > best[0]:
                best = (run, x - run // 2)
        cuts.append(best[1])
    cuts.append(w)
    return [im.crop((x0 + cuts[i], y0, x0 + cuts[i + 1], y1)) for i in range(3)]


# ------------------------------------------------------------------- OCR

def ocr(img, psm=6, whitelist=None):
    """Run tesseract on a PIL image; return its words as dicts, in image pixels."""
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, 'in.png')
        img.save(p)
        cmd = ['tesseract', p, 'stdout', '--psm', str(psm)]
        if whitelist:
            cmd += ['-c', 'tessedit_char_whitelist=' + whitelist]
        r = subprocess.run(cmd + ['tsv'], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit('tesseract failed: ' + r.stderr.strip())
    rows = [l.split('\t') for l in r.stdout.splitlines()[1:]]
    words = []
    for c in rows:
        if len(c) < 12 or int(c[0]) != 5 or not c[11].strip():
            continue
        words.append(dict(line=(int(c[2]), int(c[3]), int(c[4])), x=int(c[6]), y=int(c[7]),
                          w=int(c[8]), h=int(c[9]), text=c[11].strip()))
    return words


def reading(panel, scale, kind):
    """One OCR reading of a panel: a list of lines, each in panel pixels."""
    if kind == 'min':      # darkest channel: ink of every colour becomes black on white
        g = Image.fromarray(np.asarray(panel).min(2).astype('uint8'))
        g = ImageOps.autocontrast(g, cutoff=1)
    else:
        g = ImageOps.autocontrast(panel.convert('L'), cutoff=1)
    img = g if scale == 1 else g.resize((round(g.width * scale), round(g.height * scale)), Image.LANCZOS)
    lines = {}
    for w in ocr(img):
        for k in ('x', 'y', 'w', 'h'):
            w[k] = w[k] / scale
        lines.setdefault(w['line'], []).append(w)
    out = []
    for ws in lines.values():
        ws.sort(key=lambda w: w['x'])
        top = min(w['y'] for w in ws)
        bot = max(w['y'] + w['h'] for w in ws)
        out.append(dict(words=ws, y=(top + bot) / 2, h=bot - top))
    out.sort(key=lambda l: l['y'])
    return out



# ------------------------------------------------------------- reading ink colour

def colour_of(panel_arr, x, y, w, h):
    """'red', 'green' or 'dark': the ink colour in a box of the panel."""
    x0, y0 = max(0, int(x)), max(0, int(y))
    r = panel_arr[y0:int(y + h) + 1, x0:int(x + w) + 1].astype(int)
    if r.size == 0:
        return 'dark'
    px = r.reshape(-1, 3)
    px = px[px.min(1) < 140]
    if len(px) == 0:
        return 'dark'
    R, G, B = px[:, 0], px[:, 1], px[:, 2]
    red = int(((R > G + 45) & (R > B + 35)).sum())
    green = int(((G > R + 25) & (G > B + 5)).sum())
    dark = len(px) - red - green
    # coloured ink is rarer than its anti-aliased dark edges, so weigh it up
    scores = {'red': red * 1.6, 'green': green * 1.6, 'dark': dark}
    return max(scores, key=scores.get)


# ------------------------------------------------------------------ parsing

CHAR_FIX = {'O': '0', 'o': '0', 'Q': '0', 'I': '1', 'l': '1', '|': '1', 'T': '1', 'i': '1', '!': '1',
            't': '1', 'B': '8', 'Z': '2', 'z': '2', 'G': '6', 'g': '9', 'f': 'F', 'n': 'N', 'e': 'E',
            'w': 'W', 's': 'S', 'd': 'D'}
OR_RE = re.compile(r'\s*-+\s*[oO0]\s*[rRnN]?\s*-+\s*|\s+-+\s+')


def tidy(word_text):
    out = ''
    for ch in word_text:
        ch = CHAR_FIX.get(ch, ch)
        if ch in '0123456789FNEWSD':
            out += ch
    return out


def parse_value(words):
    """Pull the trailing 'X 25' / 'C 30' off a line's words; return (kind, value, words left)."""
    if not words:
        return None, None, words
    tail = re.sub(r'^[\s.·,:;_\-]+', '', words[-1]['text'])
    m = re.match(r'^([XxCc%KkÄ*]?)[\s.]*(\d{2,3})$', tail)
    if m and m.group(1):
        return ('C' if m.group(1) in 'Cc' else 'X'), int(m.group(2)), words[:-1]
    if m and len(words) > 1:
        prev = re.sub(r'[^A-Za-z%*]', '', words[-2]['text'])
        if prev in ('X', 'x', 'C', 'c', '%', '*', 'K', 'k') or prev == '':
            return ('C' if prev in ('C', 'c') else 'X'), int(m.group(2)), words[:-2]
    m = re.match(r'^[.\s·]*([XxCc])(\d{2,3})', words[-1]['text'].split('...')[-1].strip())
    if m:
        return ('C' if m.group(1) in 'Cc' else 'X'), int(m.group(2)), words[:-1]
    return None, None, words


def fix_value(v):
    """OCR often turns 25 into 28 or 285; values on cards are multiples of 5."""
    if v is None:
        return None
    if v > 99:
        v = int(str(v)[:2])
    if v % 5:
        v = v - (v % 5) if v % 5 < 3 else v + (5 - v % 5)
    return v


def parse_line(line, panel_arr, with_value=True):
    """Parse one OCR line into a hand, or return None. Returns dict(alts, kind, value, note).
    With with_value=False the line is only the tiles (the values are read separately)."""
    words = line['words']
    if not words:
        return None
    heights = sorted(w['h'] for w in words)
    big = heights[-1] * 0.7
    if with_value:
        kind, value, rest = parse_value(words)
        if kind is None:
            return None
    else:
        kind, value, rest = 'X', 25, words
    main, note_words, in_note = [], [], False
    for w in rest:
        t = w['text']
        small = w['h'] < big
        if not in_note and (t.startswith('(') or (small and re.search(r'[a-z]{3,}', t))):
            in_note = True
        if in_note:
            note_words.append(t)
        elif re.fullmatch(r'[.\s·:_]+', t):
            continue
        else:
            main.append(w)
    # split the main words into alternatives at "-or-"
    alts, cur = [], []
    for w in main:
        pieces = OR_RE.split(w['text'])
        seps = len(pieces) - 1
        if seps == 0 and re.fullmatch(r'-+[oO0]?[rR]?-*', w['text']):
            alts.append(cur); cur = []; continue
        n = len(w['text'])
        pos = 0
        for i, piece in enumerate(pieces):
            if piece:
                frac0 = pos / max(1, n)
                frac1 = (pos + len(piece)) / max(1, n)
                cur.append(dict(text=piece, x=w['x'] + w['w'] * frac0, y=w['y'],
                                w=max(2, w['w'] * (frac1 - frac0)), h=w['h'], col=w.get('col')))
            pos += len(piece) + 3
            if i < seps:
                alts.append(cur); cur = []
    alts.append(cur)
    alts = [a for a in alts if a]
    if not alts:
        return None
    hands = []
    for alt in alts:
        toks = []
        for w in alt:
            t = tidy(w['text'])
            if not t:
                continue
            col = None
            if re.search(r'[0-9D]', t):
                # colour over the part of the word that is not flowers or winds
                idx = [i for i, ch in enumerate(t) if ch in '0123456789D']
                n = len(t)
                x0 = w['x'] + w['w'] * idx[0] / n
                x1 = w['x'] + w['w'] * (idx[-1] + 1) / n
                col = w.get('col') or colour_of(panel_arr, x0, w['y'], x1 - x0, w['h'])
            toks.append((t, col))
        hands.append(toks)
    return dict(alts=hands, kind=kind, value=value, note=' '.join(note_words))


def tiles_in(token):
    return len(token)


def build_alt(toks):
    """Name suits a, b, c by first appearance of each ink colour; return the card text or None."""
    order, out = [], []
    for t, col in toks:
        tag = ''
        if col is not None and not re.fullmatch(r'0+', t) and re.search(r'[1-9D]', t):
            if col not in order:
                order.append(col)
            if len(order) > 3:
                return None
            tag = 'abc'[order.index(col)]
        out.append(t + tag)
    return ' '.join(out)


def valid(hand, with_value=True):
    """A hand the game will accept: sensible value, and 14 tiles in every alternative."""
    if hand is None or hand['kind'] not in 'XC':
        return False
    v = hand['value']
    if with_value and (v is None or v % 5 or not 20 <= v <= 100):
        return False
    for toks in hand['alts']:
        if sum(tiles_in(t) for t, _ in toks) != 14 or build_alt(toks) is None:
            return False
    return True


def shift_for(note, text):
    """Whether the hand may shift up and down the numbers, from its small print."""
    n = note.lower().replace(' ', '')
    if not re.search(r'[1-9]', text):
        return ''
    if 'thesenos' in n or 'thesenumbers' in n:
        return ''
    if re.search(r'like(odd|even)|(odd|even)(nos|num)', n):
        return 'shift2'
    if re.search(r'consec|likeno|likenum|anyrun|anyno|anynum', n):
        return 'shift'
    return ''


# ----------------------------------------------------------------- headings

def heading_of(line):
    """The section name if this OCR line is a heading, else None."""
    texts = [w['text'] for w in line['words']]
    joined = ' '.join(texts)
    if re.search(r'copyright|^note', joined, re.I):
        return None
    texts = [t for t in texts if not re.fullmatch(r'VALUES?', t, re.I)]
    if not texts or len(texts) > 5:
        return None
    digits = [t for t in texts if re.fullmatch(r'\d{3,5}', t)]
    if digits and len(texts) <= 3:
        return max(digits, key=len)
    alpha = [t for t in texts if re.fullmatch(r'[A-Z&\-]{2,}', t)]
    if alpha and len(alpha) >= len(texts) - 1:
        name = ' '.join(alpha).title()
        name = re.sub(r'\s*-\s*', ' & ', name)
        name = re.sub(r'\bAnd\b', '&', name)
        return name.replace('&  &', '&')
    return None


# -------------------------------------------------------------------- main

WIDTH = int(os.environ.get('CARD_WIDTH', 1000))


def main():
    ap = argparse.ArgumentParser(description='Turn a photo of a card into a .card file (a first draft to proofread).')
    ap.add_argument('files', nargs='+', metavar='PHOTO',
                    help='three photos, one per panel, left to right, then the .card file to write; '
                         'or one photo of the whole card, then the .card file')
    ap.add_argument('--panels', metavar='DIR', help='also save the straightened panels here, to see what it saw')
    ap.add_argument('--year', default='', help='a note for the top of the file, e.g. 2026')
    args = ap.parse_args()
    if len(args.files) not in (2, 4):
        ap.error('give three panel photos and the output file, or one photo of the whole card and the output file')
    args.output, photos = args.files[-1], args.files[:-1]

    if not shutil.which('tesseract'):
        sys.exit('tesseract is not installed (Arch: sudo pacman -S tesseract tesseract-data-eng).')
    ims = [ImageOps.exif_transpose(Image.open(f)).convert('RGB') for f in photos]
    if len(ims) == 1:
        im, angle = straighten(ims[0])
        box = card_box(im)
        pans = panels(im, box)
        print(f'Straightened the photo by {angle:+.1f} degrees; card found at {box}.')
    else:
        pans = []
        for f, im in zip(photos, ims):
            p, deg, angle = prepare_photo(im)
            print(f'{os.path.basename(f)}: turned {deg} degrees, levelled by {angle:+.1f}.')
            pans.append(p)
    # read every panel at about the same size, whatever the camera
    pans = [p.resize((WIDTH, round(p.height * WIDTH / p.width)), Image.LANCZOS) for p in pans]
    if args.panels:
        os.makedirs(args.panels, exist_ok=True)
        for i, p in enumerate(pans):
            p.save(os.path.join(args.panels, f'panel{i + 1}.png'))

    readings_spec = [(1.0, 'min'), (1.0, 'gray'), (0.8, 'min'), (1.3, 'min'), (0.65, 'min'), (1.6, 'min'),
                     (1.15, 'min'), (0.9, 'gray'), (1.3, 'gray'), (2.0, 'min')]
    out = ['# Made from a photo of a card by tools/card_from_image.py: proofread it against the card.',
           '# Lines marked FIX ME could not be read; repair them and take off the leading "# FIX ME:".']
    if args.year:
        out.append(f'# Card year: {args.year}')
    n_ok = n_bad = n_check = 0
    bad = []
    for pi, panel in enumerate(pans):
        print(f'Reading panel {pi + 1} of 3 ...', flush=True)
        arr = np.asarray(panel)
        reads = [reading(panel, s, k) for s, k in readings_spec]
        # group the lines of all the readings into rows by height on the panel
        every = sorted((l for rd in reads for l in rd), key=lambda l: l['y'])
        ys = [l['y'] for l in reads[0]]
        pitch = float(np.median(np.diff(ys))) if len(ys) > 2 else 40.0   # the usual distance between rows
        rows = []
        for l in every:
            if rows and l['y'] - rows[-1]['y'] < 0.45 * pitch:
                rows[-1]['lines'].append(l)
                rows[-1]['y'] = sum(x['y'] for x in rows[-1]['lines']) / len(rows[-1]['lines'])
            else:
                rows.append(dict(y=l['y'], lines=[l]))
        for row in rows:
            # a hand: every reading of this row that makes sense votes for what it says
            votes, first = {}, None
            for cand in row['lines']:
                h = parse_line(cand, arr)
                if h and first is None:
                    first = (h, cand)
                if valid(h):
                    key = (h['kind'], h['value'], tuple(build_alt(a) for a in h['alts']))
                    votes.setdefault(key, [h, 0])[1] += 1
            chosen, support = None, 0
            if votes:
                chosen, support = max(votes.values(), key=lambda v: v[1])
            title = None
            for cand in row['lines']:
                title = heading_of(cand)
                if title:
                    break
            if chosen:
                if support < 2 or (len(votes) > 1 and support < 0.6 * sum(v[1] for v in votes.values())):
                    out.append('# CHECK the next line: the readings disagreed about it')
                    n_check += 1
                note = chosen['note']
                for alt in chosen['alts']:
                    text = build_alt(alt)
                    sh = shift_for(note, text)
                    out.append(f"{chosen['kind']} {chosen['value']:<3d} {text}" + (f'  {sh}' if sh else ''))
                    n_ok += 1
            elif title:
                out.append('')
                out.append(f'[{title}]')
            elif first:
                h, cand = first
                guess = ' | '.join(build_alt(a) or ' '.join(t for t, _ in a) for a in h['alts'])
                out.append(f"# FIX ME: {h['kind']} {fix_value(h['value'])}  {guess}   (from OCR: {' '.join(w['text'] for w in cand['words'])})")
                bad.append(guess)
                n_bad += 1
    with open(args.output, 'w') as f:
        f.write('\n'.join(out) + '\n')
    print(f'Wrote {args.output}: {n_ok} hands, {n_check} marked CHECK (the readings disagreed), {n_bad} lines to fix by hand.')
    if n_bad:
        print('Search the file for "FIX ME", compare with the card, and repair those lines.')
    print('Then check the rest against the card too: OCR can swap a 3 for an 8 and still make 14 tiles.')


if __name__ == '__main__':
    main()
