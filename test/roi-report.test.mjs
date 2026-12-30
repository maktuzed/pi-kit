import assert from "node:assert/strict";
import { after, test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatRoiReport, loadRoiRows, runReport } from "../roi/report-core.ts";
import { here } from "./helpers.mjs";

const dir = mkdtempSync(join(tmpdir(), "roi-report-test-"));
const report = ["--experimental-strip-types", here("roi/report.ts")];
const run = (target = dir) => execFileSync(process.execPath, [...report, target], { encoding: "utf8" });

test("empty report directory prints no roi sessions", () => {
	assert.equal(run().trim(), "no roi sessions");
	assert.equal(runReport(join(dir, "missing-directory")), "no roi sessions\n");
});

test("report core tolerates unreadable jsonl entries and formats every row shape", () => {
	const brokenDir = join(dir, "broken");
	mkdirSync(join(brokenDir, "dir.jsonl"), { recursive: true });
	writeFileSync(join(brokenDir, "ok.jsonl"), JSON.stringify({ ts: 1, event: "session_shutdown", session: "ok" }) + "\n");
	writeFileSync(join(brokenDir, "notes.txt"), "ignore me\n");
	const rows = loadRoiRows(brokenDir);
	assert.deepEqual(rows.map((row) => row.session), ["ok"]);
	assert.deepEqual(loadRoiRows(join(dir, "missing-directory")), []);
	assert.match(runReport(brokenDir), /^ok\s/m);

	const summary = (overrides) => ({
		session: "s", turns: 0, llmCalls: 0, toolCalls: 0, toolErrors: 0, wastedReads: 0,
		savedTokens: 0, input: 0, output: 0, cacheRead: 0, cacheHitRate: 0, promptTokens: null,
		open: false, toolCounts: {}, ...overrides,
	});
	assert.equal(formatRoiReport([]), "no roi sessions\n");
	const plain = formatRoiReport([summary({ session: "plain" })]);
	assert.doesNotMatch(plain, /tools:/);
	assert.match(plain, /^plain\s/m);
	const open = formatRoiReport([
		summary({ session: "open", open: true, promptTokens: 7, toolCounts: { b: 2, a: 2, c: 1 } }),
	]);
	assert.match(open, /^open\*\s/m);
	assert.match(open, /open\s+tools: a:2 b:2 c:1/);
	assert.match(open, /^\(\* = open session/m);
});

test("roi report ignores non-jsonl files and prints closed sessions", () => {
	// Non-jsonl files and empty logs are ignored; a closed session without tools covers the empty footer.
	writeFileSync(join(dir, "notes.txt"), "not a log\n");
	writeFileSync(join(dir, "empty.jsonl"), "");
	writeFileSync(join(dir, "plain.jsonl"), JSON.stringify({ ts: 1, event: "session_shutdown", session: "plain" }) + "\n");
	// No-argument invocation resolves <agentDir>/roi.
	const emptyAgent = join(dir, "empty-agent");
	mkdirSync(join(emptyAgent, "roi"), { recursive: true });
	const noArg = execFileSync(process.execPath, report, {
		encoding: "utf8",
		env: { ...process.env, PI_CODING_AGENT_DIR: emptyAgent, PI_ROI_DIR: "" },
	});
	assert.equal(noArg.trim(), "no roi sessions");
	const customRoi = join(dir, "custom-roi");
	mkdirSync(customRoi, { recursive: true });
	writeFileSync(join(customRoi, "custom.jsonl"), JSON.stringify({ ts: 1, event: "session_shutdown", session: "custom" }) + "\n");
	const fromEnv = execFileSync(process.execPath, report, {
		encoding: "utf8",
		env: { ...process.env, PI_CODING_AGENT_DIR: emptyAgent, PI_ROI_DIR: customRoi },
	});
	assert.match(fromEnv, /^custom\s/m, "no-arg CLI respects PI_ROI_DIR");
	const plainOnly = run();
	assert.doesNotMatch(plainOnly, /^\(\* = open session/m);
	assert.doesNotMatch(plainOnly, /^TOTAL\s+tools:/m);
	unlinkSync(join(dir, "plain.jsonl"));
	writeFileSync(
		join(dir, "finalonly.jsonl"),
		JSON.stringify({
			ts: 1,
			event: "session_shutdown",
			session: "finalonly",
			turns: 2,
			input: 10,
			output: 4,
			cacheRead: 0,
			promptTokens: 8,
			toolCounts: { read: 2, bad: "not-a-number" },
		}) + "\n",
	);
	const closedOnly = run();
	assert.doesNotMatch(closedOnly, /^\(\* = open session/);
	assert.match(closedOnly, /^finalonly\s+tools: read:2$/m);
	assert.match(closedOnly, /^TOTAL\s+tools: read:2$/m);
});

test("roi report renders open sessions, totals, and solo tool footers", () => {
	const closed = [
		{ ts: 1, event: "session_start", promptTokens: 100 },
		{ ts: 2, event: "message_end", llmCalls: 1, input: 100, output: 20, cacheRead: 300 },
		{ ts: 3, event: "tool_execution_end", toolCalls: 1, toolName: "read" },
		{ ts: 3.5, event: "tool_execution_end", toolCalls: 1, toolName: "bash" },
		{
			ts: 4,
			event: "session_shutdown",
			session: "s1",
			turns: 1,
			llmCalls: 1,
			toolCalls: 2,
			input: 100,
			output: 20,
			cacheRead: 300,
			promptTokens: 100,
			toolCounts: { read: 1, bash: 1 },
			cacheHitRate: 75,
		},
	];
	const open = [
		{ ts: 1, event: "session_start", promptTokens: 50 },
		{ ts: 2, event: "message_end", llmCalls: 1, input: 10, output: 5, cacheRead: 90 },
	];
	writeFileSync(join(dir, "s1.jsonl"), closed.map((line) => JSON.stringify(line)).join("\n") + "\n");
	writeFileSync(join(dir, "s2.jsonl"), open.map((line) => JSON.stringify(line)).join("\n") + "\n");

	const output = run();
	assert.match(output, /^session\s+turns/m);
	assert.match(output, /^s1\s/m);
	assert.match(output, /^s2\*\s/m, "open session is marked with *");
	assert.match(output, /^s1\s+tools: bash:1 read:1$/m);
	assert.match(output, /^\(\* = open session, no session_shutdown yet\)$/m);
	assert.match(output, /^TOTAL/m);
	assert.match(output, /^TOTAL\s+tools: /m);
	const soloDir = join(dir, "solo");
	mkdirSync(soloDir);
	writeFileSync(
		join(soloDir, "toolonly.jsonl"),
		JSON.stringify({ ts: 1, event: "session_shutdown", session: "toolonly", toolCounts: { read: 1 } }) + "\n",
	);
	const solo = run(soloDir);
	assert.match(solo, /^toolonly\s+tools: read:1$/m);
	assert.match(solo, /^TOTAL\s+tools: read:1$/m);
});
after(() => {
	rmSync(dir, { recursive: true, force: true });
});
