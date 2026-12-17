#!/usr/bin/env python3
"""Point WavePlay at your own domain.

Usage:  python3 scripts/set-site-url.py https://audio.example.com

Rewrites the canonical/OG/sitemap URLs (which ship with the placeholder
https://waveplay.app) across every HTML file, the sitemap and robots.txt.
Run it from the project root, then redeploy.
"""
import os, sys, re

OLD = "https://waveplay.app"

def main():
    if len(sys.argv) != 2 or not sys.argv[1].startswith("http"):
        print(__doc__)
        sys.exit(1)
    new = sys.argv[1].rstrip("/")
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    changed = 0
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in (".git", "node_modules")]
        for name in filenames:
            if not name.endswith((".html", ".xml", ".txt", ".webmanifest", ".js")):
                continue
            path = os.path.join(dirpath, name)
            with open(path, encoding="utf-8") as f:
                text = f.read()
            if OLD not in text:
                continue
            with open(path, "w", encoding="utf-8") as f:
                f.write(text.replace(OLD, new))
            changed += 1
    print(f"Rewrote {changed} file(s) to {new}")

if __name__ == "__main__":
    main()
