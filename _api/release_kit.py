"""Publishes the toolkit to buyers: the kit repo's committed files (git archive HEAD) as one zip with a VERSION file, into the
storefront Worker's KV (pkg:zip, pkg:version). Installers download it with a license key (POST /pkg) and check
GET /pkg/version every day for a newer one (the kit's install/update.ps1).

    python _api/release_kit.py          build and upload
    python _api/release_kit.py --dry    build only, print the version and size
"""
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import zipfile

KIT = "C:/Dev/turf/tools/gamedev-tools"
HERE = os.path.dirname(os.path.abspath(__file__))


def git(*args):
    return subprocess.run(["git", "-C", KIT, *args], capture_output=True, check=True).stdout


def main():
    head = git("rev-parse", "--short", "HEAD").decode().strip()
    day = git("log", "-1", "--format=%cs").decode().strip()
    version = f"{day}-{head}"
    buf = io.BytesIO(git("archive", "--format=zip", "HEAD"))
    with zipfile.ZipFile(buf, "a") as z:
        z.writestr("VERSION", version + "\n")
    data = buf.getvalue()
    path = os.path.join(tempfile.gettempdir(), "slpt-pkg.zip")
    with open(path, "wb") as f:
        f.write(data)
    meta = json.dumps({"version": version, "bytes": len(data), "at": int(time.time())})
    print(f"{version}: {len(data) / 1e6:.2f} MB")
    if "--dry" in sys.argv:
        return
    for args in (["pkg:zip", "--path", path], ["pkg:version", meta]):
        cmd = "npx wrangler kv key put " + " ".join(a if a.startswith("--") or a.startswith("pkg:") or a == path else json.dumps(a)
                                                     for a in args) + " --binding SIGNUPS --remote"
        r = subprocess.run(cmd, cwd=HERE, shell=True, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode:
            sys.exit(r.stdout + r.stderr)
    print("published")


if __name__ == "__main__":
    main()
