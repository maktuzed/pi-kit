import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
	DEFAULT_CONNECT_TIMEOUT_MS,
	DEFAULT_HANDOFF_TIMEOUT_MS,
	DEFAULT_THINKING_FETCH_TIMEOUT_MS,
	connectTimeoutMs,
	handoffTimeoutMs,
	promptSkillFile,
	pruneLimits,
	roiDir,
	thinkingFetchTimeoutMs,
	thinkingProviders,
} from "../lib/config.ts";
import { canonicalPath } from "../lib/path.ts";
import { errorMessage, trace, traceEnabled } from "../lib/trace.ts";
import { isEnoent, isRecord } from "../lib/types.ts";

function withEnv(vars, fn) {
	const previous = {};
	for (const [key, value] of Object.entries(vars)) {
		previous[key] = process.env[key];
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	try {
		return fn();
	} finally {
		for (const [key, value] of Object.entries(previous)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
}

// lib/types.ts
test("isRecord and isEnoent recognize shapes and error codes", () => {
	assert.equal(isRecord({}), true);
	assert.equal(isRecord(Object.create(null)), true);
	assert.equal(isRecord([]), false);
	assert.equal(isRecord(null), false);
	assert.equal(isRecord(undefined), false);
	assert.equal(isRecord("x"), false);
	assert.equal(isRecord(1), false);
	assert.equal(isRecord(() => {}), false);
	assert.equal(isEnoent({ code: "ENOENT" }), true);
	const enoent = Object.assign(new Error("missing"), { code: "ENOENT" });
	assert.equal(isEnoent(enoent), true);
	assert.equal(isEnoent({ code: "EACCES" }), false);
	assert.equal(isEnoent(null), false);
});

// lib/path.ts
test("canonicalPath resolves cwd, symlinks, relative paths, and home", () => {
	const tmp = mkdtempSync(join(tmpdir(), "pi-kit-lib-test-"));
	try {
		mkdirSync(join(tmp, "sub"));
		writeFileSync(join(tmp, "a.txt"), "x");
		writeFileSync(join(tmp, "sub", "b.txt"), "y");
		symlinkSync(join(tmp, "a.txt"), join(tmp, "link.txt"));
		const target = canonicalPath(join(tmp, "a.txt"), tmp);
		assert.equal(canonicalPath("  link.txt  ", tmp), target, "trims, resolves against cwd, follows symlink");
		assert.equal(canonicalPath(join(tmp, "sub", "..", "a.txt"), tmp), target, "normalizes relative segments");
		assert.equal(canonicalPath("./sub/b.txt", tmp), canonicalPath(join(tmp, "sub", "b.txt"), tmp));
		assert.equal(canonicalPath("./sub/../missing.txt", tmp), join(tmp, "missing.txt"));
		const homeMissing = `__pi_kit_missing_${process.pid}__`;
		assert.equal(canonicalPath(`~/${homeMissing}`), join(homedir(), homeMissing), "expands ~ for missing path");
		assert.equal(canonicalPath("~"), canonicalPath(homedir()), "expands bare ~");
		const relMissing = `__pi_kit_rel_missing_${process.pid}__`;
		assert.equal(canonicalPath(relMissing), join(process.cwd(), relMissing), "relative path without cwd uses process.cwd()");
		assert.equal(canonicalPath(relMissing, ""), join(process.cwd(), relMissing), "empty cwd falls back to process.cwd()");
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
});


test("config defaults and invalid env values fall back safely", () => {
	// lib/config.ts
	const configKeys = [
		"PI_HANDOFF_TIMEOUT_MS",
		"PI_CONNECT_TIMEOUT_MS",
		"PI_THINKING_FETCH_TIMEOUT_MS",
		"PI_PRUNE_PROTECT_TOKENS",
		"PI_PRUNE_MIN_SAVING_TOKENS",
		"PI_PRUNE_MIN_RESULT_TOKENS",
		"PI_PRUNE_MAX_EDITS",
		"PI_COMPACTION_MAX_CAPTURED_INPUTS",
		"PI_PRUNE_TAIL_CHARS",
		"PI_ROI_DIR",
		"PI_THINKING_PROVIDERS",
	];
	const cleared = Object.fromEntries(configKeys.map((key) => [key, undefined]));
	withEnv(cleared, () => {
		assert.equal(handoffTimeoutMs(), DEFAULT_HANDOFF_TIMEOUT_MS);
		assert.equal(connectTimeoutMs(), DEFAULT_CONNECT_TIMEOUT_MS);
		assert.equal(thinkingFetchTimeoutMs(), DEFAULT_THINKING_FETCH_TIMEOUT_MS);
		assert.deepEqual(pruneLimits(), {
			protectTokens: 40_000,
			minSavingTokens: 20_000,
			minResultTokens: 50,
			maxEdits: 120,
			maxCapturedInputs: 2048,
			tailChars: 800,
		});
		assert.equal(roiDir("/agent"), join("/agent", "roi"));
		assert.equal(promptSkillFile("/agent"), join("/agent", "cache", "prompt", "SKILL.md"));
		assert.equal(thinkingProviders(), undefined);
	});
	withEnv({ PI_THINKING_PROVIDERS: " , " }, () => assert.equal(thinkingProviders(), undefined));
	withEnv({ PI_THINKING_PROVIDERS: " openai , , farm-16k " }, () => {
		assert.deepEqual(thinkingProviders(), ["openai", "farm-16k"]);
	});
	for (const bad of ["0", "-1", "abc", "1.5", "  "]) {
		withEnv({ PI_HANDOFF_TIMEOUT_MS: bad, PI_CONNECT_TIMEOUT_MS: bad, PI_THINKING_FETCH_TIMEOUT_MS: bad }, () => {
			assert.equal(handoffTimeoutMs(), DEFAULT_HANDOFF_TIMEOUT_MS);
			assert.equal(connectTimeoutMs(), DEFAULT_CONNECT_TIMEOUT_MS);
			assert.equal(thinkingFetchTimeoutMs(), DEFAULT_THINKING_FETCH_TIMEOUT_MS);
		});
	}
});

test("config parses explicit env overrides and trims roi dir", () => {
	withEnv(
		{
			PI_HANDOFF_TIMEOUT_MS: " 1500 ",
			PI_CONNECT_TIMEOUT_MS: "2500",
			PI_THINKING_FETCH_TIMEOUT_MS: "3500",
			PI_PRUNE_PROTECT_TOKENS: "11",
			PI_PRUNE_MIN_SAVING_TOKENS: "12",
			PI_PRUNE_MIN_RESULT_TOKENS: "13",
			PI_PRUNE_MAX_EDITS: "14",
			PI_COMPACTION_MAX_CAPTURED_INPUTS: "15",
			PI_PRUNE_TAIL_CHARS: "16",
			PI_ROI_DIR: "  /custom/roi  ",
		},
		() => {
			assert.equal(handoffTimeoutMs(), 1500);
			assert.equal(connectTimeoutMs(), 2500);
			assert.equal(thinkingFetchTimeoutMs(), 3500);
			assert.deepEqual(pruneLimits(), {
				protectTokens: 11,
				minSavingTokens: 12,
				minResultTokens: 13,
				maxEdits: 14,
				maxCapturedInputs: 15,
				tailChars: 16,
			});
			assert.equal(roiDir("/agent"), "/custom/roi", "drops whitespace around override");
		},
	);
});
test("blank PI_ROI_DIR falls back to the default roi directory", () => {
	withEnv({ PI_ROI_DIR: "   " }, () => {
		assert.equal(roiDir("/agent"), join("/agent", "roi"), "blank override falls back to default");
	});
});

// lib/trace.ts
test("errorMessage, traceEnabled, and trace handle stderr failures", () => {
	assert.equal(errorMessage(new Error("boom")), "boom");
	assert.equal(errorMessage("plain"), "plain");
	assert.equal(errorMessage(null), "null");
	withEnv({ PI_KIT_TRACE: undefined }, () => assert.equal(traceEnabled(), false));
	for (const value of ["1", "true", "TRUE", " yes ", "on"]) {
		withEnv({ PI_KIT_TRACE: value }, () => assert.equal(traceEnabled(), true, `trace enabled for ${JSON.stringify(value)}`));
	}
	for (const value of ["0", "off", "false", "", " maybe "]) {
		withEnv({ PI_KIT_TRACE: value }, () => assert.equal(traceEnabled(), false, `trace disabled for ${JSON.stringify(value)}`));
	}
	let traced = "";
	const originalStderrWrite = process.stderr.write;
	process.stderr.write = (chunk) => {
		traced += String(chunk);
		return true;
	};
	try {
		withEnv({ PI_KIT_TRACE: undefined }, () => {
			trace("lib", "hidden");
			assert.equal(traced, "");
		});
		withEnv({ PI_KIT_TRACE: "1" }, () => {
			trace("lib", "visible");
			assert.equal(traced, "[pi-kit] lib: visible\n");
		});
		process.stderr.write = () => { throw new Error("stderr closed"); };
		withEnv({ PI_KIT_TRACE: "1" }, () => {
			trace("lib", "swallowed write error");
		});
	} finally {
		process.stderr.write = originalStderrWrite;
	}
});
