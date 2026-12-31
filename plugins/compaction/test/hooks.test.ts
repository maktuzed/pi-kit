// Our deterministic archive: verbatim user/assistant text, condensed tool traffic, no thinking, carried summary,
// budget cap; plus a real compaction of a synthetic dialogue through Durable (faux model, no summarizer call).
import assert from "node:assert/strict";
import { cp, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	ids,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxThinking, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type Compaction, decideCompaction } from "../hooks.ts";

function synthetic(messages: Compaction["messages"]): Compaction {
	return { reason: "manual", entries: [], messages, firstKept: ids.entry(1) };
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

it("caps the archive with head and tail when over budget", () => {
	const decision = decideCompaction(
		synthetic([
			{ role: "user", content: `USER-START:${"a".repeat(400)}:USER-MIDDLE`, timestamp: 1 },
			fauxAssistantMessage([fauxText(`ASSISTANT-START:${"b".repeat(400)}:THE-END`)]),
		]),
		400,
	);
	const summary = summaryText(decision);
	assert.ok(summary.length <= 400, `summary length ${summary.length}`);
	assert.match(summary, /USER-START:/);
	assert.match(summary, /:THE-END/);
	assert.match(summary, /\[\.\.\. archive truncated: \d+ chars total \.\.\.\]/);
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
