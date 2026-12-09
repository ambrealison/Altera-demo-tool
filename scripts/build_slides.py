"""Lay out the insights report as an editable presentation, for its Google Slides version.

    python3 scripts/build_slides.py

Reads scripts/out/slides/<variant>_<lang>.json, the deck model scripts/build_documents.mjs writes
from the same figures and words as the PDF, and writes scripts/out/slides/<variant>_<lang>.pptx:
thirteen 16:9 slides, real text in Archivo Black and Inter (both Google fonts), bars drawn as shapes.
Uploaded to Google Drive, each file is converted to Google Slides; the app links to those
(src/data/google.json).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Emu, Pt

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "scripts" / "out" / "slides"
LOGO = ROOT / "scripts" / "assets" / "altera_wordmark.png"
LOGO_RATIO = 1246 / 504

C = {"paper": "FAF8F5", "ink": "151B1E", "text": "2B3438", "muted": "5F6A6F", "faint": "98A1A5", "line": "E6E1DA", "white": "FFFFFF",
     "lav": "C3ADF5", "lavSoft": "EFE8FD", "lavInk": "5B43B5", "peach": "F9CEA9", "peachSoft": "FDEBDC", "peachInk": "9A4A1E", "plant": "476B56",
     "plant2": "9CC5A8", "animal": "D9824F", "comp": "9A83E3", "greenSoft": "E3EDE6", "track": "EEEAE4", "trackPeach": "E8BC97"}
CLASS = {"animal_core": C["animal"], "composite": C["comp"], "plant_non_core": C["plant2"], "plant_core": C["plant"]}
DISPLAY, SANS, MONO = "Archivo Black", "Inter", "Roboto Mono"
W, H, X0, X1 = 1280, 720, 56, 1224          # the canvas in px, as the PDF; content from X0 to X1


def px(v: float) -> Emu:
    return Emu(int(round(v * 9525)))


def rgb(h: str) -> RGBColor:
    return RGBColor.from_string(h)


def plain(shape):
    """No theme style: the default one brings a shadow and a theme outline."""
    style = shape._element.find(qn("p:style"))
    if style is not None:
        shape._element.remove(style)
    return shape


class Slide:
    def __init__(self, prs: Presentation):
        self.s = prs.slides.add_slide(prs.slide_layouts[6])
        bg = self.s.background.fill
        bg.solid()
        bg.fore_color.rgb = rgb(C["paper"])

    def rect(self, x, y, w, h, fill, line=None, radius=0.0):
        shape = self.s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE, px(x), px(y), px(w), px(h))
        if radius:
            shape.adjustments[0] = min(0.5, radius / min(w, h))
        shape.fill.solid()
        shape.fill.fore_color.rgb = rgb(fill)
        if line:
            shape.line.color.rgb = rgb(line)
            shape.line.width = Pt(0.75)
        else:
            shape.line.fill.background()
        shape.text_frame.text = ""
        return plain(shape)

    def bar(self, x, y, w, h, frac, color, track=C["track"]):
        self.rect(x, y, w, h, track, radius=h / 2)
        if frac > 0.004:
            self.rect(x, y, max(h, w * min(1, frac)), h, color, radius=h / 2)

    def split(self, x, y, w, h, frac):
        """Plant share then animal share, end to end."""
        self.rect(x, y, w, h, C["animal"] if frac < 0.999 else C["plant"], radius=h / 2)
        if 0.004 < frac < 0.999:
            self.rect(x, y, max(h, w * frac), h, C["plant"], radius=h / 2)

    def vline(self, x, y, h, color=C["ink"], width=1.5):
        c = plain(self.s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, px(x), px(y), px(x), px(y + h)))
        c.line.color.rgb = rgb(color)
        c.line.width = Pt(width)

    def hline(self, x, y, w, color=C["line"], width=0.75):
        c = plain(self.s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, px(x), px(y), px(x + w), px(y)))
        c.line.color.rgb = rgb(color)
        c.line.width = Pt(width)

    def text(self, x, y, w, h, runs, size=14, color=C["text"], font=SANS, bold=False, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP,
             spacing=None, track=0.0, upper=False):
        """runs: a string, or paragraphs given as lists of (text, overrides) pairs."""
        box = self.s.shapes.add_textbox(px(x), px(y), px(w), px(h))
        tf = box.text_frame
        tf.word_wrap = True
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
        tf.vertical_anchor = anchor
        paras = [[(runs, {})]] if isinstance(runs, str) else runs
        for i, para in enumerate(paras):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            p.alignment = align
            if spacing:
                p.line_spacing = spacing
            for t, o in para:
                r = p.add_run()
                r.text = t.upper() if o.get("upper", upper) else t
                f = r.font
                f.name = o.get("font", font)
                f.size = Pt(o.get("size", size) * 0.75)
                f.bold = o.get("bold", bold)
                f.color.rgb = rgb(o.get("color", color))
                tr = o.get("track", track)
                if tr:
                    r._r.get_or_add_rPr().set("spc", str(int(tr * o.get("size", size) * 0.75 * 100)))
                if font == DISPLAY or o.get("font") == DISPLAY:
                    f.bold = False
        return box

    def logo(self, x, y, h):
        self.s.shapes.add_picture(str(LOGO), px(x), px(y), px(h * LOGO_RATIO), px(h))


EYEBROW = dict(size=11, bold=True, color=C["muted"], track=0.16, upper=True)


def eyebrow(sl: Slide, x, y, w, t, color=C["muted"]):
    sl.text(x, y, w, 18, t, **{**EYEBROW, "color": color})


def frame(sl: Slide, m: dict, takeaway: str, foot: dict):
    """Logo, eyebrow and title anchored on one baseline, the subtitle, the takeaway bar and the footer."""
    sl.logo(X1 - 44 * LOGO_RATIO + 14, 26, 44)
    sl.text(X0, 30, 1010, 128, [[(m["eyebrow"], {**EYEBROW})], [(m["title"], dict(font=DISPLAY, size=40, color=C["ink"], upper=True))]],
            anchor=MSO_ANCHOR.BOTTOM, spacing=0.95)
    sl.text(X0, 166, 1060, 44, m["sub"], size=15.5, color=C["text"])
    sl.rect(X0, 604, X1 - X0, 48, C["ink"], radius=14)
    sl.rect(X0 + 22, 624, 8, 8, C["lav"], radius=4)
    sl.text(X0 + 44, 604, X1 - X0 - 66, 48, takeaway, size=15, color=C["white"], anchor=MSO_ANCHOR.MIDDLE)
    sl.hline(X0, 666, X1 - X0)
    sl.text(X0, 672, 900, 28, foot["source"], size=10.5, color=C["muted"])
    sl.text(X1 - 300, 672, 300, 14, foot["page"], size=10.5, color=C["muted"], align=PP_ALIGN.RIGHT)
    sl.text(X0, 698, 700, 14, foot["credit"], size=10.5, color=C["faint"])
    sl.text(X1 - 300, 698, 300, 14, foot["date"], size=10.5, color=C["faint"], align=PP_ALIGN.RIGHT)


def key_point(sl: Slide, y, title, text, h=76):
    sl.rect(X0, y, X1 - X0, h, C["peachSoft"], radius=16)
    sl.text(X0 + 22, y + 12, X1 - X0 - 44, h - 20, [[(title, dict(size=11, bold=True, color=C["ink"], track=0.14, upper=True))], [(text, dict(size=14))]], spacing=1.25)


def card(sl: Slide, x, y, w, h, fill=C["white"], line=C["line"]):
    sl.rect(x, y, w, h, fill, line=line, radius=18)


# ------------------------------------------------------------ the slides
def cover(prs, m):
    sl = Slide(prs)
    sl.rect(896, 0, W - 896, H, C["peach"])
    sl.logo(42, 40, 52)
    sl.text(X0, 150, 700, 300, [[(m["eyebrow"], {**EYEBROW})], [(m["title"], dict(font=DISPLAY, size=58, color=C["ink"], upper=True))]],
            anchor=MSO_ANCHOR.BOTTOM, spacing=0.93)
    sl.text(X0, 462, 600, 48, m["sub"], size=16, color=C["text"])
    sl.hline(X0, 530, 640, color=C["ink"], width=1.5)
    sl.text(X0, 542, 640, 30, m["who"], font=DISPLAY, size=20, color=C["plant"])
    sl.text(X0, 686, 600, 16, m["credit"], size=10.5, color=C["faint"])
    x, w = 936, 304
    eyebrow(sl, x, 118, w + 20, m["glance"], color=C["peachInk"])
    for i, it in enumerate(m["items"]):
        y = 160 + i * 150
        sl.text(x, y, w, 18, it["m"], size=13, bold=True, color=C["ink"])
        sl.text(x, y + 18, w, 50, it["value"], font=DISPLAY, size=40, color=C["ink"])
        sl.bar(x, y + 74, w, 10, it["frac"], C["plant"], track=C["trackPeach"])
        if it["ref"]:
            sl.vline(x + w * it["ref"], y + 69, 20)
        sl.text(x, y + 92, w, 34, it["small"], size=11, color=C["peachInk"])


def scope(prs, m):
    sl = Slide(prs)
    frame(sl, m, m["takeaway"], m["foot"])
    cw = (X1 - X0 - 32) / 3
    for i, c in enumerate(m["cards"]):
        x = X0 + i * (cw + 16)
        if i == 1:
            card(sl, x, 222, cw, 176, fill=C["peachSoft"], line=None)
        else:
            card(sl, x, 222, cw, 176)
        sl.text(x + 24, 238, cw - 48, 56, c["big"], font=DISPLAY, size=42, color=C["plant"])
        sl.text(x + 24, 298, cw - 48, 96, c["txt"], size=13.5, spacing=1.2)
    sl.rect(X0, 414, X1 - X0, 170, C["greenSoft"], radius=16)
    eyebrow(sl, X0 + 24, 428, 700, m["fixesTitle"], color=C["plant"])
    for i, f in enumerate(m["fixes"]):
        y = 456 + i * 38
        sl.text(X0 + 24, y, 290, 34, f["p"], font=MONO, size=12, bold=True, color=C["ink"])
        sl.text(X0 + 330, y, X1 - X0 - 354, 36, f["txt"], size=13, spacing=1.15)


def wwf(prs, m):
    sl = Slide(prs)
    frame(sl, m, m["takeaway"], m["foot"])
    for i, r in enumerate(m["ratios"]):
        y = 222 + i * 92
        card(sl, X0, y, 360, 84, fill=C["peachSoft"], line=None)
        sl.text(X0 + 18, y + 14, 200, 34, r["name"], size=13, bold=True, color=C["ink"], anchor=MSO_ANCHOR.MIDDLE)
        sl.text(X0 + 190, y + 8, 152, 40, r["value"], font=DISPLAY, size=28, color=C["ink"], align=PP_ALIGN.RIGHT)
        sl.bar(X0 + 18, y + 52, 324, 9, r["frac"], C["plant"], track=C["trackPeach"])
        if r["ref"]:
            sl.vline(X0 + 18 + 324 * r["ref"], y + 47, 19)
        if r["refText"]:
            sl.text(X0 + 18, y + 64, 324, 14, r["refText"], size=10.5, color=C["peachInk"])
    x, w = X0 + 376, X1 - X0 - 376
    card(sl, x, 222, w, 268)
    eyebrow(sl, x + 22, 238, 480, m["groupsTitle"])
    for j, (name, col) in enumerate(zip(m["legend"], (C["plant"], C["animal"]))):
        lx = x + w - 170 + j * 84
        sl.rect(lx, 241, 9, 9, col, radius=2)
        sl.text(lx + 14, 237, 70, 16, name, size=11.5, color=C["muted"])
    for i, g in enumerate(m["groups"]):
        y = 266 + i * 31
        sl.text(x + 22, y, 260, 30, [[(g["g"], dict(bold=True, color=C["ink"])), (f" · {g['name']}", {})]], size=12, anchor=MSO_ANCHOR.MIDDLE, spacing=1.0)
        sl.split(x + 300, y + 10, w - 450, 10, g["frac"])
        sl.text(x + w - 136, y, 62, 30, g["t"], size=12, color=C["muted"], align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE)
        sl.text(x + w - 70, y, 48, 30, g["share"], size=12, bold=True, color=C["ink"], align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE)
    key_point(sl, 504, m["keyTitle"], m["key"])


def pt(prs, m):
    sl = Slide(prs)
    frame(sl, m, m["takeaway"], m["foot"])
    cw = (X1 - X0 - 16) / 2
    card(sl, X0, 222, cw, 272)
    eyebrow(sl, X0 + 22, 238, cw - 44, m["byGroup"])
    sl.text(X0 + 22, 262, 300, 40, m["plantLabel"], size=13, bold=True, color=C["ink"], anchor=MSO_ANCHOR.MIDDLE)
    sl.text(X0 + cw - 222, 258, 200, 44, m["ratio"], font=DISPLAY, size=32, color=C["ink"], align=PP_ALIGN.RIGHT)
    for i, c in enumerate(m["classes"]):
        y = 318 + i * 38
        sl.text(X0 + 22, y, 210, 24, c["name"], size=12.5, bold=True, color=C["ink"], anchor=MSO_ANCHOR.MIDDLE)
        sl.bar(X0 + 236, y + 8, cw - 420, 9, c["frac"], CLASS[c["id"]])
        sl.text(X0 + cw - 176, y, 70, 24, c["pct"], size=12.5, bold=True, color=C["ink"], align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE)
        sl.text(X0 + cw - 96, y, 74, 24, c["t"], size=12, color=C["muted"], align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE)
    x = X0 + cw + 16
    card(sl, x, 222, cw, 272)
    eyebrow(sl, x + 22, 236, cw - 44, m["subTitle"])
    y = 256
    for grp in m["subs"]:
        sl.rect(x + 22, y + 5, 9, 9, CLASS[grp["id"]], radius=2)
        sl.text(x + 38, y, 300, 18, grp["name"], size=10, bold=True, color=C["muted"], track=0.1, upper=True)
        y += 19
        for it in grp["items"]:
            sl.text(x + 22, y, 190, 18, it["name"], size=11.5, anchor=MSO_ANCHOR.MIDDLE)
            sl.bar(x + 214, y + 6, cw - 370, 7, it["frac"], CLASS[grp["id"]], track=C["white"])
            sl.text(x + cw - 140, y, 62, 18, it["t"], size=11.5, color=C["muted"], align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE)
            sl.text(x + cw - 70, y, 48, 18, it["pct"], size=11.5, bold=True, color=C["ink"], align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE)
            y += 18.5
        y += 4
    assert y < 494, f"sub-groups run to {y}"
    key_point(sl, 508, m["keyTitle"], m["key"])


def analysis(prs, m):
    """One of the eight pages on the protein split: optional figures, then rows of bars, then the key point."""
    sl = Slide(prs)
    frame(sl, m, m["takeaway"], m["foot"])
    y = 222
    if m.get("kpis"):
        n = len(m["kpis"])
        cw = (X1 - X0 - 16 * (n - 1)) / n
        fills = (C["greenSoft"], C["peachSoft"], C["white"])
        for i, (big, txt) in enumerate(m["kpis"]):
            x = X0 + i * (cw + 16)
            card(sl, x, y, cw, 92, fill=fills[i], line=None if i < 2 else C["line"])
            sl.text(x + 22, y + 10, cw - 44, 44, big, font=DISPLAY, size=30, color=C["peachInk"] if i == 1 else C["plant"])
            sl.text(x + 22, y + 54, cw - 44, 34, txt, size=12.5, spacing=1.15)
        y += 104
    key_y = 508
    n = len(m["rows"])
    row = min(52, (key_y - 14 - (y + 44)) / n)
    bh = 14 if row >= 40 else 10
    h = 44 + n * row + 8
    card(sl, X0, y, X1 - X0, h)
    eyebrow(sl, X0 + 24, y + 14, 700, m["rowsTitle"])
    if m["kind"] == "split":
        for j, (lab, col) in enumerate(zip(m["legend"], (C["plant"], C["animal"]))):
            lx = X1 - 190 + j * 86
            sl.rect(lx, y + 18, 9, 9, col, radius=2)
            sl.text(lx + 14, y + 14, 72, 16, lab, size=11.5, color=C["muted"])
    colour = {"plant": C["plant"], "animal": C["animal"], "ink": C["ink"]}[m.get("color", "plant")]
    bx, bw = X0 + 420, X1 - X0 - 420 - 170
    for i, r in enumerate(m["rows"]):
        ry = y + 42 + i * row
        runs = [(r["name"], dict(bold=True, color=C["ink"]))]
        if r.get("note"):
            runs.append((f"  · {r['note']}", dict(size=11, color=C["muted"])))
        sl.text(X0 + 24, ry, 380, row, [runs], size=12.5, anchor=MSO_ANCHOR.MIDDLE, spacing=1.0)
        if m["kind"] == "split":
            sl.split(bx, ry + row / 2 - bh / 2, bw, bh, r["frac"])
        else:
            sl.bar(bx, ry + row / 2 - bh / 2, bw, bh, max(r["frac"], 0.01), colour, track=C["white"])
        sl.text(X1 - 150, ry, 74, row, r["t"], size=12, color=C["muted"], align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE)
        sl.text(X1 - 72, ry, 48, row, r["pct"], size=12.5, bold=True, color=C["ink"], align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE)
    assert y + h <= key_y - 4, f"rows run to {y + h}"
    key_point(sl, key_y, m["keyTitle"], m["key"], h=80)


def levers(prs, m):
    sl = Slide(prs)
    frame(sl, m, m["takeaway"], m["foot"])
    card(sl, X0, 222, X1 - X0, 248)
    cols = (X0 + 24, X0 + 560, X0 + 868)
    for c, h in zip(cols, m["head"]):
        sl.text(c, 238, 280, 16, h, **EYEBROW)
    sl.hline(X0 + 24, 264, X1 - X0 - 48)

    def cell(name, a, b, d):
        out = [(f"{name}  ", dict(size=10, bold=True, color=C["muted"]))] if name else []
        return [out + [(a, dict(color=C["muted"])), ("  →  ", dict(color=C["ink"])), (b, dict(bold=True, color=C["ink"])), (f"   {d}", dict(size=11, bold=True, color=C["plant"]))]]

    for i, r in enumerate(m["rows"]):
        y = 268 + i * 52
        sl.text(cols[0], y, 520, 50, r["label"], size=14, bold=True, color=C["ink"], anchor=MSO_ANCHOR.MIDDLE)
        sl.text(cols[1], y, 300, 50, cell(r["wwfName"], r["wFrom"], r["wTo"], r["wPts"]), size=14, anchor=MSO_ANCHOR.MIDDLE)
        sl.text(cols[2], y, 300, 50, cell("", r["pFrom"], r["pTo"], r["pPts"]), size=14, anchor=MSO_ANCHOR.MIDDLE)
        sl.hline(X0 + 24, y + 51, X1 - X0 - 48)
    y = 268 + len(m["rows"]) * 52
    for c, t in zip(cols, m["today"]):
        sl.text(c, y, 300, 40, t, size=13, color=C["muted"], anchor=MSO_ANCHOR.MIDDLE)
    key_point(sl, 486, m["keyTitle"], m["key"])


def build(model: dict, out: Path) -> None:
    prs = Presentation()
    prs.slide_width, prs.slide_height = px(W), px(H)
    prs.core_properties.title = model["title"]
    prs.core_properties.author = "Altera"
    for make, key in ((cover, "cover"), (scope, "scope"), (wwf, "wwf"), (pt, "pt")):
        make(prs, model[key])
    for m in model["splits"]:
        analysis(prs, m)
    levers(prs, model["levers"])
    prs.save(out)


def main() -> int:
    models = sorted(OUT.glob("*.json"))
    if not models:
        print("no deck model: run node scripts/build_documents.mjs first")
        return 1
    for f in models:
        model = json.loads(f.read_text())
        build(model, f.with_suffix(".pptx"))
    print(f"  -> {len(models)} decks in {OUT.relative_to(ROOT)}/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
