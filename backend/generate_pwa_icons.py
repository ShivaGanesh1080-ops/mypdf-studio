import os
import pymupdf
from PIL import Image

PUBLIC = os.path.abspath(os.path.join(os.path.dirname(__file__), '../frontend/public'))

# Shared 28x34 nib-sheet geometry centered cleanly on square tiles.
SHEET_PATH = (
    'M0 4A4 4 0 0 1 4 0h13.5L28 10.5v7'
    'C28 23.7 23 29.5 14.85 33.8V20.46a2.6 2.6 0 1 0-1.7 0V33.8'
    'C5 29.5 0 23.7 0 17.5Z'
)
FOLD_PATH = 'M17.5 0L28 10.5H20a2.5 2.5 0 0 1-2.5-2.5Z'


def make_tile_svg(bg_rx: int, scale: float) -> str:
    # Center 28x34 mark inside 64x64 viewBox
    tx = 32 - 14 * scale
    ty = 32 - 17 * scale
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
        f'<rect width="64" height="64" rx="{bg_rx}" fill="#e5141b"/>'
        f'<g transform="translate({tx:.3f},{ty:.3f}) scale({scale:.4f})">'
        f'<path d="{SHEET_PATH}" fill="#ffffff"/>'
        f'<path d="{FOLD_PATH}" fill="#ffb3ae"/>'
        '</g>'
        '</svg>'
    )


def render_svg_png(svg_str: str, size: int, out_path: str, rgb_only: bool = False) -> Image.Image:
    doc = pymupdf.open(stream=svg_str.encode('utf-8'), filetype='svg')
    page = doc[0]
    factor = size / page.rect.width
    pix = page.get_pixmap(matrix=pymupdf.Matrix(factor, factor), alpha=not rgb_only)
    mode = 'RGB' if rgb_only else 'RGBA'
    img = Image.frombytes(mode, [pix.width, pix.height], pix.samples)
    img.save(out_path, optimize=True)
    return img


# 1. Rounded app tile SVG (tab favicon & PWA vectors)
favicon_svg = make_tile_svg(bg_rx=14, scale=1.35)
with open(os.path.join(PUBLIC, 'favicon.svg'), 'w', encoding='utf-8') as f:
    f.write(favicon_svg)

# 2. Standard PWA / favicon PNGs & ICO
icon512 = render_svg_png(favicon_svg, 512, os.path.join(PUBLIC, 'icon-512.png'), rgb_only=False)
render_svg_png(favicon_svg, 192, os.path.join(PUBLIC, 'icon-192.png'), rgb_only=False)
render_svg_png(favicon_svg, 32, os.path.join(PUBLIC, 'favicon-32x32.png'), rgb_only=False)
icon512.save(os.path.join(PUBLIC, 'favicon.ico'), format='ICO', sizes=[(16, 16), (32, 32), (48, 48)])

# 3. Apple touch icon (180x180 opaque RGB, iOS rounds corners itself)
apple_svg = make_tile_svg(bg_rx=0, scale=1.32)
render_svg_png(apple_svg, 180, os.path.join(PUBLIC, 'apple-touch-icon.png'), rgb_only=True)

# 4. Maskable PWA icon (512x512 opaque RGB with mark safely inside 70% zone)
maskable_svg = make_tile_svg(bg_rx=0, scale=1.08)
render_svg_png(maskable_svg, 512, os.path.join(PUBLIC, 'icon-maskable.png'), rgb_only=True)

# 5. Update top-left header logo on social OpenGraph banner og.png (x=53..80, y=18..51 -> 28x34 on #e5141b)
og_path = os.path.join(PUBLIC, 'og.png')
if os.path.exists(og_path):
    mark_svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 34">'
        f'<path d="{SHEET_PATH}" fill="#ffffff"/>'
        f'<path d="{FOLD_PATH}" fill="#ffb3ae"/>'
        '</svg>'
    )
    doc = pymupdf.open(stream=mark_svg.encode('utf-8'), filetype='svg')
    # Rasterize at 4x (112x136) then downsample cleanly with LANCZOS for crisp anti-aliasing
    pix = doc[0].get_pixmap(matrix=pymupdf.Matrix(4, 4), alpha=True)
    mark_hi = Image.frombytes('RGBA', [pix.width, pix.height], pix.samples)
    mark_28 = mark_hi.resize((28, 34), Image.Resampling.LANCZOS)

    og = Image.open(og_path).convert('RGB')
    # Fill existing mark slot (x=52..83, y=17..53) with exact #e5141b background
    og.paste((229, 20, 27), (51, 16, 84, 54))
    og.paste(mark_28, (53, 18), mark_28)
    og.save(og_path, optimize=True)

print('SUCCESS: Regenerated Pen-Nib logo across SVG, PNG, ICO, maskable, Apple Touch, and og.png')
