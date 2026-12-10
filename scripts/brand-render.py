"""Собирает иконки сайта и картинку превью ссылок из исходников в brand/.

Рисует headless Chrome (или Edge) — он же показывает SVG в браузере, так что PNG совпадают с тем,
что видит посетитель; уменьшает Pillow. Ничего не скачивает.

    python scripts/brand-render.py            # public/icon.svg, public/icons/*.png, public/og.png
    python scripts/brand-render.py --preview <папка>   # ещё и листы-превью вариантов знака

Знак меняется в brand/mark-vizir.svg (+ brand/icon-maskable.svg и brand/icon-apple.svg — те же
фигуры на квадрате без скруглений), превью ссылок — brand/og.svg.
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / 'brand'
PUBLIC = ROOT / 'public'

CHROMES = [
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]


def chrome() -> str:
    for c in [os.environ.get('CHROME', '')] + CHROMES:
        if c and Path(c).exists():
            return c
    sys.exit('Не нашёл Chrome/Edge — укажите путь в переменной CHROME')


def shot(html: str, w: int, h: int, out: Path, wait_ms: int = 0) -> None:
    """Снимок HTML-страницы w×h с прозрачным фоном; wait_ms — дать догрузиться шрифтам."""
    with tempfile.TemporaryDirectory() as tmp:
        page = Path(tmp) / 'page.html'
        page.write_text(html, encoding='utf-8')
        subprocess.run([
            chrome(), '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
            f'--user-data-dir={Path(tmp) / "profile"}', '--force-device-scale-factor=1',
            '--default-background-color=00000000', '--allow-file-access-from-files',
            f'--window-size={w},{h}', f'--screenshot={out}',
            *([f'--virtual-time-budget={wait_ms}'] if wait_ms else []), page.as_uri(),
        ], check=True, capture_output=True, timeout=60)
    with Image.open(out) as im:
        if im.size != (w, h):
            raise SystemExit(f'{out.name}: Chrome отдал {im.size}, ждали {(w, h)}')


def svg_page(svg: Path, size: int) -> str:
    return (f'<!doctype html><html><body style="margin:0;background:transparent">'
            f'<img src="{svg.as_uri()}" width="{size}" height="{size}" style="display:block"></body></html>')


def raster(svg: Path, sizes: dict[int, Path]) -> None:
    """SVG → PNG нужных размеров: рисуем 1024 и уменьшаем (окно Chrome уже ~500 px не бывает)."""
    with tempfile.TemporaryDirectory() as tmp:
        big = Path(tmp) / 'big.png'
        shot(svg_page(svg, 1024), 1024, 1024, big)
        with Image.open(big) as im:
            im = im.convert('RGBA')
            for size, out in sizes.items():
                out.parent.mkdir(parents=True, exist_ok=True)
                im.resize((size, size), Image.LANCZOS).save(out, optimize=True)
                print('  ', out.relative_to(ROOT) if out.is_relative_to(ROOT) else out)


def flatten(png: Path, bg: str) -> None:
    """Без прозрачности (apple-touch-icon iOS заливает чёрным)."""
    with Image.open(png) as im:
        base = Image.new('RGB', im.size, bg)
        base.paste(im, mask=im.convert('RGBA').split()[3])
    base.save(png, optimize=True)


def oswald_css() -> str:
    """<link> на Oswald 500/600 (кириллица + латиница) из node_modules; без пакета — системный запасной шрифт"""
    d = Path(os.environ.get('OSWALD_DIR') or ROOT / 'node_modules' / '@fontsource' / 'oswald')
    files = [d / f'{s}-{w}.css' for w in (500, 600) for s in ('cyrillic', 'latin')]
    if not all(f.exists() for f in files):
        print('   ! нет @fontsource/oswald — og.png будет запасным шрифтом (npm install или OSWALD_DIR)')
        return ''
    return ''.join(f'<link rel="stylesheet" href="{f.as_uri()}">' for f in files)


def build() -> None:
    print('Иконки:')
    shutil.copyfile(BRAND / 'mark-vizir.svg', PUBLIC / 'icon.svg')
    print('   public/icon.svg')
    icons = PUBLIC / 'icons'
    raster(BRAND / 'mark-vizir.svg', {192: icons / 'icon-192.png', 512: icons / 'icon-512.png'})
    raster(BRAND / 'icon-maskable.svg', {512: icons / 'icon-maskable-512.png'})
    raster(BRAND / 'icon-apple.svg', {180: icons / 'apple-touch-icon.png'})
    flatten(icons / 'apple-touch-icon.png', '#1a1d15')
    print('Превью ссылок:')
    og = PUBLIC / 'og.png'
    # SVG встраиваем в страницу (а не <img>): так ему доступен Oswald, подключённый из @fontsource
    fonts = oswald_css()
    svg = (BRAND / 'og.svg').read_text(encoding='utf-8')
    shot(f'<!doctype html><html><head><meta charset="utf-8">{fonts}</head>'
         f'<body style="margin:0">{svg}</body></html>', 1200, 630, og, wait_ms=4000)
    flatten(og, '#12140f')
    # Зерно плохо жмётся: палитра 256 цветов — файл в разы меньше (мессенджеры не любят превью > ~300 КБ)
    with Image.open(og) as im:
        q = im.convert('RGB').quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    q.save(og, optimize=True)
    print(f'   public/og.png ({og.stat().st_size // 1024} КБ)')


def preview(out_dir: Path) -> None:
    """Лист «знак в разных размерах и на разных фонах» по каждому варианту + превью OG."""
    out_dir.mkdir(parents=True, exist_ok=True)
    themes = {'olive': '#11130e', 'multicam-black': '#0b0b0b', 'metal': '#121518',
              'telnyashka': '#0d1626', 'gear': '#15120e'}
    for svg in sorted(p for p in BRAND.glob('mark-*.svg') if not p.stem.endswith('-mono')):
        uri = svg.as_uri()
        sizes = ''.join(f'<div class="s"><img src="{uri}" width="{s}" height="{s}"><i>{s}</i></div>'
                        for s in (16, 24, 32, 48, 64, 128))
        bars = ''.join(
            f'<div class="bar" style="background:{c}"><img src="{uri}" width="26" height="26">'
            f'<b>Tarkov Hub</b><i>{t}</i></div>' for t, c in themes.items())
        html = f'''<!doctype html><html><head><meta charset="utf-8"><style>
body{{margin:0;background:#0e100c;color:#d8d3b8;font:14px "Segoe UI",sans-serif;padding:28px;box-sizing:border-box}}
h1{{font:600 22px Bahnschrift,sans-serif;letter-spacing:.06em;margin:0 0 18px;text-transform:uppercase}}
.row{{display:flex;gap:28px;align-items:flex-end}} .s{{display:flex;flex-direction:column;align-items:center;gap:6px}}
.s i,.bar i{{font-style:normal;color:#8d917c;font-size:12px}}
.light{{background:#e9e6da;padding:14px;border-radius:8px;display:flex;gap:18px;align-items:center}}
.bar{{display:flex;align-items:center;gap:8px;padding:9px 14px;border-radius:8px;margin-top:8px;width:420px}}
.bar b{{color:#e5e0c4;font-weight:700}} .bar i{{margin-left:auto}}
.big{{position:absolute;right:28px;top:28px}}</style></head><body>
<h1>{svg.stem}</h1><div class="row">{sizes}<div class="light"><img src="{uri}" width="16"><img src="{uri}" width="32">
<img src="{uri}" width="64"></div></div>{bars}<img class="big" src="{uri}" width="380" height="380"></body></html>'''
        out = out_dir / f'{svg.stem}.png'
        shot(html, 1000, 640, out)
        print('  ', out)
    shutil.copyfile(PUBLIC / 'og.png', out_dir / 'og.png')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--preview', type=Path, help='папка для листов-превью вариантов знака')
    ap.add_argument('--only-preview', action='store_true', help='не пересобирать public/')
    a = ap.parse_args()
    if not a.only_preview:
        build()
    if a.preview:
        preview(a.preview)
