"""Deterministic state mutations for rdd trackers."""

import json
import re
import time
from pathlib import Path
from tempfile import NamedTemporaryFile

from rdd_model import *  # noqa: F401,F403


def ready_tasks(tasks: dict[str, Task], entries: dict[str, object]) -> list[str]:
    gate_to_task = {task.gate_out: tid for tid, task in tasks.items()}
    ready = []
    for tid, task in sorted(tasks.items()):
        if task.status != "pending":
            continue
        if all(tasks[gate_to_task[gate]].status == "done" for gate in task.depends_on):
            ready.append(tid)
    return ready


def format_task(task: Task, mark: str) -> str:
    deps = ",".join(task.depends_on) or "none"
    return f"{task.id} [{mark}] {task.title} -> {task.gate_out} needs {deps}"


def update_status(text: str, status: str) -> str:
    updated, count = re.subn(r"^status: .+$", f"status: {status}", text, count=1, flags=re.M)
    require(count == 1, "task_frontmatter", "task status field not found")
    return updated


def update_todo(text: str, tid: str, mark: str) -> str:
    pattern = re.compile(rf"^(- \[)[ xX\-!](\] {re.escape(tid)} )", re.M)
    updated, count = pattern.subn(rf"\g<1>{mark}\g<2>", text)
    require(count == 1, "todo_mark", f"TODO line for {tid} not found")
    return updated


def set_evidence(text: str, note: str) -> str:
    heading = re.search(r"^## Verification evidence\s*$", text, re.M)
    require(heading, "task_files", "Verification evidence section not found")
    start = heading.end()
    nxt = re.search(r"^## ", text[start:], re.M)
    end = start + nxt.start() if nxt else len(text)
    current = text[start:end].strip()
    entry = f"- {note}"
    if current.lower() in ("", "pending"):
        replacement = f"\n\n{entry}\n\n" if nxt else f"\n\n{entry}\n"
    else:
        replacement = f"\n{text[start:end].rstrip()}\n{entry}\n\n"
    return text[:start] + replacement + (text[end:] if nxt else "")


def set_blocker(text: str, note: str) -> str:
    heading = re.search(r"^## Blocker\s*$", text, re.M)
    if heading:
        start = heading.end()
        nxt = re.search(r"^## ", text[start:], re.M)
        end = start + nxt.start() if nxt else len(text)
        return text[:start] + f"\n\n{note}\n\n" + text[end:]
    return text.rstrip() + f"\n\n## Blocker\n\n{note}\n"


def append_ledger(root: Path, action: str, tid: str, status: str, note: str) -> None:
    entry = {
        "ts": int(time.time()),
        "action": action,
        "task": tid,
        "status": status,
        "note": note,
    }
    with (root / "ledger.jsonl").open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry, ensure_ascii=False) + "\n")


def save(path: Path, text: str) -> None:
    with NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as tmp:
        tmp.write(text)
    result = Path(tmp.name)
    result.chmod(path.stat().st_mode & 0o777)
    result.replace(path)


def selfcheck(tasks: dict[str, Task], report_path: Path) -> int:
    require(report_path.is_file(), "selfcheck_picture", f"report {report_path} not found")
    text = report_path.read_text(encoding="utf-8")
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    first = lines[0] if lines else ""
    picture = first.startswith("```") or first.startswith("|") or first.startswith("<svg") or first.startswith("![")
    require(picture, "selfcheck_picture", "report must open with a picture, not prose")
    total = len(tasks)
    done = sum(1 for task in tasks.values() if task.status == "done")
    claims_done = re.search(r"\b(done|complete|completed|готово|выполнено)\b", text, re.I)
    if claims_done and done < total:
        fail("selfcheck_audit", f"{done} of {total} tasks, audit not started")
    if done < total:
        print(f"{done} of {total} tasks, audit not started")
        return 0
    print(f"Self-check passed: {done} of {total} tasks, report opens with a picture.")
    return 0
