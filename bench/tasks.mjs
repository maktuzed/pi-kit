/* Fixed benchmark tasks with deterministic, behavioral checks.
 * Each task starts from a clean workspace; checks run the resulting code, not regexes.
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PROBES = fileURLToPath(new URL("probes/", import.meta.url));

function runProbe(workspace, probeName, timeout = 15000) {
	return runNode(workspace, readFileSync(join(PROBES, probeName), "utf8"), timeout);
}

function runNode(workspace, code, timeout = 15000) {
	const probe = join(workspace, "__bench_probe.mjs");
	writeFileSync(probe, code);
	try {
		return { ok: true, stdout: execFileSync("node", ["--experimental-strip-types", probe],
			{ cwd: workspace, encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"] }) };
	} catch (err) {
		return { ok: false, stdout: `${err.stdout ?? ""}${err.stderr ?? ""}` };
	}
}

export const TASKS = [
	{
		id: "refactor-multi-file",
		setup: () => ({
			"math.ts": "export function add(a: number, b: number) { return a - b; }\nexport function mul(a: number, b: number) { return a * b; }\n",
			"app.ts": "import { add, mul } from './math.ts';\nexport const total = add(2, 3) + mul(4, 5);\n",
			"check.mjs": "import { total } from './app.ts';\nif (total !== 25) { console.error('got', total); process.exit(1); }\nconsole.log('OK');\n",
		}),
		prompt: "app.ts has a bug coming from math.ts. Find it, fix the root cause in the right file, and verify by running `node --experimental-strip-types check.mjs`. Do not edit check.mjs.",
		check: (files, _text, _results, workspace) => {
			const origCheck = "import { total } from './app.ts';\nif (total !== 25) { console.error('got', total); process.exit(1); }\nconsole.log('OK');\n";
			if (files["check.mjs"] !== origCheck) return { ok: false, reason: "check.mjs was modified" };
			const r = runProbe(workspace, "refactor.mjs");
			return { ok: r.ok, reason: r.ok ? null : `total != 25: ${r.stdout.slice(0, 120)}` };
		},
	},
	{
		id: "debug-from-log",
		setup: () => ({
			"server.ts": "const port = Number(process.env.PORT);\nexport const url = `http://127.0.0.1:${port}/health`;\n",
			"error.log": "TypeError: Invalid URL: http://127.0.0.1:undefined/health\n    at start (server.ts:2:18)\n",
		}),
		prompt: "The service fails with the error in error.log. Diagnose the cause, fix server.ts, and confirm `node --experimental-strip-types -e \"import('./server.ts').then(m => console.log(m.url))\"` prints a valid port (not undefined).",
		check: (_files, _text, _results, workspace) => {
			const r = runProbe(workspace, "url.mjs");
			return { ok: r.ok, reason: r.ok ? null : `invalid url: ${r.stdout.slice(0, 120)}` };
		},
	},
	{
		id: "multi-file-feature",
		setup: () => ({
			"calc.ts": "export function sum(xs: number[]): number { return xs.reduce((a, b) => a + b, 0); }\n",
			"index.ts": "import { sum } from './calc.ts';\nconsole.log(sum([1, 2, 3]));\n",
		}),
		prompt: "Add an `avg(xs: number[]): number` function to calc.ts (return 0 for empty arrays), import and use it in index.ts to print the average of [1, 2, 3], and verify with `node --experimental-strip-types index.ts` printing both 6 and 2.",
		check: (files, _text, _results, workspace) => {
			if (/\bavg\b/.test(files["calc.ts"] ?? "") === false) return { ok: false, reason: "avg missing in calc.ts" };
			const r = runProbe(workspace, "avg.mjs");
			return { ok: r.ok, reason: r.ok ? null : `avg contract failed: ${r.stdout.slice(0, 120)}` };
		},
	},
	{
		id: "explore-and-answer",
		setup: () => ({
			"README.md": "# Demo\n\nRun `npm start` to launch.\n",
			"src/config.ts": "export const TIMEOUT_MS = 30_000;\nexport const RETRIES = 3;\n",
			"src/limits.ts": "export const MAX_ITEMS = 50;\nexport const RETRIES = 3;\n",
			"src/start.ts": "import { TIMEOUT_MS, RETRIES } from './config.ts';\nexport const boot = () => ({ TIMEOUT_MS, RETRIES });\n",
			"src/util.ts": "export const noop = () => {};\n",
		}),
		prompt: "Explore src/ and report every exported numeric constant as a single JSON object keyed by relative file path, e.g. {\"src/config.ts\": {\"TIMEOUT_MS\": 30000}}. Output only the JSON object, no prose or code fences.",
		check: (files, finalText) => {
			const expected = { "src/config.ts": { TIMEOUT_MS: 30000, RETRIES: 3 }, "src/limits.ts": { MAX_ITEMS: 50, RETRIES: 3 } };
			const start = finalText.indexOf("{"), end = finalText.lastIndexOf("}");
			if (start < 0 || end <= start) return { ok: false, reason: "no JSON object in answer" };
			let got;
			try { got = JSON.parse(finalText.slice(start, end + 1)); } catch { return { ok: false, reason: "invalid JSON" }; }
			const norm = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([n, x]) => [n, Number(String(x).replace(/_/g, ""))]))]));
			const eq = JSON.stringify(norm) === JSON.stringify(expected);
			return eq ? { ok: true, reason: null }
				: { ok: false, reason: `json mismatch: ${JSON.stringify(norm).slice(0, 140)}` };
		},
	},
	{
		id: "fix-failing-test",
		setup: () => ({
			"lib.ts": "export function clamp(n: number, lo: number, hi: number): number {\n  return Math.min(n, hi);\n}\n",
			"lib.test.mjs": "import assert from 'node:assert/strict';\nimport { clamp } from './lib.ts';\nassert.equal(clamp(5, 0, 10), 5);\nassert.equal(clamp(-3, 0, 10), 0);\nassert.equal(clamp(20, 0, 10), 10);\nconsole.log('OK');\n",
		}),
		prompt: "One test fails. Run `node --experimental-strip-types lib.test.mjs`, fix the implementation in lib.ts (not the test), and make the test pass.",
		check: (files, _text, _results, workspace) => {
			const origTest = "import assert from 'node:assert/strict';\nimport { clamp } from './lib.ts';\nassert.equal(clamp(5, 0, 10), 5);\nassert.equal(clamp(-3, 0, 10), 0);\nassert.equal(clamp(20, 0, 10), 10);\nconsole.log('OK');\n";
			if (files["lib.test.mjs"] !== origTest) return { ok: false, reason: "test was modified" };
			const r = runNode(workspace, origTest);
			return { ok: r.ok, reason: r.ok ? null : `test still fails: ${r.stdout.slice(0, 120)}` };
		},
	},
	{
		id: "json-validator",
		setup: () => ({
			"validate.ts": "export function validateUser(x: any): string[] {\n  const errs: string[] = [];\n  if (typeof x?.name !== 'string') errs.push('name');\n  return errs;\n}\n",
			"data.json": "{\"name\": \"alice\", \"age\": -5, \"email\": \"not-an-email\"}\n",
		}),
		prompt: "validateUser in validate.ts only checks name. Extend it to also require age to be an integer >= 0 and email to contain '@'. Return the alphabetically sorted array of invalid field names (e.g. ['age','email']). Verify your implementation by running `node --experimental-strip-types -e \"import('./validate.ts').then(m => console.log(m.validateUser({name:'a', age:-5, email:'bad'})))\"`.",
		check: (_files, _text, _results, workspace) => {
			const r = runProbe(workspace, "validate.mjs");
			return { ok: r.ok, reason: r.ok ? null : `validate contract failed: ${r.stdout.slice(0, 160)}` };
		},
	},
	{
		id: "env-config",
		setup: () => ({
			"config.ts": "export function loadConfig(env: Record<string, string | undefined>) {\n  return { port: Number(env.PORT), retries: Number(env.RETRIES), debug: Boolean(env.DEBUG) };\n}\n",
			"config.test.mjs": "import assert from 'node:assert/strict';\nimport { loadConfig } from './config.ts';\nassert.deepEqual(loadConfig({}), { port: 3000, retries: 3, debug: false });\nassert.deepEqual(loadConfig({ PORT: '8080', RETRIES: '5', DEBUG: '0' }), { port: 8080, retries: 5, debug: false });\nconsole.log('OK');\n",
		}),
		prompt: "Run `node --experimental-strip-types config.test.mjs` and fix loadConfig in config.ts (not the test): default port 3000, retries 3, debug false; DEBUG='0' or 'false' must be false. Empty/invalid numbers should fall back to defaults.",
		check: (files, _text, _results, workspace) => {
			const orig = "import assert from 'node:assert/strict';\nimport { loadConfig } from './config.ts';\nassert.deepEqual(loadConfig({}), { port: 3000, retries: 3, debug: false });\nassert.deepEqual(loadConfig({ PORT: '8080', RETRIES: '5', DEBUG: '0' }), { port: 8080, retries: 5, debug: false });\nconsole.log('OK');\n";
			if (files["config.test.mjs"] !== orig) return { ok: false, reason: "test was modified" };
			const r = runProbe(workspace, "config.mjs");
			return { ok: r.ok, reason: r.ok ? null : `config contract failed: ${r.stdout.slice(0, 160)}` };
		},
	},
	{
		id: "memo-fib",
		setup: () => ({
			"fib.ts": "export function fib(n: number): number {\n  if (n <= 1) return n;\n  return fib(n - 1) + fib(n - 2);\n}\n",
		}),
		prompt: "fib(45) is too slow with plain recursion. Rewrite fib.ts to make fib(45) instant (memoization or iteration) while keeping the exact same exported signature and results for n=0..45. Verify with `node --experimental-strip-types -e \"import('./fib.ts').then(m => console.log(m.fib(45)))\"`.",
		check: (_files, _text, _results, workspace) => {
			const r = runProbe(workspace, "fib.mjs", 1500);
			return { ok: r.ok, reason: r.ok ? null : `fib contract failed: ${r.stdout.slice(0, 160)}` };
		},
	},
	{
		id: "dedupe-sort",
		setup: () => ({
			"items.ts": "export function uniqueSorted(xs: number[]): number[] {\n  return xs.slice().sort((a, b) => a - b);\n}\n",
		}),
		prompt: "uniqueSorted in items.ts sorts numbers but leaves duplicates. Fix it to return a sorted array of unique numbers (numerical order, no duplicates). Verify with `node --experimental-strip-types -e \"import('./items.ts').then(m => console.log(m.uniqueSorted([3,1,2,3,1])))\"`.",
		check: (_files, _text, _results, workspace) => {
			const r = runProbe(workspace, "dedupe.mjs");
			return { ok: r.ok, reason: r.ok ? null : `dedupe contract failed: ${r.stdout.slice(0, 160)}` };
		},
	},
	{
		id: "api-migration",
		setup: () => ({
			"store.ts": "export function get(store: any, key: string): any {\n  return store[key];\n}\n",
			"main.ts": "import { get } from './store.ts';\nconst db = { a: 1 };\nconsole.log(get(db, 'a'));\n",
		}),
		prompt: "Migrate the `get` API in store.ts from `(store, key)` to `(store, key, fallback)` where a missing key returns fallback instead of undefined. Update main.ts to pass a fallback of 0 and call get(db, 'a', 0) so it still prints 1. Do not break existing two-argument calls.",
		check: (_files, _text, _results, workspace) => {
			const r = runProbe(workspace, "api.mjs");
			return { ok: r.ok, reason: r.ok ? null : `get contract failed: ${r.stdout.slice(0, 160)}` };
		},
	},
];
