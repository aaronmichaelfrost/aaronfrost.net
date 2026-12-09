"""Storefront A/B results: aaronstools.dev (A, Aaron's name) vs sigmalabs.tools (B, the Sigma Labs brand).

    python _api/abtest.py            totals per site: visitors, views, Buy clicks, Buy clicks per visitor
    python _api/abtest.py --days     the same per day
    python _api/abtest.py --sources  visitors and Buy clicks per site by where they came from

Real sales per site: Polar > Sales, each order's checkout link (labels aaronstools.dev / sigmalabs.tools).
"""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))

def q(sql):
    r = subprocess.run(f'npx --yes wrangler@3 d1 execute storefront-ab --remote --json --command "{sql}"', cwd=HERE, shell=True,
                       capture_output=True, text=True, creationflags=0x08000000 if os.name == "nt" else 0)
    try:
        return json.loads(r.stdout)[0]["results"]
    except Exception:
        sys.exit("wrangler failed:\n" + r.stdout[-800:] + r.stderr[-800:])

def table(rows, keys):
    out = {}
    for row in rows:
        k = tuple(row[x] for x in keys); out.setdefault(k, {"visitor": 0, "view": 0, "buy": 0})[row["ev"]] = row["n"]
    print(" | ".join(keys + ["visitors", "views", "buy clicks", "buy/visitor"]))
    for k, v in sorted(out.items()):
        rate = f"{100 * v['buy'] / v['visitor']:.1f}%" if v["visitor"] else "-"
        print(" | ".join(list(map(str, k)) + [str(v["visitor"]), str(v["view"]), str(v["buy"]), rate]))

if "--days" in sys.argv:
    table(q("SELECT day, site, ev, SUM(n) AS n FROM hits GROUP BY day, site, ev"), ["day", "site"])
elif "--sources" in sys.argv:
    table(q("SELECT site, src, ev, SUM(n) AS n FROM hits GROUP BY site, src, ev"), ["site", "src"])
else:
    table(q("SELECT site, ev, SUM(n) AS n FROM hits GROUP BY site, ev"), ["site"])
