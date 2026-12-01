"""Annotate the panel screenshots: blue = added by the extension, grey = YouTube's own.
Boxes and legend come from one list, so the numbers always match."""
import json
from PIL import Image, ImageDraw, ImageFont

FONT = "C:/Windows/Fonts/segoeui.ttf"
FONT_B = "C:/Windows/Fonts/seguisb.ttf"

BLUE = (62, 166, 255)
GREY = (156, 162, 168)
BG = (24, 24, 24)
TEXT = (240, 240, 240)
MUTED = (172, 178, 184)


def font(size, bold=False):
    try:
        return ImageFont.truetype(FONT_B if bold else FONT, size)
    except OSError:
        return ImageFont.load_default()


def draw_badge(draw, xy, number, colour):
    x, y = xy
    r = 13
    draw.ellipse([x - r, y - r, x + r, y + r], fill=colour, outline=(10, 10, 10), width=1)
    f = font(15, True)
    label = str(number)
    w = draw.textlength(label, font=f)
    draw.text((x - w / 2, y - 9), label, font=f, fill=(8, 8, 8))


def annotate(src, entries, out, note):
    img = Image.open(src).convert("RGB")
    W, H = img.size
    header, row_h = 46, 25
    footer = 22 + row_h * len(entries) + 28
    canvas = Image.new("RGB", (W, H + header + footer), BG)
    canvas.paste(img, (0, header))
    draw = ImageDraw.Draw(canvas)

    draw.rectangle([0, 0, W, header - 1], fill=(16, 16, 16))
    draw.text((18, 12), "Which panels does the extension own?", font=font(19, True), fill=TEXT)

    for entry in entries:
        x, y = entry["rect"][0], entry["rect"][1] + header
        w, h = entry["rect"][2], entry["rect"][3]
        if y >= H + header:
            continue
        w = max(8, min(w, W - x - 3))
        h = max(8, min(h, H + header - y - 8))

        tint = Image.new("RGBA", (w, h), entry["colour"] + (26,))
        canvas.paste(Image.alpha_composite(Image.new("RGBA", (w, h), (0, 0, 0, 0)), tint).convert("RGB"),
                     (x, y), tint)
        draw.rounded_rectangle([x, y, x + w - 1, y + h - 1], radius=6,
                               outline=entry["colour"], width=3)
        # badge sits on the top edge, where the least content is hidden
        draw_badge(draw, (x + 24, y), entry["n"], entry["colour"])

    top = H + header + 16
    draw.line([18, top - 9, W - 18, top - 9], fill=(62, 62, 62), width=1)
    for i, entry in enumerate(entries):
        cy = top + i * row_h
        draw.rectangle([22, cy + 4, 34, cy + 16], outline=entry["colour"], width=2)
        draw.text((44, cy + 1), f"{entry['n']}. {entry['label']}", font=font(14), fill=TEXT)
    draw.text((22, H + header + footer - 24), note, font=font(13), fill=MUTED)

    canvas.save(out)
    print("wrote", out, canvas.size)


browse = json.load(open("screens/panels-browse.json"))
watch = json.load(open("screens/panels-watch.json"))


def rect_of(r, **override):
    base = [r["x"], r["y"], r["w"], r["h"]] if r else [0, 0, 0, 0]
    for k, v in override.items():
        base["xywh".index(k)] = v
    return base


sb = browse["sidebar"]
vh = browse["viewHeader"]
gr = browse["grid"]
qe = watch["queuePanel"]
wb = watch["watchButton"]
pl = watch["player"]
mh = watch["masthead"]

annotate(
    "screens/panels-browse.png",
    [
        dict(n=1, colour=BLUE, rect=[0, sb["y"], 240, sb["h"]],
             label="Categories section injected into YouTube's guide"),
        dict(n=2, colour=BLUE, rect=[vh["x"], vh["y"], vh["w"], vh["h"]],
             label="The view's header: Play all / Refresh / Hide watched / Back to feed"),
        dict(n=3, colour=BLUE, rect=[gr["x"] - 4, gr["y"] - 4, gr["w"] + 8, gr["h"] + 8],
             label="Our grid: cards with duration, avatar, views and the red watched line"),
        dict(n=4, colour=GREY, rect=[0, sb["y"] + sb["h"] + 8, 240, 560],
             label="YouTube's own guide entries below ours (Home, Shorts, You...)"),
        dict(n=5, colour=GREY, rect=[0, 0, 1425, 56],
             label="YouTube's masthead - untouched"),
    ],
    "screens/panels-browse-annotated.png",
    "Everything right of the sidebar, while a category is open, is the extension's view; YouTube's feed underneath is hidden.",
)

annotate(
    "screens/panels-watch.png",
    [
        dict(n=1, colour=BLUE, rect=[qe["x"], qe["y"], qe["w"], qe["h"]],
             label="Queue panel: the extension's playlist, above YouTube's 'Up next'"),
        dict(n=2, colour=BLUE, rect=[wb["x"] - 6, wb["y"] - 6, wb["w"] + 12, wb["h"] + 12],
             label="+ Tag / star button, placed right after Subscribe"),
        dict(n=3, colour=GREY, rect=[pl["x"], pl["y"], pl["w"], pl["h"]],
             label="YouTube's player - untouched"),
        dict(n=4, colour=GREY, rect=[qe["x"], qe["y"] + qe["h"] + 10, 404, 900 - (qe["y"] + qe["h"] + 10) - 56],
             label="YouTube's right column below our panel: 'Up next', ads, chips"),
        dict(n=5, colour=GREY, rect=[0, 0, 1425, 56],
             label="YouTube's masthead - untouched"),
    ],
    "screens/panels-watch-annotated.png",
    "Invisible here: YouTube autoplay is switched off while a queue runs; in feeds, cards watched past 10% are hidden.",
)
