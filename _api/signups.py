"""List the early-access sign-ups from aaronfrost.net/tools (Cloudflare KV, namespace SIGNUPS).
    python _api/signups.py"""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
def kv(*args):
    r = subprocess.run("npx wrangler kv " + " ".join(args) + " --binding SIGNUPS --remote", cwd=HERE, shell=True,
                       capture_output=True, text=True, creationflags=0x08000000 if os.name == "nt" else 0)
    if r.returncode:
        sys.exit(r.stderr.strip() or r.stdout.strip())
    return r.stdout
keys = [k["name"] for k in json.loads(kv("key", "list", "--prefix", "signup:"))]
rows = []
for k in keys:
    try:
        v = json.loads(kv("key", "get", '"' + k + '"'))
    except ValueError:
        v = {}
    rows.append((v.get("at", ""), k[len("signup:"):], v.get("country", "")))
for at, email, country in sorted(rows):
    print(at[:16].replace("T", " "), email, country)
print(len(rows), "sign-ups")
