"""PWA simgelerini üretir (public/favicon.svg ile aynı çizim). Çalıştırma: python3 scripts/make-icons.py"""
from PIL import Image, ImageDraw

INK, PAPER, ACCENT = "#17171B", "#F7F6F3", "#7AA2FF"
BARS = [(128, 280, 192, 384, PAPER), (224, 208, 288, 384, PAPER), (320, 128, 384, 384, ACCENT)]

def draw(size, name, scale=1.0, rounded=True):
    s = size * 4
    k = s / 512
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(112 * k) if rounded else 0, fill=INK)
    t = lambda v: (256 + (v - 256) * scale) * k
    for x0, y0, x1, y1, color in BARS:
        d.rounded_rectangle([t(x0), t(y0), t(x1), t(y1)], radius=10 * scale * k, fill=color)
    img.resize((size, size), Image.LANCZOS).save(f"public/{name}")

draw(192, "pwa-192.png")
draw(512, "pwa-512.png")
draw(512, "pwa-maskable-512.png", scale=0.76, rounded=False)
draw(180, "apple-touch-icon.png", rounded=False)
