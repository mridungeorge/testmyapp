"""Draw the two animated README graphics. Text becomes outlines, so they look the same everywhere.

Needs uharfbuzz, fonttools and the Inter and DejaVu Sans Mono fonts. Run from the repository root:
    python3 docs/media/svg.py RUN_DIR     (RUN_DIR is the output of docs/shop-demo.cjs)
The case names, failures and results in the hero are read from that run."""
import json
from pathlib import Path
import sys
from xml.sax.saxutils import escape
import uharfbuzz as hb

INTER = "/usr/share/fonts/opentype/inter/Inter-%s.otf"
FILES = {"mono": "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"}
BG, PANEL, LINE, INK, SOFT = "#0b0e14", "#141922", "#2b3342", "#f3f5f9", "#a9b3c3"
BLUE, GREEN, RED, VIOLET = "#5aa2ff", "#45d699", "#ff8a7a", "#b99bff"
fonts = {}


def text(x, y, value, size, fill=INK, weight="Regular", anchor="start", spacing=0):
    if weight not in fonts:
        face = hb.Face(hb.Blob.from_file_path(FILES.get(weight, INTER % weight)))
        fonts[weight] = hb.Font(face), face.upem
    font, upem = fonts[weight]
    buf = hb.Buffer()
    buf.add_str(value)
    buf.guess_segment_properties()
    hb.shape(font, buf)
    k = size / upem
    width = sum(p.x_advance * k + spacing for p in buf.glyph_positions) - spacing
    x -= {"start": 0, "middle": width / 2, "end": width}[anchor]
    out = []
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        def pt(a, b, x=x):
            return f"{x + (a + pos.x_offset) * k:.1f} {y - (b + pos.y_offset) * k:.1f}"
        pen = hb.DrawFuncs()
        pen.set_move_to_func(lambda a, b, d: d.append("M" + pt(a, b)))
        pen.set_line_to_func(lambda a, b, d: d.append("L" + pt(a, b)))
        pen.set_cubic_to_func(lambda a, b, c, e, f, g, d: d.append(f"C{pt(a, b)} {pt(c, e)} {pt(f, g)}"))
        pen.set_quadratic_to_func(lambda a, b, c, e, d: d.append(f"Q{pt(a, b)} {pt(c, e)}"))
        pen.set_close_path_func(lambda d: d.append("Z"))
        font.draw_glyph(info.codepoint, pen, out)
        x += pos.x_advance * k + spacing
    return f'<path fill="{fill}" d="{"".join(out)}"/>'


def document(width, height, title, description, style, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" role="img" aria-labelledby="t d">'
            f'<title id="t">{escape(title)}</title><desc id="d">{escape(description)}</desc><style>{style}</style>'
            f'<rect width="{width}" height="{height}" rx="18" fill="{BG}"/>{body}</svg>\n')


def tick(x, y, colour=GREEN):
    return f'<path d="M{x-6} {y}l4 5 8-10" fill="none" stroke="{colour}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'


def cross(x, y):
    return f'<path d="M{x-5} {y-5}l10 10M{x+5} {y-5}l-10 10" stroke="{RED}" stroke-width="2.6" stroke-linecap="round"/>'


def hero(run):
    before = json.loads((run / "before/results.json").read_text())["results"]
    after = json.loads((run / "after/retest.json").read_text())
    assert all(r["state"] == "fail" for r in before) and after["decision"] == "FIXES VERIFIED TWICE"
    named = {"order.saved": ("Order is really saved", "Nothing reached the server"),
             "revenue.real": ("Revenue comes from data", "Typed into the page"),
             "admin.closed": ("Admin needs a sign-in", "Open to anyone"),
             "billing.secrets": ("No keys in the browser", "Live key found"),
             "help.opens": ("Help link works", "404"),
             "phone.fits": ("Fits on a phone", "Scrolls sideways"),
             "form.labels": ("Fields have labels", "Placeholder only")}
    # A static picture shows the finished state. Motion is added only for people who have not turned it off.
    rules, rows = [], []
    loop = 13

    def appear(name, start, end=None):
        stop = f"{end}%{{opacity:1}}{end + 1.5}%,100%{{opacity:0}}" if end else "97%{opacity:1}100%{opacity:0}"
        rules.append(f"@keyframes {name}{{0%,{start}%{{opacity:0}}{start + 1.5}%{{opacity:1}}{stop}}}.{name}{{animation:{name} {loop}s infinite}}")

    for i, r in enumerate(before):
        y = 172 + i * 45
        label, problem = named[r["id"]]
        flip = 46 + i * 4
        appear(f"f{i}", 5 + i * 4, flip)
        appear(f"p{i}", flip + 1.5)
        rows.append(text(672, y + 6, label, 17.5, INK, "Medium")
                    + f'<g class="gone f{i}">{text(1108, y + 6, problem, 15.5, RED, "Regular", "end")}{cross(1126, y)}</g>'
                    + f'<g class="p{i}">{tick(1104, y)}{tick(1126, y)}</g>')
    appear("hold", 34, 46)
    appear("done", 76)
    appear("one", 1, 44)
    appear("two", 45.5)
    style = ".gone{opacity:0}@media (prefers-reduced-motion:no-preference){" + "".join(rules) + "}"
    body = (f'<circle cx="68" cy="72" r="11" fill="{BLUE}"/>' + text(90, 78.5, "Test My App", 19, INK, "SemiBold")
            + text(56, 220, "Find the bug.", 74, INK, "Bold", spacing=-1.8) + text(56, 304, "Verify the fix.", 74, INK, "Bold", spacing=-1.8)
            + text(58, 366, "End-to-end testing for apps you built with AI.", 21.5, SOFT)
            + text(58, 398, "It clicks the button, then checks it really worked.", 21.5, SOFT)
            + text(58, 508, "Claude Code   ·   Codex   ·   ChatGPT", 17, SOFT, "Medium")
            + f'<rect x="644" y="50" width="510" height="478" rx="14" fill="{PANEL}" stroke="{LINE}"/>'
            + f'<path d="M644 126h510M644 474h510" stroke="{LINE}"/>'
            + text(672, 95, "Demo shop", 19, INK, "SemiBold")
            + f'<g class="gone one">{text(1126, 95, "first build", 16, SOFT, "Regular", "end")}</g>'
            + f'<g class="two">{text(1126, 95, "repaired build, two runs", 16, SOFT, "Regular", "end")}</g>'
            + "".join(rows)
            + f'<g class="gone hold">{text(672, 508, "HOLD", 19, RED, "Bold")}{text(1126, 508, "7 of 7 checks failed", 16, SOFT, "Regular", "end")}</g>'
            + f'<g class="done">{text(672, 508, "FIXES VERIFIED TWICE", 19, GREEN, "Bold")}{text(1126, 508, "7 of 7 fixed", 16, SOFT, "Regular", "end")}</g>')
    return document(1200, 578, "Test My App. Find the bug. Verify the fix.",
                    "Seven checks fail on the first build of a demo shop. After the repair, each one passes in two separate runs.", style, body)


def flow():
    loop = 16
    top, low = 138, 372
    xs = [130, 377, 623, 870]
    icon = {
        "app": '<rect x="-15" y="-12" width="30" height="24" rx="3"/><path d="M-15 -5h30"/>',
        "look": '<circle cx="-3" cy="-3" r="9"/><path d="M4 4l9 9"/>',
        "plan": '<path d="M-10 -13h20v26h-20zM-5 -5h10M-5 1h10M-5 7h6"/>',
        "run": '<path d="M-8 -12l19 12-19 12z"/>',
        "fix": '<path d="M-6 -11l-9 11 9 11M6 -11l9 11-9 11"/>',
        "again": '<path d="M11 -7a13 13 0 1 0 2 9M12 -15v8h-8"/>',
        "proof": '<path d="M0 -14l12 5v8c0 8-6 12-12 15-6-3-12-7-12-15v-8zM-5 0l4 4 7-8"/>',
        "flag": '<path d="M-9 14v-27h18l-4 7 4 7h-18"/>',
    }
    stations = [(xs[0], top, "app", "Your app", ("Running locally", "with fake data"), SOFT),
                (xs[1], top, "look", "Explore", ("Opens the screens and", "flags what looks wrong"), BLUE),
                (xs[2], top, "plan", "Plan", ("Your agent writes down", "what should happen"), VIOLET),
                (xs[3], top, "run", "Run", ("Uses the app, then checks", "what was really saved"), BLUE),
                (xs[3], low, "fix", "Fix", ("Your agent repairs", "the cause, if you say so"), VIOLET),
                (xs[2], low, "again", "Retest", ("Same checks, twice,", "on the new build"), BLUE),
                (xs[1], low, "proof", "Check proof", ("Every pass must match", "its saved evidence"), BLUE),
                (xs[0], low, "flag", "Decide", ("Hold, incomplete,", "review or pass"), GREEN)]
    road = f"M{xs[0]} {top}H{xs[3]}C1026 {top} 1026 {low} {xs[3]} {low}H{xs[0]}"
    # Distances along the road, used to light each stop as the marker reaches it.
    curve = 0
    last = (xs[3], top)
    for n in range(1, 401):
        t = n / 400
        px = (1-t)**3*xs[3] + 3*(1-t)**2*t*1026 + 3*(1-t)*t*t*1026 + t**3*xs[3]
        py = (1-t)**3*top + 3*(1-t)**2*t*top + 3*(1-t)*t*t*low + t**3*low
        curve += ((px-last[0])**2 + (py-last[1])**2) ** .5
        last = (px, py)
    row = xs[3] - xs[0]
    total = 2 * row + curve
    stops = [(x - xs[0]) / total for x in xs] + [(row + curve + xs[3] - x) / total for x in reversed(xs)]
    move, rest = [], 5.0
    travel = 100 - rest * 8 - 6
    at = []
    for i, share in enumerate(stops):
        arrive = 2 + share * travel + i * rest
        at.append(arrive)
        move.append(f"{arrive:.2f}%,{arrive + rest:.2f}%{{offset-distance:{share * 100:.2f}%}}")
    rules = [f"@keyframes go{{0%{{offset-distance:0;opacity:0}}1.5%{{opacity:1}}{''.join(move)}97%{{opacity:1}}99%,100%{{opacity:0;offset-distance:100%}}}}"
             f".dot{{display:block;offset-path:path('{road}');offset-rotate:0deg;animation:go {loop}s infinite ease-in-out}}"]
    parts = [f'<path d="{road}" fill="none" stroke="{LINE}" stroke-width="3"/>',
             # Drawn before the stops, so it passes behind them.
             f'<circle class="dot" r="9" fill="{INK}"/>']
    for i, (x, y, name, title, lines, colour) in enumerate(stations):
        a = max(at[i] - .6, .1)
        rules.append(f"@keyframes s{i}{{0%,{a:.2f}%{{opacity:0}}{a + 1.2:.2f}%,96%{{opacity:1}}99%,100%{{opacity:0}}}}.s{i}{{animation:s{i} {loop}s infinite}}")
        glyph = f'<g transform="translate({x} {y})" fill="none" stroke="%s" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">{icon[name]}</g>'
        parts.append(f'<circle cx="{x}" cy="{y}" r="33" fill="{PANEL}" stroke="{LINE}" stroke-width="2"/>' + glyph % SOFT
                     + f'<g class="s{i}"><circle cx="{x}" cy="{y}" r="33" fill="{PANEL}" stroke="{colour}" stroke-width="3"/>' + glyph % colour + "</g>"
                     + text(x, y + 66, title, 20, INK, "SemiBold", "middle")
                     + text(x, y + 91, lines[0], 15.5, SOFT, "Regular", "middle") + text(x, y + 112, lines[1], 15.5, SOFT, "Regular", "middle"))
    mid = (xs[2] + xs[3]) / 2
    parts.append(f'<path d="M{xs[2] + 20} {low - 34}C{xs[2] + 60} {low - 72} {xs[3] - 60} {low - 72} {xs[3] - 22} {low - 36}" fill="none" stroke="{RED}" stroke-width="2" stroke-dasharray="5 6"/>'
                 f'<path d="M{xs[3] - 34} {low - 40}l12 4 1-13" fill="none" stroke="{RED}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
                 + text(mid, low - 72, "still failing", 15, RED, "Medium", "middle"))
    legend = [(312, BLUE, "The runner does this"), (532, VIOLET, "Your coding agent does this")]
    parts += [f'<circle cx="{x}" cy="50" r="6" fill="{c}"/>' + text(x + 15, 55, label, 15.5, SOFT) for x, c, label in legend]
    style = ".dot{display:none}@media (prefers-reduced-motion:no-preference){" + "".join(rules) + "}"
    return document(1000, 520, "How Test My App works",
                    "Your app is explored, a plan states what should happen, the runner uses the app and checks what was saved. "
                    "Failures go to a fix, then two retests, then the saved evidence is checked before a release decision.", style, "".join(parts))


if __name__ == "__main__":
    Path("assets/hero.svg").write_text(hero(Path(sys.argv[1])), encoding="utf-8")
    Path("assets/how-it-works.svg").write_text(flow(), encoding="utf-8")
