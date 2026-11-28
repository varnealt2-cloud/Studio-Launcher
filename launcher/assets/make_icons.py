"""Draws the three app icons (launcher, ComfyUI, Prompt Studio) as multi-size .ico files,
plus a raw 64x64 RGBA copy of the launcher icon that the window title bar uses."""
import os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
S = 1024                      # draw big, shrink down = smooth edges
MINT, AMBER, WHITE = (61, 220, 151), (245, 184, 75), (236, 239, 244)


def base():
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    grad = Image.new("RGBA", (S, S))
    gd = ImageDraw.Draw(grad)
    for y in range(S):                       # soft top-to-bottom charcoal gradient
        t = y / S
        gd.line([(0, y), (S, y)], fill=(int(36 - 14 * t), int(40 - 15 * t), int(52 - 18 * t), 255))
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([40, 40, S - 40, S - 40], radius=230, fill=255)
    im.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([40, 40, S - 40, S - 40], radius=230, outline=(255, 255, 255, 34), width=10)
    return im, d


def glow(im, draw_fn, color, blur=40, alpha=110):
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(layer), color + (alpha,))
    im.alpha_composite(layer.filter(ImageFilter.GaussianBlur(blur)))


def launcher():
    im, _ = base()
    def pills(d, c=None, knobs=True):
        for i, (y, col, on) in enumerate([(300, MINT, True), (560, AMBER, True)]):
            d.rounded_rectangle([230, y, 794, y + 170], radius=85, fill=c or col + (255,))
            if knobs and c is None:
                d.ellipse([794 - 150, y + 20, 794 - 20, y + 150], fill=WHITE + (255,))
    glow(im, lambda d, c: pills(d, c), MINT, 50, 70)
    pills(ImageDraw.Draw(im))
    return im


def comfy():
    im, _ = base()
    a, b = (190, 250, 470, 560), (560, 470, 840, 780)            # two node cards
    p1, p2 = (470, 470), (560, 650)                               # output port -> input port
    wire = []
    for i in range(41):                                           # S-curve wire between the ports
        t = i / 40
        x = (1 - t) ** 3 * p1[0] + 3 * (1 - t) ** 2 * t * (p1[0] + 150) + 3 * (1 - t) * t * t * (p2[0] - 150) + t ** 3 * p2[0]
        y = (1 - t) ** 3 * p1[1] + 3 * (1 - t) ** 2 * t * p1[1] + 3 * (1 - t) * t * t * p2[1] + t ** 3 * p2[1]
        wire.append((x, y))
    def g(d, c=None):
        d.line(wire, fill=c or MINT + (255,), width=34, joint="curve")
        for r in (a, b):
            d.rounded_rectangle(r, radius=56, fill=c or (236, 239, 244, 255))
    glow(im, g, MINT, 50, 80)
    d = ImageDraw.Draw(im)
    g(d)
    for r in (a, b):                                              # mint header strip + two "rows"
        d.rounded_rectangle([r[0], r[1], r[2], r[1] + 92], radius=56, fill=MINT + (255,))
        d.rectangle([r[0], r[1] + 56, r[2], r[1] + 92], fill=MINT + (255,))
        for k in range(2):
            y = r[1] + 140 + k * 70
            d.rounded_rectangle([r[0] + 50, y, r[2] - 70 - k * 60, y + 30], radius=15, fill=(150, 158, 175, 255))
    for (x, y) in (p1, p2):
        d.ellipse([x - 40, y - 40, x + 40, y + 40], fill=MINT + (255,), outline=(24, 27, 35, 255), width=14)
    return im


def studio():
    im, _ = base()
    def g(d, c=None):
        for y, w in [(330, 470), (480, 560), (630, 360)]:
            d.rounded_rectangle([230, y, 230 + w, y + 74], radius=37, fill=c or WHITE + (235,))
        cx, cy, r = 700, 660, 120                       # four-point sparkle
        star = [(cx, cy - r), (cx + 28, cy - 28), (cx + r, cy), (cx + 28, cy + 28), (cx, cy + r), (cx - 28, cy + 28), (cx - r, cy), (cx - 28, cy - 28)]
        d.polygon(star, fill=c or AMBER + (255,))
    glow(im, g, AMBER, 50, 80)
    g(ImageDraw.Draw(im))
    return im


SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
for name, fn in [("launcher", launcher), ("comfyui", comfy), ("promptstudio", studio)]:
    big = fn()
    big.resize((256, 256), Image.LANCZOS).save(os.path.join(HERE, name + ".ico"), sizes=SIZES)
    big.resize((256, 256), Image.LANCZOS).save(os.path.join(HERE, name + ".png"))
    if name == "launcher":
        with open(os.path.join(HERE, "icon64.rgba"), "wb") as f:
            f.write(big.resize((64, 64), Image.LANCZOS).tobytes())
print("icons ok")
