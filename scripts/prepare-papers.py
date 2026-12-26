"""Build local-only practice material from matching copies of the learner's PDFs and audio."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
SOURCES = json.loads((ROOT / 'scripts/sources.json').read_text())
OUTPUT = ROOT / 'papers-local'


def find_files(folder, entries):
    sizes = {spec[0] for data in entries.values() for spec in data.values() if isinstance(spec, list)}
    found = {}
    for directory, _, names in os.walk(folder):
        for name in names:
            path = Path(directory) / name
            if (path.suffix.lower() not in {'.pdf', '.mp3', '.mp4'} or
                    path.is_symlink() or path.stat().st_size not in sizes):
                continue
            with path.open('rb') as source:
                digest = hashlib.file_digest(source, 'sha256').hexdigest()
            found[digest] = path
    return found


def build(date, config, files, folder):
    def source(kind):
        return files[config[kind][1]]

    with pymupdf.open(source('paper')) as pdf:
        for number in range(config['first'], config['last'] + 1):
            page = pdf[number - 1]
            scale = 1600 / page.rect.width
            # Suppress handwritten answer annotations. Keep diagrams, ruby and original line breaks.
            pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), annots=False,
                                  colorspace=pymupdf.csGRAY)
            pix.save(folder / f'{number}.png')
    for kind in ('notes', 'transcript'):
        if kind in config:
            shutil.copyfile(source(kind), folder / f'{kind}.pdf')
    if 'audio' in config:
        subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-i', str(source('audio')),
                        '-map', '0:a:0', '-map_metadata', '-1', '-vn', '-ac', '1', '-ar', '32000',
                        '-b:a', '64k', str(folder / 'listening.mp3')], check=True)
    print(f'{date}  ·  {config["last"] - config["first"] + 1} 页', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    args = parser.parse_args()
    if not args.folder.is_dir() or not shutil.which('ffmpeg'):
        parser.error('请指定原始资料目录，确认已安装 ffmpeg。')
    OUTPUT.mkdir(exist_ok=True)
    pending = {date: data for date, data in SOURCES.items() if not (OUTPUT / date).exists()}
    files = find_files(args.folder, pending)
    for date, data in pending.items():
        missing = [k for k, v in data.items() if isinstance(v, list) and v[1] not in files]
        if missing:
            print(f'{date}  ·  跳过，缺少匹配文件 {", ".join(missing)}')
            continue
        with TemporaryDirectory(dir=OUTPUT) as temp:
            staging = Path(temp) / date
            staging.mkdir()
            build(date, data, files, staging)
            staging.rename(OUTPUT / date)


if __name__ == '__main__':
    main()
