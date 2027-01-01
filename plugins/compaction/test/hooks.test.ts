// Our deterministic archive: verbatim user text (protected from cutting), verbatim assistant text while it fits,
// condensed/omitted tool traffic, no thinking, carried summary, system prompt counted out of the budget; plus real
// compactions of synthetic dialogues through Durable (faux model, no summarizer call).
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	ids,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxThinking, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { archiveBudget, type Compaction, decideCompaction, systemPromptChars } from "../hooks.ts";

function synthetic(messages: Compaction["messages"]): Compaction {
	return { reason: "manual", entries: [], messages, firstKept: ids.entry(1) };
}

function toolResult(text: string): Compaction["messages"][number] {
	return {
		role: "toolResult",
		toolCallId: "call-1",
		toolName: "bash",
		content: [{ type: "text", text }],
		isError: false,
		timestamp: 2,
	};
}

function carried(summary: string, messages: Compaction["messages"]): Compaction {
	const entries = [{ kind: "pi.compaction" } as Compaction["entries"][number]];
	const wrapped = `The conversation history before this point was compacted into the following summary:\n\n<summary>\n${summary}\n</summary>`;
	return {
		reason: "threshold",
		entries,
		messages: [{ role: "user", content: wrapped, timestamp: 1 }, ...messages],
		firstKept: ids.entry(1),
	};
}

function summaryText(decision: ReturnType<typeof decideCompaction>): string {
	assert.equal(decision?.kind, "summary");
	if (decision?.kind !== "summary") throw new Error("expected a summary decision");
	return decision.summary;
}

function textOf(content: string | readonly { readonly type: string; readonly text?: string }[]): string {
	if (typeof content === "string") return content;
	return content
		.flatMap((block) => (block.type === "text" && block.text !== undefined ? [block.text] : []))
		.join("\n");
}

function omissionCounts(text: string): { blocks: number; chars: number } {
	const match = /\[\.\.\. earlier tool traffic omitted: (\d+) blocks, (\d+) chars \.\.\.\]/.exec(text);
	assert.ok(match, "expected an omission marker");
	return { blocks: Number(match[1]), chars: Number(match[2]) };
}

it("archives user and assistant text verbatim and condenses tool traffic", () => {
	const longOutput = `HEAD-MARKER-${"x".repeat(5000)}-TAIL-MARKER`;
	const decision = decideCompaction(
		synthetic([
			{ role: "user", content: "USER-ONE: keep this goal exactly.", timestamp: 1 },
			fauxAssistantMessage([
				fauxThinking("THINKING-SECRET-ONE"),
				fauxToolCall("bash", { command: "echo hi", padding: "z".repeat(2000) }),
			]),
			{
				role: "toolResult",
				toolCallId: "call-1",
				toolName: "bash",
				content: [{ type: "text", text: longOutput }],
				isError: false,
				timestamp: 2,
			},
			fauxAssistantMessage([fauxThinking("THINKING-SECRET-TWO"), fauxText("ANSWER-ONE: here is what I did.")]),
		]),
	);
	const summary = summaryText(decision);
	assert.match(summary, /^Earlier conversation archive/);
	assert.match(summary, /\[User\]\nUSER-ONE: keep this goal exactly\./);
	assert.match(summary, /\[Assistant\]\nANSWER-ONE: here is what I did\./);
	assert.match(summary, /\[Assistant tool call\] bash\(/);
	assert.match(summary, /args truncated/);
	assert.match(summary, /\[Tool result: bash\]\nHEAD-MARKER-/);
	assert.match(summary, /-TAIL-MARKER/);
	assert.match(summary, /\[\.\.\. truncated: \d+ chars total \.\.\.\]/);
	assert.doesNotMatch(summary, /THINKING-SECRET/);
	assert.doesNotMatch(summary, /x{3000}/);
});

it("labels a carried summary from before the archive as older without repeating the label", () => {
	const old = "## Goal\n- OLD-CURRENT-REQUEST: finish the old task.\n\n## Constraints\n- keep old context.";
	const first = summaryText(
		decideCompaction(
			carried(old, [
				{ role: "user", content: "NEWER-USER: latest requirement.", timestamp: 2 },
				fauxAssistantMessage([fauxText("NEWER-ANSWER: done.")]),
			]),
		),
	);
	assert.match(
		first,
		/^Earlier conversation archive[^\n]*\n\n\[Earlier summary — older, may be outdated; later messages below are newer\]\n## Goal\n- OLD-CURRENT-REQUEST/,
	);
	assert.match(first, /\[User\]\nNEWER-USER: latest requirement\./);
	assert.match(first, /\[Assistant\]\nNEWER-ANSWER: done\./);
	assert.equal(first.match(/\[Earlier summary/g)?.length, 1);

	const second = summaryText(
		decideCompaction(carried(first, [{ role: "user", content: "EVEN-NEWER-USER: next requirement.", timestamp: 3 }])),
	);
	assert.match(
		second,
		/\[Earlier summary — older, may be outdated; later messages below are newer\]\n## Goal\n- OLD-CURRENT-REQUEST/,
	);
	assert.equal(second.match(/\[Earlier summary/g)?.length, 1);
	assert.match(second, /\[User\]\nEVEN-NEWER-USER: next requirement\./);
});

it("strips a legacy archive header when carrying an archive forward", () => {
	const legacy =
		"Earlier conversation archive: your own working context, not new user input. Build on prior work; " +
		"user and assistant messages below are verbatim, tool output is condensed.\n\n" +
		"[User]\nOLD-USER: keep this.\n\n[Assistant]\nOLD-ANSWER: kept.";
	const summary = summaryText(
		decideCompaction(carried(legacy, [{ role: "user", content: "NEW-USER: continue.", timestamp: 2 }]), 160_000),
	);
	assert.equal(summary.match(/Earlier conversation archive/g)?.length, 1);
	assert.doesNotMatch(summary, /Earlier summary/);
	assert.match(summary, /\[User\]\nOLD-USER: keep this\./);
	assert.match(summary, /\[Assistant\]\nOLD-ANSWER: kept\./);
	assert.match(summary, /\[User\]\nNEW-USER: continue\./);
});

it("caps kept tool traffic even while the archive fits its total budget", () => {
	const messages: Compaction["messages"][number][] = [
		{ role: "user", content: "USER-FIRST: keep this goal.", timestamp: 1 },
		fauxAssistantMessage([fauxText("ANSWER-FIRST: noted.")]),
	];
	for (let index = 0; index < 30; index++) {
		messages.push(
			fauxAssistantMessage([fauxToolCall("bash", { command: `echo NOISE-${index}` })]),
			toolResult(`NOISE-${index}:${"n".repeat(1500)}`),
		);
	}
	messages.push(
		{ role: "user", content: "USER-LAST: keep this latest requirement.", timestamp: 3 },
		fauxAssistantMessage([fauxText("ANSWER-LAST: done.")]),
	);
	const summary = summaryText(decideCompaction(synthetic(messages), 160_000));
	assert.ok(summary.length < 35_000, `summary length ${summary.length}`);
	assert.match(summary, /\[User\]\nUSER-FIRST: keep this goal\./);
	assert.match(summary, /\[Assistant\]\nANSWER-FIRST: noted\./);
	assert.match(summary, /\[User\]\nUSER-LAST: keep this latest requirement\./);
	assert.match(summary, /\[Assistant\]\nANSWER-LAST: done\./);
	assert.doesNotMatch(summary, /NOISE-0:/);
	assert.match(summary, /NOISE-29:/);
	assert.match(summary, /\[\.\.\. earlier tool traffic omitted: \d+ blocks, \d+ chars \.\.\.\]/);
	assert.equal(summary.match(/earlier tool traffic omitted/g)?.length, 1);

	const firstMarker = omissionCounts(summary);
	const next = summaryText(
		decideCompaction(
			carried(summary, [
				fauxAssistantMessage([fauxToolCall("bash", { command: "echo NOISE-30" })]),
				toolResult(`NOISE-30:${"n".repeat(1500)}`),
				{ role: "user", content: "USER-NEXT: continue.", timestamp: 4 },
			]),
			160_000,
		),
	);
	assert.ok(next.length < 35_000, `summary length ${next.length}`);
	assert.match(next, /\[User\]\nUSER-FIRST: keep this goal\./);
	assert.match(next, /\[User\]\nUSER-LAST: keep this latest requirement\./);
	assert.match(next, /\[User\]\nUSER-NEXT: continue\./);
	assert.match(next, /NOISE-30:/);
	assert.doesNotMatch(next, /NOISE-0:/);
	const nextMarker = omissionCounts(next);
	assert.ok(nextMarker.blocks > firstMarker.blocks);
	assert.ok(nextMarker.chars > firstMarker.chars);
	assert.equal(next.match(/earlier tool traffic omitted/g)?.length, 1);
});

it("omits an older assistant reply before touching user messages", () => {
	const u1 = `USER-ONE:${"a".repeat(285)}:END-ONE`;
	const a1 = `ANSWER-ONE:${"b".repeat(485)}:END-A1`;
	const u2 = `USER-TWO:${"c".repeat(285)}:END-TWO`;
	const decision = decideCompaction(
		synthetic([
			{ role: "user", content: u1, timestamp: 1 },
			fauxAssistantMessage([fauxText(a1)]),
			{ role: "user", content: u2, timestamp: 2 },
		]),
		1000,
	);
	const summary = summaryText(decision);
	assert.ok(summary.length <= 1000, `summary length ${summary.length}`);
	assert.ok(summary.includes(`[User]\n${u1}`));
	assert.ok(summary.includes(`[User]\n${u2}`));
	assert.match(summary, /\[\.\.\. earlier assistant replies omitted: 1 blocks, 515 chars \.\.\.\]/);
	assert.doesNotMatch(summary, /ANSWER-ONE:/);
	assert.doesNotMatch(summary, /\[\.\.\. archive truncated/);
	assert.equal(summary.match(/Earlier conversation archive/g)?.length, 1);
});

it("keeps only the newest whole user message and omits older ones with one marker", () => {
	const users = [1, 2, 3].map((n) => `USER-${n}:${String(n).repeat(293)}:END-${n}`);
	const decision = decideCompaction(
		synthetic(users.map((content, index) => ({ role: "user" as const, content, timestamp: index + 1 }))),
		650,
	);
	const summary = summaryText(decision);
	assert.ok(summary.length <= 650, `summary length ${summary.length}`);
	assert.ok(summary.includes(`[User]\n${users[2]}`));
	assert.doesNotMatch(summary, /USER-1:/);
	assert.doesNotMatch(summary, /USER-2:/);
	assert.match(summary, /\[\.\.\. earlier user messages omitted: 2 blocks, 626 chars \.\.\.\]/);
	assert.equal(summary.match(/earlier user messages omitted/g)?.length, 1);
});

it("keeps the newest user message whole even when it alone exceeds the budget", () => {
	const newest = `USER-HUGE:${"x".repeat(900)}:END-HUGE`;
	const summary = summaryText(
		decideCompaction(
			synthetic([
				{ role: "user", content: "USER-OLD: drop me.", timestamp: 1 },
				{ role: "user", content: newest, timestamp: 2 },
			]),
			200,
		),
	);
	assert.ok(summary.includes(`[User]\n${newest}`));
	assert.doesNotMatch(summary, /USER-OLD:/);
	assert.match(summary, /\[\.\.\. earlier user messages omitted: 1 blocks, 25 chars \.\.\.\]/);
	assert.doesNotMatch(summary, /archive truncated/);
});

it("protects user messages carried from an earlier archive", () => {
	const uOld = `USER-OLD:${"o".repeat(289)}:END-OLD`;
	const first = summaryText(
		decideCompaction(
			synthetic([
				{ role: "user", content: uOld, timestamp: 1 },
				fauxAssistantMessage([fauxText(`ANSWER-OLD:${"p".repeat(490)}:END-A`)]),
				{ role: "user", content: "USER-FIRST-END: done with first.", timestamp: 2 },
			]),
			5000,
		),
	);
	assert.ok(first.includes(`[User]\n${uOld}`));
	const uNew = `USER-NEW:${"n".repeat(290)}:END-NEW`;
	const second = summaryText(decideCompaction(carried(first, [{ role: "user", content: uNew, timestamp: 3 }]), 1200));
	assert.ok(second.length <= 1200, `summary length ${second.length}`);
	assert.ok(second.includes(`[User]\n${uOld}`));
	assert.ok(second.includes(`[User]\n${uNew}`));
	assert.match(second, /\[\.\.\. earlier assistant replies omitted: \d+ blocks, \d+ chars \.\.\.\]/);
	assert.doesNotMatch(second, /ANSWER-OLD:/);
	assert.doesNotMatch(second, /archive truncated/);
});

it("counts system prompt sections and tools and subtracts them from the archive budget", () => {
	const bash = { name: "bash", description: "run bash", parameters: { type: "object" } };
	const read = { name: "read", description: "read a file", parameters: { type: "object" } };
	const messages: Compaction["messages"] = [
		{
			role: "system",
			content: "BASE",
			sections: { codemode: "<codemode>x</codemode>", skills: "SKILLS" },
			toolsAdded: [bash],
			timestamp: 1,
		},
		{
			role: "system",
			content: "",
			sections: { skills: null, extra: "EXTRA" },
			toolsAdded: [read],
			timestamp: 2,
		},
	];
	const textChars = ["BASE", "<codemode>x</codemode>", "EXTRA"].join("\n\n").length;
	assert.equal(systemPromptChars(messages), textChars + JSON.stringify([bash, read]).length);
	assert.equal(
		systemPromptChars([...messages, { role: "system", content: "", toolsRemoved: [bash], timestamp: 3 }]),
		textChars + JSON.stringify([read]).length,
	);
	assert.equal(archiveBudget(200_000, 0), 200_000);
	assert.equal(archiveBudget(200_000, 12_345), 187_655);
	assert.equal(archiveBudget(undefined, 10_000), 150_000);
	assert.equal(archiveBudget(1_000, 500_000), 4_000);
});

it("drops oldest tool blocks from a carried archive and keeps every user and assistant message", () => {
	const first = summaryText(
		decideCompaction(
			synthetic([
				{ role: "user", content: "USER-ONE: keep this first goal.", timestamp: 1 },
				fauxAssistantMessage([fauxToolCall("bash", { command: "old one" })]),
				toolResult(`OLD-ONE:${"a".repeat(900)}`),
				{ role: "user", content: "USER-MIDDLE: keep this middle requirement.", timestamp: 2 },
				fauxAssistantMessage([fauxToolCall("bash", { command: "old two" })]),
				toolResult(`OLD-TWO:${"b".repeat(900)}`),
				fauxAssistantMessage([fauxText("ANSWER-ONE: first batch done.")]),
			]),
			5000,
		),
	);
	assert.match(first, /OLD-ONE:/);
	assert.match(first, /OLD-TWO:/);
	assert.ok(first.length <= 5000);

	const second = summaryText(
		decideCompaction(
			carried(first, [
				fauxAssistantMessage([fauxToolCall("codemode", { code: 'return "NEWEST:" + "c".repeat(900);' })]),
				toolResult(`NEWEST:${"c".repeat(900)}`),
				{ role: "user", content: "USER-LAST: latest requirement.", timestamp: 3 },
				fauxAssistantMessage([fauxText("ANSWER-TWO: second batch done.")]),
			]),
			1500,
		),
	);
	assert.ok(second.length <= 1500, `summary length ${second.length}`);
	assert.match(second, /\[User\]\nUSER-ONE: keep this first goal\./);
	assert.match(second, /\[User\]\nUSER-MIDDLE: keep this middle requirement\./);
	assert.match(second, /\[User\]\nUSER-LAST: latest requirement\./);
	assert.match(second, /\[Assistant\]\nANSWER-ONE: first batch done\./);
	assert.match(second, /\[Assistant\]\nANSWER-TWO: second batch done\./);
	assert.match(second, /NEWEST:/);
	assert.match(second, /\[\.\.\. earlier tool traffic omitted: \d+ blocks, \d+ chars \.\.\.\]/);
	assert.doesNotMatch(second, /OLD-ONE:/);
	assert.doesNotMatch(second, /OLD-TWO:/);
	assert.equal(second.match(/Earlier conversation archive/g)?.length, 1);

	const secondMarker = omissionCounts(second);
	assert.equal(second.match(/earlier tool traffic omitted/g)?.length, 1);

	const third = summaryText(
		decideCompaction(
			carried(second, [
				fauxAssistantMessage([fauxToolCall("codemode", { code: 'return "THIRD:" + "d".repeat(900);' })]),
				toolResult(`THIRD:${"d".repeat(900)}`),
				{ role: "user", content: "USER-THIRD: third requirement.", timestamp: 4 },
			]),
			1700,
		),
	);
	assert.ok(third.length <= 1700, `summary length ${third.length}`);
	assert.match(third, /\[User\]\nUSER-ONE: keep this first goal\./);
	assert.match(third, /\[User\]\nUSER-MIDDLE: keep this middle requirement\./);
	assert.match(third, /\[User\]\nUSER-LAST: latest requirement\./);
	assert.match(third, /\[User\]\nUSER-THIRD: third requirement\./);
	assert.match(third, /THIRD:/);
	assert.doesNotMatch(third, /NEWEST:/);
	const thirdMarker = omissionCounts(third);
	assert.equal(third.match(/earlier tool traffic omitted/g)?.length, 1, "old omission markers collapse into one");
	assert.ok(thirdMarker.blocks > secondMarker.blocks);
	assert.ok(thirdMarker.chars > secondMarker.chars);
});

it("drops oldest tool traffic in real compaction and keeps a middle user message", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-kit-compaction-overflow-"));
	let t: TestServer | undefined;
	let h: TestHarness | undefined;
	try {
		await cp(fileURLToPath(new URL("../", import.meta.url)), join(root, "plugin"), { recursive: true });
		await symlink(fileURLToPath(new URL("../../../node_modules/", import.meta.url)), join(root, "node_modules"));
		t = await testServer({ plugins: [join(root, "plugin"), TEST_MODEL_PROVIDER] }, context);
		h = await testHarness(t, { plugins: [join(root, "plugin")] }, context);
		const open = await h.harness(context);
		const conv = await open.durable.root(context);
		await conv.configure(
			{ compaction: { enabled: true, reserveTokens: 16384, keepRecentTokens: 1, backgroundTokens: 0 } },
			context,
		);
		const batch = (label: string, start: number) =>
			Array.from({ length: 35 }, (_, index) =>
				fauxToolCall("codemode", {
					code: `return "TOOL-${label}-${start + index}:" + "x".repeat(2500);`,
				}),
			);

		h.respond([
			fauxAssistantMessage(batch("A", 0), { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ANSWER-ONE: first batch done.")]),
		]);
		assert.equal((await h.ask("USER-BEFORE: keep this first goal.", context)).status, "done");

		h.respond([
			fauxAssistantMessage(batch("B", 35), { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ANSWER-TWO: second batch done.")]),
		]);
		assert.equal((await h.ask("USER-MIDDLE: keep this middle requirement.", context)).status, "done");

		const task = await conv.compact(undefined, context);
		const settled = await open.durable.waitForTask(task, context);
		assert.equal(settled.state.outcome.status, "completed");

		const view = await conv.context(context);
		const summary = view.messages
			.filter((message) => message.role === "user")
			.map((message) => textOf(message.content))
			.find((text) => text.includes("Earlier conversation archive"));
		assert.ok(summary, "overflow compaction wrote our archive");
		const start = summary.indexOf("<summary>\n") + "<summary>\n".length;
		const inner = summary.slice(start, summary.lastIndexOf("\n</summary>"));
		// Kept tool traffic is capped at 24k chars, well under the faux model's 128k budget.
		assert.ok(inner.length <= 30_000, `archive length ${inner.length}`);
		assert.match(inner, /USER-BEFORE: keep this first goal\./);
		assert.match(inner, /\[Assistant\]\nANSWER-ONE: first batch done\./);
		assert.match(inner, /USER-MIDDLE: keep this middle requirement\./);
		assert.match(inner, /\[\.\.\. earlier tool traffic omitted: \d+ blocks, \d+ chars \.\.\.\]/);
		assert.match(inner, /TOOL-B-69:/);
		assert.doesNotMatch(inner, /TOOL-A-0:/);
		assert.equal(inner.match(/Earlier conversation archive/g)?.length, 1);
		const firstOmission = omissionCounts(inner);

		h.respond([
			fauxAssistantMessage(
				Array.from({ length: 20 }, (_, index) =>
					fauxToolCall("codemode", { code: `return "THIRD-TOOL-${index}:" + "y".repeat(2500);` }),
				),
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText("ANSWER-THIRD: after first overflow.")]),
		]);
		assert.equal((await h.ask("USER-AFTER: keep this next requirement.", context)).status, "done");
		h.respond([fauxAssistantMessage([fauxText("WRONG-LLM-SUMMARY-TWO")])]);
		const nextTask = await conv.compact(undefined, context);
		const nextSettled = await open.durable.waitForTask(nextTask, context);
		assert.equal(nextSettled.state.outcome.status, "completed");
		const nextView = await conv.context(context);
		const nextSummary = nextView.messages
			.filter((message) => message.role === "user")
			.map((message) => textOf(message.content))
			.find((text) => text.includes("Earlier conversation archive"));
		assert.ok(nextSummary, "second overflow compaction wrote our archive");
		const nextStart = nextSummary.indexOf("<summary>\n") + "<summary>\n".length;
		const nextInner = nextSummary.slice(nextStart, nextSummary.lastIndexOf("\n</summary>"));
		assert.ok(nextInner.length <= 30_000, `archive length ${nextInner.length}`);
		assert.match(nextInner, /USER-BEFORE: keep this first goal\./);
		assert.match(nextInner, /USER-MIDDLE: keep this middle requirement\./);
		assert.match(nextInner, /USER-AFTER: keep this next requirement\./);
		assert.match(nextInner, /\[Assistant\]\nANSWER-ONE: first batch done\./);
		assert.match(nextInner, /\[Assistant\]\nANSWER-TWO: second batch done\./);
		assert.match(nextInner, /THIRD-TOOL-19:/);
		assert.equal(nextInner.match(/earlier tool traffic omitted/g)?.length, 1);
		const nextOmission = omissionCounts(nextInner);
		assert.ok(nextOmission.blocks > firstOmission.blocks);
		assert.ok(nextOmission.chars > firstOmission.chars);
		assert.doesNotMatch(nextInner, /WRONG-LLM-SUMMARY-TWO/);
		assert.equal(nextInner.match(/Earlier conversation archive/g)?.length, 1);
	} finally {
		try {
			await h?.close(context);
		} finally {
			try {
				await t?.close(context);
			} finally {
				await rm(root, { recursive: true, force: true });
			}
		}
	}
});

it("replaces the prefix in real compaction without calling the model and carries the archive forward", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-kit-compaction-"));
	let t: TestServer | undefined;
	let h: TestHarness | undefined;
	try {
		await cp(fileURLToPath(new URL("../", import.meta.url)), join(root, "plugin"), { recursive: true });
		await symlink(fileURLToPath(new URL("../../../node_modules/", import.meta.url)), join(root, "node_modules"));
		t = await testServer({ plugins: [join(root, "plugin"), TEST_MODEL_PROVIDER] }, context);
		h = await testHarness(t, { plugins: [join(root, "plugin")] }, context);
		const open = await h.harness(context);
		const conv = await open.durable.root(context);
		await conv.configure(
			{ compaction: { enabled: true, reserveTokens: 16384, keepRecentTokens: 1, backgroundTokens: 0 } },
			context,
		);

		h.respond([
			fauxAssistantMessage(
				[
					fauxThinking("THINKING-SECRET-ONE"),
					fauxToolCall("codemode", {
						code: 'return "HEAD-MARKER-" + "x".repeat(5000) + "-TAIL-MARKER";',
					}),
				],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxThinking("THINKING-SECRET-THREE"), fauxText("ANSWER-ONE: inspected.")]),
		]);
		assert.equal((await h.ask("USER-ONE: inspect the big output.", context)).status, "done");
		assert.ok(h.results()[0]!.text.length > 2000);

		h.respond([fauxAssistantMessage([fauxThinking("THINKING-SECRET-TWO"), fauxText("ANSWER-TWO: noted.")])]);
		assert.equal((await h.ask("USER-TWO: continue.", context)).status, "done");

		// This answer must survive compaction's model queue untouched: our hook must not call the summarizer.
		h.respond([fauxAssistantMessage([fauxText("AFTER-COMPACT-ANSWER")])]);
		const firstTask = await conv.compact(undefined, context);
		const firstSettled = await open.durable.waitForTask(firstTask, context);
		assert.equal(firstSettled.state.outcome.status, "completed");

		const firstView = await conv.context(context);
		const firstSummary = firstView.messages
			.filter((message) => message.role === "user")
			.map((message) => textOf(message.content))
			.find((text) => text.includes("Earlier conversation archive"));
		assert.ok(firstSummary, "first compaction wrote our archive");
		assert.match(firstSummary, /USER-ONE: inspect the big output\./);
		assert.match(firstSummary, /ANSWER-ONE: inspected\./);
		assert.match(firstSummary, /USER-TWO: continue\./);
		assert.match(firstSummary, /HEAD-MARKER-/);
		assert.match(firstSummary, /-TAIL-MARKER/);
		assert.match(firstSummary, /\[\.\.\. truncated: \d+ chars total \.\.\.\]/);
		assert.doesNotMatch(firstSummary, /THINKING-SECRET/);
		assert.doesNotMatch(firstSummary, /x{3000}/);
		assert.equal(firstSummary.match(/Earlier conversation archive/g)?.length, 1);
		assert.ok(
			firstView.messages.some(
				(message) =>
					message.role === "assistant" &&
					message.content.some((block) => block.type === "text" && block.text.includes("ANSWER-TWO: noted.")),
			),
			"recent kept answer stays verbatim",
		);

		assert.equal((await h.ask("Continue after compaction.", context)).status, "done");
		const afterView = await conv.context(context);
		assert.ok(
			afterView.messages.some(
				(message) =>
					message.role === "assistant" &&
					message.content.some((block) => block.type === "text" && block.text.includes("AFTER-COMPACT-ANSWER")),
			),
			"the queued model answer was not consumed by compaction",
		);

		h.respond([fauxAssistantMessage([fauxText("WRONG-LLM-SUMMARY")])]);
		const secondTask = await conv.compact(undefined, context);
		const secondSettled = await open.durable.waitForTask(secondTask, context);
		assert.equal(secondSettled.state.outcome.status, "completed");
		const secondView = await conv.context(context);
		const secondSummary = secondView.messages
			.filter((message) => message.role === "user")
			.map((message) => textOf(message.content))
			.find((text) => text.includes("Earlier conversation archive"));
		assert.ok(secondSummary, "second compaction writes our archive");
		assert.match(secondSummary, /ANSWER-ONE: inspected\./);
		assert.match(secondSummary, /ANSWER-TWO: noted\./);
		assert.doesNotMatch(secondSummary, /THINKING-SECRET/);
		assert.doesNotMatch(secondSummary, /WRONG-LLM-SUMMARY/);
		assert.equal(secondSummary.match(/Earlier conversation archive/g)?.length, 1);
	} finally {
		try {
			await h?.close(context);
		} finally {
			try {
				await t?.close(context);
			} finally {
				await rm(root, { recursive: true, force: true });
			}
		}
	}
});

it("keeps AGENTS.md in the system prompt, out of the archive, and subtracts it from the budget", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-kit-compaction-agents-"));
	let t: TestServer | undefined;
	let h: TestHarness | undefined;
	try {
		await cp(fileURLToPath(new URL("../", import.meta.url)), join(root, "plugin"), { recursive: true });
		await symlink(fileURLToPath(new URL("../../../node_modules/", import.meta.url)), join(root, "node_modules"));
		t = await testServer({ plugins: [join(root, "plugin"), TEST_MODEL_PROVIDER] }, context);
		const work = join(root, "work");
		await mkdir(work, { recursive: true });
		const guideline = `AGENTS-GUIDELINE: keep this rule visible.\n${"A".repeat(60_000)}`;
		await writeFile(join(work, "AGENTS.md"), guideline);
		const device = await t.host.root(async (ctx) => {
			const one = await ctx.get(OneThing, { kind: ThisDevice.name });
			try {
				return await until(one.thing, (thing) => thing !== "", ctx);
			} finally {
				one.release();
			}
		}, context);
		const location: Location = { machine: device, folder: work } as Location;
		h = await testHarness(
			t,
			{
				plugins: [join(root, "plugin"), builtInPlugin("prompt"), builtInPlugin("environments")],
				location,
			},
			context,
		);
		const open = await h.harness(context);
		const conv = await open.durable.root(context);
		await conv.configure(
			{ compaction: { enabled: true, reserveTokens: 16384, keepRecentTokens: 1, backgroundTokens: 0 } },
			context,
		);
		const tools = Array.from({ length: 30 }, (_, index) =>
			fauxToolCall("codemode", {
				code: `return "AGENT-TOOL-${index}:" + "z".repeat(2500);`,
			}),
		);
		h.respond([
			fauxAssistantMessage(tools, { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("AGENTS-ANSWER: done.")]),
		]);
		assert.equal((await h.ask("USER-AGENTS: follow the project rules.", context)).status, "done");
		const agentsKey = [...h.sections().keys()].find((key) => key.endsWith("AGENTS.md"));
		assert.ok(agentsKey, "AGENTS.md reached the system prompt");
		assert.match(h.sections().get(agentsKey) ?? "", /AGENTS-GUIDELINE: keep this rule visible\./);

		const task = await conv.compact(undefined, context);
		const settled = await open.durable.waitForTask(task, context);
		assert.equal(settled.state.outcome.status, "completed");
		const view = await conv.context(context);
		const summary = view.messages
			.filter((message) => message.role === "user")
			.map((message) => textOf(message.content))
			.find((text) => text.includes("Earlier conversation archive"));
		assert.ok(summary, "compaction wrote our archive");
		const inner = summary.slice(summary.indexOf("Earlier conversation archive"));
		// Without subtracting AGENTS.md, all thirty tool pairs (~78k chars) fit the faux model's 128k budget.
		assert.ok(inner.length <= 68_000, `archive length ${inner.length} should leave room for AGENTS.md`);
		assert.match(inner, /earlier tool traffic omitted/);
		assert.match(inner, /USER-AGENTS: follow the project rules\./);
		assert.match(inner, /AGENT-TOOL-29:/);
		assert.doesNotMatch(inner, /AGENTS-GUIDELINE/);
		assert.doesNotMatch(inner, /A{1000}/);

		h.respond([fauxAssistantMessage([fauxText("AFTER-AGENTS-COMPACT")])]);
		assert.equal((await h.ask("Continue after AGENTS compaction.", context)).status, "done");
		assert.match(h.sections().get(agentsKey) ?? "", /AGENTS-GUIDELINE: keep this rule visible\./);
	} finally {
		try {
			await h?.close(context);
		} finally {
			try {
				await t?.close(context);
			} finally {
				await rm(root, { recursive: true, force: true });
			}
		}
	}
});
