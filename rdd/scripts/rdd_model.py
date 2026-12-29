"""Task model and parsers for rdd workspaces."""

import json
import re
from dataclasses import dataclass
from pathlib import Path

TASK_LINE = re.compile(
    r"^- \[([ xX\-!])\] (\d{2,3}) (.+?) -- `(tasks/[^`]+\.md)` -- "
    r"(no deps|G\d+(?:,\s*G\d+)*) -> (G\d+) -- (.+)$"
)
CHECKBOX = re.compile(r"^\s*- \[[ xX\-!]\]", re.M)
FR_LINE = re.compile(r"^- (FR-\d+)\. ", re.M)
NFR_TABLE = re.compile(r"^\|\s*(NFR-\d+)\s*\|", re.M)
NFR_LINE = re.compile(r"^- (NFR-\d+)\. ", re.M)
RANGE = re.compile(r"\b(FR|NFR)-(\d+)\.\.(?:FR|NFR)-?(\d+)\b")
EXPLICIT = re.compile(r"\b(?:FR|NFR)-\d+\b")
STATUS_MARK = {"pending": " ", "active": "-", "done": "x", "blocked": "!"}
LEDGER_TRANSITIONS = {"start": "active", "done": "done", "reopen": "pending", "block": "blocked"}
LEDGER_ACTIONS = set(LEDGER_TRANSITIONS) | {"pass", "review", "card"}
CARD_FIELDS = ("pin", "picture", "result", "changes", "stays", "risks", "assumptions", "acceptance")
REQUIRED_FIELDS = (
    "id",
    "title",
    "priority",
    "status",
    "depends_on",
    "gate_out",
    "tz",
    "scenarios",
    "contracts",
    "files",
)

RULES = {
    "tz_no_tasks": "TZ.md contains no task checkboxes, task definitions or evidence",
    "tz_requirements": "TZ.md declares FR and NFR requirements",
    "todo_format": "TODO.md task lines are well-formed, unique and hold no Gherkin",
    "todo_links_tasks": "TODO.md and tasks/ match",
    "task_frontmatter": "task frontmatter carries required fields and types",
    "task_files": "task file has sections and bad before happy paths",
    "task_paths": "each bad path names its error outcome and invariant",
    "task_basis": "task cites existing TZ requirements",
    "task_refs": "task scenario and contract files exist and are Gherkin",
    "scenario_contract": "scenarios are tagged Gherkin with bad paths first and invariants",
    "failure_scenarios": "every failure mode row has a fix and a negative scenario",
    "gate_unique": "gate_out values are unique",
    "gate_exists": "every dependency gate is produced by a task",
    "todo_mark": "TODO mark matches task status",
    "gate_open": "active and done tasks have open gates",
    "evidence_format": "done task evidence is command | observed result | limits",
    "clean_passes": "done task has two consecutive clean passes",
    "review_accepted": "done task has an accepted review",
    "ledger_state": "task state matches ledger transitions and evidence",
    "disjoint_files": "active tasks own disjoint files",
    "card_pinned": "card.json holds a pinned result card and the ledger pin",
    "open_questions": "questions.md has no open questions",
    "coverage": "every TZ requirement is cited by a task",
    "acyclic": "dependency graph is acyclic",
    "orphan_scenarios": "every scenario file is referenced by a task",
    "selfcheck_picture": "a report opens with a picture, not prose",
    "selfcheck_audit": "a done report requires the final audit task",
}


@dataclass
class Task:
    id: str
    title: str
    priority: str
    status: str
    depends_on: list[str]
    gate_out: str
    tz: list[str]
    scenarios: list[str]
    contracts: list[str]
    files: list[str]
    path: Path
    body: str
    text: str


def fail(rule: str, message: str) -> None:
    raise ValueError(f"[{rule}] {message}")


def require(condition: object, rule: str, message: str) -> None:
    if not condition:
        fail(rule, message)


def receipt(note: str) -> bool:
    parts = note.split("|", 2)
    return len(parts) == 3 and all(part.strip() for part in parts)


def refs_from_text(text: str) -> set[str]:
    refs = set(EXPLICIT.findall(text))
    for kind, start, end in RANGE.findall(text):
        for number in range(int(start), int(end) + 1):
            refs.add(f"{kind}-{number:02d}")
    return refs


def parse_tz(text: str) -> set[str]:
    box = CHECKBOX.search(text)
    if box:
        line_start = text.rfind("\n", 0, box.start()) + 1
        line_end = text.find("\n", box.end())
        line = text[line_start : line_end if line_end != -1 else len(text)].strip()
        fail("tz_no_tasks", f"TZ.md contains a task checkbox: {line[:120]}")
    for pattern in (
        re.compile(r"^#{1,6}\s+(?:\d+[.)]?\s+)?(?:Task|Tasks|Story|Stories)\b.*$", re.M | re.I),
        re.compile(r"^\s*[-*]\s*\**\s*(?:Task|Story)\b.*$", re.M | re.I),
        re.compile(r"^\s*[-*]\s*\**\s*(?:Tasks|Stories)\s*:\s*\S.*$", re.M),
        re.compile(r"^\s*(?:\*\*)?\s*(?:Task|Tasks|Story|Stories)(?:\s+[A-Za-z0-9#.-]+)?\s*:\s*\S.*$", re.M),
        re.compile(r"^\s*Evidence:\s*.*$", re.M | re.I),
    ):
        match = pattern.search(text)
        if match:
            fail("tz_no_tasks", f"TZ.md contains a task definition or evidence: {match.group(0).strip()[:120]}")
    fr = set(FR_LINE.findall(text))
    nfr = set(NFR_TABLE.findall(text)) | set(NFR_LINE.findall(text))
    require(fr, "tz_requirements", "TZ.md has no FR requirements")
    require(nfr, "tz_requirements", "TZ.md has no NFR requirements")
    return fr | nfr


def parse_task(path: Path) -> Task:
    text = path.read_text(encoding="utf-8")
    require(text.startswith("---\n"), "task_frontmatter", f"{path}: missing frontmatter")
    end = text.find("\n---\n", 4)
    require(end != -1, "task_frontmatter", f"{path}: unclosed frontmatter")
    block, body = text[4:end], text[end + 5 :]
    meta: dict[str, object] = {}
    for raw in block.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        key, sep, value = line.partition(":")
        require(sep, "task_frontmatter", f"{path}: malformed frontmatter line: {line!r}")
        key, value = key.strip(), value.strip()
        if value.startswith("["):
            try:
                meta[key] = json.loads(value)
            except json.JSONDecodeError as exc:
                fail("task_frontmatter", f"{path}: bad list for {key}: {exc}")
        elif value.startswith('"'):
            try:
                meta[key] = json.loads(value)
            except json.JSONDecodeError as exc:
                fail("task_frontmatter", f"{path}: bad string for {key}: {exc}")
        elif value.startswith("'"):
            meta[key] = value[1:-1]
        else:
            meta[key] = value
    for field in REQUIRED_FIELDS:
        require(field in meta, "task_frontmatter", f"{path}: missing {field}")
    require(meta["status"] in STATUS_MARK, "task_frontmatter", f"{path}: bad status {meta['status']!r}")
    for field in ("depends_on", "tz", "scenarios", "contracts", "files"):
        require(isinstance(meta[field], list), "task_frontmatter", f"{path}: {field} must be a list")
    for field in ("id", "title", "priority", "gate_out"):
        require(isinstance(meta[field], str) and meta[field], "task_frontmatter", f"{path}: invalid {field}")
    require(re.fullmatch(r"G\d+", meta["gate_out"]), "task_frontmatter", f"{path}: bad gate_out")
    for gate in meta["depends_on"]:
        require(
            isinstance(gate, str) and re.fullmatch(r"G\d+", gate),
            "task_frontmatter",
            f"{path}: bad dependency {gate!r}",
        )
    for field in ("depends_on", "tz", "scenarios", "contracts", "files"):
        for item in meta[field]:
            require(isinstance(item, str) and item.strip(), "task_frontmatter", f"{path}: empty {field} item")
    require(meta["files"], "task_frontmatter", f"{path}: files must name at least one owned path")
    for heading in ("Outcome", "Subtasks", "Verification evidence"):
        require(
            re.search(rf"^## {re.escape(heading)}\s*$", body, re.M),
            "task_files",
            f"{path}: missing section {heading}",
        )
    require(re.search(r"^## Exit gate\b", body, re.M), "task_files", f"{path}: missing section Exit gate")
    bad = body.find("Bad path")
    good = body.find("Happy path")
    require(bad != -1 and good != -1 and bad < good, "task_files", f"{path}: bad/happy paths missing or out of order")
    for line in body.splitlines():
        if "Bad path" not in line:
            continue
        lower = line.lower()
        require(
            "then " in lower and "invariant:" in lower,
            "task_paths",
            f"{path}: bad path must name an error outcome and an invariant: {line.strip()[:100]}",
        )
    return Task(
        id=meta["id"],
        title=meta["title"],
        priority=meta["priority"],
        status=meta["status"],
        depends_on=list(meta["depends_on"]),
        gate_out=meta["gate_out"],
        tz=list(meta["tz"]),
        scenarios=list(meta["scenarios"]),
        contracts=list(meta["contracts"]),
        files=list(meta["files"]),
        path=path,
        body=body,
        text=text,
    )


def parse_todo(text: str) -> dict[str, dict[str, object]]:
    entries: dict[str, dict[str, object]] = {}
    for raw in text.splitlines():
        stripped = raw.strip()
        require(
            not stripped.startswith(("Feature:", "Scenario:")),
            "todo_format",
            "TODO.md holds Gherkin; move it to scenarios/",
        )
    for line in text.splitlines():
        if not re.match(r"^\s*- \[", line):
            continue
        match = TASK_LINE.match(line)
        require(match, "todo_format", f"TODO.md: malformed task line: {line}")
        mark, tid, title, path, deps, gate, scenarios = match.groups()
        require(tid not in entries, "todo_format", f"TODO.md: duplicate task {tid}")
        needs = [] if deps == "no deps" else [item.strip() for item in deps.split(",")]
        entries[tid] = {
            "mark": mark,
            "title": title,
            "path": path,
            "needs": needs,
            "gate": gate,
            "scenarios": scenarios,
        }
    require(entries, "todo_format", "TODO.md has no tasks")
    return entries


def parse_scenarios(text: str) -> list[dict[str, object]]:
    scenarios: list[dict[str, object]] = []
    current: dict[str, object] | None = None
    tags: list[str] = []
    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith("@"):
            tags.extend(line.split())
        elif line.startswith("Scenario:"):
            current = {"title": line[len("Scenario:") :].strip(), "tags": list(tags), "lines": []}
            scenarios.append(current)
            tags = []
        elif line.startswith("Feature:"):
            tags = []
        elif current is not None and line:
            current["lines"].append(line)
    return scenarios


def validate_scenarios(root: Path) -> None:
    for path in sorted((root / "scenarios").glob("*.feature")):
        scenarios = parse_scenarios(path.read_text(encoding="utf-8"))
        require(scenarios, "scenario_contract", f"{path.name}: no Scenario")
        seen_happy = False
        for scenario in scenarios:
            title = str(scenario["title"])
            tags = list(scenario["tags"])
            body = "\n".join(str(line) for line in scenario["lines"])
            if "@bad" in tags and seen_happy:
                fail("scenario_contract", f"{path.name}: bad path after happy path: {title}")
            if "@happy" in tags:
                seen_happy = True
            require(
                "@bad" in tags or "@happy" in tags,
                "scenario_contract",
                f"{path.name}: {title} needs @bad or @happy",
            )
            require(
                any(tag in ("@P0", "@P1") for tag in tags),
                "scenario_contract",
                f"{path.name}: {title} needs @P0 or @P1",
            )
            for keyword in ("Given ", "When ", "Then "):
                require(
                    re.search(rf"^{keyword}", body, re.M),
                    "scenario_contract",
                    f"{path.name}: {title} has no {keyword.strip()} step",
                )
            if "@bad" in tags:
                require(
                    "invariant:" in body,
                    "scenario_contract",
                    f"{path.name}: {title} names no invariant",
                )


def validate_failure_modes(root: Path) -> None:
    skill = root / "SKILL.md"
    if not skill.is_file():
        return
    text = skill.read_text(encoding="utf-8")
    match = re.search(r"^## Failure modes\s*$", text, re.M)
    require(match, "failure_scenarios", "SKILL.md has no Failure modes section")
    start = match.end()
    nxt = re.search(r"^## ", text[start:], re.M)
    end = start + nxt.start() if nxt else len(text)
    rows: list[tuple[str, str]] = []
    for raw in text[start:end].splitlines():
        line = raw.strip()
        if not line.startswith("|"):
            continue
        cells = [cell.strip() for cell in line.strip("|").split("|")]
        if len(cells) < 2 or cells[0].lower() == "symptom" or set(cells[0]) <= {"-", ": "}:
            continue
        rows.append((cells[0], cells[1]))
    require(rows, "failure_scenarios", "Failure modes table has no rows")
    titles: list[str] = []
    for path in sorted((root / "scenarios").glob("*.feature")):
        for scenario in parse_scenarios(path.read_text(encoding="utf-8")):
            titles.append(str(scenario["title"]))
    for symptom, fix in rows:
        require(fix, "failure_scenarios", f"failure mode has no fix: {symptom}")
        require(
            any(symptom in title for title in titles),
            "failure_scenarios",
            f"failure mode has no negative scenario: {symptom}",
        )


