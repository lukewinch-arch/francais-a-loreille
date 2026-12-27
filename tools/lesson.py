#!/usr/bin/env python3
"""Turns a lesson written in a short text format into course.json. Usage: python3 tools/lesson.py lesson.txt [...]

One thing per line. {curly brackets} mark French inside an English line. Blank lines and lines starting # are ignored.

  @lesson a12-1 | Qui je suis | Who I am | the Jura | The scene, in English.      (replaces the lesson with this id,
  @story ...    @open ...    @role ...    @out ...                                  or the planned one with this English title)
  @d                                     dialogue, y = Luke, t = the other person
  y French | English
  t French | English
  @i a | French | English | build-up ; build-up        item a12-1a. Then any of:
  in ...    note ...    ask ...    rule id    p first // second or - // third // fourth
  orders other word order ; another (or -)    decoys wrong = why ; wrong = why    readen clearer English
  @r rule-id < c                         a rule, taught before item c
  say ...    try English => French    check English => French
  @c 3                                   a situation, once three phrases are in
  set ...    cue French    do ...    fr ...    cheer ...    also other answer ; another
  @b c ...                               a bridge before item c
  @rule id | unit | title | text | watch out     an entry in the unit's rule list. Then:
  ex French = English    q question | English or - | right ; wrong ; wrong | why
  @nouns m word:english word:two_words
  @say fr|en word = respelling
"""
import json, re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
clean = lambda s: s.strip().replace("’", "'")

def parts(s):
    out = []
    for p in re.split(r"(\{[^}]*\})", clean(s)):
        if p.startswith("{"): out.append({"fr": p[1:-1].strip()})
        else:
            p = re.sub(r"^[\s.,;:!?]+", "", p).strip()
            if p: out.append(p)
    return out
one = lambda s: (lambda p: p[0] if len(p) == 1 and isinstance(p[0], str) else p)(parts(s))
semi = lambda s: [clean(x) for x in s.split(" ; ") if clean(x)]

def parse(text):
    L, extra, cur = None, {"rules": [], "nouns": {}, "say": {}}, {}
    for n, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"): continue
        head, _, rest = line.partition(" ")
        rest = clean(rest)
        try:
            if head == "@lesson":
                i, fr, en, place, scene = [clean(x) for x in rest.split("|")]
                L = {"id": i, "fr": fr, "en": en, "place": place, "scene": scene, "story": [], "dialogue": [], "opening": [], "items": [], "rules": [], "bridges": {}, "combos": [], "roleplay": [], "outro": []}
                cur = L
            elif head in ("@story", "@open", "@role", "@out"):
                L[{"@story": "story", "@open": "opening", "@role": "roleplay", "@out": "outro"}[head]] = parts(rest)
            elif head == "@d": cur = L
            elif head in "yt" and cur is L:
                fr, en = [clean(x) for x in rest.split("|")]; L["dialogue"].append(["you" if head == "y" else "them", fr, en])
            elif head == "@i":
                f = [clean(x) for x in rest.split("|")]; cur = {"id": L["id"] + f[0], "fr": f[1], "en": f[2]}
                if len(f) > 3 and f[3]: cur["build"] = semi(f[3])
                L["items"].append(cur)
            elif head == "@r":
                i, b = rest.split("<"); cur = {"id": clean(i), "before": L["id"] + clean(b), "say": [], "tries": []}; L["rules"].append(cur)
            elif head == "@c": cur = {"after": int(rest)}; L["combos"].append(cur)
            elif head == "@b": k, _, t = rest.partition(" "); L["bridges"][L["id"] + k] = parts(t)
            elif head == "@rule":
                f = [clean(x) for x in rest.split("|")]; cur = {"id": f[0], "unit": f[1], "title": f[2], "text": f[3], "ex": []}
                if len(f) > 4 and f[4]: cur["watch"] = f[4]
                cur["quick"] = []; extra["rules"].append(cur)
            elif head == "@quick": cur = {"id": rest, "quick": []}; extra["rules"].append(cur)
            elif head == "@nouns":
                g, *ws = rest.split(); extra["nouns"].setdefault(g, {}).update({w.split(":")[0]: w.split(":")[1].replace("_", " ") for w in ws})
            elif head == "@say": g, _, t = rest.partition(" "); a, b = t.split(" = "); extra["say"].setdefault(g, {})[a.strip()] = b.strip()
            elif head == "in": cur["intro"] = rest
            elif head == "note": cur["note"] = parts(rest)
            elif head in ("ask", "rule", "readen"): cur["readEn" if head == "readen" else head] = rest
            elif head == "p": cur["prompts"] = [None if x.strip() == "-" else clean(x) for x in rest.split("//")]
            elif head == "orders": cur["orders"] = [] if rest == "-" else semi(rest)
            elif head == "decoys": cur["decoys"] = [[clean(y) for y in x.split(" = ")] for x in semi(rest)]
            elif head == "say": cur["say"] = parts(rest)
            elif head in ("try", "check"):
                en, fr = rest.split("=>"); q = {"en": one(en), "fr": clean(fr)}
                if head == "try": cur["tries"].append(q)
                else: cur["check"] = q
            elif head in ("set", "cue", "do", "fr", "cheer"): cur[{"set": "setup", "do": "prompt"}.get(head, head)] = rest
            elif head == "also": cur["also"] = semi(rest)
            elif head == "ex": cur["ex"].append([clean(x) for x in rest.split(" = ")])
            elif head == "q":
                q, en, opts, why = [clean(x) for x in rest.split("|")]; e = {"q": q, "opts": semi(opts), "why": why}
                if en != "-": e = {"q": q, "en": en, "opts": semi(opts), "why": why}
                cur["quick"].append(e)
            else: raise ValueError("unknown word " + head)
        except Exception as e: raise SystemExit(f"line {n}: {e}\n  {line}")
    return L, extra

def check(L, course):
    bad = []
    say = lambda c, m: None if c else bad.append(m)
    ids = [i["id"] for i in L["items"]]
    say(len(ids) in (10, 11) and len(set(ids)) == len(ids), f"{len(ids)} items")
    say(8 <= len(L["dialogue"]) <= 11, f"{len(L['dialogue'])} dialogue lines"); say(len(L["combos"]) == 5, f"{len(L['combos'])} combos")
    for k in ("story", "opening", "roleplay", "outro"): say(L[k], "no " + k)
    known = {r["id"] for r in course["rules"]}
    for r in L["rules"]:
        say(r["id"] in known, "unknown rule " + r["id"]); say(r["before"] in ids, "rule before " + r["before"]); say(r["say"] and r["tries"] and r.get("check"), "rule incomplete " + r["id"])
    for b in L["bridges"]: say(b in ids, "bridge before " + b)
    for i in L["items"]:
        say(i.get("intro") and len(i.get("prompts", [])) == 4 and all(i["prompts"][k] for k in (0, 2, 3)), "item incomplete " + i["id"])
        say((i.get("prompts") or [0, 0])[1] or i.get("ask"), "needs ask or a second prompt: " + i["id"]); say(not i.get("rule") or i["rule"] in known, "unknown rule on " + i["id"])
        for b in i.get("build", []): say(re.sub(r"\W+", " ", i["fr"].lower()).strip().endswith(re.sub(r"\W+", " ", b.lower()).strip()), f"build-up isn't the end of {i['id']}: {b}")
    for c in L["combos"]: say(c.get("prompt") and c.get("fr") and 1 <= c["after"] <= len(ids), "combo incomplete"); say(not c.get("cue") or c.get("setup"), "cue without set")
    other = {re.sub(r"\W+", " ", i["fr"].lower()).strip(): i["id"] for l in course["levels"] for u in l["units"] for s in u["lessons"] if s.get("id") != L["id"] for i in s.get("items", [])}
    for i in L["items"]: k = re.sub(r"\W+", " ", i["fr"].lower()).strip(); say(k not in other, f"{i['id']} repeats {other.get(k)}")
    def english(x):                                   # Emma can't read French: look for it outside the brackets
        if isinstance(x, str): yield x
        elif isinstance(x, list):
            for y in x:
                if isinstance(y, str): yield y
    texts = [t for k in ("story", "opening", "roleplay", "outro") for t in english(L[k])] + [t for v in L["bridges"].values() for t in english(v)] + [d[2] for d in L["dialogue"]]
    for i in L["items"]: texts += [i["en"], i.get("ask", ""), i["intro"], *english(i.get("note", [])), *[p for p in i["prompts"] if p]]
    for r in L["rules"]: texts += [t for x in [r["say"], *[q["en"] for q in r["tries"]], r["check"]["en"]] for t in english(x)]
    for c in L["combos"]: texts += [c.get("setup", ""), c["prompt"], c.get("cheer", "")]
    for t in texts:
        say("{" not in t, "brackets aren't allowed here: " + t)
        w = [x for x in re.findall(r"[\w'’]+", t) if (re.search(r"[À-ÿ]", x) or x.lower() in {"je", "le", "la", "les", "est", "vous", "tu", "une", "du", "des", "avec", "pas", "ne"}) and re.sub(r"'s$", "", x.lower()) not in {k.lower() for k in course["pronounce"]["en"]}]
        say(not w, f"French in an English line {w}: {t}")
    return bad

def main():
    P = ROOT / "course.json"; course = json.loads(P.read_text()); failed = False
    for f in sys.argv[1:]:
        L, extra = parse(Path(f).read_text())
        for r in extra["rules"]:
            old = next((x for x in course["rules"] if x["id"] == r["id"]), None)
            if old: old.update(r)
            else:
                at = max([k for k, x in enumerate(course["rules"]) if x["unit"] <= r["unit"]] or [-1]) + 1; course["rules"].insert(at, r)
        for g, ws in extra["nouns"].items(): course["nouns"][g].update(ws)
        for g, ws in extra["say"].items(): course["pronounce"][g].update(ws)
        for k in ("rules", "bridges"):
            if not L[k]: del L[k]
        L.setdefault("rules", []); L.setdefault("bridges", {})
        bad = check(L, course)
        for u in (u for l in course["levels"] for u in l["units"]):
            for k, s in enumerate(u["lessons"]):
                if s.get("id") == L["id"] or (s.get("planned") and s["en"] == L["en"] and u["id"].replace(".", "").lower() == L["id"].split("-")[0]): u["lessons"][k] = L; break
            else: continue
            break
        else: bad.append("no place in the course for " + L["id"])
        for b in bad: print(f"  {L['id']}: {b}")
        failed |= bool(bad)
    if failed: raise SystemExit("nothing written")
    for r in course["rules"]:                         # the line with the gap is the question, the other is its English
        for q in r.get("quick", []):
            if "___" in q.get("en", "") and "___" not in q["q"]: q["q"], q["en"] = q["en"], q["q"]
    P.write_text(json.dumps(course, ensure_ascii=False, indent=1))
if __name__ == "__main__": main()
