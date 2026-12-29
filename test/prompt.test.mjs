import assert from "node:assert/strict";
import { after, test } from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import promptPlugin from "../prompt/index.ts";
import { harness, mockCtx, root } from "./helpers.mjs";

// before_agent_start: native fields only, constant <tools>, pointer in <docs>, short rules.
const baseOptions = () => ({
	customPrompt: undefined,
	sections: { docs: "old", tools: "old" },
	toolGuidelines: { read: ["r"], bash: ["PI_* hint"], edit: ["e"], write: ["w"], customTool: ["keep me"] },
	promptGuidelines: ["User rule"],
});
test("before_agent_start shapes profiles and honors customPrompt", async () => {
	const h = harness(promptPlugin);
	assert.deepEqual(Object.keys(h.handlers).sort(), ["before_agent_start", "resources_discover"]);
	const o = baseOptions();
	assert.equal(await h.emit("before_agent_start", { systemPromptOptions: o }, mockCtx()), undefined);
	assert.equal(o.sections.tools, "Tools are declared in the request.");
	assert.ok(o.sections.docs.includes('"pi" skill'));
	assert.deepEqual(o.toolGuidelines, { read: ["r"], bash: ["PI_* hint"], write: ["w"], customTool: ["keep me"] });
	assert.equal(o.promptGuidelines[0], "User rule");
	assert.equal(o.promptGuidelines.length, 6, "5 compact engineering rules appended");
	assert.ok(o.promptGuidelines.slice(1).every(r => r.length < 85), "rules are compact");

	const custom = { ...baseOptions(), customPrompt: "mine" };
	await h.emit("before_agent_start", { systemPromptOptions: custom }, mockCtx());
	assert.equal(custom.sections.tools, "old");
	assert.equal(custom.sections.docs, "old");
	assert.ok(custom.toolGuidelines.edit);

	const lean = {
		...baseOptions(),
		selectedTools: ["bash"],
		hiddenTools: [],
		skills: [{ name: "x" }],
	};
	await h.emit("before_agent_start", { systemPromptOptions: lean }, mockCtx());
	assert.ok(lean.sections.tools.includes("blk-read") && lean.sections.tools.includes("blk-grep"));
	assert.ok(lean.sections.tools.includes("Exit: 0 ok"));
	assert.ok(!lean.sections.tools.includes("Tools are declared in the request."));
	assert.ok(lean.sections.rules.includes("blk-* replace"));
	assert.ok(lean.sections.tools.includes("never call read/edit/write/grep/find tools"));
	assert.ok(lean.sections.docs.includes("docs"));
	assert.deepEqual(lean.skills, [], "bash-only profile drops skill list");
	assert.equal(lean.promptGuidelines.length, 1, "bash-only rules replace normal rules");

	const leanRead = {
		...baseOptions(),
		selectedTools: ["read", "bash"],
		hiddenTools: [],
		skills: [{ name: "x" }],
	};
	await h.emit("before_agent_start", { systemPromptOptions: leanRead }, mockCtx());
	assert.ok(leanRead.sections.tools.includes("Two tools: bash and read"));
	assert.ok(leanRead.sections.tools.includes("Use read only for image files"));
	assert.ok(leanRead.sections.tools.includes("never use read for text files"));
	assert.ok(leanRead.sections.tools.includes("blk-read") && leanRead.sections.tools.includes("blk-grep"));
	assert.ok(!leanRead.sections.tools.includes("Only one tool: bash"));
	assert.ok(leanRead.sections.rules.includes("read only shows image files, never text"));
	assert.ok(!leanRead.sections.rules.includes("Use bash for everything;"));
	assert.ok(leanRead.sections.docs.includes("docs"));
	assert.deepEqual(leanRead.skills, [], "read+bash profile drops skill list");
	assert.equal(leanRead.promptGuidelines.length, 1, "read+bash rules replace normal rules");

	const hiddenRead = { ...baseOptions(), selectedTools: ["read", "bash"], hiddenTools: ["read"] };
	await h.emit("before_agent_start", { systemPromptOptions: hiddenRead }, mockCtx());
	assert.ok(hiddenRead.sections.tools.includes("Only one tool: bash"), "hidden read falls back to bash-only contract");

	const multi = { ...baseOptions(), selectedTools: ["bash", "edit"], hiddenTools: [] };
	await h.emit("before_agent_start", { systemPromptOptions: multi }, mockCtx());
	assert.equal(multi.sections.tools, "Tools are declared in the request.");
	assert.equal(multi.promptGuidelines.length, 6);

	const readOnly = { ...baseOptions(), selectedTools: ["read"], hiddenTools: [] };
	await h.emit("before_agent_start", { systemPromptOptions: readOnly }, mockCtx());
	assert.equal(readOnly.sections.tools, "Tools are declared in the request.");
	assert.equal(readOnly.promptGuidelines.length, 6);
});

const prevEnv = process.env.PI_CODING_AGENT_DIR;
const agentDir = mkdtempSync(join(tmpdir(), "prompt-test-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
test("resources_discover writes cached SKILL.md idempotently", async () => {
	const h = harness(promptPlugin);
	const r1 = await h.emit("resources_discover", { cwd: tmpdir(), reason: "startup" }, mockCtx());
	const skillFile = join(agentDir, "cache", "prompt", "SKILL.md");
	assert.deepEqual(r1.skillPaths, [skillFile]);
	const text = readFileSync(skillFile, "utf8");
	assert.ok(text.includes("name: pi") && text.includes("description:"));
	assert.ok(!text.includes("Session mistakes") && !existsSync(join(root, "prompt", "skill")));
	const past = new Date(Math.floor((Date.now() - 60_000) / 1000) * 1000);
	utimesSync(skillFile, past, past);
	await h.emit("resources_discover", { cwd: tmpdir(), reason: "reload" }, mockCtx());
	assert.ok(Math.abs(statSync(skillFile).mtimeMs - past.getTime()) < 1);
});
after(() => {
	if (prevEnv === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = prevEnv;
	rmSync(agentDir, { recursive: true, force: true });
});
