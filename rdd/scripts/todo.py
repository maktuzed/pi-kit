#!/usr/bin/env python3
"""Validate and manage rdd workspaces: TZ.md, TODO.md, tasks/, scenarios/."""

import argparse
import fcntl
import os
import sys
from pathlib import Path

from rdd_model import *  # noqa: F401,F403
from rdd_store import *  # noqa: F401,F403
from rdd_validate import *  # noqa: F401,F403


def run(root: Path, args: argparse.Namespace) -> int:
    tasks, entries = validate(root)
    if args.command == "validate":
        print("Valid TZ, TODO, task files, scenarios, contracts, card and ledger.")
        return 0
    ready = ready_tasks(tasks, entries)
    if args.command == "status":
        for tid, task in sorted(tasks.items()):
            print(format_task(task, STATUS_MARK[task.status]))
        print(f"Ready: {', '.join(ready) or 'none'}")
        return 0
    if args.command == "next":
        gate_to_task = {task.gate_out: tid for tid, task in tasks.items()}
        for tid in ready:
            task = tasks[tid]
            print(f"{tid} {task.title} ({task.path.relative_to(root).as_posix()})")
        for tid, task in sorted(tasks.items()):
            if task.status != "pending":
                continue
            for gate in task.depends_on:
                producer = gate_to_task[gate]
                if tasks[producer].status != "done":
                    print(f"{tid} waits for closed gate {gate}")
        if not ready:
            print("No ready tasks.")
        return 0
    if args.command == "selfcheck":
        return selfcheck(tasks, Path(args.id))
    if args.command in ("pass", "review"):
        require(args.id and args.note, "ledger_state", f"{args.command} requires ID and note")
        task = tasks.get(args.id)
        require(task, "ledger_state", f"unknown task {args.id}")
        require(task.status == "active", "ledger_state", f"{task.id}: {args.command} requires an active task")
        lower = args.note.lower()
        if args.command == "pass":
            status = "clean" if lower.startswith("clean") else "findings"
        else:
            require(
                lower.startswith("accept") or lower.startswith("reject"),
                "ledger_state",
                f"{task.id}: review note must start with accept or reject",
            )
            status = "accept" if lower.startswith("accept") else "reject"
        if args.dry_run:
            print(f"Would record {args.command} {task.id}: {status}.")
            return 0
        append_ledger(root, args.command, task.id, status, args.note)
        print(f"{task.id} {args.command} recorded: {status}")
        return 0
    require(args.id and args.note, "ledger_state", f"{args.command} requires ID and note")
    task = tasks.get(args.id)
    require(task, "ledger_state", f"unknown task {args.id}")
    if args.command == "start":
        require(task.status == "pending", "ledger_state", f"{task.id}: task is not pending")
        gate_to_task = {t.gate_out: tid for tid, t in tasks.items()}
        for gate in task.depends_on:
            require(tasks[gate_to_task[gate]].status == "done", "gate_open", f"{task.id}: gate {gate} is closed")
        new_status = "active"
        new_text = update_status(task.text, new_status)
        mark = STATUS_MARK[new_status]
    elif args.command == "block":
        require(task.status in ("pending", "active"), "ledger_state", f"{task.id}: task cannot be blocked")
        new_status = "blocked"
        new_text = set_blocker(update_status(task.text, new_status), args.note)
        mark = STATUS_MARK[new_status]
    elif args.command == "done":
        require(task.status == "active", "ledger_state", f"{task.id}: start before completion")
        require(receipt(args.note), "evidence_format", f"{task.id}: evidence must be command | observed result | limits")
        gate_to_task = {t.gate_out: tid for tid, t in tasks.items()}
        for gate in task.depends_on:
            require(tasks[gate_to_task[gate]].status == "done", "gate_open", f"{task.id}: gate {gate} is closed")
        new_status = "done"
        new_text = update_status(set_evidence(task.text, args.note), new_status)
        mark = STATUS_MARK[new_status]
    elif args.command == "reopen":
        require(task.status == "done", "ledger_state", f"{task.id}: only a done task can be reopened")
        new_status = "pending"
        new_text = update_status(task.text, new_status)
        mark = STATUS_MARK[new_status]
    else:
        fail("ledger_state", f"unknown command {args.command}")
    todo = (root / "TODO.md").read_text(encoding="utf-8")
    new_todo = update_todo(todo, task.id, mark)
    if args.dry_run:
        print(f"Would set {task.id} to {new_status}.")
        return 0
    save(task.path, new_text)
    save(root / "TODO.md", new_todo)
    append_ledger(root, args.command, task.id, new_status, args.note)
    print(f"{task.id} -> {new_status}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.cwd(), help="workspace containing TZ.md and TODO.md")
    parser.add_argument("--dry-run", action="store_true", help="preview without changing files")
    parser.add_argument(
        "command",
        choices=["validate", "status", "next", "start", "block", "done", "reopen", "pass", "review", "selfcheck"],
    )
    parser.add_argument("id", nargs="?")
    parser.add_argument("note", nargs="?")
    args = parser.parse_args()
    if args.command in {"start", "block", "done", "reopen", "pass", "review"}:
        if not args.id or not args.note:
            parser.error("state changes require an ID and a note")
    elif args.command == "selfcheck":
        if not args.id or args.note:
            parser.error("selfcheck requires REPORT and no note")
    elif args.id or args.note:
        parser.error("unexpected ID or note")
    root = args.root.resolve()
    read_only = args.command in {"validate", "status", "next", "selfcheck"}
    fd = os.open(root, os.O_DIRECTORY)
    try:
        fcntl.flock(fd, fcntl.LOCK_SH if read_only else fcntl.LOCK_EX)
        return run(root, args)
    finally:
        os.close(fd)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, OSError, ValueError) as exc:
        print(f"Invalid project state: {exc}", file=sys.stderr)
        sys.exit(2)
