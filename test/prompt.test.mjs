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

	const fourTools = { ...baseOptions(), selectedTools: ["read", "bash", "edit", "write"], hiddenTools: [] };
	await h.emit("before_agent_start", { systemPromptOptions: fourTools }, mockCtx());
	assert.equal(fourTools.sections.tools, "Tools are declared in the request.");
	assert.equal(fourTools.promptGuidelines.length, 6, "four-tool default uses normal rules");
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
