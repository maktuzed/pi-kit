/* Fixed benchmark tasks with deterministic, behavioral checks.
 * Each task starts from a clean workspace; checks run the resulting code, not regexes.
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";

function runNode(workspace, code) {
	const probe = join(workspace, "__bench_probe.mjs");
	writeFileSync(probe, code);
	try {
		return { ok: true, stdout: execFileSync("node", ["--experimental-strip-types", probe],
			{ cwd: workspace, encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "pipe"] }) };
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
			const r = runNode(workspace, "import { total } from './app.ts';\nif (total !== 25) process.exit(1);\nconsole.log('OK');\n");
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
			const r = runNode(workspace, "import { url } from './server.ts';\nif (!/^http:\\/\\/127\\.0\\.0\\.1:\\d+\\/health$/.test(url)) { console.error(url); process.exit(1); }\nconsole.log(url);\n");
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
			const r = runNode(workspace, "import { avg } from './calc.ts';\nif (avg([]) !== 0 || avg([1,2,3]) !== 2) process.exit(1);\nconsole.log('OK');\n");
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
];
