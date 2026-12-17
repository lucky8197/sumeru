import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

S = 512

def star_points(cx, cy, R, inner_ratio, n=4, rot=-math.pi / 2):
    pts = []
    for i in range(n * 2):
        ang = rot + i * math.pi / n
        r = R if i % 2 == 0 else R * inner_ratio
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    return pts

def render():
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    bg = Image.new('RGBA', (S, S))
    px = bg.load()
    for y in range(S):
        for x in range(S):
            t = (x + y) / (2 * S)
            px[x, y] = (int(13 + 9 * t), int(21 + 16 * t), int(37 + 40 * t), 255)
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.23), fill=255)
    img.paste(bg, (0, 0), mask)
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([S * 0.14, S * 0.12, S * 0.86, S * 0.84], fill=(36, 132, 224, 130))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.14))
    glow.putalpha(Image.composite(glow.getchannel('A'), Image.new('L', (S, S), 0), mask))
    img = Image.alpha_composite(img, glow)
    d = ImageDraw.Draw(img)
    cx, cy = S * 0.48, S * 0.5
    d.polygon(star_points(cx, cy, S * 0.35, 0.25), fill=(236, 248, 255, 255))
    d.polygon(star_points(cx, cy, S * 0.25, 0.27), fill=(128, 216, 255, 255))
    d.polygon(star_points(cx, cy, S * 0.15, 0.30), fill=(255, 255, 255, 240))
    # 右上角伴星点缀
    sx, sy = S * 0.755, S * 0.245
    d.polygon(star_points(sx, sy, S * 0.085, 0.30), fill=(255, 226, 150, 245))
    d.polygon(star_points(sx, sy, S * 0.045, 0.34), fill=(255, 255, 255, 250))
    dot = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(dot).ellipse([cx - S * 0.095, cy - S * 0.095, cx + S * 0.095, cy + S * 0.095], fill=(255, 255, 255, 210))
    dot = dot.filter(ImageFilter.GaussianBlur(S * 0.035))
    return Image.alpha_composite(img, dot)

def main():
    master = render()
    icons_dir = Path(__file__).resolve().parent.parent / 'src-tauri' / 'icons'
    icons_dir.mkdir(parents=True, exist_ok=True)
    sizes = [16, 24, 32, 48, 64, 128, 256]
    master.resize((256, 256), Image.LANCZOS).save(icons_dir / 'icon.ico', format='ICO', sizes=[(s, s) for s in sizes])
    print('wrote', icons_dir / 'icon.ico')

if __name__ == '__main__':
    main()
