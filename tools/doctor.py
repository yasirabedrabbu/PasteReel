"""PasteReel diagnostics for local and CI environments."""
from pathlib import Path
import json
import os
import sys
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
BASE = os.getenv("PASTEREEL_URL", "http://localhost:3200")


def check(label, passed, detail=""):
    mark = "PASS" if passed else "FAIL"
    print(f"{mark:5} {label} {detail}")
    return passed


def main():
    results = []
    results.append(check("Python 3.11+", sys.version_info >= (3, 11), sys.version.split()[0]))
    results.append(check("package.json", (ROOT / "package.json").exists()))
    results.append(check("server entry", (ROOT / "server" / "server.mjs").exists()))
    results.append(check("starter component", (ROOT / "examples" / "starter.tsx").exists()))
    try:
        with urlopen(f"{BASE}/api/health", timeout=5) as response:
            health = json.loads(response.read())
        results.append(check("renderer API", health.get("ok") is True, BASE))
    except Exception as error:
        results.append(check("renderer API", False, str(error)))
    try:
        with urlopen(f"{BASE}/api/render-presets", timeout=5) as response:
            presets = json.loads(response.read())
        results.append(check("render presets", len(presets) >= 3, f"{len(presets)} available"))
    except Exception as error:
        results.append(check("render presets", False, str(error)))
    print(f"\n{sum(results)}/{len(results)} checks passed")
    return 0 if all(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
