"""Local-only index and full pages for comparing an exam with its references."""
from pathlib import Path
from tempfile import TemporaryDirectory
from argparse import ArgumentParser
from subprocess import run
import re

parser = ArgumentParser(description=__doc__)
parser.add_argument('exam')
parser.add_argument('kind', choices=['notes', 'transcript'])
parser.add_argument('pages', type=int, nargs='*', help='One-based PDF pages. Omit for an index.')
args = parser.parse_args()
if not re.fullmatch(r'20\d\d-(07|12)', args.exam):
    parser.error('Invalid exam')
folder = Path(__file__).resolve().parents[1] / 'papers-local' / args.exam
pdf = folder / (args.kind + '.pdf')
if not pdf.is_file():
    parser.error('No reference PDF here. Check the original pages and short note.')
out = folder / '.review'
out.mkdir(mode=0o700, exist_ok=True)
info = run(['pdfinfo', str(pdf)], capture_output=True, check=True, text=True).stdout
count = int(re.search(r'^Pages:\s*(\d+)', info, re.M)[1])


def render(first, last, width, base):
    run(['pdftoppm', '-f', str(first), '-l', str(last), '-scale-to', str(width),
         '-png', str(pdf), str(base)], check=True)


if args.pages:
    if not all(1 <= p <= count for p in args.pages):
        parser.error(f'Page outside 1–{count}')
    for p in args.pages:
        target = out / f'{args.kind}-{p}.png'
        if not target.exists() or target.stat().st_mtime < pdf.stat().st_mtime:
            with TemporaryDirectory(dir=out) as tmp:
                render(p, p, 1900, Path(tmp) / 'page')
                next(Path(tmp).glob('page-*.png')).replace(target)
        print(target)
else:
    from PIL import Image, ImageDraw
    with TemporaryDirectory(dir=out) as tmp:
        render(1, count, 460, Path(tmp) / 'page')
        rendered = sorted(Path(tmp).glob('page-*.png'), key=lambda p: int(p.stem.split('-')[-1]))
        for start in range(0, count, 12):
            batch = rendered[start:start+12]
            contact = Image.new('RGB', (4*350, ((len(batch)+3)//4)*496), 'white')
            draw = ImageDraw.Draw(contact)
            for i, src in enumerate(batch):
                with Image.open(src) as im:
                    im.thumbnail((348, 460))
                    x, y = i % 4 * 350, i // 4 * 496
                    draw.text((x+8, y+4), f'PDF {start+i+1}', fill='black', font_size=18)
                    contact.paste(im, (x, y+26))
            target = out / f'{args.kind}-index-{start//12+1}.png'
            contact.save(target)
            print(target)
