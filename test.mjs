import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Resolve Pi from the installed CLI (override with PI_PACKAGE=... if needed).
const root = dirname(fileURLToPath(import.meta.url));
function findPiPackage() {
	if (process.env.PI_PACKAGE) return resolve(process.env.PI_PACKAGE);
	try {
		const bin = realpathSync(execFileSync("which", ["pi"], { encoding: "utf8" }).trim());
		const candidate = resolve(dirname(bin), "../lib/pi/node_modules/@earendil-works/pi-coding-agent");
		if (existsSync(join(candidate, "package.json"))) return candidate;
	} catch {}
	throw new Error("pi package not found; set PI_PACKAGE=/path/to/@earendil-works/pi-coding-agent");
}
const scope = join(root, "node_modules", "@earendil-works");
mkdirSync(scope, { recursive: true });
const link = join(scope, "pi-coding-agent");
if (!existsSync(link)) symlinkSync(findPiPackage(), link, "dir");

const core = await import(pathToFileURL(join(root, "compaction-plus", "index.ts")).href);
const prune = await import(pathToFileURL(join(root, "tool-output-prune", "index.ts")).href);
const piPkg = await import("@earendil-works/pi-coding-agent");
const compactionPlus = core.default;

function harness(factory, readSettings = () => ({})) {
	const handlers = {};
	const commands = {};
	const entries = [];
	const pi = {
		on(name, fn) { (handlers[name] ??= []).push(fn); },
		registerCommand(name, def) { commands[name] = def; },
		appendEntry(customType, data) { entries.push({ type: "custom", customType, data }); },
		getSettings() { return readSettings(); },
	};
	factory(pi);
	return {
		handlers,
		commands,
		entries,
		async emit(name, event, ctx) {
			let result;
			for (const fn of handlers[name] ?? []) result = (await fn(event, ctx)) ?? result;
			return result;
		},
	};
}

const model = { provider: "farm-16k", id: "m1", contextWindow: 200000, maxTokens: 32000, reasoning: true };
const validDoc = "## Goal\nBuild a simplified compaction plugin that passes every test.\n\n## Next Steps\n1. Verify.";
let response = { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: { totalTokens: 30 } };
const calls = [];
const notices = [];
let aborts = 0;
let currentModel = model;
const ctx = {
	cwd: "/work",
	get model() { return currentModel; },
	abort() { aborts++; },
	sessionManager: { getSessionId: () => "session-test", buildSessionProjection: () => ({ entries: [] }) },
	modelRegistry: {
		streamSimple(m, req, opts) {
			calls.push({ model: m, req, opts });
			return {
				async result() {
					if (response instanceof Error) throw response;
					return response;
				},
			};
		},
	},
	ui: { notify: (message, level) => notices.push({ message, level }) },
};

function prep() {
	return {
		firstKeptEntryId: "e-kept",
		messagesToSummarize: [
			{ role: "user", content: "Build parser", timestamp: 1 },
			{
				role: "assistant",
				content: [
					{ type: "text", text: "Editing file" },
					{ type: "toolCall", id: "c1", name: "edit", arguments: { path: "/a.ts", oldText: "x".repeat(900), newText: "y".repeat(900) } },
				],
				timestamp: 2,
			},
			{ role: "toolResult", toolCallId: "c1", toolName: "edit", content: [{ type: "text", text: "r".repeat(9000) }], timestamp: 3 },
		],
		turnPrefixMessages: [],
		isSplitTurn: false,
		tokensBefore: 100000,
		previousSummary: undefined,
		fileOps: { read: new Set(["/read.ts"]), written: new Set(), edited: new Set(["/a.ts"]) },
		settings: { enabled: true, reserveTokens: 30000, keepRecentTokens: 20000 },
	};
}
const event = (p, reason = "threshold", customInstructions) => ({
	type: "session_before_compact",
	preparation: p,
	branchEntries: [],
	customInstructions,
	reason,
	willRetry: false,
	signal: new AbortController().signal,
});

// Core: helpers and zero-config defaults.
assert.equal(core.summaryMaxTokensFor({ maxTokens: 2048 }), 2048);
assert.equal(core.summaryMaxTokensFor({ maxTokens: 32000 }), 16384);
assert.equal(core.summaryMaxTokensFor({}), 16384);
assert.equal(core.summaryMaxTokensFor({ maxTokens: 32000 }, 32768), 32000);
const serialized = core.serializeForHandoff(prep().messagesToSummarize);
assert.match(serialized, /\[User\]: Build parser/);
const readSerialized = core.serializeForHandoff([
	{ role: "toolResult", toolName: "read", content: [{ type: "text", text: "SECRET FILE CONTENTS" }] },
]);
assert.ok(!readSerialized.includes("SECRET FILE CONTENTS"));
assert.match(readSerialized, /read output omitted from handoff/);
const failedReadSerialized = core.serializeForHandoff([
	{
		role: "toolResult",
		toolName: "read",
		isError: true,
		content: [{ type: "text", text: "ENOENT: no such file or directory" }],
	},
]);
assert.match(failedReadSerialized, /ENOENT: no such file or directory/);
assert.ok(!failedReadSerialized.includes("read output omitted from handoff"));
assert.match(core.buildHandoffInstruction(false), /Do not copy file contents/);
assert.match(serialized, /\[Assistant tool calls\]: edit\(path="\/a\.ts", oldText=".*\[900 chars\]"/);
assert.match(serialized, /chars omitted/);
assert.ok(serialized.length < 5000);
const filesBlock = core.formatFilesBlock({ readFiles: ["/r.ts"], modifiedFiles: ["/m.ts"] });
assert.equal(filesBlock, "<files>\n/m.ts (Write)\n/r.ts (Read)\n</files>");
const many = core.formatFilesBlock({ readFiles: Array.from({ length: 25 }, (_, i) => `/f${i}.ts`), modifiedFiles: [] });
assert.match(many, /\[\.\.\. 5 files elided \.\.\.\]/);
const wrapped = core.wrapHandoffDocument(validDoc, filesBlock);
assert.ok(wrapped.length < validDoc.length + 450, `framing too long: ${wrapped.length}`);
assert.equal(core.stripStoredHandoff(wrapped), validDoc);
assert.equal(core.stripStoredHandoff("plain text"), "plain text");
// Literal <files> or handoff tags inside the document body must survive stripping.
const docWithFilesTag = "## Goal\nKeep literal tags:\n<files>\nnote (Read)\n</files>";
assert.equal(core.stripStoredHandoff(core.wrapHandoffDocument(docWithFilesTag, "")), docWithFilesTag);
assert.equal(core.stripStoredHandoff(core.wrapHandoffDocument(docWithFilesTag, filesBlock)), docWithFilesTag);
const proseWithHandoffTag = "Stock summary mentioning <handoff> and </handoff> as text.";
assert.equal(core.stripStoredHandoff(proseWithHandoffTag), proseWithHandoffTag);
assert.equal(core.stripStoredHandoff("## Goal\nPlain summary\n\n<files>\n/a.ts (Read)\n</files>"), "## Goal\nPlain summary");
assert.ok(core.estimateAfterCompaction(prep(), wrapped) < 100000);
const guardPrep = { ...prep(), messagesToSummarize: [], turnPrefixMessages: [], previousSummary: undefined, tokensBefore: 0 };
assert.equal(core.estimateAfterCompaction(guardPrep, "x".repeat(200)), 50);
assert.match(core.buildHandoffPrompt("conversation", "", "focus", model), /Additional focus: focus/);
assert.match(core.buildHandoffInstruction(true), /previous-handoff/);
assert.match(core.buildHandoffInstruction(true), /Drop stale file contents/);

// Core: two hooks, no command or state hooks.
const h = harness(compactionPlus);
assert.deepEqual(Object.keys(h.handlers), [
	"tool_execution_start",
	"session_before_compact",
	"tool_result",
	"turn_end",
]);
assert.deepEqual(Object.keys(h.commands), []);

// Threshold path: derived maxTokens, low effort, local timeout.
calls.length = 0;
notices.length = 0;
let res = await h.emit("session_before_compact", event(prep()), ctx);
assert.ok(res?.compaction);
assert.equal(calls.length, 1);
assert.equal(calls[0].opts.maxTokens, 16384);
assert.equal(calls[0].opts.cacheRetention, "none");
assert.equal(calls[0].opts.reasoning, "low");
assert.equal(calls[0].opts.sessionId, "session-test");
assert.equal(calls[0].opts.signal.aborted, false);
assert.match(calls[0].req.messages[0].content[0].text, /<conversation>\n\[User\]: Build parser/);
assert.equal(res.compaction.firstKeptEntryId, "e-kept");
assert.equal(res.compaction.details.method, "handoff");
assert.deepEqual(res.compaction.details.readFiles, ["/read.ts"]);
assert.deepEqual(res.compaction.details.modifiedFiles, ["/a.ts"]);
assert.match(res.compaction.summary, /<handoff>\n## Goal/);
assert.match(res.compaction.summary, /\/a\.ts \(Write\)/);

// Model-derived budget and no effort option for non-reasoning models.
currentModel = { ...model, maxTokens: 2048, reasoning: false };
calls.length = 0;
res = await h.emit("session_before_compact", event(prep()), ctx);
assert.equal(calls[0].opts.maxTokens, 2048);
assert.equal("reasoning" in calls[0].opts, false);
currentModel = model;

// Manual focus, previous handoff, cumulative files.
const p2 = prep();
p2.messagesToSummarize = [{ role: "user", content: "Now add tests. " + "details ".repeat(1000), timestamp: 10 }];
p2.previousSummary = core.wrapHandoffDocument("## Goal\nOld goal\n\n## Next Steps\n1. Old", "<files>\n/old.ts (Write)\n</files>");
p2.fileOps = { read: new Set(), written: new Set(), edited: new Set(["/new.ts"]) };
p2.tokensBefore = 120000;
calls.length = 0;
res = await h.emit("session_before_compact", {
	...event(p2, "manual", "focus on tests"),
	branchEntries: [
		{ type: "compaction", details: { readFiles: ["/oldread.ts"], modifiedFiles: ["/old.ts"] } },
		{ type: "compaction", details: { readFiles: [], modifiedFiles: [] } },
	],
}, ctx);
const prompt2 = calls[0].req.messages[0].content[0].text;
assert.match(prompt2, /<previous-handoff>\n## Goal\nOld goal/);
assert.ok(!prompt2.includes("<handoff>"));
assert.match(prompt2, /Additional focus: focus on tests/);
assert.deepEqual(res.compaction.details.readFiles, ["/oldread.ts"]);
assert.deepEqual(res.compaction.details.modifiedFiles, ["/new.ts", "/old.ts"]);

// Error fallback: manual warns, threshold/overflow stays silent.
response = new Error("boom");
notices.length = 0;
assert.equal(await h.emit("session_before_compact", event(prep(), "manual"), ctx), undefined);
assert.equal(notices.length, 1);
assert.match(notices[0].message, /boom; используется штатная компакция Pi/);
notices.length = 0;
assert.equal(await h.emit("session_before_compact", event(prep(), "threshold"), ctx), undefined);
assert.equal(notices.length, 0);

// Non-reducing summary guard and invalid responses all fall back.
response = { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: {} };
const tiny = prep();
tiny.messagesToSummarize = [{ role: "user", content: "hi", timestamp: 1 }];
tiny.fileOps = { read: new Set(), written: new Set(), edited: new Set() };
tiny.tokensBefore = 5;
notices.length = 0;
assert.equal(await h.emit("session_before_compact", event(tiny, "manual"), ctx), undefined);
assert.match(notices[0].message, /не уменьшил контекст \(5 → \d+, цель ≤ 170000\)/);
for (const bad of [
	{ stopReason: "length", content: [] },
	{ stopReason: "error", errorMessage: "provider exploded", content: [] },
	{ stopReason: "stop", content: [{ type: "toolCall", id: "x", name: "read", arguments: {} }] },
	{ stopReason: "stop", content: [{ type: "text", text: "no heading here but long enough to pass length check maybe" }] },
	{ stopReason: "stop", content: [{ type: "text", text: "## Goal" }] },
]) {
	response = bad;
	assert.equal(await h.emit("session_before_compact", event(prep(), "overflow"), ctx), undefined);
}

// Core: recovery target helpers and shrink-or-fallback guard (never aborts runs).
const smallModel = { ...model, contextWindow: 24000 };
const smallSettings = { enabled: true, reserveTokens: 6000, keepRecentTokens: 20000 };
assert.equal(core.recoveryTarget(smallModel, smallSettings, "threshold"), 14400);
assert.equal(core.recoveryTarget(smallModel, smallSettings, "overflow"), 18000);
assert.equal(core.recoveryTarget(smallModel, smallSettings, "manual"), 18000);
assert.equal(core.withinRecoveryTarget("threshold", 20000, 15200, 14400), false);
assert.equal(core.withinRecoveryTarget("threshold", 20000, 14000, 14400), true);
assert.equal(core.withinRecoveryTarget("threshold", 20000, 20000, 20000), false);
assert.equal(core.withinRecoveryTarget("overflow", 20000, 15200, 18000), true);
assert.deepEqual(
	core.compactionSettings(
		{ getSettings: () => ({ compaction: { reserveTokens: 6000, modelOverrides: { "farm-16k/m1": { reserveTokens: 4000 } } } }) },
		model,
	),
	{ enabled: true, reserveTokens: 4000, keepRecentTokens: 20000 },
);

const bandPrep = () => {
	const p = prep();
	p.tokensBefore = 20000;
	p.messagesToSummarize = [{ role: "user", content: "x".repeat(20000), timestamp: 1 }];
	p.previousSummary = undefined;
	p.fileOps = { read: new Set(), written: new Set(), edited: new Set() };
	p.settings = smallSettings;
	return p;
};

// A handoff above the preferred 80% band is still accepted when it shrinks context.
response = { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: {} };
currentModel = smallModel;
calls.length = 0;
notices.length = 0;
aborts = 0;
h.entries.length = 0;
res = await h.emit("session_before_compact", event(bandPrep(), "threshold"), ctx);
assert.ok(res?.compaction);
assert.equal(res.cancel, undefined);
assert.equal(calls.length, 1);
assert.equal(aborts, 0);
assert.equal(h.entries.length, 0);
assert.equal(res.compaction.details.target, 14400);

// Legacy dead-end custom entries from older plugin versions are ignored, never cancel or abort.
const legacyDeadEndBranch = [{
	type: "custom",
	customType: "compaction-plus-dead-end",
	data: { tokensBefore: 20000, target: 14400, modelKey: "farm-16k/m1", contextWindow: 24000, reason: "threshold" },
}];
calls.length = 0;
res = await h.emit("session_before_compact", { ...event(bandPrep(), "threshold"), branchEntries: legacyDeadEndBranch }, ctx);
assert.ok(res?.compaction);
assert.equal(calls.length, 1);
assert.equal(aborts, 0);

// A handoff that does not shrink context falls back to stock compaction without dead-end or abort.
const nonShrinkPrep = bandPrep();
nonShrinkPrep.tokensBefore = 40;
nonShrinkPrep.messagesToSummarize = [{ role: "user", content: "hi", timestamp: 1 }];
res = await h.emit("session_before_compact", event(nonShrinkPrep, "threshold"), ctx);
assert.equal(res, undefined);
assert.equal(aborts, 0);
assert.equal(h.entries.length, 0);
res = await h.emit("session_before_compact", event(nonShrinkPrep, "manual"), ctx);
assert.equal(res, undefined);
assert.equal(aborts, 0);
assert.match(notices.at(-1).message, /не уменьшил контекст/);

// Stock compaction failure (token cap or provider error) is left to Pi: the
// plugin registers no session_compact_failed/session_compact hook, never calls
// ctx.abort(), and keeps attempting handoffs on subsequent compactions.
assert.equal(h.handlers.session_compact_failed, undefined);
assert.equal(h.handlers.session_compact, undefined);
const stockFailureCapEvent = {
	type: "session_compact_failed",
	reason: "threshold",
	errorMessage: "Auto-compaction failed: Summarization failed: generation hit the token cap and the summary is incomplete",
	aborted: false,
	willRetry: false,
	fromExtension: false,
};
calls.length = 0;
notices.length = 0;
aborts = 0;
h.entries.length = 0;
res = await h.emit("session_before_compact", event(bandPrep(), "threshold"), {
	...ctx,
	getContextUsage: () => ({ tokens: 20000, contextWindow: 24000, percent: 83 }),
});
assert.ok(res?.compaction);
assert.equal(await h.emit("session_compact_failed", stockFailureCapEvent, ctx), undefined);
assert.equal(aborts, 0);
assert.equal(notices.length, 0);

// Pi 1.12 virtual models: ctx.model keeps unset limits (0); the routed physical
// model's window comes from getContextUsage().contextWindow.
const virtualModel = {
	...smallModel,
	provider: "router",
	id: "auto",
	api: "pi-virtual",
	contextWindow: 0,
	maxTokens: 0,
};
const hVirtual = harness(compactionPlus, () => ({ compaction: smallSettings }));
const virtualCtx = (contextWindow, tokens = 19000) => ({
	...ctx,
	model: virtualModel,
	getContextUsage: () => ({
		tokens,
		contextWindow,
		percent: contextWindow > 0 ? (tokens / contextWindow) * 100 : null,
	}),
});
const virtualOkPrep = bandPrep();
virtualOkPrep.tokensBefore = 14300;
virtualOkPrep.messagesToSummarize = [{ role: "user", content: "x".repeat(1000), timestamp: 1 }];
response = { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: {} };
calls.length = 0;
notices.length = 0;
aborts = 0;
res = await hVirtual.emit(
	"session_before_compact",
	event(virtualOkPrep, "threshold"),
	virtualCtx(24000, 14000),
);
assert.ok(res?.compaction);
assert.equal(res.compaction.details.target, 14400);
assert.equal(aborts, 0);
response = { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: {} };
currentModel = model;
calls.length = 0;
notices.length = 0;
aborts = 0;

// Handoff token-cap recovery: retries once with a larger output budget, then fails cleanly.
{
	const budgets = [];
	let firstCap = true;
	const capCtx = {
		...ctx,
		modelRegistry: {
			streamSimple(m, req, opts) {
				budgets.push(opts.maxTokens);
				return {
					async result() {
						if (firstCap) {
							firstCap = false;
							return { stopReason: "length", content: [{ type: "text", text: "partial" }] };
						}
						return { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: {} };
					},
				};
			},
		},
	};
	const recovered = await core.requestHandoffDocument(capCtx, model, "prompt", new AbortController().signal);
	assert.equal(recovered.doc, validDoc);
	assert.deepEqual(budgets, [16384, 32000]);

	let alwaysLengthCalls = 0;
	const alwaysCapCtx = {
		...ctx,
		modelRegistry: {
			streamSimple() {
				alwaysLengthCalls++;
				return { async result() { return { stopReason: "length", content: [] }; } };
			},
		},
	};
	await assert.rejects(
		() => core.requestHandoffDocument(alwaysCapCtx, model, "prompt", new AbortController().signal),
		/handoff hit maxTokens/,
	);
	assert.equal(alwaysLengthCalls, 2);
}


// Single tool result larger than the recovery band spills to a readable file.
const spillRoot = mkdtempSync(join(tmpdir(), "cp-spill-"));
const oldAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = spillRoot;
try {
	const spillSettings = { compaction: smallSettings };
	const hs = harness(compactionPlus, () => spillSettings);
	const spillCtx = { ...ctx, model: smallModel };
	const hugeText = "L".repeat(60000);
	const hugeContent = [
		{ type: "text", text: hugeText },
		{ type: "image", data: "abc", mimeType: "image/png" },
	];
	const spilled = await hs.emit(
		"tool_result",
		{ type: "tool_result", toolCallId: "t1", toolName: "bash", input: { command: "yes" }, content: hugeContent, structuredContent: { value: 1 }, isError: false },
		spillCtx,
	);
	assert.ok(spilled?.content);
	assert.match(spilled.content[0].text, /Output too large \(\d+ tokens\); full result text saved to /);
	assert.deepEqual(spilled.content[1], hugeContent[1]);
	const savedPath = spilled.content[0].text.match(/saved to (.+?)\. Read that file/)[1];
	assert.ok(existsSync(savedPath));
	assert.equal(readFileSync(savedPath, "utf8"), hugeText);
	assert.equal("structuredContent" in spilled, false);
	assert.equal("details" in spilled, false);
	// Nested results inside a tool (e.g. codemode) stay intact; their parent transcript result is rescued.
	assert.equal(
		await hs.emit(
			"tool_result",
			{
				type: "tool_result",
				toolCallId: "t1/nested",
				parentToolCallId: "t1",
				toolName: "bash",
				input: { command: "cat big" },
				content: [{ type: "text", text: hugeText }],
				isError: false,
			},
			spillCtx,
		),
		undefined,
	);
	// Small results, protected skill output (POSIX or Windows path), and disabled compaction are untouched.
	assert.equal(
		await hs.emit(
			"tool_result",
			{ type: "tool_result", toolCallId: "t2", toolName: "bash", input: {}, content: [{ type: "text", text: "small" }], isError: false },
			spillCtx,
		),
		undefined,
	);
	assert.equal(
		await hs.emit(
			"tool_result",
			{ type: "tool_result", toolCallId: "t3", toolName: "skill", input: {}, content: [{ type: "text", text: hugeText }], isError: false },
			spillCtx,
		),
		undefined,
	);
	assert.equal(
		await hs.emit(
			"tool_result",
			{
				type: "tool_result",
				toolCallId: "t3w",
				toolName: "read",
				input: { path: "C:\\repo\\.pi\\skills\\foo\\reference.md" },
				content: [{ type: "text", text: hugeText }],
				isError: false,
			},
			spillCtx,
		),
		undefined,
	);
	const hOff = harness(compactionPlus, () => ({ compaction: { enabled: false, reserveTokens: 6000 } }));
	assert.equal(
		await hOff.emit(
			"tool_result",
			{ type: "tool_result", toolCallId: "t4", toolName: "bash", input: {}, content: [{ type: "text", text: hugeText }], isError: false },
			spillCtx,
		),
		undefined,
	);
	// Virtual models spill against the routed physical window from getContextUsage.
	const virtualSpillCtx = {
		...spillCtx,
		model: virtualModel,
		getContextUsage: () => ({ tokens: 15000, contextWindow: 24000, percent: 62.5 }),
	};
	const virtualSpilled = await hs.emit(
		"tool_result",
		{ type: "tool_result", toolCallId: "t5", toolName: "bash", input: { command: "yes" }, content: hugeContent, isError: false },
		virtualSpillCtx,
	);
	assert.ok(virtualSpilled?.content);
	assert.match(virtualSpilled.content[0].text, /Output too large \(\d+ tokens\); full result text saved to /);
	// Huge whitespace-only output still spills; whitespace carries no content worth keeping.
	const spaceSpilled = await hs.emit(
		"tool_result",
		{ type: "tool_result", toolCallId: "t6", toolName: "bash", input: { command: "spaces" }, content: [{ type: "text", text: " ".repeat(60000) }], isError: false },
		spillCtx,
	);
	assert.ok(spaceSpilled?.content);
	assert.match(spaceSpilled.content[0].text, /Output too large \(\d+ tokens\); full result text saved to /);
	const spaceFile = spaceSpilled.content[0].text.match(/saved to (.+?)\. Read that file/)[1];
	assert.equal(readFileSync(spaceFile, "utf8"), " ".repeat(60000));
	// Windows /Skills/ paths are protected case-insensitively like /skills/.
	assert.equal(
		await hs.emit(
			"tool_result",
			{
				type: "tool_result",
				toolCallId: "t3c",
				toolName: "read",
				input: { path: "C:\\repo\\.pi\\Skills\\foo\\reference.md" },
				content: [{ type: "text", text: hugeText }],
				isError: false,
			},
			spillCtx,
		),
		undefined,
	);
	// Only a SKILL.md basename is protected, not any file ending in SKILL.md.
	const notSkillSpilled = await hs.emit(
		"tool_result",
		{
			type: "tool_result",
			toolCallId: "t3d",
			toolName: "read",
			input: { path: "/repo/NOT_SKILL.md" },
			content: [{ type: "text", text: hugeText }],
			isError: false,
		},
		spillCtx,
	);
	assert.match(notSkillSpilled?.content?.[0]?.text ?? "", /Output too large/);
	// Relative skills/ resource paths stay protected at a path boundary.
	assert.equal(
		await hs.emit(
			"tool_result",
			{
				type: "tool_result",
				toolCallId: "t3e",
				toolName: "read",
				input: { path: "skills/foo/reference.md" },
				content: [{ type: "text", text: hugeText }],
				isError: false,
			},
			spillCtx,
		),
		undefined,
	);
} finally {
	if (oldAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = oldAgentDir;
	rmSync(spillRoot, { recursive: true, force: true });
}

// Core: stale-read eviction via projected entries and turn_end drafts.
const projected = (id, message) => ({ sourceEntry: { id, type: "message" }, messages: [message] });
const toolCallEntry = (id, callId, name, args) =>
	projected(id, { role: "assistant", content: [{ type: "toolCall", id: callId, name, arguments: args }] });
const toolResultEntry = (id, callId, name, text, isError = false) =>
	projected(id, {
		role: "toolResult",
		toolCallId: callId,
		toolName: name,
		content: [{ type: "text", text }],
		isError,
	});
const readEntries = (resultId, callId, path, extra = {}, text = "old file content") => [
	toolCallEntry(`call-${callId}`, callId, "read", { path, ...extra }),
	toolResultEntry(resultId, callId, "read", text),
];
const modifyEntries = (callId, resultId, name, path, isError = false) => [
	toolCallEntry(`call-${callId}`, callId, name, { path }),
	toolResultEntry(resultId, callId, name, "modified", isError),
];
const stalePlan = (entries, edited = new Set()) => core.planStaleReadEvictions(entries, "/work", edited);

let stale = stalePlan([...readEntries("r1", "c1", "src/a.ts"), ...modifyEntries("c2", "e2", "edit", "./src/a.ts")]);
assert.equal(stale.length, 1);
assert.equal(stale[0].type, "context_edit");
assert.equal(stale[0].targetId, "r1");
assert.equal(
	stale[0].replacement.content[0].text,
	"[Stale read of src/a.ts omitted: file was modified later; re-read before editing]",
);
// Failed edit/write does not invalidate a read.
assert.deepEqual(stalePlan([...readEntries("r2", "c3", "/work/b.ts"), ...modifyEntries("c4", "e3", "edit", "b.ts", true)]), []);
assert.deepEqual(stalePlan([...readEntries("r2", "c3", "/work/b.ts"), ...modifyEntries("c4", "e3", "write", "b.ts", true)]), []);
// Successful write invalidates.
stale = stalePlan([...readEntries("r2", "c3", "~/b.ts"), ...modifyEntries("c4", "e3", "write", "~/b.ts")]);
assert.equal(stale.length, 1);
assert.equal(
	stale[0].replacement.content[0].text,
	"[Stale read of ~/b.ts omitted: file was modified later; re-read before editing]",
);
// Re-read evicts the old read only when the newer read covers the old range.
stale = stalePlan([
	...readEntries("r4", "c5", "/work/c.ts", { offset: 1, limit: 50 }, "old\n\n[150 more lines in file. Use offset=51 to continue.]"),
	...readEntries("r5", "c6", "./c.ts", { offset: 1, limit: 100 }, "new\n\n[100 more lines in file. Use offset=101 to continue.]"),
]);
assert.equal(stale.length, 1);
assert.equal(stale[0].targetId, "r4");
assert.match(stale[0].replacement.content[0].text, /was read again later; use the newer read/);
assert.deepEqual(
	stalePlan([
		...readEntries("r6", "c7", "/work/d.ts", { offset: 1, limit: 100 }, "old\n\n[100 more lines in file. Use offset=101 to continue.]"),
		...readEntries("r7", "c8", "/work/d.ts", { offset: 1, limit: 50 }, "new\n\n[150 more lines in file. Use offset=51 to continue.]"),
	]),
	[],
);
// A byte-truncated re-read does not cover the old range even if its requested limit is larger.
assert.deepEqual(
	stalePlan([
		...readEntries("r80", "c80", "/work/big.ts", { offset: 1, limit: 80 }, "old\n\n[420 more lines in file. Use offset=81 to continue.]"),
		...readEntries("r100", "c100", "/work/big.ts", { offset: 1, limit: 100 }, "short\n\n[Showing lines 1-60 of 500 (49KB limit). Use offset=61 to continue.]"),
	]),
	[],
);
stale = stalePlan([
	...readEntries("r80", "c80", "/work/big.ts", { offset: 1, limit: 80 }, "old\n\n[420 more lines in file. Use offset=81 to continue.]"),
	...readEntries("r100", "c100", "/work/big.ts", { offset: 1, limit: 100 }, "new\n\n[400 more lines in file. Use offset=101 to continue.]"),
]);
assert.deepEqual(stale.map((edit) => edit.targetId), ["r80"]);
// A re-read that returns no lines (first line exceeds limit) never evicts an older read.
assert.deepEqual(
	stalePlan([
		...readEntries("r-old0", "c0", "/work/wide.ts"),
		...readEntries("r-zero", "cz", "/work/wide.ts", { offset: 1, limit: 1 }, "[Line 1 is 60KB, exceeds 50KB limit. Use bash: sed -n '1p' /work/wide.ts | head -c 51200]"),
	]),
	[],
);
// Fractional or unknown-notice reads are not treated as reaching EOF.
assert.deepEqual(
	stalePlan([
		...readEntries("r-oldfrac", "c0", "/work/frac.ts"),
		...readEntries("r-frac", "cf", "/work/frac.ts", { offset: 1, limit: 1.5 }, "a\n\n[3.5 more lines in file. Use offset=2.5 to continue.]"),
	]),
	[],
);
assert.deepEqual(
	stalePlan([
		...readEntries("r-oldunknown", "c0", "/work/unknown.ts", { offset: 1, limit: 50 }, "old\n\n[150 more lines in file. Use offset=51 to continue.]"),
		...readEntries("r-unknown", "cu", "/work/unknown.ts", { offset: 1, limit: 100 }, "new\n\n[Showing lines 1-20 of 300; future format]"),
	]),
	[],
);
// Pi's structured truncation details stay authoritative when a tool_result
// hook rewrites or strips the trailing continuation notice.
const detailsTruncated = toolResultEntry("r-details", "cdetails", "read", "partial content");
detailsTruncated.messages[0].details = {
	truncation: { truncated: true, firstLineExceedsLimit: false, outputLines: 10 },
};
assert.deepEqual(
	stalePlan([
		...readEntries("r-old-details", "c0", "/work/details.ts"),
		toolCallEntry("call-details", "cdetails", "read", { path: "/work/details.ts", offset: 1, limit: 200 }),
		detailsTruncated,
	]),
	[],
);
const firstLineDetails = toolResultEntry("r-firstline-details", "cfirstdetails", "read", "line one is too wide");
firstLineDetails.messages[0].details = {
	truncation: { truncated: true, firstLineExceedsLimit: true, outputLines: 0 },
};
assert.deepEqual(
	stalePlan([
		...readEntries("r-old-firstline-details", "c0", "/work/wide-details.ts"),
		toolCallEntry("call-firstline-details", "cfirstdetails", "read", { path: "/work/wide-details.ts", offset: 1, limit: 1 }),
		firstLineDetails,
	]),
	[],
);
// A spilled read does not claim full-file coverage and never evicts an older read.
assert.deepEqual(
	stalePlan([
		...readEntries("r-real", "c-real", "/work/sp.ts"),
		...readEntries("r-spilled", "c-spilled", "/work/sp.ts", {}, "[Output too large (16000 tokens); full result text saved to /tmp/x.txt. Read that file if needed.]"),
	]),
	[],
);
// A pruned read result no longer carries file content and cannot cover an older read.
assert.deepEqual(
	stalePlan([
		...readEntries("r-unpruned", "c-unpruned", "/work/pruned.ts"),
		...readEntries("r-pruned", "c-pruned", "/work/pruned.ts", {}, "[Output truncated - 100 tokens]"),
	]),
	[],
);
stale = stalePlan([...readEntries("r8", "c9", "/work/e.ts"), ...readEntries("r9", "c10", "/work/e.ts")]);
assert.equal(stale.length, 1);
assert.equal(stale[0].targetId, "r8");
// Already-evicted or pruned reads are not evicted again.
assert.deepEqual(
	stalePlan(
		[
			toolCallEntry("call-n", "cn", "read", { path: "/work/n.ts" }),
			toolResultEntry("rn", "cn", "read", "[Stale read of /work/n.ts omitted: file was modified later; re-read before editing]"),
			...modifyEntries("cm", "em", "edit", "/work/n.ts"),
		],
		new Set(["rn"]),
	),
	[],
);
assert.deepEqual(
	stalePlan(
		[
			toolCallEntry("call-p", "cp", "read", { path: "/work/p.ts" }),
			toolResultEntry("rp", "cp", "read", "[Output truncated - 100 tokens]"),
			...modifyEntries("cq", "eq", "edit", "/work/p.ts"),
		],
		new Set(["rp"]),
	),
	[],
);
// A pruned/replaced edit or write result still records the file modification.
stale = stalePlan(
	[
		...readEntries("r-before-pruned-edit", "c-before-pruned-edit", "/work/pruned-edit.ts"),
		...modifyEntries("c-pruned-edit", "e-pruned-edit", "edit", "/work/pruned-edit.ts"),
	],
	new Set(["e-pruned-edit"]),
);
assert.deepEqual(stale.map((edit) => edit.targetId), ["r-before-pruned-edit"]);
assert.equal(
	stale[0].replacement.content[0].text,
	"[Stale read of /work/pruned-edit.ts omitted: file was modified later; re-read before editing]",
);
stale = stalePlan(
	[
		...readEntries("r-before-pruned-write", "c-before-pruned-write", "/work/pruned-write.ts"),
		...modifyEntries("c-pruned-write", "e-pruned-write", "write", "/work/pruned-write.ts"),
	],
	new Set(["e-pruned-write"]),
);
assert.deepEqual(stale.map((edit) => edit.targetId), ["r-before-pruned-write"]);
// A real read whose content merely starts with our notice text is still tracked.
stale = stalePlan([
	toolCallEntry("call-x", "cx", "read", { path: "/work/x.ts" }),
	toolResultEntry("rx", "cx", "read", "[Stale read of /work/x.ts omitted: fake]"),
	...modifyEntries("cy", "ey", "edit", "/work/x.ts"),
]);
assert.deepEqual(stale.map((edit) => edit.targetId), ["rx"]);
// After edit, the newest read is kept; only the older read is evicted.
stale = stalePlan([
	...readEntries("r11", "c11", "/work/f.ts"),
	...modifyEntries("c12", "e12", "edit", "/work/f.ts"),
	...readEntries("r12", "c13", "/work/f.ts"),
]);
assert.deepEqual(stale.map((edit) => edit.targetId), ["r11"]);
// Failed read is not an active read and is never evicted.
assert.deepEqual(
	stalePlan([
		toolCallEntry("call-f", "cf", "read", { path: "/work/g.ts" }),
		toolResultEntry("rf", "cf", "read", "ENOENT", true),
		...modifyEntries("cg", "eg", "edit", "/work/g.ts"),
	]),
	[],
);

// Nested edit/write calls recorded on a codemode result modify the file too.
const nestedDir = mkdtempSync(join(tmpdir(), "cp-nested-"));
try {
	const nestedFile = join(nestedDir, "nested.ts");
	writeFileSync(nestedFile, "old");
	const nestedReadAt = Date.now() + 60000;
	const nestedRead = () => [
		toolCallEntry("call-nested-read", "cnr", "read", { path: nestedFile }),
		projected("r-nested", {
			role: "toolResult",
			toolCallId: "cnr",
			toolName: "read",
			content: [{ type: "text", text: "old" }],
			isError: false,
			timestamp: nestedReadAt,
		}),
	];
	const nestedResult = (call, extra = {}) =>
		projected("nested-parent", {
			role: "toolResult",
			toolCallId: "cnested",
			toolName: "codemode",
			content: [{ type: "text", text: "script done" }],
			isError: false,
			nestedCalls: { calls: [call], complete: true },
			...extra,
		});
	assert.deepEqual(
		core.planStaleReadEvictions(
			[...nestedRead(), nestedResult({ id: "cnested/1", name: "edit", status: "ok", arguments: { path: nestedFile } })],
			nestedDir,
		).map((edit) => edit.targetId),
		["r-nested"],
	);
	assert.deepEqual(
		core.planStaleReadEvictions(
			[...nestedRead(), nestedResult({ id: "cnested/1", name: "write", status: "ok", arguments: { path: nestedFile } }, { isError: true })],
			nestedDir,
		).map((edit) => edit.targetId),
		["r-nested"],
	);
	assert.deepEqual(
		core.planStaleReadEvictions(
			[...nestedRead(), nestedResult({ id: "cnested/1", name: "edit", status: "error", arguments: { path: nestedFile } })],
			nestedDir,
		),
		[],
	);
	// Pi omits nested arguments above its metadata size limits (argumentsBytes
	// stays). The tool_result event still carries the full input, so a successful
	// nested edit can evict the stale read even when the record has no arguments.
	const omittedNested = [...nestedRead(), nestedResult({ id: "cnested/1", name: "edit", status: "ok", argumentsBytes: 9000 })];
	assert.deepEqual(core.planStaleReadEvictions(omittedNested, nestedDir), []);
	assert.deepEqual(
		core
			.planStaleReadEvictions(
				omittedNested,
				nestedDir,
				new Set(),
				new Map([["cnested/1", { name: "edit", arguments: { path: nestedFile } }]]),
			)
			.map((edit) => edit.targetId),
		["r-nested"],
	);
	// Calls dropped beyond Pi's 256-call record limit are absent from nestedCalls;
	// the root association still applies their edits to stale reads.
	const droppedNested = [...nestedRead(), nestedResult({ id: "ignored" }, { nestedCalls: { calls: [], complete: false } })];
	assert.deepEqual(core.planStaleReadEvictions(droppedNested, nestedDir), []);
	assert.deepEqual(
		core
			.planStaleReadEvictions(
				droppedNested,
				nestedDir,
				new Set(),
				new Map(),
				new Map([["cnested", [{ name: "edit", arguments: { path: nestedFile } }]]]),
			)
			.map((edit) => edit.targetId),
		["r-nested"],
	);
	const droppedHook = harness(compactionPlus);
	await droppedHook.emit(
		"tool_result",
		{
			toolName: "edit",
			toolCallId: "cdrop/1",
			parentToolCallId: "cdrop",
			input: { path: nestedFile },
			content: [],
			isError: false,
		},
		{ ...ctx, cwd: nestedDir },
	);
	const droppedHookCtx = {
		...ctx,
		cwd: nestedDir,
		sessionManager: {
			buildSessionProjection: () => ({
				entries: [...nestedRead(), nestedResult({ id: "ignored" }, { nestedCalls: { calls: [], complete: false }, toolCallId: "cdrop" })],
			}),
			getBranch: () => [],
		},
	};
	const droppedTurn = await droppedHook.emit("turn_end", { outcome: "completed", entries: [] }, droppedHookCtx);
	assert.deepEqual(droppedTurn?.entries.map((entry) => entry.targetId), ["r-nested"]);
	// Many ordinary nested reads cannot evict a captured nested edit, even when
	// the edit's persisted arguments were omitted.
	const churnHook = harness(compactionPlus);
	await churnHook.emit(
		"tool_result",
		{
			toolName: "edit",
			toolCallId: "churn-root/1",
			parentToolCallId: "churn-root",
			input: { path: nestedFile },
			content: [],
			isError: false,
		},
		{ ...ctx, cwd: nestedDir },
	);
	for (let i = 0; i < 600; i++) {
		await churnHook.emit(
			"tool_result",
			{
				toolName: "read",
				toolCallId: `churn-noise/${i}`,
				parentToolCallId: `noise-root-${i}`,
				input: { path: `/other/file-${i}.ts` },
				content: [],
				isError: false,
			},
			{ ...ctx, cwd: nestedDir },
		);
	}
	const churnEntries = [
		...nestedRead(),
		nestedResult({ id: "churn-root/1", name: "edit", status: "ok", argumentsBytes: 9000 }, { toolCallId: "churn-root" }),
	];
	const churnTurn = await churnHook.emit(
		"turn_end",
		{ outcome: "completed", entries: [] },
		{
			...ctx,
			cwd: nestedDir,
			sessionManager: { buildSessionProjection: () => ({ entries: churnEntries }), getBranch: () => [] },
		},
	);
	assert.deepEqual(churnTurn?.entries.map((entry) => entry.targetId), ["r-nested"]);
	// Ancestor nested results resolve through the parent chain to the model call id.
	const deepHook = harness(compactionPlus);
	await deepHook.emit(
		"tool_result",
		{ toolName: "codemode", toolCallId: "deep/1", parentToolCallId: "deep", input: {}, content: [], isError: false },
		{ ...ctx, cwd: nestedDir },
	);
	await deepHook.emit(
		"tool_result",
		{
			toolName: "edit",
			toolCallId: "deep/1/1",
			parentToolCallId: "deep/1",
			input: { path: nestedFile },
			content: [],
			isError: false,
		},
		{ ...ctx, cwd: nestedDir },
	);
	const deepHookCtx = {
		...ctx,
		cwd: nestedDir,
		sessionManager: {
			buildSessionProjection: () => ({
				entries: [...nestedRead(), nestedResult({ id: "ignored" }, { nestedCalls: { calls: [], complete: false }, toolCallId: "deep" })],
			}),
			getBranch: () => [],
		},
	};
	const deepTurn = await deepHook.emit("turn_end", { outcome: "completed", entries: [] }, deepHookCtx);
	assert.deepEqual(deepTurn?.entries.map((entry) => entry.targetId), ["r-nested"]);
	// Root id captured at tool_execution_start survives parent-link eviction.
	const evictHook = harness(compactionPlus);
	await evictHook.emit(
		"tool_execution_start",
		{ toolCallId: "evict/1", parentToolCallId: "evict" },
		{ ...ctx, cwd: nestedDir },
	);
	await evictHook.emit(
		"tool_execution_start",
		{ toolCallId: "evict/1/1", parentToolCallId: "evict/1" },
		{ ...ctx, cwd: nestedDir },
	);
	for (let i = 0; i < 4200; i++) {
		await evictHook.emit(
			"tool_result",
			{
				toolName: "bash",
				toolCallId: `noise/${i}`,
				parentToolCallId: "noise",
				input: {},
				content: [],
				isError: false,
			},
			{ ...ctx, cwd: nestedDir },
		);
	}
	await evictHook.emit(
		"tool_result",
		{
			toolName: "edit",
			toolCallId: "evict/1/1",
			parentToolCallId: "evict/1",
			input: { path: nestedFile },
			content: [],
			isError: false,
		},
		{ ...ctx, cwd: nestedDir },
	);
	const evictCtx = {
		...ctx,
		cwd: nestedDir,
		sessionManager: {
			buildSessionProjection: () => ({
				entries: [
					...nestedRead(),
					nestedResult({ id: "ignored" }, { nestedCalls: { calls: [], complete: false }, toolCallId: "evict" }),
				],
			}),
			getBranch: () => [],
		},
	};
	const evictTurn = await evictHook.emit("turn_end", { outcome: "completed", entries: [] }, evictCtx);
	assert.deepEqual(evictTurn?.entries.map((entry) => entry.targetId), ["r-nested"]);
	// If an intermediate nested start was missed, a root id derived from the
	// nearest parent is still resolved through the later parent-links.
	const orphanHook = harness(compactionPlus);
	await orphanHook.emit(
		"tool_execution_start",
		{ toolCallId: "orphan/1/1", parentToolCallId: "orphan/1" },
		{ ...ctx, cwd: nestedDir },
	);
	await orphanHook.emit(
		"tool_result",
		{
			toolName: "edit",
			toolCallId: "orphan/1/1",
			parentToolCallId: "orphan/1",
			input: { path: nestedFile },
			content: [],
			isError: false,
		},
		{ ...ctx, cwd: nestedDir },
	);
	await orphanHook.emit(
		"tool_result",
		{
			toolName: "codemode",
			toolCallId: "orphan/1",
			parentToolCallId: "orphan",
			input: {},
			content: [],
			isError: false,
		},
		{ ...ctx, cwd: nestedDir },
	);
	const orphanCtx = {
		...ctx,
		cwd: nestedDir,
		sessionManager: {
			buildSessionProjection: () => ({
				entries: [...nestedRead(), nestedResult({ id: "ignored" }, { nestedCalls: { calls: [], complete: false }, toolCallId: "orphan" })],
			}),
			getBranch: () => [],
		},
	};
	const orphanTurn = await orphanHook.emit("turn_end", { outcome: "completed", entries: [] }, orphanCtx);
	assert.deepEqual(orphanTurn?.entries.map((entry) => entry.targetId), ["r-nested"]);
	const nestedHook = harness(compactionPlus);
	await nestedHook.emit(
		"tool_result",
		{
			toolName: "edit",
			toolCallId: "cnested/1",
			parentToolCallId: "cnested",
			input: { path: nestedFile },
			content: [],
			isError: false,
		},
		{ ...ctx, cwd: nestedDir },
	);
	const nestedHookCtx = {
		...ctx,
		cwd: nestedDir,
		sessionManager: { buildSessionProjection: () => ({ entries: omittedNested }), getBranch: () => [] },
	};
	const nestedHookTurn = await nestedHook.emit("turn_end", { outcome: "completed", entries: [] }, nestedHookCtx);
	assert.deepEqual(nestedHookTurn?.entries.map((entry) => entry.targetId), ["r-nested"]);
	// File lists include nested reads/edits whose arguments were omitted.
	await nestedHook.emit(
		"tool_result",
		{
			toolName: "read",
			toolCallId: "cnested/2",
			parentToolCallId: "cnested",
			input: { path: join(nestedDir, "large-read.ts") },
			content: [],
			isError: false,
		},
		nestedHookCtx,
	);
	const oldNestedResponse = response;
	response = { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: { totalTokens: 30 } };
	const nestedFilesPrep = {
		...prep(),
		messagesToSummarize: [
			{
				role: "toolResult",
				toolCallId: "cnested",
				toolName: "codemode",
				content: [{ type: "text", text: "r".repeat(2000) }],
				nestedCalls: {
					calls: [{ id: "cnested/1", name: "edit", status: "ok", argumentsBytes: 9000 }],
				},
				timestamp: 3,
			},
		],
		turnPrefixMessages: [],
		fileOps: { read: new Set(), written: new Set(), edited: new Set() },
		tokensBefore: 100000,
		previousSummary: undefined,
	};
	const nestedFilesRes = await nestedHook.emit("session_before_compact", event(nestedFilesPrep), nestedHookCtx);
	assert.deepEqual(nestedFilesRes?.compaction.details.modifiedFiles, [nestedFile]);
	assert.deepEqual(nestedFilesRes?.compaction.details.readFiles, [join(nestedDir, "large-read.ts")]);
	response = oldNestedResponse;
} finally {
	rmSync(nestedDir, { recursive: true, force: true });
}

// Real Pi projection applies context edits and our planner does not re-evict them.
const baseEntries = [
	{ type: "message", id: "a1", parentId: null, timestamp: "t1", message: { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "read", arguments: { path: "src/a.ts" } }], timestamp: 1 } },
	{ type: "message", id: "r1", parentId: "a1", timestamp: "t2", message: { role: "toolResult", toolCallId: "c1", toolName: "read", content: [{ type: "text", text: "old" }], isError: false, timestamp: 2 } },
	{ type: "message", id: "a2", parentId: "r1", timestamp: "t3", message: { role: "assistant", content: [{ type: "toolCall", id: "c2", name: "edit", arguments: { path: "/work/src/a.ts" } }], timestamp: 3 } },
	{ type: "message", id: "e2", parentId: "a2", timestamp: "t4", message: { role: "toolResult", toolCallId: "c2", toolName: "edit", content: [{ type: "text", text: "ok" }], isError: false, timestamp: 4 } },
];
const before = piPkg.buildSessionProjection(baseEntries, "e2");
assert.deepEqual(core.planStaleReadEvictions(before.entries, "/work").map((edit) => edit.targetId), ["r1"]);
const applied = piPkg.buildSessionProjection(
	[
		...baseEntries,
		{
			type: "context_edit",
			id: "edit1",
			parentId: "e2",
			timestamp: "t5",
			targetId: "r1",
			replacement: { content: [{ type: "text", text: "[Stale read of src/a.ts omitted: file was modified later; re-read before editing]" }] },
		},
	],
	"edit1",
);
assert.deepEqual(core.planStaleReadEvictions(applied.entries, "/work", new Set(["r1"])), []);

// Core turn_end hook: emits drafts, preserves earlier drafts, skips duplicates, never throws.
const staleEntries = [...readEntries("r1", "c1", "src/a.ts"), ...modifyEntries("c2", "e2", "edit", "./src/a.ts")];
const turnCtx = {
	...ctx,
	sessionManager: { buildSessionProjection: () => ({ entries: staleEntries }), getBranch: () => [] },
};
let turn = await h.emit("turn_end", { outcome: "completed", entries: [] }, turnCtx);
assert.equal(turn.entries.length, 1);
assert.equal(turn.entries[0].targetId, "r1");
// Even an aborted or errored turn can leave a stale successful read behind.
turn = await h.emit("turn_end", { outcome: "aborted", entries: [] }, turnCtx);
assert.equal(turn.entries[0].targetId, "r1");
turn = await h.emit("turn_end", { outcome: "error", entries: [] }, turnCtx);
assert.equal(turn.entries[0].targetId, "r1");
const customDraft = { type: "custom", customType: "test", data: { ok: true } };
turn = await h.emit("turn_end", { outcome: "completed", entries: [customDraft] }, turnCtx);
assert.equal(turn.entries[0], customDraft);
assert.equal(turn.entries[1].targetId, "r1");
const existingEdit = { type: "context_edit", targetId: "r1", replacement: { content: [{ type: "text", text: "kept" }] } };
assert.equal(await h.emit("turn_end", { outcome: "completed", entries: [existingEdit] }, turnCtx), undefined);
// A read target already drafted by another turn_end handler cannot evict an older read.
const takenReadEntries = [
	...readEntries("r-old-taken", "c-old-taken", "/work/taken.ts"),
	...readEntries("r-taken", "c-taken", "/work/taken.ts"),
];
const takenReadCtx = {
	...ctx,
	sessionManager: { buildSessionProjection: () => ({ entries: takenReadEntries }), getBranch: () => [] },
};
const takenReadDraft = { type: "context_edit", targetId: "r-taken", replacement: { content: [{ type: "text", text: "kept" }] } };
assert.equal(await h.emit("turn_end", { outcome: "completed", entries: [takenReadDraft] }, takenReadCtx), undefined);
// A taken edit target is still processed for stale reads, and the target filter avoids duplicates.
const takenEditEntries = [
	...readEntries("r-before-taken-edit", "c-before-taken-edit", "/work/taken-edit.ts"),
	...modifyEntries("c-taken-edit", "e-taken-edit", "edit", "/work/taken-edit.ts"),
];
const takenEditCtx = {
	...ctx,
	sessionManager: { buildSessionProjection: () => ({ entries: takenEditEntries }), getBranch: () => [] },
};
const takenEditDraft = { type: "context_edit", targetId: "e-taken-edit", replacement: { content: [{ type: "text", text: "kept" }] } };
turn = await h.emit("turn_end", { outcome: "completed", entries: [takenEditDraft] }, takenEditCtx);
assert.deepEqual(turn.entries.map((entry) => entry.targetId), ["e-taken-edit", "r-before-taken-edit"]);
// A raw branch context_edit target makes the eviction idempotent without parsing notice text.
const appliedTurnCtx = {
	...ctx,
	sessionManager: {
		buildSessionProjection: () => ({ entries: staleEntries }),
		getBranch: () => [{ type: "context_edit", targetId: "r1" }],
	},
};
assert.equal(await h.emit("turn_end", { outcome: "completed", entries: [] }, appliedTurnCtx), undefined);
// Calls are recovered from the raw branch even when compaction dropped the assistant calls from projection.
const partialEntries = [
	toolResultEntry("r-h", "c-h-read", "read", "old"),
	toolResultEntry("e-h", "c-h-edit", "edit", "ok"),
];
const rawBranch = [
	{ type: "message", id: "raw1", message: { role: "assistant", content: [{ type: "toolCall", id: "c-h-read", name: "read", arguments: { path: "/work/h.ts" } }] } },
	{ type: "message", id: "raw2", message: { role: "assistant", content: [{ type: "toolCall", id: "c-h-edit", name: "edit", arguments: { path: "/work/h.ts" } }] } },
];
const partialCtx = {
	...ctx,
	sessionManager: {
		buildSessionProjection: () => ({ entries: partialEntries }),
		getBranch: () => rawBranch,
	},
};
turn = await h.emit("turn_end", { outcome: "completed", entries: [] }, partialCtx);
assert.deepEqual(turn.entries.map((edit) => edit.targetId), ["r-h"]);
// Synthetic projected tool calls and nested calls from context_edit do not
// count as modifications when the raw branch is authoritative.
const syntheticAuthDir = mkdtempSync(join(tmpdir(), "cp-synth-auth-"));
try {
	const syntheticAuthFile = join(syntheticAuthDir, "auth.ts");
	writeFileSync(syntheticAuthFile, "old");
	const syntheticAuthReadAt = Date.now() + 60000;
	const syntheticAuthEntries = [
		toolCallEntry("call-auth-read", "c-auth-read", "read", { path: syntheticAuthFile }),
		projected("r-auth-read", {
			role: "toolResult",
			toolCallId: "c-auth-read",
			toolName: "read",
			content: [{ type: "text", text: "old" }],
			isError: false,
			timestamp: syntheticAuthReadAt,
		}),
		toolCallEntry("call-auth-fake", "c-auth-fake", "edit", { path: syntheticAuthFile }),
		projected("e-auth-fake", {
			role: "toolResult",
			toolCallId: "c-auth-fake",
			toolName: "edit",
			content: [{ type: "text", text: "ok" }],
			isError: false,
			timestamp: 1,
		}),
		projected("e-auth-fake-nested", {
			role: "toolResult",
			toolCallId: "c-auth-parent",
			toolName: "codemode",
			content: [{ type: "text", text: "done" }],
			isError: false,
			timestamp: 2,
			nestedCalls: {
				calls: [
					{
						id: "c-auth-fake-nested/1",
						name: "edit",
						status: "ok",
						arguments: { path: syntheticAuthFile },
					},
				],
			},
		}),
	];
	const syntheticAuthBranch = [
		{
			type: "message",
			id: "raw-auth-call",
			message: {
				role: "assistant",
				content: [{ type: "toolCall", id: "c-auth-read", name: "read", arguments: { path: syntheticAuthFile } }],
			},
		},
	];
	const syntheticAuthCtx = {
		...ctx,
		cwd: syntheticAuthDir,
		sessionManager: {
			buildSessionProjection: () => ({ entries: syntheticAuthEntries }),
			getBranch: () => syntheticAuthBranch,
		},
	};
	assert.equal(await h.emit("turn_end", { outcome: "completed", entries: [] }, syntheticAuthCtx), undefined);
} finally {
	rmSync(syntheticAuthDir, { recursive: true, force: true });
}
// A null context_edit removes the edit/write result message from Pi's projection,
// but the successful modification still evicts an older read.
const nullDir = mkdtempSync(join(tmpdir(), "cp-null-edit-"));
const nullFile = join(nullDir, "null.ts");
writeFileSync(nullFile, "old");
const nullReadAt = Date.now() + 60000;
try {
	const nullBase = [
		{ type: "message", id: "na1", parentId: null, timestamp: "t1", message: { role: "assistant", content: [{ type: "toolCall", id: "nc1", name: "read", arguments: { path: nullFile } }], timestamp: 1 } },
		{ type: "message", id: "nr1", parentId: "na1", timestamp: "t2", message: { role: "toolResult", toolCallId: "nc1", toolName: "read", content: [{ type: "text", text: "old" }], isError: false, timestamp: nullReadAt } },
		{ type: "message", id: "na2", parentId: "nr1", timestamp: "t3", message: { role: "assistant", content: [{ type: "toolCall", id: "nc2", name: "edit", arguments: { path: nullFile } }], timestamp: 3 } },
		{ type: "message", id: "ne2", parentId: "na2", timestamp: "t4", message: { role: "toolResult", toolCallId: "nc2", toolName: "edit", content: [{ type: "text", text: "ok" }], isError: false, timestamp: 4 } },
	];
	const nullBranch = [...nullBase, { type: "context_edit", id: "nedit", parentId: "ne2", timestamp: "t5", targetId: "ne2", replacement: null }];
	const nullProjection = piPkg.buildSessionProjection(nullBranch, "nedit");
	// Without the raw-result recovery the null-edited edit result is absent from
	// projection and the read looks fresh on disk.
	assert.deepEqual(core.planStaleReadEvictions(nullProjection.entries, nullDir, new Set(["ne2"])), []);
	const nullTurnCtx = {
		...ctx,
		sessionManager: { buildSessionProjection: () => nullProjection, getBranch: () => nullBranch },
	};
	turn = await h.emit("turn_end", { outcome: "completed", entries: [] }, nullTurnCtx);
	assert.deepEqual(turn.entries.map((edit) => edit.targetId), ["nr1"]);
	assert.match(turn.entries[0].replacement.content[0].text, /was modified later/);
} finally {
	rmSync(nullDir, { recursive: true, force: true });
}
const brokenTurnCtx = { ...ctx, sessionManager: { buildSessionProjection: () => { throw new Error("boom"); } } };
assert.equal(await h.emit("turn_end", { outcome: "completed", entries: [] }, brokenTurnCtx), undefined);

// Stale reads: mtime catches external changes, symlinks/file URLs resolve, deleted files are caught.
const tmp = mkdtempSync(join(tmpdir(), "cp-stale-"));
try {
	const diskFile = join(tmp, "disk.ts");
	writeFileSync(diskFile, "old");
	const oldTime = Date.now() - 5000;
	const diskEntries = (timestamp) => [
		toolCallEntry("call-ext", "cext", "read", { path: diskFile }),
		projected("r-ext", {
			role: "toolResult",
			toolCallId: "cext",
			toolName: "read",
			content: [{ type: "text", text: "old" }],
			isError: false,
			timestamp,
		}),
	];
	let diskPlan = core.planStaleReadEvictions(diskEntries(oldTime), tmp);
	assert.deepEqual(diskPlan.map((edit) => edit.targetId), ["r-ext"]);
	assert.match(diskPlan[0].replacement.content[0].text, /file changed on disk later/);
	assert.equal(core.planStaleReadEvictions(diskEntries(Date.now() + 60000), tmp).length, 0);
	// A future-dated mtime (clock skew or a preserved archive timestamp) is not
	// evidence that the file changed after a fresh read.
	const futureFile = join(tmp, "future.ts");
	writeFileSync(futureFile, "future");
	const futureTime = new Date(Date.now() + 3_600_000);
	utimesSync(futureFile, futureTime, futureTime);
	const futureReadAt = Date.now();
	const futureEntries = [
		toolCallEntry("call-future", "cfuture", "read", { path: futureFile }),
		projected("r-future", {
			role: "toolResult",
			toolCallId: "cfuture",
			toolName: "read",
			content: [{ type: "text", text: "future" }],
			isError: false,
			timestamp: futureReadAt,
		}),
	];
	assert.deepEqual(core.planStaleReadEvictions(futureEntries, tmp), []);
	// The same future-dated mtime must stay fresh after wall clock passes it.
	const futureSoonFile = join(tmp, "future-soon.ts");
	writeFileSync(futureSoonFile, "future-soon");
	const futureSoonAt = Date.now() + 40;
	utimesSync(futureSoonFile, new Date(futureSoonAt), new Date(futureSoonAt));
	const futureSoonReadAt = Date.now();
	const futureSoonEntries = [
		toolCallEntry("call-future-soon", "cfuturesoon", "read", { path: futureSoonFile }),
		projected("r-future-soon", {
			role: "toolResult",
			toolCallId: "cfuturesoon",
			toolName: "read",
			content: [{ type: "text", text: "future-soon" }],
			isError: false,
			timestamp: futureSoonReadAt,
		}),
	];
	await new Promise((resolvePromise) => setTimeout(resolvePromise, Math.max(0, futureSoonAt - Date.now() + 30)));
	assert.deepEqual(core.planStaleReadEvictions(futureSoonEntries, tmp), []);
	rmSync(diskFile);
	diskPlan = core.planStaleReadEvictions(diskEntries(oldTime), tmp);
	assert.deepEqual(diskPlan.map((edit) => edit.targetId), ["r-ext"]);
	// Even a rewrite that preserves an old mtime updates ctime and is caught.
	writeFileSync(diskFile, "rewritten");
	utimesSync(diskFile, new Date(1000), new Date(1000));
	diskPlan = core.planStaleReadEvictions(diskEntries(oldTime), tmp);
	assert.deepEqual(diskPlan.map((edit) => edit.targetId), ["r-ext"]);
	// Symlink and file:// spellings match the real target.
	const target = join(tmp, "target.ts");
	writeFileSync(target, "content");
	const link = join(tmp, "link.ts");
	symlinkSync(target, link);
	stale = core.planStaleReadEvictions(
		[...readEntries("r-link", "clink", link), ...modifyEntries("c-edit", "e-edit", "edit", target)],
		tmp,
	);
	assert.deepEqual(stale.map((edit) => edit.targetId), ["r-link"]);
	stale = core.planStaleReadEvictions(
		[...readEntries("r-url", "curl", pathToFileURL(target).href), ...modifyEntries("c-url", "e-url", "write", target)],
		tmp,
	);
	assert.deepEqual(stale.map((edit) => edit.targetId), ["r-url"]);

	// Retargeting a symlink after a read is caught even when the new target still
	// has timestamps older than the read.
	const retargetA = join(tmp, "retarget-a.ts");
	const retargetB = join(tmp, "retarget-b.ts");
	writeFileSync(retargetA, "a");
	writeFileSync(retargetB, "b");
	utimesSync(retargetA, oldTime / 1000, oldTime / 1000);
	utimesSync(retargetB, oldTime / 1000, oldTime / 1000);
	const retargetLink = join(tmp, "retarget-link.ts");
	symlinkSync(retargetA, retargetLink);
	await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
	const retargetReadAt = Date.now();
	await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
	rmSync(retargetLink);
	symlinkSync(retargetB, retargetLink);
	const retargetEntries = [
		toolCallEntry("call-retarget", "cretarget", "read", { path: retargetLink }),
		projected("r-retarget", {
			role: "toolResult",
			toolCallId: "cretarget",
			toolName: "read",
			content: [{ type: "text", text: "a" }],
			isError: false,
			timestamp: retargetReadAt,
		}),
	];
	assert.deepEqual(core.planStaleReadEvictions(retargetEntries, tmp).map((edit) => edit.targetId), ["r-retarget"]);
	// Retargeting an intermediate directory symlink is caught the same way.
	const retargetDirA = join(tmp, "retarget-dir-a");
	const retargetDirB = join(tmp, "retarget-dir-b");
	mkdirSync(retargetDirA);
	mkdirSync(retargetDirB);
	writeFileSync(join(retargetDirA, "file.ts"), "a");
	writeFileSync(join(retargetDirB, "file.ts"), "b");
	utimesSync(join(retargetDirA, "file.ts"), oldTime / 1000, oldTime / 1000);
	utimesSync(join(retargetDirB, "file.ts"), oldTime / 1000, oldTime / 1000);
	const retargetDirLink = join(tmp, "retarget-dir-link");
	symlinkSync(retargetDirA, retargetDirLink);
	await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
	const dirReadAt = Date.now();
	await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
	rmSync(retargetDirLink);
	symlinkSync(retargetDirB, retargetDirLink);
	const dirRetargetEntries = [
		toolCallEntry("call-dir-retarget", "cdirretarget", "read", { path: join(retargetDirLink, "file.ts") }),
		projected("r-dir-retarget", {
			role: "toolResult",
			toolCallId: "cdirretarget",
			toolName: "read",
			content: [{ type: "text", text: "a" }],
			isError: false,
			timestamp: dirReadAt,
		}),
	];
	assert.deepEqual(
		core.planStaleReadEvictions(dirRetargetEntries, tmp).map((edit) => edit.targetId),
		["r-dir-retarget"],
	);
	// Retargeting a later link in a chain is caught even when the first link
	// and the new target both keep timestamps from before the read.
	const chainA = join(tmp, "chain-a.ts");
	const chainB = join(tmp, "chain-b.ts");
	writeFileSync(chainA, "a");
	writeFileSync(chainB, "b");
	utimesSync(chainA, oldTime / 1000, oldTime / 1000);
	utimesSync(chainB, oldTime / 1000, oldTime / 1000);
	const chainMid = join(tmp, "chain-mid");
	const chainFirst = join(tmp, "chain-first");
	symlinkSync(chainA, chainMid);
	symlinkSync("chain-mid", chainFirst);
	await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
	const chainReadAt = Date.now();
	await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
	rmSync(chainMid);
	symlinkSync(chainB, chainMid);
	const chainEntries = [
		toolCallEntry("call-chain-retarget", "cchainretarget", "read", { path: chainFirst }),
		projected("r-chain-retarget", {
			role: "toolResult",
			toolCallId: "cchainretarget",
			toolName: "read",
			content: [{ type: "text", text: "a" }],
			isError: false,
			timestamp: chainReadAt,
		}),
	];
	assert.deepEqual(core.planStaleReadEvictions(chainEntries, tmp).map((edit) => edit.targetId), ["r-chain-retarget"]);
	// A loop in an intermediate directory link makes later lstat fail; it is
	// treated as changed rather than as a fresh read.
	const loopDir = join(tmp, "loop-dir");
	mkdirSync(loopDir);
	writeFileSync(join(loopDir, "loop.ts"), "loop");
	const loopLink = join(tmp, "loop-link");
	symlinkSync(loopDir, loopLink);
	await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
	const loopReadAt = Date.now();
	await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
	rmSync(loopLink);
	symlinkSync("loop-link", loopLink);
	const loopEntries = [
		toolCallEntry("call-loop", "cloop", "read", { path: join(loopLink, "loop.ts") }),
		projected("r-loop", {
			role: "toolResult",
			toolCallId: "cloop",
			toolName: "read",
			content: [{ type: "text", text: "loop" }],
			isError: false,
			timestamp: loopReadAt,
		}),
	];
	assert.deepEqual(core.planStaleReadEvictions(loopEntries, tmp).map((edit) => edit.targetId), ["r-loop"]);

	// Path spelling variants match the on-disk name without evicting a fresh read.
	const shotFile = join(tmp, "Shot 1.30\u202FPM.txt");
	writeFileSync(shotFile, "shot");
	const freshRead = (id, callId, path) => [
		toolCallEntry(`call-${callId}`, callId, "read", { path }),
		projected(id, {
			role: "toolResult",
			toolCallId: callId,
			toolName: "read",
			content: [{ type: "text", text: "shot" }],
			isError: false,
			timestamp: Date.now() + 60000,
		}),
	];
	const plainShot = join(tmp, "Shot 1.30 PM.txt");
	assert.deepEqual(core.planStaleReadEvictions(freshRead("r-fresh-plain", "cf1", plainShot), tmp), []);
	assert.deepEqual(core.planStaleReadEvictions(freshRead("r-fresh-narrow", "cf2", shotFile), tmp), []);
	// A genuinely changed file with a variant read spelling is still evicted.
	const staleVariantEntries = [
		toolCallEntry("call-stale-var", "csv", "read", { path: plainShot }),
		projected("r-stale-var", {
			role: "toolResult",
			toolCallId: "csv",
			toolName: "read",
			content: [{ type: "text", text: "shot" }],
			isError: false,
			timestamp: oldTime,
		}),
	];
	assert.deepEqual(core.planStaleReadEvictions(staleVariantEntries, tmp).map((edit) => edit.targetId), ["r-stale-var"]);
	// An edit under a variant spelling invalidates the earlier variant read.
	assert.deepEqual(
		core.planStaleReadEvictions(
			[...freshRead("r-fresh-edit", "cfe", plainShot), ...modifyEntries("cve", "eve", "edit", shotFile)],
			tmp,
		).map((edit) => edit.targetId),
		["r-fresh-edit"],
	);
	// A write creates the path as written instead of modifying a differently spelled file.
	assert.deepEqual(
		core.planStaleReadEvictions(
			[...freshRead("r-fresh-write", "cfw", plainShot), ...modifyEntries("cvw", "evw", "write", plainShot)],
			tmp,
		),
		[],
	);
	// Actual NFD curly-apostrophe filename matches a fresh composed straight-apostrophe read.
	const nfdFile = join(tmp, "Capture d\u2019e\u0301cran.txt");
	writeFileSync(nfdFile, "capture");
	const composedSpelling = join(tmp, "Capture d'\u00e9cran.txt");
	assert.deepEqual(core.planStaleReadEvictions(freshRead("r-nfd-fresh", "cnfd", composedSpelling), tmp), []);
	// Plain-space on disk matches a narrow-space fresh read as well.
	const plainSpaceFile = join(tmp, "Shot 2.30 PM.txt");
	writeFileSync(plainSpaceFile, "plain");
	const narrowSpelling = join(tmp, "Shot 2.30\u202FPM.txt");
	assert.deepEqual(core.planStaleReadEvictions(freshRead("r-plain-fresh", "cplain", narrowSpelling), tmp), []);
	// A parent directory replaced by a file makes stat fail with ENOTDIR: the old read is stale.
	const blockedDir = join(tmp, "blocked");
	const blockedFile = join(blockedDir, "inside.ts");
	mkdirSync(blockedDir);
	writeFileSync(blockedFile, "old");
	const blockedEntries = () => [
		toolCallEntry("call-blocked", "cblocked", "read", { path: blockedFile }),
		projected("r-blocked", {
			role: "toolResult",
			toolCallId: "cblocked",
			toolName: "read",
			content: [{ type: "text", text: "old" }],
			isError: false,
			timestamp: oldTime,
		}),
	];
	rmSync(blockedDir, { recursive: true, force: true });
	writeFileSync(blockedDir, "now a file");
	const blockedPlan = core.planStaleReadEvictions(blockedEntries(), tmp);
	assert.deepEqual(blockedPlan.map((edit) => edit.targetId), ["r-blocked"]);
	assert.match(blockedPlan[0].replacement.content[0].text, /changed on disk/);
} finally {
	rmSync(tmp, { recursive: true, force: true });
}

// Parallel tool calls all get result timestamps after the batch completes.
// The read execution-start time must still catch a sibling's disk change.
const parallelReadHook = harness(compactionPlus);
const parallelReadDir = mkdtempSync(join(tmpdir(), "cp-parallel-read-"));
try {
	const parallelFile = join(parallelReadDir, "race.ts");
	writeFileSync(parallelFile, "old content");
	await parallelReadHook.emit(
		"tool_execution_start",
		{ toolCallId: "c-parallel-read", toolName: "read", args: { path: parallelFile } },
		ctx,
	);
	await new Promise((resolvePromise) => setTimeout(resolvePromise, 15));
	writeFileSync(parallelFile, "new content");
	await parallelReadHook.emit(
		"tool_result",
		{
			toolCallId: "c-parallel-read",
			toolName: "read",
			input: { path: parallelFile },
			content: [{ type: "text", text: "old content" }],
			isError: false,
		},
		{ ...ctx, cwd: parallelReadDir },
	);
	const parallelEntries = [
		toolCallEntry("call-parallel-read", "c-parallel-read", "read", { path: parallelFile }),
		projected("r-parallel-read", {
			role: "toolResult",
			toolCallId: "c-parallel-read",
			toolName: "read",
			content: [{ type: "text", text: "old content" }],
			isError: false,
			timestamp: Date.now() + 60000,
		}),
	];
	const parallelRawBranch = [
		{
			type: "message",
			id: "raw-parallel-call",
			message: {
				role: "assistant",
				content: [{ type: "toolCall", id: "c-parallel-read", name: "read", arguments: { path: parallelFile } }],
			},
		},
	];
	const parallelTurn = await parallelReadHook.emit(
		"turn_end",
		{ outcome: "completed", entries: [] },
		{
			...ctx,
			cwd: parallelReadDir,
			sessionManager: {
				buildSessionProjection: () => ({ entries: parallelEntries }),
				getBranch: () => parallelRawBranch,
			},
		},
	);
	assert.deepEqual(parallelTurn?.entries?.map((edit) => edit.targetId), ["r-parallel-read"]);
	assert.match(parallelTurn.entries[0].replacement.content[0].text, /changed on disk/);
} finally {
	rmSync(parallelReadDir, { recursive: true, force: true });
}

// Handoff timeout and abort plumbing.
const timeoutState = core.timeoutSignal(new AbortController().signal, 20);
await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
assert.equal(timeoutState.timedOut(), true);
assert.equal(timeoutState.signal.aborted, true);
timeoutState.clear();
const outerAbort = new AbortController();
const outerState = core.timeoutSignal(outerAbort.signal, 10000);
outerAbort.abort();
assert.equal(outerState.signal.aborted, true);
assert.equal(outerState.timedOut(), false);
outerState.clear();
let abortedCalls = 0;
const preAbortedCtx = {
	...ctx,
	modelRegistry: {
		complete() {
			abortedCalls++;
			return Promise.resolve(response);
		},
	},
};
const preAborted = new AbortController();
preAborted.abort();
await assert.rejects(() => core.requestHandoffDocument(preAbortedCtx, model, "prompt", preAborted.signal), /handoff aborted/);
assert.equal(abortedCalls, 0);
let hangSignal;
const hangCtx = {
	...ctx,
	modelRegistry: {
		complete(m, req, opts) {
			hangSignal = opts.signal;
			return new Promise(() => {});
		},
	},
};
const hangState = core.timeoutSignal(new AbortController().signal, 20);
await assert.rejects(() => core.requestHandoffDocument(hangCtx, model, "prompt", hangState.signal), /handoff aborted/);
assert.equal(hangState.timedOut(), true);
assert.equal(hangSignal.aborted, true);
hangState.clear();

// Prune: pure planning and correct effective Pi compaction settings.
const entry = (id, text, extra = {}) => ({
	sourceEntry: { id, type: "message" },
	messages: [{ role: "toolResult", toolName: "bash", content: [{ type: "text", text }], ...extra }],
});
const entries = [
	entry("old-big", "y".repeat(120000)),
	entry("old-skill", "z".repeat(200000), { toolName: "skill", content: [{ type: "text", text: '<skill name="x">' + "z".repeat(200000) + "</skill>" }] }),
	entry("old-small", "small"),
	entry("old-pruned", "[Output truncated - 99999 tokens]"),
	entry("recent-big", "x".repeat(180000)),
];
let plan = prune.planPrune(entries);
assert.equal(plan.edits.length, 1);
assert.equal(plan.edits[0].type, "context_edit");
assert.equal(plan.edits[0].targetId, "old-big");
assert.equal(plan.edits[0].replacement.content[0].text, "[Output truncated - 30000 tokens]");
assert.ok(plan.savedTokens > 29000 && plan.savedTokens < 30000);
assert.equal(prune.planPrune([entry("old", "y".repeat(60000)), entry("recent", "x".repeat(180000))]).edits.length, 0);
assert.equal(prune.planPrune([entry("old", "y".repeat(100000)), entry("recent", "x".repeat(100000))]).savedTokens, 0);
// Already-replaced spill/stale notices keep their pointer/warning even when a
// long saved path would otherwise make them large enough to prune.
const longSpillNotice = `[Output too large (123 tokens); full result text saved to /tmp/${"x".repeat(120000)}. Read that file if needed.]`;
assert.deepEqual(
	prune.planPrune([entry("old-long-spill", longSpillNotice), entry("recent-long-spill", "x".repeat(180000))]).edits,
	[],
);
assert.equal(prune.planPrune([entry("recent", "x".repeat(180000))]).edits.length, 0);
// Already-edited targets are skipped by targetId, not by notice text.
assert.deepEqual(prune.planPrune(entries, new Set(["old-big"])).edits, []);
// Protected SKILL.md path still works when compaction dropped its assistant tool call from projection.
const skillPathEntries = [
	entry("skill-read", "s".repeat(120000), { toolName: "read", toolCallId: "c-skill" }),
	entry("recent-big", "x".repeat(180000)),
];
assert.deepEqual(prune.planPrune(skillPathEntries).edits.map((edit) => edit.targetId), ["skill-read"]);
const skillCalls = new Map([["c-skill", { name: "read", arguments: { path: "/repo/.pi/skills/foo/SKILL.md" } }]]);
assert.deepEqual(prune.planPrune(skillPathEntries, new Set(), skillCalls).edits, []);
const winSkillCalls = new Map([["c-skill", { name: "read", arguments: { path: "C:\\repo\\.pi\\skills\\foo\\SKILL.md" } }]]);
assert.deepEqual(prune.planPrune(skillPathEntries, new Set(), winSkillCalls).edits, []);
const upperSkillCalls = new Map([["c-skill", { name: "read", arguments: { path: "C:\\repo\\.pi\\Skills\\foo\\reference.md" } }]]);
assert.deepEqual(prune.planPrune(skillPathEntries, new Set(), upperSkillCalls).edits, []);
// Whitespace-only old output is still pruned: it carries no information.
const spacePlan = prune.planPrune([entry("old-space", " ".repeat(120000)), entry("recent", "x".repeat(180000))]);
assert.deepEqual(spacePlan.edits.map((edit) => edit.targetId), ["old-space"]);
// A codemode result whose nested call read a skill file is protected too.
const nestedSkill = entry("old-nested-skill", "z".repeat(120000), {
	toolName: "codemode",
	nestedCalls: { calls: [{ id: "n/1", name: "read", status: "ok", arguments: { path: "C:\\repo\\.pi\\Skills\\foo\\SKILL.md" } }] },
});
assert.deepEqual(
	prune.planPrune([nestedSkill, entry("recent-nested", "x".repeat(180000))]).edits,
	[],
);
// Omitted nested arguments (argumentsBytes) are recovered from tool_result.
const omittedNestedSkill = entry("old-omitted-skill", "z".repeat(120000), {
	toolName: "codemode",
	nestedCalls: { calls: [{ id: "n-big/1", name: "read", status: "ok", argumentsBytes: 9000 }] },
});
const recentNested = entry("recent-nested", "x".repeat(180000));
assert.deepEqual(
	prune.planPrune([omittedNestedSkill, recentNested]).edits.map((edit) => edit.targetId),
	["old-omitted-skill"],
);
assert.deepEqual(
	prune.planPrune(
		[omittedNestedSkill, recentNested],
		new Set(),
		new Map([["n-big/1", { name: "read", arguments: { path: "/repo/.pi/skills/foo/SKILL.md" } }]]),
	).edits,
	[],
);
const pruneNestedHook = harness(prune.default);
await pruneNestedHook.emit(
	"tool_result",
	{
		toolName: "read",
		toolCallId: "n-big/1",
		parentToolCallId: "n-big",
		input: { path: "/repo/.pi/skills/foo/SKILL.md" },
		content: [],
		isError: false,
	},
	{ model },
);
assert.equal(
	await pruneNestedHook.emit(
		"turn_end",
		{ outcome: "completed", entries: [] },
		{ model, sessionManager: { buildSessionProjection: () => ({ entries: [omittedNestedSkill, recentNested] }), getBranch: () => [] } },
	),
	undefined,
);
// A hook mutating a nested protected path to an ordinary path removes
// protection for the old root result, matching effective inputs.
const pruneUnprotectHook = harness(prune.default);
await pruneUnprotectHook.emit(
	"tool_execution_start",
	{ toolCallId: "n-unprotect/1", parentToolCallId: "unprotect-root" },
	{ model },
);
await pruneUnprotectHook.emit(
	"tool_result",
	{
		toolName: "read",
		toolCallId: "n-unprotect/1",
		parentToolCallId: "unprotect-root",
		input: { path: "/repo/src/ordinary.ts" },
		content: [],
		isError: false,
	},
	{ model },
);
const nestedUnprotectedEntries = [
	entry("old-nested-unprotected", "z".repeat(120000), {
		toolName: "codemode",
		toolCallId: "unprotect-root",
		nestedCalls: {
			calls: [
				{
					id: "n-unprotect/1",
					name: "read",
					status: "ok",
					arguments: { path: "/repo/.pi/skills/foo/SKILL.md" },
				},
			],
			complete: true,
		},
	}),
	entry("recent-nested-unprotected", "x".repeat(180000)),
];
assert.deepEqual(
	(
		await pruneUnprotectHook.emit(
			"turn_end",
			{ outcome: "completed", entries: [] },
			{
				model,
				sessionManager: {
					buildSessionProjection: () => ({ entries: nestedUnprotectedEntries }),
					getBranch: () => [],
				},
			},
		)
	)?.entries?.map((edit) => edit.targetId),
	["old-nested-unprotected"],
);
// A projected synthetic toolCall with an ordinary name cannot hide the actual
// skill tool result's toolName from protection.
const skillToolNameEntries = [
	{
		sourceEntry: { id: "call-skill-tool-name", type: "message" },
		messages: [
			{
				role: "assistant",
				content: [
					{
						type: "toolCall",
						id: "c-skill-tool-name",
						name: "read",
						arguments: { path: "/repo/src/plain.ts" },
					},
				],
			},
		],
	},
	entry("old-skill-tool-name", "z".repeat(120000), { toolName: "skill", toolCallId: "c-skill-tool-name" }),
	entry("recent-skill-tool-name", "x".repeat(180000)),
];
assert.deepEqual(prune.planPrune(skillToolNameEntries).edits, []);

// Calls dropped beyond Pi's record limit still protect their root tool result.
const droppedNestedSkill = entry("old-dropped-skill", "z".repeat(120000), {
	toolName: "codemode",
	toolCallId: "drop-root",
	nestedCalls: { calls: [], complete: false },
});
const recentDroppedNested = entry("recent-dropped-nested", "x".repeat(180000));
assert.deepEqual(
	prune
		.planPrune(
			[droppedNestedSkill, recentDroppedNested],
			new Set(),
			new Map(),
			new Map([["drop-root", [{ name: "skill" }]]]),
		)
		.edits.map((edit) => edit.targetId),
	[],
);
const pruneDroppedHook = harness(prune.default);
await pruneDroppedHook.emit(
	"tool_result",
	{
		toolName: "skill",
		toolCallId: "drop-root/1",
		parentToolCallId: "drop-root",
		input: { name: "x" },
		content: [],
		isError: false,
	},
	{ model },
);
assert.equal(
	await pruneDroppedHook.emit(
		"turn_end",
		{ outcome: "completed", entries: [] },
		{
			model,
			sessionManager: {
				buildSessionProjection: () => ({ entries: [droppedNestedSkill, recentDroppedNested] }),
				getBranch: () => [],
			},
		},
	),
	undefined,
);
// Ancestor nested results resolve through the parent chain to the model call id.
const pruneDeepHook = harness(prune.default);
await pruneDeepHook.emit(
	"tool_result",
	{ toolName: "codemode", toolCallId: "deep-root/1", parentToolCallId: "deep-root", input: {}, content: [], isError: false },
	{ model },
);
await pruneDeepHook.emit(
	"tool_result",
	{
		toolName: "read",
		toolCallId: "deep-root/1/1",
		parentToolCallId: "deep-root/1",
		input: { path: "/repo/.pi/skills/foo/SKILL.md" },
		content: [],
		isError: false,
	},
	{ model },
);
const deepPruneEntry = entry("old-deep-skill", "z".repeat(120000), {
	toolName: "codemode",
	toolCallId: "deep-root",
	nestedCalls: { calls: [], complete: false },
});
assert.equal(
	await pruneDeepHook.emit(
		"turn_end",
		{ outcome: "completed", entries: [] },
		{
			model,
			sessionManager: {
				buildSessionProjection: () => ({ entries: [deepPruneEntry, recentDroppedNested] }),
				getBranch: () => [],
			},
		},
	),
	undefined,
);
// Root id captured at tool_execution_start survives parent-link eviction.
const pruneEvictHook = harness(prune.default);
await pruneEvictHook.emit(
	"tool_execution_start",
	{ toolCallId: "evict-root/1", parentToolCallId: "evict-root" },
	{ model },
);
await pruneEvictHook.emit(
	"tool_execution_start",
	{ toolCallId: "evict-root/1/1", parentToolCallId: "evict-root/1" },
	{ model },
);
for (let i = 0; i < 4200; i++) {
	await pruneEvictHook.emit(
		"tool_result",
		{
			toolName: "bash",
			toolCallId: `evict-noise/${i}`,
			parentToolCallId: "evict-noise",
			input: {},
			content: [],
			isError: false,
		},
		{ model },
	);
}
await pruneEvictHook.emit(
	"tool_result",
	{
		toolName: "read",
		toolCallId: "evict-root/1/1",
		parentToolCallId: "evict-root/1",
		input: { path: "/repo/.pi/skills/foo/SKILL.md" },
		content: [],
		isError: false,
	},
	{ model },
);
const evictPruneEntry = entry("old-evict-skill", "z".repeat(120000), {
	toolName: "codemode",
	toolCallId: "evict-root",
	nestedCalls: { calls: [], complete: false },
});
assert.equal(
	await pruneEvictHook.emit(
		"turn_end",
		{ outcome: "completed", entries: [] },
		{
			model,
			sessionManager: {
				buildSessionProjection: () => ({ entries: [evictPruneEntry, recentDroppedNested] }),
				getBranch: () => [],
			},
		},
	),
	undefined,
);
// A missed intermediate start is resolved through later parent-links too.
const pruneOrphanHook = harness(prune.default);
await pruneOrphanHook.emit(
	"tool_execution_start",
	{ toolCallId: "orphan-prune/1/1", parentToolCallId: "orphan-prune/1" },
	{ model },
);
await pruneOrphanHook.emit(
	"tool_result",
	{
		toolName: "read",
		toolCallId: "orphan-prune/1/1",
		parentToolCallId: "orphan-prune/1",
		input: { path: "/repo/.pi/skills/foo/SKILL.md" },
		content: [],
		isError: false,
	},
	{ model },
);
await pruneOrphanHook.emit(
	"tool_result",
	{
		toolName: "codemode",
		toolCallId: "orphan-prune/1",
		parentToolCallId: "orphan-prune",
		input: {},
		content: [],
		isError: false,
	},
	{ model },
);
const orphanPruneEntry = entry("old-orphan-skill", "z".repeat(120000), {
	toolName: "codemode",
	toolCallId: "orphan-prune",
	nestedCalls: { calls: [], complete: false },
});
assert.equal(
	await pruneOrphanHook.emit(
		"turn_end",
		{ outcome: "completed", entries: [] },
		{
			model,
			sessionManager: {
				buildSessionProjection: () => ({ entries: [orphanPruneEntry, recentDroppedNested] }),
				getBranch: () => [],
			},
		},
	),
	undefined,
);
// Ordinary nested reads do not evict captured skill reads from the bounded map.
const pruneChurnHook = harness(prune.default);
await pruneChurnHook.emit(
	"tool_execution_start",
	{ toolCallId: "churn/1", parentToolCallId: "churn" },
	{ model },
);
await pruneChurnHook.emit(
	"tool_result",
	{
		toolName: "read",
		toolCallId: "churn/1",
		parentToolCallId: "churn",
		input: { path: "/repo/.pi/skills/foo/SKILL.md" },
		content: [],
		isError: false,
	},
	{ model },
);
for (let i = 0; i < 600; i++) {
	await pruneChurnHook.emit(
		"tool_result",
		{
			toolName: "read",
			toolCallId: `churn/ordinary-${i}`,
			parentToolCallId: "churn",
			input: { path: `/repo/src/file-${i}.ts` },
			content: [],
			isError: false,
		},
		{ model },
	);
}
const churnPruneEntry = entry("old-churn-skill", "z".repeat(120000), {
	toolName: "codemode",
	toolCallId: "churn",
	nestedCalls: { calls: [], complete: false },
});
assert.equal(
	await pruneChurnHook.emit(
		"turn_end",
		{ outcome: "completed", entries: [] },
		{
			model,
			sessionManager: {
				buildSessionProjection: () => ({ entries: [churnPruneEntry, recentDroppedNested] }),
				getBranch: () => [],
			},
		},
	),
	undefined,
);

// Protected paths require a real SKILL.md basename or a skills/ segment.
const nonSkillPathEntries = [
	entry("old-not-skill", "z".repeat(120000), { toolName: "read", toolCallId: "c-not-skill" }),
	entry("recent-big", "x".repeat(180000)),
];
assert.deepEqual(
	prune
		.planPrune(
			nonSkillPathEntries,
			new Set(),
			new Map([["c-not-skill", { name: "read", arguments: { path: "/repo/NOT_SKILL.md" } }]]),
		)
		.edits.map((edit) => edit.targetId),
	["old-not-skill"],
);
assert.deepEqual(
	prune
		.planPrune(
			nonSkillPathEntries,
			new Set(),
			new Map([["c-not-skill", { name: "read", arguments: { path: "skills/foo/reference.md" } }]]),
		).edits,
	[],
);

// Prune hook: runs on completed turns even when compaction is already imminent.
const ph = harness(prune.default);
const pruneCtx = {
	model,
	sessionManager: { buildSessionProjection: () => ({ entries }), getBranch: () => [] },
};
const emitTurn = (event, ctxArg = pruneCtx) => ph.handlers.turn_end[0](event, ctxArg);
let result = await emitTurn({ outcome: "completed", entries: [] });
assert.equal(result.entries[0].targetId, "old-big");
const pruneExisting = { type: "context_edit", targetId: "old-big", replacement: { content: [{ type: "text", text: "kept" }] } };
assert.equal(await emitTurn({ outcome: "completed", entries: [pruneExisting] }), undefined);
// A target already drafted by another turn_end handler does not count toward
// the minimum net saving; pruning a second output for only 5k tokens is skipped.
const takenEntries = [
	entry("taken-heavy", "a".repeat(180000)),
	entry("old-smallish", "b".repeat(20000)),
	entry("recent", "x".repeat(180000)),
];
const takenCtx = {
	...pruneCtx,
	sessionManager: { buildSessionProjection: () => ({ entries: takenEntries }), getBranch: () => [] },
};
const takenDraft = { type: "context_edit", targetId: "taken-heavy", replacement: { content: [{ type: "text", text: "kept" }] } };
assert.equal(await ph.handlers.turn_end[0]({ outcome: "completed", entries: [takenDraft] }, takenCtx), undefined);
const pruneCustom = { type: "custom", customType: "test" };
result = await emitTurn({ outcome: "completed", entries: [pruneCustom] });
assert.equal(result.entries[0], pruneCustom);
assert.equal(result.entries[1].targetId, "old-big");
const imminentCtx = {
	...pruneCtx,
	getContextUsage: () => ({ tokens: 23000, contextWindow: 24000, percent: 96 }),
};
assert.equal((await emitTurn({ outcome: "completed", entries: [] }, imminentCtx)).entries[0].targetId, "old-big");
assert.equal(await emitTurn({ outcome: "aborted", entries: [] }, imminentCtx), undefined);

// Prune hook: raw branch supplies already-edited targets and tool calls after compaction.
const phRaw = harness(prune.default, () => ({}));
const rawPruneCtx = (branch) => ({
	model,
	getContextUsage: () => ({ tokens: 1000, contextWindow: 24000, percent: 4 }),
	sessionManager: {
		buildSessionProjection: () => ({ entries: skillPathEntries }),
		getBranch: () => branch,
	},
});
const rawSkillCall = {
	type: "message",
	id: "raw1",
	message: {
		role: "assistant",
		content: [{ type: "toolCall", id: "c-skill", name: "read", arguments: { path: "/repo/.pi/skills/foo/SKILL.md" } }],
	},
};
assert.equal(
	await phRaw.handlers.turn_end[0]({ outcome: "completed", entries: [] }, rawPruneCtx([rawSkillCall])),
	undefined,
);
assert.equal(
	await phRaw.handlers.turn_end[0](
		{ outcome: "completed", entries: [] },
		rawPruneCtx([{ type: "context_edit", targetId: "skill-read" }]),
	),
	undefined,
);
assert.equal(
	(await phRaw.handlers.turn_end[0]({ outcome: "completed", entries: [] }, rawPruneCtx([]))).entries[0].targetId,
	"skill-read",
);

// Actual tool input can be mutated by earlier tool_call handlers; tool_result
// carries the effective input and must win over raw/synthetic call arguments.
const actualReadCalls = new Map([["c-synth-read", { name: "read", arguments: { path: "/work/actual.ts" } }]]);
const syntheticReadEntries = [
	toolCallEntry("call-synth-read", "c-synth-read", "read", { path: "/work/other.ts" }),
	toolResultEntry("r-synth-read", "c-synth-read", "read", "old"),
	...modifyEntries("c-synth-mod", "e-synth-mod", "edit", "/work/actual.ts"),
];
assert.deepEqual(
	core
		.planStaleReadEvictions(syntheticReadEntries, "/work", new Set(), actualReadCalls)
		.map((edit) => edit.targetId),
	["r-synth-read"],
);
const nestedActualEditCalls = new Map([
	["c-nested-mut/1", { name: "edit", arguments: { path: "/work/nested-actual.ts" } }],
]);
const nestedMutatedEntries = [
	...readEntries("r-nested-mutated", "c-nested-mutated-read", "/work/nested-actual.ts"),
	projected("nested-mutated-parent", {
		role: "toolResult",
		toolCallId: "c-nested-mut-root",
		toolName: "codemode",
		content: [{ type: "text", text: "done" }],
		isError: false,
		nestedCalls: {
			calls: [
				{
					id: "c-nested-mut/1",
					name: "edit",
					status: "ok",
					arguments: { path: "/work/nested-original.ts" },
				},
			],
			complete: true,
		},
	}),
];
assert.deepEqual(
	core
		.planStaleReadEvictions(nestedMutatedEntries, "/work", new Set(), nestedActualEditCalls)
		.map((edit) => edit.targetId),
	["r-nested-mutated"],
);
// Projected context_edit replacements can synthesize a toolCall with the same
// id; the raw historical call must remain authoritative for prune protection.
const projectedOverrideEntries = [
	{
		sourceEntry: { id: "call-override", type: "message" },
		messages: [
			{
				role: "assistant",
				content: [
					{
						type: "toolCall",
						id: "c-skill-override",
						name: "read",
						arguments: { path: "/repo/src/ordinary.ts" },
					},
				],
			},
		],
	},
	entry("old-skill-override", "z".repeat(120000), { toolName: "read", toolCallId: "c-skill-override" }),
	entry("recent-override", "x".repeat(180000)),
];
assert.deepEqual(
	prune.planPrune(
		projectedOverrideEntries,
		new Set(),
		new Map([["c-skill-override", { name: "read", arguments: { path: "/repo/.pi/skills/foo/SKILL.md" } }]]),
	).edits,
	[],
);
// The top-level tool_result capture recovers a mutated protected read path.
const topMutationPruneHook = harness(prune.default);
await topMutationPruneHook.emit(
	"tool_result",
	{
		toolName: "read",
		toolCallId: "c-hook-skill",
		input: { path: "/repo/.pi/skills/foo/SKILL.md" },
		content: [],
		isError: false,
	},
	{ model },
);
const topMutationPruneEntries = [
	{
		sourceEntry: { id: "call-hook-skill", type: "message" },
		messages: [
			{
				role: "assistant",
				content: [
					{ type: "toolCall", id: "c-hook-skill", name: "read", arguments: { path: "/repo/src/ordinary.ts" } },
				],
			},
		],
	},
	entry("old-hook-skill", "z".repeat(120000), { toolName: "read", toolCallId: "c-hook-skill" }),
	entry("recent-hook-skill", "x".repeat(180000)),
];
assert.equal(
	await topMutationPruneHook.emit(
		"turn_end",
		{ outcome: "completed", entries: [] },
		{
			model,
			sessionManager: {
				buildSessionProjection: () => ({ entries: topMutationPruneEntries }),
				getBranch: () => [
					{
						type: "message",
						id: "raw-hook-call",
						message: {
							role: "assistant",
							content: [
								{
									type: "toolCall",
									id: "c-hook-skill",
									name: "read",
									arguments: { path: "/repo/src/ordinary.ts" },
								},
							],
						},
					},
				],
			},
		},
	),
	undefined,
);
// Top-level mutation also drives stale-read eviction and handoff file lists.
const topMutationCoreHook = harness(compactionPlus);
await topMutationCoreHook.emit(
	"tool_result",
	{
		toolName: "read",
		toolCallId: "c-hook-mut-read",
		input: { path: "/work/hook-actual.ts", offset: 1, limit: 20 },
		content: [{ type: "text", text: "old" }],
		isError: false,
	},
	{ ...ctx, cwd: "/work" },
);
const topMutationCoreEntries = [
	toolCallEntry("call-hook-mut-read", "c-hook-mut-read", "read", { path: "/work/hook-original.ts" }),
	toolResultEntry("r-hook-mut-read", "c-hook-mut-read", "read", "old"),
	...modifyEntries("c-hook-mut-edit", "e-hook-mut-edit", "edit", "/work/hook-actual.ts"),
];
const topMutationTurn = await topMutationCoreHook.emit(
	"turn_end",
	{ outcome: "completed", entries: [] },
	{
		...ctx,
		cwd: "/work",
		sessionManager: {
			buildSessionProjection: () => ({ entries: topMutationCoreEntries }),
			getBranch: () => [],
		},
	},
);
assert.deepEqual(topMutationTurn?.entries.map((edit) => edit.targetId), ["r-hook-mut-read"]);
assert.match(topMutationTurn.entries[0].replacement.content[0].text, /hook-actual\.ts/);
await topMutationCoreHook.emit(
	"tool_result",
	{
		toolName: "edit",
		toolCallId: "c-hook-mut-file",
		input: { path: "/work/hook-actual-edit.ts" },
		content: [{ type: "text", text: "ok" }],
		isError: false,
	},
	{ ...ctx, cwd: "/work" },
);
const oldMutationResponse = response;
response = { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: { totalTokens: 30 } };
const mutationPrep = {
	...prep(),
	messagesToSummarize: [
		{
			role: "assistant",
			content: [
				{ type: "text", text: "x".repeat(9000) },
				{
					type: "toolCall",
					id: "c-hook-mut-file",
					name: "edit",
					arguments: { path: "/work/hook-original-edit.ts" },
				},
			],
			timestamp: 2,
		},
		{
			role: "toolResult",
			toolCallId: "c-hook-mut-file",
			toolName: "edit",
			content: [{ type: "text", text: "ok".repeat(4000) }],
			timestamp: 3,
		},
	],
	turnPrefixMessages: [],
	fileOps: { read: new Set(), written: new Set(), edited: new Set(["/work/hook-original-edit.ts"]) },
	previousSummary: undefined,
};
const mutationHandoff = await topMutationCoreHook.emit(
	"session_before_compact",
	event(mutationPrep),
	{ ...ctx, cwd: "/work" },
);
response = oldMutationResponse;
assert.deepEqual(mutationHandoff?.compaction.details.modifiedFiles, ["/work/hook-actual-edit.ts"]);
assert.match(mutationHandoff.compaction.summary, /\/work\/hook-actual-edit\.ts \(Write\)/);
assert.ok(!mutationHandoff.compaction.summary.includes("hook-original-edit.ts"));

// Handoff file lists also prefer raw branch tool calls over synthetic projected ones.
const rawListBranch = [toolCallEntry("raw-list-assistant", "c-raw-list", "edit", { path: "/work/raw-list-actual.ts" })];
const rawListPrep = {
	...mutationPrep,
	messagesToSummarize: [
		{
			role: "assistant",
			content: [
				{ type: "text", text: "x".repeat(9000) },
				{ type: "toolCall", id: "c-raw-list", name: "edit", arguments: { path: "/work/synthetic-list-fake.ts" } },
				{ type: "toolCall", id: "c-raw-list-new", name: "write", arguments: { path: "/work/synthetic-list-extra.ts" } },
			],
			timestamp: 2,
		},
	],
	fileOps: {
		read: new Set(),
		written: new Set(["/work/synthetic-list-extra.ts"]),
		edited: new Set(["/work/synthetic-list-fake.ts"]),
	},
};
response = { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: { totalTokens: 30 } };
const rawListHandoff = await topMutationCoreHook.emit(
	"session_before_compact",
	{ ...event(rawListPrep), branchEntries: rawListBranch },
	{ ...ctx, cwd: "/work" },
);
response = oldMutationResponse;
assert.deepEqual(rawListHandoff?.compaction.details.modifiedFiles, ["/work/raw-list-actual.ts"]);
assert.ok(!rawListHandoff.compaction.summary.includes("synthetic-list-fake.ts"));
assert.ok(!rawListHandoff.compaction.summary.includes("synthetic-list-extra.ts"));

// Synthetic projected top-level and nested calls are ignored even when the raw
// branch exists but has no tool calls at all.
const syntheticOnlyPrep = {
	...mutationPrep,
	messagesToSummarize: [
		{
			role: "assistant",
			content: [
				{ type: "text", text: "x".repeat(9000) },
				{ type: "toolCall", id: "c-synth-only", name: "edit", arguments: { path: "/work/synthetic-only-edit.ts" } },
			],
			timestamp: 2,
		},
		{
			role: "toolResult",
			toolCallId: "c-synth-only",
			toolName: "edit",
			content: [{ type: "text", text: "ok" }],
			timestamp: 3,
			nestedCalls: {
				calls: [
					{
						id: "c-synth-only/1",
						name: "write",
						status: "ok",
						arguments: { path: "/work/synthetic-only-nested.ts" },
					},
				],
			},
		},
	],
	fileOps: {
		read: new Set(),
		written: new Set(["/work/synthetic-only-nested.ts"]),
		edited: new Set(["/work/synthetic-only-edit.ts"]),
	},
};
const rawBranchWithoutCalls = [
	{ type: "message", id: "raw-plain-user", message: { role: "user", content: "plain history" } },
];
response = { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: { totalTokens: 30 } };
const syntheticOnlyHandoff = await topMutationCoreHook.emit(
	"session_before_compact",
	{ ...event(syntheticOnlyPrep), branchEntries: rawBranchWithoutCalls },
	{ ...ctx, cwd: "/work" },
);
response = oldMutationResponse;
assert.deepEqual(syntheticOnlyHandoff?.compaction.details.modifiedFiles, []);
assert.ok(!syntheticOnlyHandoff.compaction.summary.includes("synthetic-only-edit.ts"));
assert.ok(!syntheticOnlyHandoff.compaction.summary.includes("synthetic-only-nested.ts"));

// Raw summarized entries recover operations omitted from projected messages.
const hiddenRawBranch = [
	{
		type: "message",
		id: "raw-hidden-call",
		message: {
			role: "assistant",
			content: [{ type: "toolCall", id: "c-raw-hidden", name: "edit", arguments: { path: "/work/hidden-raw.ts" } }],
		},
	},
	{
		type: "message",
		id: "raw-hidden-result",
		message: {
			role: "toolResult",
			toolCallId: "c-raw-hidden",
			toolName: "edit",
			content: [{ type: "text", text: "ok" }],
			isError: false,
			nestedCalls: {
				calls: [{ id: "c-raw-hidden/1", name: "write", status: "ok", arguments: { path: "/work/hidden-nested.ts" } }],
			},
		},
	},
	// Pi appends the latest compaction entry after its retained raw entries and
	// points firstKeptEntryId back at the first one retained by that compaction.
	{
		type: "compaction",
		id: "prev-raw-compaction",
		firstKeptEntryId: "raw-hidden-call",
		summary: "old summary",
		details: {},
	},
	{ type: "message", id: "kept-raw", message: { role: "user", content: "kept tail" } },
];
const hiddenRawPrep = {
	...mutationPrep,
	firstKeptEntryId: "kept-raw",
	messagesToSummarize: [
		{ role: "user", content: [{ type: "text", text: "hidden raw operations ".repeat(500) }] },
	],
	fileOps: { read: new Set(), written: new Set(), edited: new Set() },
};
response = { stopReason: "stop", content: [{ type: "text", text: validDoc }], usage: { totalTokens: 30 } };
const hiddenRawHandoff = await topMutationCoreHook.emit(
	"session_before_compact",
	{ ...event(hiddenRawPrep), branchEntries: hiddenRawBranch },
	{ ...ctx, cwd: "/work" },
);
response = oldMutationResponse;
assert.deepEqual(hiddenRawHandoff?.compaction.details.modifiedFiles, ["/work/hidden-nested.ts", "/work/hidden-raw.ts"]);

// Real read content starting with a replacement notice is not a notice: it is
// tracked and stale after an edit. Exact notices remain ignored as re-reads.
for (const [prefix, notice] of [
	["pruned", "[Output truncated - 100 tokens]"],
	["spilled", "[Output too large (16000 tokens); full result text saved to /tmp/x.txt. Read that file if needed.]"],
]) {
	const realRead = [...readEntries(`r-notice-${prefix}`, `c-notice-${prefix}`, `/work/notice-${prefix}.ts`, {}, `${notice}\nreal file body\n`)];
	assert.deepEqual(
		stalePlan([...realRead, ...modifyEntries(`c-edit-notice-${prefix}`, `e-notice-${prefix}`, "edit", `/work/notice-${prefix}.ts`)]).map((edit) => edit.targetId),
		[`r-notice-${prefix}`],
	);
	assert.deepEqual(
		stalePlan([
			...readEntries(`r-exact-${prefix}`, `c-exact-${prefix}`, `/work/exact-${prefix}.ts`, {}, notice),
			...modifyEntries(`c-edit-exact-${prefix}`, `e-exact-${prefix}`, "edit", `/work/exact-${prefix}.ts`),
		]),
		[],
	);
}

// Synthetic projected nested calls without a usable id are still synthetic when
// the raw branch is authoritative, and cannot evict a real read.
const nestedNoIdEntries = [
	...readEntries("r-nested-no-id", "c-nested-no-id", "/work/actual-no-id.ts"),
	projected("nested-no-id-parent", {
		role: "toolResult",
		toolCallId: "c-nested-no-id-parent",
		toolName: "codemode",
		content: [{ type: "text", text: "done" }],
		isError: false,
		nestedCalls: {
			calls: [
				{ name: "edit", status: "ok", arguments: { path: "/work/actual-no-id.ts" } },
				{ id: 123, name: "write", status: "ok", arguments: { path: "/work/actual-no-id.ts" } },
			],
		},
	}),
];
assert.deepEqual(
	core.planStaleReadEvictions(
		nestedNoIdEntries,
		"/work",
		new Set(),
		new Map([["c-nested-no-id", { name: "read", arguments: { path: "/work/actual-no-id.ts" } }]]),
		new Map(),
		true,
	),
	[],
);

console.log("ALL TESTS PASSED");
