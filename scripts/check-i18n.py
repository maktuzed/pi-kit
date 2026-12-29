#!/usr/bin/env python3
"""Verify relative links in README.md and docs/i18n/**/*.md."""
import os
import re
import sys

if len(sys.argv) > 1:
    if len(sys.argv) == 2 and sys.argv[1] in ("-h", "--help"):
        print("usage: scripts/check-i18n.py [--help]\nVerify relative links in README.md and docs/i18n/**/*.md.")
        raise SystemExit(0)
    print("usage: scripts/check-i18n.py [--help]", file=sys.stderr)
    raise SystemExit(2)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LANGS = [
    "en", "zh-CN", "es", "ja", "pt-BR", "de", "fr", "ko", "ru", "tr",
    "hi", "bn", "ar", "id", "ur", "vi", "fa", "sw", "mr", "te",
    "ta", "pa", "gu", "th", "fil", "ms", "pl", "nl", "it", "sv",
    "no", "da", "fi", "cs", "sk", "hu", "ro", "bg", "el", "he",
    "am", "ha", "yo", "zu", "af", "ca", "sr", "hr", "kn", "my",
]
TRANSLATED_DOCS = ["README.md", "TZ.md", "DIRECTION.md", "AGENTS.md", "compaction-plus/README.md"]
FILES = ["README.md", "AGENTS.md", "TZ.md", "DIRECTION.md", "docs/i18n/README.md"]
for lang in LANGS:
    for doc in TRANSLATED_DOCS:
        FILES.append(f"docs/i18n/{lang}/{doc}")

assert "uk" not in LANGS, "Ukrainian must not be included"
assert len(LANGS) == len(set(LANGS)) == 50, f"expected 50 languages, got {len(LANGS)}"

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
print(f"i18n links OK ({len(FILES)} files, {len(LANGS)} languages)")
