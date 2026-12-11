"""Writes lib/site/preschool/colours.ts: each pre-school design's main colour (--c1), read from public/preschool/<id>.css.
Run from the repository root after convert.py: python3 scripts/preschool/colours.py"""
import json, re

designs = json.load(open("lib/site/preschool/templates/index.json"))
ids = [d["id"] if isinstance(d, dict) else d for d in (designs if isinstance(designs, list) else designs["designs"])]
out = {}
for i in ids:
    m = re.search(r"--c1:(#[0-9A-Fa-f]{6})", open(f"public/preschool/{i}.css").read())
    if not m:
        raise SystemExit(f"{i}: no --c1 colour")
    out[i] = m.group(1).upper()
lines = ["/** Generated from public/preschool/<id>.css by scripts/preschool/colours.py: each design's main colour (--c1). */",
         "export const PRESCHOOL_COLOURS: Readonly<Record<string, string>> = {"]
lines += [f'  "{k}": "{v}",' for k, v in out.items()]
lines += ["};", ""]
open("lib/site/preschool/colours.ts", "w").write("\n".join(lines))
print(f"{len(out)} colours")
