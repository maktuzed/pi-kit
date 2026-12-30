import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPLACED_OUTPUT_NOTICE, coversRange, textOfContent } from "../shared/tool-output.ts";
import { buildCallIndex, msgsOf } from "../compaction-plus/context.ts";
import { planStaleReads, readRange } from "../compaction-plus/stale-read.ts";
import { toolPair } from "./helpers.mjs";

// Entry shapings accepted by msgsOf: projected entries, single-message entries, raw messages, and blanks.
test("Entry shapings accepted by msgsOf: projected entries, single-message entries, raw messages", async () => {
	const msg = { role: "user", content: "hi" };
	assert.deepEqual(msgsOf({ messages: [msg] }), [msg]);
	assert.deepEqual(msgsOf({ messages: "not-array", message: msg }), [msg]);
	assert.deepEqual(msgsOf({ message: msg }), [msg]);
	assert.deepEqual(msgsOf({ role: "user", content: "raw" }), [{ role: "user", content: "raw" }]);
	assert.deepEqual(msgsOf({}), []);
	assert.deepEqual(msgsOf({ messages: null }), []);
});

const tmp = mkdtempSync(join(tmpdir(), "cp-stale-test-"));

const run = (entries, skip = new Set(), cap = new Map()) => planStaleReads(entries, tmp, buildCallIndex(entries, cap), skip);
const f = join(tmp, "file.txt");
writeFileSync(f, "one\ntwo\nthree\n");
const now = Date.now();
const t = now + 60_000; // strictly after file mtime so disk check does not fire

// 1. Edit evicts earlier read with "modified"; failed edit does not.
test("1. Edit evicts earlier read with \"modified\"; failed edit does not.", async () => {
	const entries = [
		...toolPair("r1", "c1", "read", { path: f }, "one\ntwo\nthree\n", t),
		...toolPair("e1", "c2", "edit", { path: f, edits: [{ oldText: "one", newText: "1" }] }, "ok", t + 10),
		...toolPair("e2", "c3", "edit", { path: f, edits: [{ oldText: "zz", newText: "z" }] }, "not found", t + 20, { isError: true }),
	];
	const edits = run(entries);
	assert.deepEqual(edits.map(e => e.targetId), ["r1"]);
	assert.match(edits[0].replacement.content[0].text, /file was modified later/);
});

// 2. Full read is not evicted by partial read; partial read IS evicted by covering full read; re-read marks "reread".
test("2. Full read is not evicted by partial read; partial read IS evicted by covering full read", async () => {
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
});

// 3. Two non-overlapping partial reads coexist; covering overlap evicts.
test("3. Two non-overlapping partial reads coexist; covering overlap evicts.", async () => {
	const p1 = "a\n".repeat(10) + "\n\n[Showing lines 1-10 of 100. Use offset=11 to continue.]";
	const p2 = "b\n".repeat(10) + "\n\n[Showing lines 20-29 of 100. Use offset=30 to continue.]";
	const entries = [
		...toolPair("p1", "c1", "read", { path: f, offset: 1, limit: 10 }, p1, t),
		...toolPair("p2", "c2", "read", { path: f, offset: 20, limit: 10 }, p2, t + 50),
	];
	assert.equal(run(entries).length, 0);
});

// 4. External disk modification (mtime later) evicts remaining active read; ENOENT evicts.
test("4. External disk modification (mtime later) evicts remaining active read; ENOENT evicts.", async () => {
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
});

// 5. Relative path + symlink alias resolve to the same file.
test("5. Relative path + symlink alias resolve to the same file.", async () => {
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
});

// 6. Nested edit with omitted arguments resolves via captured map.
test("6. Nested edit with omitted arguments resolves via captured map.", async () => {
	const resMsg = { role: "toolResult", toolCallId: "root1", toolName: "codemode", timestamp: t + 10, content: [{ type: "text", text: "done" }], isError: false, nestedCalls: { calls: [{ id: "n1", name: "edit", status: "ok", argumentsBytes: 9000 }] } };
	const entries = [
		...toolPair("r1", "c1", "read", { path: f }, "body", t),
		{ sourceEntry: { type: "message", id: "root1" }, messages: [resMsg] },
	];
	assert.equal(run(entries).length, 0, "without capture, omitted args are skipped safely");
	const cap = new Map([["n1", { name: "edit", path: f }]]);
	const ev = run(entries, new Set(), cap);
	assert.deepEqual(ev.map(e => e.targetId), ["r1"]);
});

// 7. editedTargets skips already replaced entries and compaction boundaries.
test("7. editedTargets skips already replaced entries and compaction boundaries.", async () => {
	const entries = [
		{ sourceEntry: { id: "comp1", type: "compaction" }, messages: [] },
		...toolPair("r1", "c1", "read", { path: f }, "body", t),
		...toolPair("r2", "c2", "read", { path: f }, "body", t + 10),
	];
	assert.deepEqual(run(entries, new Set(["r1"])).map(e => e.targetId), []);
});

// 8. generic tool-output helpers, range coverage, and bash spill reads.
test("8. generic tool-output helpers, range coverage, and bash spill reads.", async () => {
	assert.equal(textOfContent("raw"), "raw");
	assert.equal(textOfContent([{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }]), "a\nb");
	assert.equal(textOfContent({}), "");
	assert.ok(REPLACED_OUTPUT_NOTICE.test("[Output truncated - 3 tokens]"));
	assert.ok(REPLACED_OUTPUT_NOTICE.test("[Output too large (3 tokens); full result text saved to /tmp/x. Read that file if needed.]"));
	assert.ok(REPLACED_OUTPUT_NOTICE.test("[Stale read of x omitted: file was modified later; re-read before editing]"));
	assert.equal(coversRange({ start: 2, end: null }, { start: 1, end: null }), false);
	assert.equal(coversRange({ start: 1, end: null }, { start: 1, end: 2 }), true);
	assert.equal(coversRange({ start: 1, end: 2 }, { start: 1, end: null }), false);
	assert.equal(coversRange({ start: 1, end: 3 }, { start: 1, end: 2 }), true);
	assert.equal(coversRange({ start: 1, end: 1 }, { start: 1, end: 2 }), false);

	const spillPath = "/tmp/pi-bash-spill.log";
	const spillOut = toolPair("bspill", "cbspill", "bash", { command: "pytest" }, `[Showing lines 1-100 of 999. Full output: ${spillPath}]`, t);
	const spillRead = toolPair("bsr", "cbsr", "read", { path: spillPath }, "z".repeat(1000), t + 10);
	const evSpill = run([...spillRead, ...spillOut]);
	assert.deepEqual(evSpill.map(e => e.targetId), ["bsr"]);
	assert.match(evSpill[0].replacement.content[0].text, /bash spill log.*re-read that path/);
});

// 9. readRange covers empty/replaced output, truncation metadata and all Pi notices.
test("9. readRange covers empty/replaced output, truncation metadata and all Pi notices.", async () => {
	const msg = (text, extra = {}) => ({ content: [{ type: "text", text }], ...extra });
	assert.deepEqual(readRange(msg("")), { start: 1, end: 0 });
	assert.deepEqual(
		readRange(msg("[Output too large (123 tokens); full result text saved to /tmp/x. Read that file if needed.]")),
		{ start: 1, end: 0 },
	);
	assert.deepEqual(readRange(msg("one", { details: null })), { start: 1, end: null });
	assert.deepEqual(readRange(msg("one", { details: { truncation: "bad" } })), { start: 1, end: null });
	assert.deepEqual(
		readRange(msg("one", { details: { truncation: { firstLineExceedsLimit: true } } })),
		{ start: 1, end: 0 },
	);
	assert.deepEqual(
		readRange(msg("one", { details: { truncation: { truncated: true, outputLines: 5 } } }), 10),
		{ start: 10, end: 14 },
	);
	assert.deepEqual(
		readRange(msg("one", { details: { truncation: { truncated: true, outputLines: 0 } } })),
		{ start: 1, end: 0 },
	);
	assert.deepEqual(
		readRange(msg("one", { details: { truncation: { truncated: false } } })),
		{ start: 1, end: null },
	);
	assert.deepEqual(readRange(msg("[Line 1 is too long and exceeds limit]")), { start: 1, end: 0 });
	assert.deepEqual(readRange(msg("body\n\n[5 more lines in file. Use offset=10 to continue.]")), { start: 1, end: 9 });
	assert.deepEqual(readRange(msg("line\n\n[Showing lines 3-7 of 99. Use offset=8 to continue.]")), { start: 3, end: 7 });
});

// 10. planStaleReads edge paths: ignored ranges, missing active paths, absent timestamps, non-ENOENT stat errors, duplicate targets.
test("10. planStaleReads edge paths: ignored ranges, missing active paths, absent timestamps, no", async () => {
	assert.deepEqual(run([...toolPair("empty-range", "c-empty-range", "read", { path: f }, "", t)]), []);
	assert.deepEqual(
		run([
			...toolPair(
				"replaced-range",
				"c-replaced-range",
				"read",
				{ path: f },
				"[Output too large (1 tokens); full result text saved to /tmp/x. Read that file if needed.]",
				t,
			),
		]),
		[],
	);
	assert.deepEqual(
		run([...toolPair("never-read-edit", "c-never-read-edit", "edit", { path: join(tmp, "never.txt"), edits: [] }, "ok", t)]),
		[],
	);
	const noTimestamp = [
		{
			sourceEntry: { id: "nt-a", type: "message" },
			messages: [{ role: "assistant", content: [{ type: "toolCall", id: "nt-c", name: "read", arguments: { path: f } }] }],
		},
		{
			sourceEntry: { id: "nt-r", type: "message" },
			messages: [{ role: "toolResult", toolCallId: "nt-c", toolName: "read", content: [{ type: "text", text: "body" }] }],
		},
	];
	assert.deepEqual(run(noTimestamp), []);
	const badPath = join(tmp, `bad\0${process.pid}`);
	assert.deepEqual(
		run([...toolPair("bad-path", "c-bad-path", "read", { path: badPath }, "body", t)]),
		[],
	);
	const duplicateTarget = [
		{
			sourceEntry: { id: "dup-target", type: "message" },
			messages: [
				{
					role: "assistant",
					content: [
						{ type: "toolCall", id: "dup-c1", name: "read", arguments: { path: f } },
						{ type: "toolCall", id: "dup-c2", name: "read", arguments: { path: f } },
					],
				},
				{ role: "toolResult", toolCallId: "dup-c1", toolName: "read", content: [{ type: "text", text: "body" }], timestamp: t },
				{ role: "toolResult", toolCallId: "dup-c2", toolName: "read", content: [{ type: "text", text: "body" }], timestamp: t + 1 },
			],
		},
		...toolPair("dup-edit", "dup-e", "edit", { path: f, edits: [{ oldText: "one", newText: "1" }] }, "ok", t + 10),
	];
	const duplicateEdits = run(duplicateTarget);
	assert.deepEqual(duplicateEdits.map((e) => e.targetId), ["dup-target"]);
});
after(() => {
rmSync(tmp, { recursive: true, force: true });
});
