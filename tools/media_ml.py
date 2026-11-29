"""Local media intelligence for PasteReel.

Uses standard-library audio analysis and optional Pillow image analysis.
No cloud API, model key, or GPU is required.
"""
from pathlib import Path
import argparse
import json
import math
import struct
import wave
import re


def audio_report(path):
    with wave.open(str(path), "rb") as audio:
        rate, channels, width = audio.getframerate(), audio.getnchannels(), audio.getsampwidth()
        frames = audio.readframes(audio.getnframes())
    values = struct.unpack("<" + "h" * (len(frames) // 2), frames) if width == 2 else []
    if not values:
        return {"file": str(path), "error": "Only 16-bit WAV is supported"}
    rms = math.sqrt(sum(value * value for value in values) / len(values))
    peak = max(abs(value) for value in values)
    silence = sum(abs(value) < 500 for value in values) / len(values)
    return {"file": str(path), "seconds": round(len(values) / rate / channels, 2),
            "sample_rate": rate, "rms_db": round(20 * math.log10(max(rms, 1) / 32768), 2),
            "peak_db": round(20 * math.log10(max(peak, 1) / 32768), 2),
            "silence_ratio": round(silence, 3),
            "warnings": ["mostly silent"] if silence > .65 else []}


def image_report(path):
    try:
        from PIL import Image, ImageStat
        image = Image.open(path).convert("RGB")
        width, height = image.size
        mean = sum(ImageStat.Stat(image).mean) / 3
        ratio = width / height if height else 0
        kind = "portrait" if ratio < .85 else "landscape" if ratio > 1.15 else "square"
        return {"file": str(path), "width": width, "height": height, "type": kind,
                "brightness": round(mean, 1), "quality": "low" if min(width, height) < 720 else "good"}
    except ImportError:
        return {"file": str(path), "error": "Install Pillow for image analysis"}


def audit(root):
    ignored = {"node_modules", ".git", ".jobs", ".data", ".assets"}
    assets = [p for p in Path(root).rglob("*") if not any(part in ignored for part in p.parts)]
    return {"images": sum(p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"} for p in assets),
            "audio": sum(p.suffix.lower() in {".wav", ".mp3", ".m4a"} for p in assets),
            "subtitles": sum(p.suffix.lower() in {".srt", ".vtt"} for p in assets),
            "empty_files": [str(p) for p in assets if p.is_file() and p.stat().st_size == 0]}


def subtitles(path):
    text = Path(path).read_text(encoding="utf-8-sig")
    blocks = re.split(r"\n\s*\n", text.replace("\r\n", "\n"))
    rows = []
    for block in blocks:
        match = re.search(r"(\d\d):(\d\d):(\d\d),(\d\d\d)\s*-->\s*(\d\d):(\d\d):(\d\d),(\d\d\d)", block)
        lines = block.splitlines()
        if not match or len(lines) < 3:
            continue
        values = list(map(int, match.groups()))
        start = values[0] * 3600 + values[1] * 60 + values[2] + values[3] / 1000
        end = values[4] * 3600 + values[5] * 60 + values[6] + values[7] / 1000
        rows.append({"start": round(start, 3), "end": round(end, 3), "text": " ".join(lines[2:]).strip()})
    return {"captions": rows, "count": len(rows), "duration": rows[-1]["end"] if rows else 0}


def relevance(script, image):
    words = set(re.findall(r"[a-z]{3,}", Path(script).read_text(encoding="utf-8").lower()))
    name = set(re.findall(r"[a-z]{3,}", Path(image).stem.lower()))
    score = min(100, round(len(words & name) / max(1, len(name)) * 100))
    return {"image": str(image), "score": score, "matched": sorted(words & name)}


def main():
    parser = argparse.ArgumentParser(description="Analyze PasteReel media locally.")
    parser.add_argument("command", choices=["audio", "image", "audit", "captions", "relevance"])
    parser.add_argument("path", nargs="?", default=".")
    args = parser.parse_args()
    if args.command == "audio":
        result = audio_report(args.path)
    elif args.command == "image":
        result = image_report(args.path)
    elif args.command == "captions":
        result = subtitles(args.path)
    elif args.command == "relevance":
        script, image = args.path.split("|", 1)
        result = relevance(script, image)
    else:
        result = audit(args.path)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
