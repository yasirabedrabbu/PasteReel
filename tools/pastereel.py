"""PasteReel command-line helper.

Usage:
  python tools/pastereel.py health
  python tools/pastereel.py presets
  python tools/pastereel.py status JOB_ID
"""
import argparse
import json
import os
import sys
from urllib.request import Request, urlopen

BASE = os.getenv("PASTEREEL_URL", "http://localhost:3200")
TOKEN = os.getenv("PASTEREEL_TOKEN", "")


def get(path):
    headers = {"Authorization": f"Bearer {TOKEN}"} if TOKEN else {}
    request = Request(BASE + path, headers=headers)
    with urlopen(request, timeout=30) as response:
        return json.loads(response.read())


def main():
    parser = argparse.ArgumentParser(description="Control a PasteReel renderer.")
    parser.add_argument("command", choices=["health", "presets", "status"])
    parser.add_argument("job_id", nargs="?")
    args = parser.parse_args()
    path = {"health": "/api/health", "presets": "/api/render-presets"}.get(args.command)
    if args.command == "status":
        if not args.job_id:
            parser.error("status requires JOB_ID")
        path = f"/api/jobs/{args.job_id}"
    try:
        print(json.dumps(get(path), indent=2))
    except Exception as error:
        print(f"PasteReel error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
