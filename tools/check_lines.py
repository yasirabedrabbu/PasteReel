"""Fail when application source files exceed the project line limit."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
LIMIT = 100
SKIP = {"node_modules", ".jobs", ".git", ".data", ".assets"}
EXTENSIONS = {".js", ".mjs", ".ts", ".tsx", ".py", ".css", ".html"}


def files():
    for path in ROOT.rglob("*"):
        if path.suffix in EXTENSIONS and not any(part in SKIP for part in path.parts):
            yield path


def main():
    failures = []
    for path in files():
        count = len(path.read_text(encoding="utf-8").splitlines())
        if count > LIMIT:
            failures.append((path.relative_to(ROOT), count))
    for path, count in failures:
        print(f"{path}: {count} lines (limit {LIMIT})")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
