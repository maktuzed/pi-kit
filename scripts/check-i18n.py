#!/usr/bin/env python3
"""Verify links, structural parity, code blocks, and semantic markers for i18n docs."""
import json
import os
import re
import sys
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LANGS = [
    "en", "zh-CN", "es", "ja", "pt-BR", "de", "fr", "ko", "ru", "tr",
    "hi", "bn", "ar", "id", "ur", "vi", "fa", "sw", "mr", "te",
    "ta", "pa", "gu", "th", "fil", "ms", "pl", "nl", "it", "sv",
    "no", "da", "fi", "cs", "sk", "hu", "ro", "bg", "el", "he",
    "am", "ha", "yo", "zu", "af", "ca", "sr", "hr", "kn", "my",
]
TRANSLATED_DOCS = ["README.md", "TZ.md", "DIRECTION.md", "AGENTS.md", "compaction-plus/README.md"]
FILES = ["README.md", "AGENTS.md", "TZ.md", "DIRECTION.md", "compaction-plus/README.md", "docs/i18n/README.md"]
for lang in LANGS:
    for doc in TRANSLATED_DOCS:
        FILES.append(f"docs/i18n/{lang}/{doc}")

# Language-independent semantic anchors derived from the canonical docs. Every
# anchor is also checked against the source document, so stale checker lists
# fail loudly instead of silently drifting from the docs.
SEMANTIC_MARKERS = {
    "README.md": [
        "6", "3", "1.12", "pi install git:github.com/maktuzed/pi-kit",
        "compaction-plus", "handoff", "connect-timeout", "thinking-levels", "roi",
        "rdd", "ponytail", "write-a-skill", "docs/ARCHITECTURE.md",
        "read", "bash", "edit", "write", "/roi", "PI_ROI_DIR", "PI_THINKING_PROVIDERS",
        "check:package", "bench:offline", "CHANGELOG.md",
    ],
    "TZ.md": [
        "read", "bash", "edit", "write", "npm test", "npm run test:coverage",
        "check:package", "bench:offline", "docs/ARCHITECTURE.md",
    ],
    "DIRECTION.md": ["roi", "npm run roi", "bench/", "bench/tb/", "715", "10"],
    "AGENTS.md": [
        "npm test", "customPrompt", "forceSystemPrompt", "cancel: true", "ctx.abort()",
        "bench/", "docs/ARCHITECTURE.md", "check:package", "bench:offline",
        "read", "bash", "edit", "write",
    ],
    "compaction-plus/README.md": [
        "compact()", "session_before_compact", "turn_end", "2000", "2048", "SKILL.md",
        "npm test", "readFiles", "modifiedFiles", "120", "800", "50", "docs/ARCHITECTURE.md",
    ],
}

assert "uk" not in LANGS, "Ukrainian must not be included"
assert len(LANGS) == len(set(LANGS)) == 50, f"expected 50 languages, got {len(LANGS)}"

package = json.load(open(os.path.join(ROOT, "package.json"), encoding="utf8"))
PACKAGE_COUNTERS = (str(len(package["pi"]["extensions"])), str(len(package["pi"]["skills"])))
assert PACKAGE_COUNTERS == ("6", "3"), f"unexpected package counters: {PACKAGE_COUNTERS}"


def norm_digits(text: str) -> str:
    out = []
    for ch in text:
        if ch.isdecimal():
            try:
                out.append(str(unicodedata.decimal(ch)))
            except ValueError:
                out.append(ch)
        else:
            out.append(ch)
    return "".join(out)


def shape(text: str) -> tuple[int, int]:
    headings = len(re.findall(r"^#{1,6} ", text, re.M))
    fences = text.count("```")
    return headings, fences


def code_blocks(text: str) -> list[str]:
    return re.findall(r"```[^\n]*\n(.*?)```", text, re.S)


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

# Validate semantic anchors against the canonical documents first.
source_blocks = {}
source_shape = {}
for doc in TRANSLATED_DOCS:
    text = texts.get(doc, "")
    source_shape[doc] = shape(text)
    source_blocks[doc] = code_blocks(text)
    normalized = norm_digits(text)
    for marker in SEMANTIC_MARKERS.get(doc, []):
        if norm_digits(marker) not in normalized:
            bad.append((doc, f"source is missing semantic marker: {marker}"))
    if doc == "README.md":
        for counter in PACKAGE_COUNTERS:
            if counter not in normalized:
                bad.append((doc, f"source is missing package counter: {counter}"))
if "50" not in norm_digits(texts.get("README.md", "")):
    bad.append(("README.md", "source README must mention the 50-language count"))

# Structural and semantic sync: translations keep the source heading/fence
# shape, identical fenced command blocks, the full 50-language switcher, and
# every language-independent semantic marker.
structure = {}
for lang in LANGS:
    for doc in TRANSLATED_DOCS:
        rel = f"docs/i18n/{lang}/{doc}"
        text = texts.get(rel)
        if text is None:
            continue
        current_shape = shape(text)
        structure.setdefault(doc, {}).setdefault(current_shape, []).append(lang)
        if current_shape != source_shape[doc]:
            bad.append((rel, f"structure drift: expected {source_shape[doc]} (headings, fences), got {current_shape}"))
        if code_blocks(text) != source_blocks[doc]:
            bad.append((rel, "fenced code blocks differ from source commands"))
        nav_langs = set(re.findall(r"(?:\.\./)+(?:\.\./)?([A-Za-z-]+)/README\.md", text))
        missing_nav = [item for item in LANGS if item not in nav_langs]
        if missing_nav:
            bad.append((rel, f"language switcher misses: {', '.join(missing_nav[:3])}..."))
        normalized = norm_digits(text)
        for marker in SEMANTIC_MARKERS.get(doc, []):
            if norm_digits(marker) not in normalized:
                bad.append((rel, f"missing semantic marker: {marker}"))
        if doc == "README.md":
            for counter in PACKAGE_COUNTERS:
                if counter not in normalized:
                    bad.append((rel, f"missing package counter: {counter}"))

for doc, variants in structure.items():
    if len(variants) > 1:
        detail = "; ".join(f"{s}: {len(langs)} langs" for s, langs in sorted(variants.items()))
        bad.append((doc, f"translation structure drift (headings, fences): {detail}"))

if bad:
    for rel, target in bad:
        print(f"i18n issue in {rel}: {target}", file=sys.stderr)
    sys.exit(1)
print(
    f"i18n links OK ({len(FILES)} files, {len(LANGS)} languages; "
    "structure, code blocks, counters and semantic markers synced)"
)
