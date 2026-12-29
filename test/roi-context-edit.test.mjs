import assert from "node:assert/strict";
import { test } from "node:test";
import { contextEditSavings } from "../roi/context-edit.ts";

const longText = "a".repeat(4000);
const branch = [
	{
		id: "e1",
		type: "message",
		message: { role: "toolResult", content: [{ type: "text", text: longText }] },
	},
	{
		id: "e2",
		type: "message",
		message: { role: "toolResult", content: [{ type: "text", text: "z" }] },
	},
	{
		id: "e3",
		type: "message",
		message: { role: "toolResult", content: [{ type: "text", text: longText }] },
	},
	{ id: "custom", type: "custom" },
	{ type: "message", message: { role: "toolResult", content: [] } },
];

const ctxFor = (value) => ({ sessionManager: { getBranch: () => value } });
const ctx = ctxFor(branch);


test("contextEditSavings ignores missing, broken, and non-positive drafts", () => {
assert.equal(contextEditSavings(undefined, ctx), 0, "missing entries array");
assert.equal(contextEditSavings([], ctx), 0, "empty entries");
assert.equal(
	contextEditSavings([{ type: "context_edit", targetId: "e1" }], {
		sessionManager: { getBranch() { throw new Error("branch unavailable"); } },
	}),
	0,
	"throwing branch getter is contained",
);
assert.equal(
	contextEditSavings([{ type: "context_edit", targetId: "e1" }], ctxFor("not-an-array")),
	0,
	"non-array branch is ignored",
);
});

const drafts = [
	null,
	{ type: "other" },
	{ type: "context_edit", targetId: 42, replacement: { content: [] } },
	{ type: "context_edit", targetId: "missing", replacement: { content: [] } },
	{ type: "context_edit", targetId: "custom", replacement: { content: [{ type: "text", text: "short" }] } },
	{ type: "context_edit", targetId: "e2", replacement: { content: [{ type: "text", text: "z".repeat(1000) }] } },
	{
		type: "context_edit",
		targetId: "e1",
		replacement: {
			content: [
				{ type: "text", text: "short" },
				{ type: "image", data: "abc", mimeType: "image/png" },
				{ type: "image", data: 1, mimeType: "image/png" },
				{ type: "image", data: "x" },
				{ type: "other" },
				null,
				"str",
			],
		},
	},
	{ type: "context_edit", targetId: "e1", replacement: { content: [] } },
	{ type: "context_edit", targetId: "e3", replacement: { content: "not-an-array" } },
];

test("contextEditSavings counts positive savings from valid draft replacements", () => {
assert.ok(contextEditSavings(drafts, ctx) > 0, "large replacement yields positive savings");
});
