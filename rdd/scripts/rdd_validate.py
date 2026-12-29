"""Workspace invariant validation for rdd trackers."""

import json
import re
from graphlib import TopologicalSorter
from pathlib import Path

from rdd_model import *  # noqa: F401,F403


def section(text: str, heading: str) -> str:
    match = re.search(rf"^## {re.escape(heading)}\s*$", text, re.M)
    require(match, "task_files", f"missing section {heading}")
    start = match.end()
    nxt = re.search(r"^## ", text[start:], re.M)
    end = start + nxt.start() if nxt else len(text)
    return text[start:end].strip()


def load_ledger(root: Path) -> list[dict[str, object]]:
    path = root / "ledger.jsonl"
    if not path.is_file():
        return []
    entries: list[dict[str, object]] = []
    for number, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if not line:
            continue
        try:
            entry = json.loads(line)
        except json.JSONDecodeError as exc:
            fail("ledger_state", f"ledger.jsonl:{number}: {exc}")
        require(isinstance(entry, dict), "ledger_state", f"ledger.jsonl:{number}: not an object")
        require(
            entry.get("action") in LEDGER_ACTIONS,
            "ledger_state",
            f"ledger.jsonl:{number}: unknown action {entry.get('action')!r}",
        )
        for field in ("task", "status", "note"):
            require(field in entry, "ledger_state", f"ledger.jsonl:{number}: missing {field}")
        entries.append(entry)
    return entries


def lifecycle_entries(ledger: list[dict[str, object]], tid: str) -> list[dict[str, object]]:
    start = -1
    for index, entry in enumerate(ledger):
        if entry.get("task") == tid and entry.get("action") in ("start", "reopen"):
            start = index
    if start == -1:
        return []
    end = len(ledger)
    for index in range(start + 1, len(ledger)):
        entry = ledger[index]
        if entry.get("task") == tid and entry.get("action") == "done":
            end = index
            break
    return [e for e in ledger[start + 1 : end] if e.get("task") == tid]


def validate_ledger_state(tasks: dict[str, Task], ledger: list[dict[str, object]]) -> None:
    for tid, task in sorted(tasks.items()):
        transitions = [e for e in ledger if e.get("task") == tid and e.get("action") in LEDGER_TRANSITIONS]
        if task.status == "pending":
            if transitions:
                last = transitions[-1]
                require(
                    LEDGER_TRANSITIONS[last["action"]] == "pending",
                    "ledger_state",
                    f"{tid}: ledger action {last['action']} conflicts with pending status",
                )
            continue
        require(
            transitions,
            "ledger_state",
            f"{tid}: status {task.status} has no ledger transition (state lives only in chat?)",
        )
        last = transitions[-1]
        expected = LEDGER_TRANSITIONS[last["action"]]
        require(
            task.status == expected,
            "ledger_state",
            f"{tid}: status {task.status} conflicts with ledger action {last['action']}",
        )
        if task.status == "done":
            require(last["action"] == "done", "ledger_state", f"{tid}: done task has no done transition")
            evidence = section(task.body, "Verification evidence")
            require(
                str(last.get("note", "")) in evidence,
                "ledger_state",
                f"{tid}: done evidence does not match the ledger note",
            )


def validate_card(root: Path, ledger: list[dict[str, object]]) -> None:
    path = root / "card.json"
    require(path.is_file(), "card_pinned", "missing card.json")
    try:
        card = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        fail("card_pinned", f"card.json: {exc}")
    require(isinstance(card, dict), "card_pinned", "card.json must be an object")
    for field in CARD_FIELDS:
        require(field in card, "card_pinned", f"card.json: missing {field}")
    pin = card["pin"]
    require(isinstance(pin, dict), "card_pinned", "card.json: pin must be an object")
    for key in ("file", "revision", "turn"):
        require(
            isinstance(pin.get(key), str) and pin[key].strip(),
            "card_pinned",
            f"card.json: pin.{key} is empty",
        )
    require(isinstance(card["picture"], str) and card["picture"].strip(), "card_pinned", "card.json: picture is empty")
    require(isinstance(card["result"], str) and card["result"].strip(), "card_pinned", "card.json: result is empty")
    for field in ("changes", "stays", "risks", "assumptions", "acceptance"):
        require(isinstance(card[field], list), "card_pinned", f"card.json: {field} must be a list")
    pinned = [e for e in ledger if e.get("action") == "card" and e.get("status") == "pinned"]
    require(pinned, "card_pinned", "ledger.jsonl has no pinned card entry")
    expected_pin = f"{pin['file']} | {pin['revision']} | {pin['turn']}"
    require(
        any(str(entry.get("note", "")) == expected_pin for entry in pinned),
        "card_pinned",
        f"ledger card pin does not match card.json: expected {expected_pin!r}",
    )


def validate_questions(root: Path) -> None:
    path = root / "questions.md"
    if not path.is_file():
        return
    open_items = [
        line.strip()
        for line in path.read_text(encoding="utf-8").splitlines()
        if re.match(r"^\s*- \[ \]", line)
    ]
    require(not open_items, "open_questions", f"questions.md has {len(open_items)} open questions")


def validate_disjoint(tasks: dict[str, Task]) -> None:
    active = [(tid, set(task.files)) for tid, task in sorted(tasks.items()) if task.status == "active"]
    for index, (left_id, left_files) in enumerate(active):
        for right_id, right_files in active[index + 1 :]:
            overlap = sorted(left_files & right_files)
            require(
                not overlap,
                "disjoint_files",
                f"active tasks {left_id} and {right_id} share files: {overlap}",
            )


def validate(root: Path) -> tuple[dict[str, Task], dict[str, object]]:
    tz_path = root / "TZ.md"
    require(tz_path.is_file(), "tz_requirements", f"missing {tz_path}")
    requirements = parse_tz(tz_path.read_text(encoding="utf-8"))
    todo_path = root / "TODO.md"
    require(todo_path.is_file(), "todo_format", f"missing {todo_path}")
    entries = parse_todo(todo_path.read_text(encoding="utf-8"))
    task_paths = sorted((root / "tasks").glob("*.md"))
    require(task_paths, "todo_links_tasks", "tasks/ has no task files")
    tasks: dict[str, Task] = {}
    for path in task_paths:
        task = parse_task(path)
        require(task.id not in tasks, "todo_links_tasks", f"duplicate task id {task.id}")
        tasks[task.id] = task
    orphans = sorted(set(tasks) - set(entries))
    missing = sorted(set(entries) - set(tasks))
    require(
        not orphans,
        "todo_links_tasks",
        "orphan task files not indexed in TODO.md: "
        + ", ".join(tasks[tid].path.relative_to(root).as_posix() for tid in orphans),
    )
    require(
        not missing,
        "todo_links_tasks",
        "TODO.md entries without task files: " + ", ".join(str(entries[tid]["path"]) for tid in missing),
    )
    gate_to_task: dict[str, str] = {}
    for tid, task in sorted(tasks.items()):
        entry = entries[tid]
        require(
            entry["path"] == task.path.relative_to(root).as_posix(),
            "todo_links_tasks",
            f"{tid}: TODO path {entry['path']} does not match {task.path.name}",
        )
        require(
            set(entry["needs"]) == set(task.depends_on),
            "todo_links_tasks",
            f"{tid}: TODO/task dependencies differ",
        )
        require(entry["gate"] == task.gate_out, "todo_links_tasks", f"{tid}: TODO/task gate differs")
        gate = task.gate_out
        require(gate not in gate_to_task, "gate_unique", f"duplicate gate_out {gate}: {gate_to_task.get(gate)} and {tid}")
        gate_to_task[gate] = tid
        require(task.path.stem.split("-", 1)[0] == task.id, "task_files", f"{tid}: file name does not start with id")
        for scenario in task.scenarios:
            scenario_path = root / scenario
            require(scenario_path.is_file(), "task_refs", f"{tid}: missing scenario file {scenario}")
            stext = scenario_path.read_text(encoding="utf-8")
            require(stext.strip(), "task_refs", f"{tid}: empty scenario file {scenario}")
            require("Feature:" in stext and "Scenario:" in stext, "task_refs", f"{scenario}: not Gherkin")
        for contract in task.contracts:
            require((root / contract).is_file(), "task_refs", f"{tid}: missing contract {contract}")
        refs = refs_from_text(" ".join(task.tz))
        require(refs, "task_basis", f"{tid}: no FR/NFR reference in tz")
        unknown = refs - requirements
        require(not unknown, "task_basis", f"{tid}: unknown requirements {sorted(unknown)}")
        expected_mark = STATUS_MARK[task.status]
        require(
            str(entry["mark"]).lower() == expected_mark,
            "todo_mark",
            f"{tid}: TODO mark {entry['mark']!r} and task status {task.status} differ",
        )
    for tid, task in sorted(tasks.items()):
        for gate in task.depends_on:
            require(gate in gate_to_task, "gate_exists", f"{tid}: unknown gate {gate}")
    for tid, task in sorted(tasks.items()):
        if task.status in ("active", "done"):
            for gate in task.depends_on:
                producer = gate_to_task[gate]
                require(tasks[producer].status == "done", "gate_open", f"{tid}: gate {gate} is closed")
    validate_scenarios(root)
    validate_failure_modes(root)
    ledger = load_ledger(root)
    for tid, task in sorted(tasks.items()):
        if task.status != "done":
            continue
        evidence = section(task.body, "Verification evidence")
        require(evidence.lower() != "pending" and evidence, "evidence_format", f"{tid}: done without evidence")
        require(
            any(line.count("|") >= 2 for line in evidence.splitlines()),
            "evidence_format",
            f"{tid}: evidence must be command | observed result | limits",
        )
        passes = [e for e in lifecycle_entries(ledger, tid) if e.get("action") == "pass"]
        clean_tail = 0
        for entry in reversed(passes):
            if entry.get("status") == "clean":
                clean_tail += 1
            else:
                break
        require(clean_tail >= 2, "clean_passes", f"{tid}: done requires two consecutive clean passes")
        reviews = [e for e in lifecycle_entries(ledger, tid) if e.get("action") == "review"]
        require(
            any(entry.get("status") == "accept" for entry in reviews),
            "review_accepted",
            f"{tid}: done requires an accepted review",
        )
    validate_disjoint(tasks)
    validate_ledger_state(tasks, ledger)
    validate_card(root, ledger)
    validate_questions(root)
    covered: set[str] = set()
    for task in tasks.values():
        covered |= refs_from_text(" ".join(task.tz))
    uncovered = requirements - covered
    require(not uncovered, "coverage", f"uncovered requirements {sorted(uncovered)}")
    graph = {tid: {gate_to_task[gate] for gate in task.depends_on} for tid, task in tasks.items()}
    try:
        TopologicalSorter(graph).prepare()
    except Exception as exc:
        fail("acyclic", f"dependency cycle: {exc}")
    scenario_files = {p.resolve() for p in (root / "scenarios").glob("*.feature")}
    referenced = {(root / scenario).resolve() for task in tasks.values() for scenario in task.scenarios}
    orphan = sorted(str(p) for p in scenario_files - referenced)
    require(not orphan, "orphan_scenarios", f"orphan scenarios {orphan}")
    return tasks, entries
