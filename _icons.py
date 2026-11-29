"""Íconos de Central Zuma · Python + Pillow.
Genera: icon-192.png · icon-512.png · icon-maskable-512.png
        apple-touch-icon.png · favicon-32.png
"""
from PIL import Image, ImageDraw, ImageFont
import os

BRAND = (37, 99, 235, 255)
DARK = (13, 13, 16, 255)
WHITE = (255, 255, 255, 255)


def font(size):
    for path in [r"C:\Windows\Fonts\seguibl.ttf", r"C:\Windows\Fonts\arialbd.ttf",
                 r"C:\Windows\Fonts\segoeuib.ttf", r"C:\Windows\Fonts\arial.ttf"]:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def icon(size, bg=BRAND, fg=WHITE, text="CZ"):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=bg)
    f = font(int(size * 0.36))
    bbox = d.textbbox((0, 0), text, font=f)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text(((size - w) / 2 - bbox[0], (size - h) / 2 - bbox[1]), text, font=f, fill=fg)
    return img


if __name__ == "__main__":
    icon(192).save("icon-192.png")
    icon(512).save("icon-512.png")
    icon(180).save("apple-touch-icon.png")
    icon(32).save("favicon-32.png")
    icon(512, bg=DARK).save("icon-maskable-512.png")
    for n in ["icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon-32.png", "icon-maskable-512.png"]:
        print(n, os.path.getsize(n), "bytes")
