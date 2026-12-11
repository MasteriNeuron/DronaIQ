"""
Convert the pre-school design kit (preschool-kit/, built outside the app) into DronaIQ templates.

    python3 scripts/preschool/convert.py <preschool-kit folder>

For each of the 79 designs it writes:
  lib/site/preschool/templates/<id>.ts   the page markup with content slots, and the CSS rules that need the school's photos
  public/preschool/<id>.css              the design's own CSS, with inline style attributes moved into classes

Slots: {{key}} is replaced by escaped text. <!--?key--> ... <!--/key--> is kept only when the key has content, so a school
without a FAQ or a day plan simply has no such section. Photos are slots too ({{photo.N.src}}), so every design shows the
school's own photos. The browser parses the result as HTML, so attribute case (viewBox) is restored by the parser.
"""
import hashlib, json, os, re, sys
from bs4 import BeautifulSoup, Comment, NavigableString, Tag

sys.path.insert(0, os.path.dirname(__file__))
from tokens_earlier import T as EARLIER_TOKENS  # noqa: E402
from tokens_kit import T as KIT_TOKENS  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_TS = os.path.join(ROOT, "lib/site/preschool/templates")
OUT_CSS = os.path.join(ROOT, "public/preschool")

# The seven sample photos, in the order a school's photos fill them: the first school photo replaces campus.jpg, and so on.
PHOTOS = ["campus", "little-team-1", "energetic-explorers-1", "library", "little-discoverers-1", "sports-day", "diwali-event-001"]
FONTS = {"Poppins": "var(--font-poppins),Poppins", "Manrope": "var(--font-manrope),Manrope", "Fraunces": "var(--font-fraunces),Fraunces"}
LIST_FAMILIES = ["ticker", "about.points", "stats", "programmes", "why", "day", "notices", "events", "facilities", "team", "faq", "steps",
                 "voices", "activities", "ages", "programmes.0.points", "programmes.1.points", "programmes.2.points", "programmes.3.points"]


def photo_index(src: str):
    m = re.search(r"img/([a-z0-9-]+)\.jpg", src or "")
    return PHOTOS.index(m.group(1)) if m and m.group(1) in PHOTOS else None


def fonts(css: str) -> str:
    css = re.sub(r"@font-face\{[^}]*\}", "", css)
    for name, var in FONTS.items():
        css = re.sub(r'(font-family:\s*|font:[^;{}]*?)(["\']?)' + name + r'\2', lambda m: m.group(1) + var, css)
    return css


def scope(css: str, sel: str) -> str:
    """Prefix every rule of a template's own CSS with the template's root class so nothing leaks into the app."""
    out, i = [], 0
    def prefix(selectors: str) -> str:
        parts = []
        for s in selectors.split(","):
            s = s.strip()
            if not s:
                continue
            if s in (":root", "html", "body"):
                parts.append(sel)
            elif s.startswith((":root", "body ", "html ")):
                parts.append(sel + " " + s.split(" ", 1)[1])
            elif s.startswith("body."):
                parts.append(sel + " " + s[4:])
            else:
                parts.append(f"{sel} {s}")
        return ",".join(parts)
    while i < len(css):
        while i < len(css) and css[i] in " \t\r\n":
            i += 1
        if i >= len(css):
            break
        if css.startswith("/*", i):
            i = css.index("*/", i) + 2
            continue
        if css.startswith("@media", i) or css.startswith("@supports", i) or css.startswith("@container", i):
            j = css.index("{", i)
            depth, k = 1, j + 1
            while depth:
                depth += {"{": 1, "}": -1}.get(css[k], 0)
                k += 1
            out.append(css[i:j + 1] + scope(css[j + 1:k - 1], sel) + "}")
            i = k
        elif css.startswith(("@keyframes", "@-webkit-keyframes", "@font-face", "@property"), i):
            j = css.index("{", i)
            depth, k = 1, j + 1
            while depth:
                depth += {"{": 1, "}": -1}.get(css[k], 0)
                k += 1
            out.append(css[i:k])
            i = k
        else:
            j = css.find("{", i)
            if j < 0:
                break
            k = css.index("}", j)
            out.append(prefix(css[i:j]) + css[j:k + 1])
            i = k + 1
    return "".join(out)


def text_slots(soup: BeautifulSoup, tokens: dict, extra: dict, name: str):
    for node in list(soup.find_all(string=True)):
        if isinstance(node, Comment) or node.parent.name in ("style", "script"):
            continue
        raw = str(node)
        key_text = raw.strip()
        if not key_text:
            continue
        key = extra.get(key_text) or tokens.get(key_text)
        if key:
            lead, trail = raw[: len(raw) - len(raw.lstrip())], raw[len(raw.rstrip()):]
            node.replace_with(NavigableString(f"{lead}{{{{{key}}}}}{trail}"))
        elif name and name in raw:
            node.replace_with(NavigableString(raw.replace(name, "{{name}}")))
    for el in soup.find_all(True):
        for attr in ("aria-label", "title"):
            v = el.get(attr)
            if isinstance(v, str) and name and name in v:
                el[attr] = v.replace(name, "{{name}}")


def photo_slots(soup: BeautifulSoup):
    for img in soup.find_all("img"):
        n = photo_index(img.get("src"))
        if n is None:
            continue
        img["src"] = f"{{{{photo.{n}.src}}}}"
        img["alt"] = f"{{{{photo.{n}.alt}}}}"
        for a in ("srcset", "fetchpriority", "fetchPriority"):
            if a in img.attrs:
                del img[a]
    for link in soup.find_all("link"):
        link.decompose()


def style_attrs(soup: BeautifulSoup, root_cls: str):
    """Inline style attributes are blocked by the site's Content-Security-Policy, so each becomes a class. A style that
    shows one of the school's photos becomes a dynamic rule, filled per school and sent in the page's nonce style."""
    static, dynamic = {}, {}
    els = ([soup] if isinstance(soup, Tag) and soup.has_attr("style") else []) + soup.find_all(style=True)
    for el in els:
        st = el["style"].strip().rstrip(";")
        del el["style"]
        if not st:
            continue
        def sub(m):
            n = photo_index(m.group(1))
            return f"url({{{{photo.{n}.url}}}})" if n is not None else m.group(0)
        st2 = re.sub(r"url\(([^)]*)\)", sub, st)
        h = "s" + hashlib.md5(st2.encode()).hexdigest()[:7]
        el["class"] = (el.get("class") or []) + [h]
        # !important keeps the precedence the inline style had over the stylesheet.
        decl = ";".join(d.strip() + " !important" for d in fonts(st2).split(";") if d.strip())
        (dynamic if "{{photo." in st2 else static)[h] = f".{root_cls} .{h}{{{decl}}}"
        if el.has_attr("class") and root_cls in el["class"]:  # the root's own style: variables on the root itself
            (dynamic if "{{photo." in st2 else static)[h] = f".{root_cls}.{h}{{{decl}}}"
    return list(static.values()), list(dynamic.values())


def css_photos(css: str):
    """Photo URLs inside a template's own CSS also become dynamic rules."""
    dyn = []
    def keep(rule):
        return re.sub(r"url\(([^)]*)\)", lambda m: (f"url({{{{photo.{photo_index(m.group(1))}.url}}}})" if photo_index(m.group(1)) is not None else m.group(0)), rule)
    out = []
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        rule = m.group(0)
        if re.search(r"url\([^)]*img/[a-z0-9-]+\.jpg", rule):
            dyn.append(keep(rule))
        else:
            out.append(rule)
    return css if not dyn else _strip(css, dyn), dyn


def _strip(css, rules):
    for r in rules:
        css = css.replace(re.sub(r"\{\{photo\.\d+\.url\}\}", "", r), "")
    return css


def wrap(el: Tag, key: str, soup: BeautifulSoup):
    el.insert_before(Comment(f"?{key}"))
    el.insert_after(Comment(f"/{key}"))


TOKEN = re.compile(r"\{\{([\w.-]+)\}\}")
OPTIONAL = ["about.badge", "about.text", "about.text2", "lead", "kicker", "tagline", "subline", "contact.address", "contact.phone",
            "contact.email", "contact.hours", "admissions.text", "admissions.note", "programmes.lead", "facilities.lead", "activities.lead"]


def _tokens(e) -> list[str]:
    s = str(e)
    return TOKEN.findall(s)


def _item_root(marks, belongs, container):
    """The largest element around the marks that holds no slot other than this item's own."""
    anc = marks[0] if isinstance(marks[0], Tag) else marks[0].parent
    while anc is not None and anc is not container and not all(str(m) in str(anc) for m in marks):
        anc = anc.parent
    best = None
    while anc is not None and anc is not container:
        toks = _tokens(anc)
        if toks and all(belongs(t) for t in toks):
            best = anc
            anc = anc.parent
        else:
            break
    return best


def conditionals(soup: BeautifulSoup, container: Tag):
    """Each list item is kept only when that item exists, each optional line only when it has a value, and each section
    only when it has content."""
    html = str(container)
    for fam in LIST_FAMILIES:
        idx = sorted({int(i) for i in re.findall(r"\{\{" + re.escape(fam) + r"\.(\d+)[.}]", html)})
        for i in idx:
            pat = re.compile(r"\{\{" + re.escape(fam) + rf"\.{i}[.}}]")
            marks = list(container.find_all(string=pat))
            marks += [el for el in container.find_all(True) if any(isinstance(v, str) and pat.search(v) for v in el.attrs.values())]
            if not marks:
                continue
            pre = f"{fam}.{i}"
            # Photos may sit inside an item; they belong to every item.
            best = _item_root(marks, lambda t: t == pre or t.startswith(pre + ".") or t.startswith("photo."), container)
            if best is not None and best.name not in ("section", "main", "body", "html", "header", "footer", "nav"):
                wrap(best, pre, soup)
    for key in OPTIONAL:
        for m in list(container.find_all(string=re.compile(r"\{\{" + re.escape(key) + r"\}\}"))):
            best = _item_root([m], lambda t: t == key, container)
            if best is not None and best.name not in ("section", "main", "body", "html", "header", "footer", "nav"):
                wrap(best, key, soup)


SECTION_FAMILY = {"programmes": "programmes", "why": "why", "day": "day", "notices": "notices", "team": "team", "faq": "faq",
                  "gallery": "gallery", "facilities": "facilities", "activities": "activities", "voices": "voices"}


def section_keys(sec: Tag) -> str | None:
    """The list a section depends on: a school without notices has no notice board. The hero, about, admissions and
    contact sections always show."""
    sid = sec.get("id") or ""
    if sid in SECTION_FAMILY:
        return SECTION_FAMILY[sid]
    cls = sec.get("class") or []
    if "k-stats" in cls or sec.select_one(".stats"):
        return "stats"
    if sec.select_one("ul.fac"):
        return "facilities"
    return None


def convert(path: str, tid: str, tokens: dict, shared_css: str | None, kind: str):
    html = open(path, encoding="utf-8").read()
    soup = BeautifulSoup(html, "html.parser")
    title = (soup.title.string or "") if soup.title else ""
    name = title.split("|")[0].strip() if "|" in title else ("Little Sprouts Pre-School" if kind == "kit" else "")
    root_cls = f"pz-{tid}"

    own_css = "\n".join(s.string or "" for s in soup.find_all("style"))
    if shared_css is not None and own_css.startswith(shared_css[:200]):
        own_css = own_css[len(shared_css):]
    for s in soup.find_all(["style", "script", "title", "meta"]):
        s.decompose()

    body = soup.body or soup
    extra = {}
    # The hero text of each design: kicker, headline, lead and the two buttons.
    hero = next((s for s in body.find_all("section") if any(c.startswith(("hx", "k-hero")) for c in (s.get("class") or []))), None)
    if hero is None:
        hero = body.find("section", class_="hero")
    for h in [hero] + ([body.find("section", class_="hero")] if kind == "earlier" else []):
        if h is None:
            continue
        h1 = h.find("h1")
        if h1:
            extra[h1.get_text(strip=True)] = "headline"
            p = h1.find_next("p")
            if p and p.get_text(strip=True):
                extra[p.get_text(strip=True)] = "lead"
            prev = h1.find_previous(["span", "p"])
            if prev and h.find(lambda t: t is prev) and len(prev.get_text(strip=True)) > 6:
                extra[prev.get_text(strip=True)] = "kicker"
        btns = h.find_all("a", class_=re.compile(r"btn"))
        if btns:
            extra[btns[0].get_text(strip=True)] = "cta"
        if len(btns) > 1:
            extra[btns[1].get_text(strip=True)] = "cta2"
    # The pre-school's own name shown with a different case or a line break stays as written in the logo.
    text_slots(body, tokens, extra, name)
    # The about paragraph names the sample school: it becomes the school's own about text.
    about = body.find(id="about")
    if about:
        ps = [p for p in about.find_all("p") if len(p.get_text(strip=True)) > 60]
        if ps:
            ps[0].string = "{{about.text}}"
        if len(ps) > 1:
            ps[1].string = "{{about.text2}}"
    # Notice dates: the month follows the day in the same box.
    notices = body.find(id="notices")
    if notices:
        for i, d in enumerate(notices.select(".date")):
            for t in d.find_all(string=True, recursive=False):
                if t.strip():
                    t.replace_with(f"{{{{notices.{i}.mon}}}}")
    # Gallery captions name the photo beside them.
    for fig in body.select("#gallery figure"):
        img, cap = fig.find("img"), fig.find("figcaption")
        n = photo_index(img.get("src")) if img else None
        if cap is not None and n is not None:
            cap.string = f"{{{{photo.{n}.caption}}}}"
    # Number badges in a hero ("1:8 teacher ratio", "3 hrs school day") show the school's own figures, by position.
    if kind == "earlier" and hero is not None and hero.parent is not None:
        i = 0
        for el in hero.find_all(["li", "div"]):
            kids = [c for c in el.children if not (isinstance(c, NavigableString) and not c.strip())]
            if len(kids) == 2 and isinstance(kids[0], Tag) and kids[0].name == "b" and isinstance(kids[1], NavigableString) and i < 4:
                kids[0].string = f"{{{{stats.{i}.value}}}}"
                kids[1].replace_with(NavigableString(f"{{{{stats.{i}.label}}}}"))
                i += 1
    # Admission steps, by position (their sample words, such as "Enquire", also appear on buttons).
    for i, li in enumerate(body.select("ol.steps > li")):
        h, p = li.find(["h3", "h4", "b"]), li.find("p")
        if h:
            h.string = f"{{{{steps.{i}.title}}}}"
        if p:
            p.string = f"{{{{steps.{i}.text}}}}"
    # Kit admission steps are numbered 1 to 4, never a statistic.
    for i, sp in enumerate(body.select("ol.k-steps > li > span")):
        sp.string = str(i + 1)
    # Notes written for the design preview are not shown on a school's site.
    for el in body.select(".ps-note"):
        if "Sample" in el.get_text() or "Real parent" in el.get_text():
            el.decompose()
    for el in body.find_all(["p", "span", "small", "em", "i"]):
        if el.get_text(strip=True).startswith(("Sample photos. Upload your own", "Sample school and photographs", "Sample address")):
            el.decompose()
    # Feature claims printed on badges ("no homework", "CCTV + verified pick-up") are not made for a real school.
    for t in list(body.find_all(string=re.compile(r"^\s*(no homework|CCTV \+ verified pick-up|CCTV and verified pick-up)\s*$"))):
        t.replace_with("")
    photo_slots(body)

    # Parent voices: the sample says "Parent name"; each quote gets the parent's own name.
    voices = body.find(id="voices")
    if voices:
        for i, b in enumerate(voices.select("blockquote footer b")):
            b.string = f"{{{{voices.{i}.name}}}}"
    # Kit forms ask only for the parent's name, phone and the child's age; DronaIQ's inbox also needs the child's name.
    for form in body.find_all("form"):
        labels = form.find_all("label")
        if labels and not any("child's name" in l.get_text(" ", strip=True).lower() for l in labels):
            age = next((l for l in labels if "age" in l.get_text(" ", strip=True).lower()), labels[-1])
            age.insert_before(BeautifulSoup("<label>Child's name<input autocomplete=\"off\"></label>", "html.parser"))
        for b in form.find_all("button"):
            b["type"] = "submit"

    # The enquiry form posts to DronaIQ's admissions inbox.
    for form in body.find_all("form"):
        for a in ("onsubmit", "action", "method"):
            if a in form.attrs:
                del form[a]
        form["data-pz-enquiry"] = ""
        fields = form.find_all(["input", "select", "textarea"])
        names = []
        for f in fields:
            label = f.find_parent("label").get_text(" ", strip=True).lower() if f.find_parent("label") else (f.get("placeholder") or "").lower()
            if "phone" in label or f.get("type") == "tel":
                n = "phone"
            elif "child" in label and "age" in label or f.name == "select":
                n = "targetClass"
            elif "child" in label:
                n = "studentName"
            elif "message" in label or f.name == "textarea":
                n = "message"
            elif "email" in label:
                n = "email"
            else:
                n = "guardianName"
            if n in names:
                continue
            names.append(n)
            f["name"] = n
        form.append(BeautifulSoup('<input type="text" name="website" tabindex="-1" autocomplete="off" hidden>', "html.parser"))
        form.append(BeautifulSoup('<p class="pz-status" role="status" aria-live="polite"></p>', "html.parser"))
    for el in body.find_all(True):
        for a in list(el.attrs):
            if a.startswith("on"):
                del el[a]

    # The sticky announcement pop-up is dropped: the site shows admissions in the header instead.
    for pop in body.select(".pop"):
        pop.decompose()
    # Hidden fallback hero in themed designs.
    for h in body.find_all("section", class_="hero"):
        if any(c.startswith("hx") for s in body.find_all("section") for c in (s.get("class") or [])):
            h.decompose()

    # Phone, WhatsApp and email links use the school's own contact.
    for a in body.find_all("a"):
        cls = a.get("class") or []
        label = (a.get("aria-label") or a.get_text(strip=True)).lower()
        if "wa" in cls or "whatsapp" in label:
            a["href"] = "{{contact.whatsappHref}}"
        elif "ml" in cls or label == "email":
            a["href"] = "{{contact.mailHref}}"
        elif (a.get("href") or "").startswith("tel:"):
            a["href"] = "{{contact.telHref}}"
        elif (a.get("href") or "").startswith("mailto:"):
            a["href"] = "{{contact.mailHref}}"
        elif (a.get("href") or "").startswith("https://wa.me"):
            a["href"] = "{{contact.whatsappHref}}"

    container = body.find(attrs={"data-ps": "kit"}) if kind == "kit" else body
    conditionals(soup, container)
    for sec in container.find_all("section"):
        if sec.find_parent("section"):
            continue
        fam = section_keys(sec)
        if fam:
            wrap(sec, f"has.{fam}", soup)

    if kind == "kit":
        container["class"] = (container.get("class") or []) + [root_cls]
    static_rules, dyn_rules = style_attrs(container, root_cls)
    own_css, css_dyn = css_photos(own_css)
    css = fonts(scope(own_css, f".{root_cls}")) + "\n" + "\n".join(static_rules)
    dyn = [fonts(scope(r, f".{root_cls}")) for r in css_dyn] + dyn_rules

    if kind == "kit":
        markup = str(container)
    else:
        body_cls = " ".join(body.get("class") or []) if body.name == "body" else ""
        markup = f'<div class="pz {root_cls}"><div class="pz-body {body_cls}">' + "".join(str(c) for c in body.children) + "</div></div>"
    markup = re.sub(r"\n\s*", "\n", markup)
    sample = {v: k for k, v in extra.items()}
    return name, markup, css, dyn, sample


def main(kit: str):
    os.makedirs(OUT_TS, exist_ok=True)
    os.makedirs(OUT_CSS, exist_ok=True)
    index = []
    # The 60-design kit: one shared stylesheet.
    kit_shared = None
    t01 = open(os.path.join(kit, "kit/t01.html"), encoding="utf-8").read()
    kit_shared = t01[t01.index("<style>") + 7: t01.index("</style>")]
    open(os.path.join(OUT_CSS, "kit.css"), "w").write(fonts(kit_shared))
    meta = json.load(open(os.path.join(kit, "templates.json")))
    # The 19 earlier designs share school.css.
    shared = open(os.path.join(kit, "prenursery/shared/base.css")).read() + "\n" + open(os.path.join(kit, "prenursery/shared/school.css")).read()
    open(os.path.join(OUT_CSS, "school.css"), "w").write(fonts(scope(shared, ".pz")))
    earlier = sorted(f for f in os.listdir(os.path.join(kit, "prenursery/templates")) if f.endswith(".html"))
    for f in earlier:
        tid = "e-" + f[:-5]
        title, markup, css, dyn, sample = convert(os.path.join(kit, "prenursery/templates", f), tid, EARLIER_TOKENS, None, "earlier")
        nice = f[:-5].replace("-", " ").title()
        emit(tid, nice, "school.css", markup, css, dyn)
        index.append({"id": tid, "name": nice, "set": "themed", "shared": "school", "sampleName": title, "sample": sample})
    for m in meta:
        tid = "k-" + m["slug"][1:]
        _, markup, css, dyn, sample = convert(os.path.join(kit, "kit", m["slug"] + ".html"), tid, KIT_TOKENS, kit_shared, "kit")
        emit(tid, m["name"], "kit.css", markup, css, dyn)
        index.append({"id": tid, "name": m["name"], "set": "kit", "shared": "kit", "sampleName": "Little Sprouts Pre-School", "sample": sample})
    json.dump(index, open(os.path.join(OUT_TS, "index.json"), "w"), indent=1)
    reg = ["// Generated by scripts/preschool/convert.py. One loader per design, so a page loads only its own design.",
           "export const LOADERS: Record<string, () => Promise<{ html: string; dynamicCss: string }>> = {"]
    reg += [f'  "{t["id"]}": () => import("./{t["id"]}"),' for t in index]
    reg += ["};", ""]
    open(os.path.join(OUT_TS, "registry.ts"), "w").write("\n".join(reg))
    print(len(index), "templates")


def emit(tid, name, shared, markup, css, dyn):
    open(os.path.join(OUT_CSS, f"{tid}.css"), "w").write(css)
    ts = ("// Generated by scripts/preschool/convert.py from the pre-school design kit. Do not edit by hand.\n"
          f"export const html = {json.dumps(markup)};\n"
          f"export const dynamicCss = {json.dumps(chr(10).join(dyn))};\n")
    open(os.path.join(OUT_TS, f"{tid}.ts"), "w").write(ts)


if __name__ == "__main__":
    main(sys.argv[1])
