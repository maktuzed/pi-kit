import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseBlkOps, blkReadRange } from "../lib/blk-command.ts";
import { buildCallIndex } from "../compaction-plus/context.ts";
import { planStaleReads } from "../compaction-plus/stale-read.ts";
import { toolPair } from "./helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "cp-stale-test-"));

try {
	const run = (entries, skip = new Set(), cap = new Map()) => planStaleReads(entries, tmp, buildCallIndex(entries, cap), skip);
	const f = join(tmp, "file.txt");
	writeFileSync(f, "one\ntwo\nthree\n");
	const now = Date.now();
	const t = now + 60_000; // strictly after file mtime so disk check does not fire

	// 1. Edit evicts earlier read with "modified"; failed edit does not.
	{
		const entries = [
			...toolPair("r1", "c1", "read", { path: f }, "one\ntwo\nthree\n", t),
			...toolPair("e1", "c2", "edit", { path: f, edits: [{ oldText: "one", newText: "1" }] }, "ok", t + 10),
			...toolPair("e2", "c3", "edit", { path: f, edits: [{ oldText: "zz", newText: "z" }] }, "not found", t + 20, { isError: true }),
		];
		const edits = run(entries);
		assert.deepEqual(edits.map(e => e.targetId), ["r1"]);
		assert.match(edits[0].replacement.content[0].text, /file was modified later/);
	}

	// 2. Full read is not evicted by partial read; partial read IS evicted by covering full read; re-read marks "reread".
	{
		const partialText = "line\n".repeat(10) + "\n\n[Showing lines 1-10 of 100. Use offset=11 to continue.]";
		const partialArgs = { path: f, limit: 10 };
		const fullFirst = [
			...toolPair("rFull", "c1", "read", { path: f }, "line\n".repeat(50), t),
			...toolPair("rPart", "c2", "read", partialArgs, partialText, t + 100),
		];
		assert.equal(run(fullFirst).length, 0, "partial re-read must not evict full read");

		const partFirst = [
			...toolPair("rPart", "c1", "read", partialArgs, partialText, t),
			...toolPair("rFull", "c2", "read", { path: f }, "line\n".repeat(50), t + 100),
		];
		const ev = run(partFirst);
		assert.deepEqual(ev.map(e => e.targetId), ["rPart"]);
		assert.match(ev[0].replacement.content[0].text, /read again later/);
	}

	// 3. Two non-overlapping partial reads coexist; covering overlap evicts.
	{
		const p1 = "a\n".repeat(10) + "\n\n[Showing lines 1-10 of 100. Use offset=11 to continue.]";
		const p2 = "b\n".repeat(10) + "\n\n[Showing lines 20-29 of 100. Use offset=30 to continue.]";
		const entries = [
			...toolPair("p1", "c1", "read", { path: f, offset: 1, limit: 10 }, p1, t),
			...toolPair("p2", "c2", "read", { path: f, offset: 20, limit: 10 }, p2, t + 50),
		];
		assert.equal(run(entries).length, 0);
	}

	// 4. External disk modification (mtime later) evicts remaining active read; ENOENT evicts.
	{
		const f4 = join(tmp, "external.txt");
		writeFileSync(f4, "body");
		const readTime = Date.now() - 30_000;
		const beforeDate = new Date(readTime - 10_000);
		utimesSync(f4, beforeDate, beforeDate);
		const entries = [...toolPair("r1", "c1", "read", { path: f4 }, "body", readTime)];
		assert.equal(run(entries).length, 0, "mtime older than read is kept");
		const afterDate = new Date(readTime + 10_000);
		utimesSync(f4, afterDate, afterDate);
		const ev = run(entries);
		assert.equal(ev.length, 1);
		assert.match(ev[0].replacement.content[0].text, /file changed on disk later/);
		const ghost = join(tmp, "does-not-exist.txt");
		const ev2 = run([...toolPair("g1", "cg", "read", { path: ghost }, "old", readTime)]);
		assert.equal(ev2.length, 1);
	}

	// 5. Relative path + symlink alias resolve to the same file.
	{
		const realF = join(tmp, "real.txt");
		writeFileSync(realF, "content");
		const linkF = join(tmp, "alias-link.txt");
		symlinkSync(realF, linkF);
		const entries = [
			...toolPair("r1", "c1", "read", { path: linkF }, "content", t),
			...toolPair("w1", "c2", "write", { path: realF, content: "new" }, "ok", t + 10),
		];
		const ev = run(entries);
		assert.deepEqual(ev.map(e => e.targetId), ["r1"]);
	}

	// 6. Nested edit with omitted arguments resolves via captured map.
	{
		const resMsg = { role: "toolResult", toolCallId: "root1", toolName: "codemode", timestamp: t + 10, content: [{ type: "text", text: "done" }], isError: false, nestedCalls: { calls: [{ id: "n1", name: "edit", status: "ok", argumentsBytes: 9000 }] } };
		const entries = [
			...toolPair("r1", "c1", "read", { path: f }, "body", t),
			{ sourceEntry: { type: "message", id: "root1" }, messages: [resMsg] },
		];
		assert.equal(run(entries).length, 0, "without capture, omitted args are skipped safely");
		const cap = new Map([["n1", { name: "edit", path: f }]]);
		const ev = run(entries, new Set(), cap);
		assert.deepEqual(ev.map(e => e.targetId), ["r1"]);
	}

	// 7. editedTargets skips already replaced entries and compaction boundaries.
	{
		const entries = [
			{ sourceEntry: { id: "comp1", type: "compaction" }, messages: [] },
			...toolPair("r1", "c1", "read", { path: f }, "body", t),
			...toolPair("r2", "c2", "read", { path: f }, "body", t + 10),
		];
		assert.deepEqual(run(entries, new Set(["r1"])).map(e => e.targetId), []);
	}

	// 8. bash-embedded blk-* operations: parser, stale eviction, ranges and spill.
	{
		const ops = parseBlkOps("cd /x && blk-read 'a b.txt' --offset 10 --limit 5 && blk-edit a.txt --old 'blk-read nope' --new x ; blk-toolkit.sh write /tmp/out");
		assert.deepEqual(ops, [
			{ kind: "read", path: "a b.txt", offset: 10 },
			{ kind: "edit", path: "a.txt" },
			{ kind: "write", path: "/tmp/out" },
		]);
		assert.deepEqual(parseBlkOps("blk-read /x --offset=7 --json").map(op => op.kind + ":" + op.path + ":" + (op.offset ?? "")), ["read:/x:7"]);
		assert.deepEqual(parseBlkOps("echo 'blk-edit nope' && grep blk-read /tmp"), []);
		assert.deepEqual(blkReadRange({ content: [{ type: "text", text: "line\n" + "[Showing lines 1-4 of 100. Use --offset 5 to continue.]" }] }), { start: 1, end: 4 });
		assert.deepEqual(blkReadRange({ content: [{ type: "text", text: JSON.stringify({ offset: 5, lines: ["a", "b"], total_lines: 20 }) }] }), { start: 5, end: 6 });

		const fBlk = join(tmp, "blk.txt");
		writeFileSync(fBlk, "one\ntwo\nthree\n");
		const evEdit = run([
			...toolPair("br1", "bc1", "bash", { command: `blk-read ${fBlk}` }, "one\ntwo\nthree\n", t),
			...toolPair("be1", "bc2", "bash", { command: `blk-edit ${fBlk} --old one --new 1` }, "ok", t + 10),
		]);
		assert.deepEqual(evEdit.map(e => e.targetId), ["br1"]);
		assert.match(evEdit[0].replacement.content[0].text, /file was modified later/);

		const evWrite = run([
			...toolPair("bw1", "bcw1", "bash", { command: `blk-toolkit.sh read ${fBlk}` }, "one\ntwo\nthree\n", t),
			...toolPair("bw2", "bcw2", "bash", { command: `blk-toolkit.sh write ${fBlk}` }, "ok", t + 10),
		]);
		assert.deepEqual(evWrite.map(e => e.targetId), ["bw1"]);

		const partialText = "a\nb\nc\nd\n\n[Showing lines 1-4 of 100. Use --offset 5 to continue.]";
		const fullText = Array.from({ length: 60 }, (_, i) => "line " + i).join("\n");
		assert.equal(run([
			...toolPair("bf", "bcf", "bash", { command: `blk-read ${fBlk}` }, fullText, t),
			...toolPair("bp", "bcp", "bash", { command: `blk-read ${fBlk} --max-bytes 100` }, partialText, t + 10),
		]).length, 0, "partial blk-read does not evict full blk-read");
		const evCover = run([
			...toolPair("bp1", "bcp1", "bash", { command: `blk-read ${fBlk} --max-bytes 100` }, partialText, t),
			...toolPair("bf1", "bcf1", "bash", { command: `blk-read ${fBlk}` }, fullText, t + 10),
		]);
		assert.deepEqual(evCover.map(e => e.targetId), ["bp1"]);
		assert.match(evCover[0].replacement.content[0].text, /read again later/);
		const evReread = run([
			...toolPair("bp2", "bcp2", "bash", { command: `blk-read ${fBlk} --max-bytes 100` }, partialText, t),
			...toolPair("bp3", "bcp3", "bash", { command: `blk-read ${fBlk} --max-bytes 100` }, partialText, t + 10),
		]);
		assert.deepEqual(evReread.map(e => e.targetId), ["bp2"]);

		const spillPath = "/tmp/pi-bash-spill-blk.log";
		const spillOut = toolPair("bspill", "cbspill", "bash", { command: "pytest" }, `[Showing lines 1-100 of 999. Full output: ${spillPath}]`, t);
		const spillRead = toolPair("bsr", "cbsr", "bash", { command: `blk-read ${spillPath}` }, "z".repeat(1000), t + 10);
		const evSpill = run([...spillRead, ...spillOut]);
		assert.deepEqual(evSpill.map(e => e.targetId), ["bsr"]);
		assert.match(evSpill[0].replacement.content[0].text, /bash spill log.*re-read that path/);
	}
} finally {
	rmSync(tmp, { recursive: true, force: true });
}
