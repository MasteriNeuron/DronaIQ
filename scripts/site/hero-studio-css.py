#!/usr/bin/env python3
"""
Builds public/site-heroes/hx.css from the owner's hero file (design/owner/hero-120-designs.html): 20 layouts x 6 finishes.

Every class is renamed with an hx- prefix and every rule is scoped to `.site-root .hx`, so nothing reaches the rest of the
page. What the website does differently from the file:
  - photos are real <Image> elements (next/image), so the CSS background photos (--photo) and their crops are dropped;
  - the slider and its controls are the shared HeroSlider (.hd-media, .hd-ctl), styled in the hand-written tail below;
  - the file's tool bar, its floating buttons, the sample "next section" and the global resets are left out;
  - colours arrive as variables from the server (lib/site/heroes/studio.ts), fonts from the site's own font variables.

Run: python3 scripts/site/hero-studio-css.py
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "design/owner/hero-120-designs.html"
OUT = ROOT / "public/site-heroes/hx.css"

CLASSES = {
    "hero": "hx", "ph": "hx-ph", "ov": "hx-ov", "deco": "hx-deco", "wrap": "hx-wrap", "copy": "hx-copy",
    "badge": "hx-badge", "dot": "hx-dot", "school": "hx-school", "sub": "hx-sub", "chips": "hx-chips",
    "ctas": "hx-ctas", "btn": "hx-btn", "p": "hx-pri", "g": "hx-ghost", "stats": "hx-stats", "vis": "hx-vis",
    "pic": "hx-pic", "p1": "hx-p1", "p2": "hx-p2", "p3": "hx-p3", "tile": "hx-tile", "fc": "hx-fc",
    "f1": "hx-f1", "f2": "hx-f2", "ctl": "hd-ctl", "dots": "hd-dots",
}
# Rules that belong to the file's own page, not to the hero.
SKIP_CLASSES = {"bar", "fab", "nofab", "nx", "nomo", "sw-out", "rd", "wa", "call", "ask", "up", "sw", "in", "k"}
SKIP_SELECTORS = {"*", "html", "body", "ul", "a", "button", "select", "input", ":focus-visible"}
# Declarations that only make sense with CSS background photos or the file's own variables.
DROP_DECL = re.compile(r"var\(--photo\)|^background-(size|position)\s*:|^content\s*:\s*\"25\+ clubs\"|^animation\s*:\s*kb\b")


def blocks(css: str):
    """Yield (prelude, body) for each top-level rule; body of @media is itself CSS."""
    i, n = 0, len(css)
    while i < n:
        j = css.find("{", i)
        if j < 0:
            break
        prelude = css[i:j].strip()
        depth, k = 1, j + 1
        while depth and k < n:
            if css[k] == "{":
                depth += 1
            elif css[k] == "}":
                depth -= 1
            k += 1
        yield prelude, css[j + 1:k - 1]
        i = k


def split_top(s: str, sep=","):
    out, depth, cur = [], 0, ""
    for ch in s:
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth -= 1
        if ch == sep and depth == 0:
            out.append(cur)
            cur = ""
        else:
            cur += ch
    out.append(cur)
    return [x.strip() for x in out if x.strip()]


def rename(sel: str):
    classes = re.findall(r"\.([a-zA-Z][\w-]*)", sel)
    if any(c in SKIP_CLASSES for c in classes) or sel in SKIP_SELECTORS:
        return None
    for c in classes:
        if c not in CLASSES:
            raise SystemExit(f"unknown class .{c} in {sel!r}")
    sel = re.sub(r"\.([a-zA-Z][\w-]*)", lambda m: "." + CLASSES[m.group(1)], sel)
    sel = re.sub(r"(^|[\s>+~(,])h1\b", r"\1.hx-h1", sel)
    sel = sel.replace('[lang="hi"]', ".hx:lang(hi)")
    # A selector that starts at the hero itself: an attribute or :is() of attributes means the hero element.
    if sel.startswith("[") or sel.startswith(":is(["):
        sel = ".hx" + sel
    if not sel.startswith(".hx") or sel.startswith(".hx-"):
        sel = ".hx " + sel
    return ".site-root " + sel


FONT = re.compile(r"^font\s*:\s*(\d{3})\s+(clamp\([^)]*\)|[\d.]+(?:rem|em|px))(?:/([\d.]+))?\s+(.+)$")


def decls(body: str):
    keep = []
    for d in split_top(body, ";"):
        if DROP_DECL.search(d):
            continue
        m = FONT.match(d)
        if m:
            w, size, lh, fam = m.groups()
            d = f"font-weight:{w};font-size:{size};" + (f"line-height:{lh};" if lh else "") + f"font-family:{fam}"
        keep.append(d)
    return ";".join(keep)


def rule(prelude: str, body: str):
    sels = [s for s in (rename(x) for x in split_top(prelude)) if s]
    d = decls(body)
    return f"{','.join(sels)}{{{d}}}" if sels and d else ""


def convert(css: str):
    out = []
    for prelude, body in blocks(css):
        if prelude.startswith("@keyframes"):
            continue  # Ken Burns moves to the active photo (tail below)
        if prelude.startswith("@media"):
            inner = [r for r in (rule(p, b) for p, b in blocks(body)) if r]
            if prelude.startswith("@media(prefers-reduced-motion"):
                continue
            if inner:
                out.append(f"{prelude}{{\n" + "\n".join(inner) + "\n}")
            continue
        r = rule(prelude, body)
        if r:
            out.append(r)
    return "\n".join(out)


TAIL = """
/* ---- Website additions (hand-written in scripts/site/hero-studio-css.py) ---- */
.site-root .hx{--hf:var(--site-display);--bf:var(--site-body);font-family:var(--bf);line-height:1.6}
.site-root .hx :is(ul){list-style:none;margin:0;padding:0}
.site-root .hx a{color:inherit;text-decoration:none}
.site-root .hx .hx-h1{font-family:var(--hf)}
.site-root .hx .hx-badge:focus-visible,.site-root .hx .hx-btn:focus-visible{outline:3px solid var(--hem);outline-offset:3px}
/* Photos are images: the frames hold them, cover-cropped. */
.site-root .hx .hx-ph{z-index:auto}
.site-root .hx .hx-ov{z-index:1}
.site-root .hx .hx-ph .hd-media,.site-root .hx .hx-pic>.hd-media{position:absolute;inset:0}
.site-root .hx :is(.hx-pic,.hx-ph) img{position:absolute;inset:0;width:100%;height:100%;max-width:none;object-fit:cover}
.site-root .hx .hx-p1{min-height:260px}
.site-root .hx[data-l="8"] .hx-p3.hx-statpic{display:flex;align-items:flex-end;background:linear-gradient(145deg,var(--hbbg),var(--hbbg2))}
.site-root .hx .hx-statpic b{display:block;padding:0 18px 16px;font-weight:800;font-size:1.5rem;line-height:1.1;font-family:var(--hf),serif;color:var(--hbfg)}
.site-root .hx .hx-statpic small{display:block;font-weight:600;font-size:.85rem;line-height:1.3;font-family:var(--bf);opacity:.9}
/* One photo at a time, a slow zoom on the photo in front. */
.site-root .hx .hd-slide{opacity:0;transition:opacity .9s ease}
.site-root .hx .hd-slide[data-pos="0"],.site-root .hx .hd-media:not([data-ready]) .hd-slide:first-child{z-index:1;opacity:1}
.site-root .hx .hd-slide[data-pos="0"] .hd-img{animation:hx-kb 26s ease-in-out infinite alternate}
@keyframes hx-kb{to{transform:scale(1.07)}}
/* Controls: bottom left of the hero over a full photo, bottom of the picture otherwise. */
.site-root .hx :is(.hd-arrow,.hd-pause){color:var(--htx);background:var(--hglass);border:1.5px solid var(--hgb);backdrop-filter:blur(8px);box-shadow:none}
.site-root .hx .hd-dots{background:none}
.site-root .hx .hd-dots button::after{background:var(--hgb)}
.site-root .hx .hd-dots button[aria-current]::after{background:var(--hem)}
.site-root .hx .hx-pic .hd-ctl{left:auto;right:14px;bottom:14px;justify-content:flex-end}
.site-root .hx:is([data-l="7"],[data-l="20"],[data-l="17"]) .hx-pic .hd-ctl{left:0;right:0;justify-content:center}
.site-root .hx .hx-pic :is(.hd-arrow,.hd-pause){color:#fff;background:rgba(10,14,30,.42);border-color:rgba(255,255,255,.6)}
.site-root .hx .hx-pic .hd-dots button::after{background:rgba(255,255,255,.7)}
.site-root .hx:is([data-m="photo"],[data-m="card"]) .hd-ctl{z-index:6;left:max(28px,calc(50% - 592px));right:auto;bottom:28px;justify-content:flex-start}
.site-root .hx[data-l="14"] .hd-ctl{bottom:auto;top:28px;left:auto;right:28px}
.site-root .hx[data-l="20"] .hd-ctl{bottom:92px}
@media(max-width:900px){
.site-root .hx:is([data-m="photo"],[data-m="card"]) .hx-wrap{padding-bottom:96px}
.site-root .hx:is([data-m="photo"],[data-m="card"]) .hd-ctl{left:20px;bottom:24px}
.site-root .hx[data-l="14"] .hd-ctl{top:auto;right:auto;left:20px;bottom:24px}
.site-root .hx[data-l="20"] .hd-ctl{bottom:96px}
.site-root .hx .hx-p1{min-height:240px}
.site-root .hx .hx-chips{gap:6px}
.site-root .hx .hx-chips li{padding:5px 11px;font-size:.78rem}
.site-root .hx .hx-stats{display:grid;grid-template-columns:repeat(3,auto);justify-content:start;gap:12px 20px}
.site-root .hx .hx-stats b{font-size:1.45rem}
.site-root .hx .hx-stats span{display:block;font-size:.74rem;line-height:1.3}
.site-root .hx .hx-fc{display:none!important}
.site-root .hx[data-l="4"] .hx-p1,.site-root .hx[data-l="5"] .hx-p1{aspect-ratio:4/3.4}
}
@media(prefers-reduced-motion:reduce){.site-root .hx *,.site-root .hx *::before,.site-root .hx *::after{animation:none!important;transition:none!important}}
"""


def main():
    html = SRC.read_text(encoding="utf-8")
    css = re.search(r"<style>(.*?)</style>", html, re.S).group(1)
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    body = convert(css)
    head = "/* Generated by scripts/site/hero-studio-css.py from design/owner/hero-120-designs.html. Do not edit by hand. */\n"
    OUT.write_text(head + body + "\n" + TAIL.strip() + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
