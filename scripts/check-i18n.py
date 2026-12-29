#!/usr/bin/env python3
"""Verify relative links and structural sync in README.md and docs/i18n/**/*.md."""
import os
import re
import sys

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
actual_langs = sorted(
    name for name in os.listdir(os.path.join(ROOT, "docs/i18n"))
    if os.path.isdir(os.path.join(ROOT, "docs/i18n", name))
)
if actual_langs != sorted(LANGS):
    bad.append(("docs/i18n", f"language directories do not match LANGS: {set(actual_langs) ^ set(LANGS)}"))

texts = {}
for rel in FILES:
    full = os.path.join(ROOT, rel)
    if not os.path.isfile(full):
        bad.append((rel, "<missing file>"))
        continue
    text = open(full, encoding="utf8").read()
    texts[rel] = text
    if not text.strip():
        bad.append((rel, "<empty file>"))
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

# Structural sync: translations of a doc must keep the same heading count and
# fenced-code-block count, and expose the full 50-language switcher.
structure = {}
for lang in LANGS:
    for doc in TRANSLATED_DOCS:
        rel = f"docs/i18n/{lang}/{doc}"
        text = texts.get(rel)
        if text is None:
            continue
        headings = len(re.findall(r"^#{1,6} ", text, re.M))
        fences = text.count("```")
        structure.setdefault(doc, {}).setdefault((headings, fences), []).append(lang)
        nav_langs = set(re.findall(r"(?:\.\./)+(?:\.\./)?([A-Za-z-]+)/README\.md", text))
        missing_nav = [item for item in LANGS if item not in nav_langs]
        if missing_nav:
            bad.append((rel, f"language switcher misses: {', '.join(missing_nav[:3])}..."))

for doc, variants in structure.items():
    if len(variants) > 1:
        detail = "; ".join(f"{shape}: {len(langs)} langs" for shape, langs in sorted(variants.items()))
        bad.append((doc, f"translation structure drift (headings, fences): {detail}"))

if bad:
    for rel, target in bad:
        print(f"i18n issue in {rel}: {target}", file=sys.stderr)
    sys.exit(1)
print(f"i18n links OK ({len(FILES)} files, {len(LANGS)} languages; structure synced)")
