#!/usr/bin/env python3
"""Verify relative links in README.md and docs/i18n/**/*.md."""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LANGS = ["en", "zh-CN", "es", "ja", "pt-BR", "de", "fr", "ko", "ru", "tr"]
FILES = ["README.md", "AGENTS.md", "TZ.md", "DIRECTION.md", "docs/i18n/README.md"]
FILES += [f"docs/i18n/{l}/README.md" for l in LANGS]
FILES += [f"docs/i18n/{l}/compaction-plus/README.md" for l in LANGS]

bad = []
for rel in FILES:
    full = os.path.join(ROOT, rel)
    if not os.path.isfile(full):
        bad.append((rel, "<missing file>"))
        continue
    text = open(full, encoding="utf8").read()
    for m in re.finditer(r'href="([^"]+)"', text):
        t = m.group(1)
        if not t.startswith(("http://", "https://", "#")):
            if not os.path.exists(os.path.normpath(os.path.join(os.path.dirname(full), t))):
                bad.append((rel, t))
    for m in re.finditer(r'\[[^\]]*\]\(([^)]+)\)', text):
        t = m.group(1)
        if not t.startswith(("http://", "https://", "#")):
            if not os.path.exists(os.path.normpath(os.path.join(os.path.dirname(full), t))):
                bad.append((rel, t))

if bad:
    for rel, target in bad:
        print(f"broken link in {rel}: {target}", file=sys.stderr)
    sys.exit(1)
print(f"i18n links OK ({len(FILES)} files)")
