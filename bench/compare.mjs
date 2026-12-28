#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only
 * Compare two bench/run.mjs JSON reports. Usage: node bench/compare.mjs A.json B.json
 */
import { readFileSync } from "node:fs";

const [fileA, fileB] = process.argv.slice(2);
if (!fileA || !fileB) {
	console.error("Usage: node bench/compare.mjs <a.json> <b.json>");
	process.exit(2);
}
const a = JSON.parse(readFileSync(fileA, "utf8"));
const b = JSON.parse(readFileSync(fileB, "utf8"));
if (a.model !== b.model || a.provider !== b.provider || a.repeats !== b.repeats) {
	console.error("Reports are not comparable (model/provider/repeats differ)");
	process.exit(1);
}
const tasksOf = (report) => report.taskList ?? [...new Set((report.rows ?? []).map((row) => row.task))];
const aTasks = [...tasksOf(a)].sort();
const bTasks = [...tasksOf(b)].sort();
if (JSON.stringify(aTasks) !== JSON.stringify(bTasks)) {
	console.error(`Reports are not comparable (task sets differ: ${aTasks.length} vs ${bTasks.length})`);
	process.exit(1);
}
const keys = ["promptTokens", "calls", "tools", "errors", "input", "output", "cacheRead", "totalTokens", "ms", "cacheHitRate"];
console.log(`${a.variant} vs ${b.variant}  (${a.provider}/${a.model}, ${a.repeats}x${a.summary.tasks ?? aTasks.length} tasks)`);
console.log("metric".padEnd(15), a.variant.padStart(12), b.variant.padStart(12), "delta".padStart(12), "%".padStart(8));
for (const k of keys) {
	const x = a.summary[k], y = b.summary[k], d = y - x;
	const pct = x ? ((d / x) * 100).toFixed(1) + "%" : "-";
	console.log(k.padEnd(15), String(x).padStart(12), String(y).padStart(12), String(d).padStart(12), pct.padStart(8));
}
console.log("pass".padEnd(15), `${a.summary.passed}/${a.summary.total}`.padStart(12), `${b.summary.passed}/${b.summary.total}`.padStart(12));

const byTask = (report, task) => (report.rows ?? []).filter((row) => row.task === task);
const nameW = Math.max(24, ...aTasks.map((t) => t.length));
const passW = Math.max(8, a.variant.length + 5, b.variant.length + 5);
console.log("\nper task (pass runs, token sum)");
console.log("task".padEnd(nameW), `${a.variant} pass`.padStart(passW), `${a.variant} tok`.padStart(12), `${b.variant} pass`.padStart(passW), `${b.variant} tok`.padStart(12), "delta tok".padStart(10));
for (const t of aTasks) {
	const ar = byTask(a, t), br = byTask(b, t);
	const ap = `${ar.filter((r) => r.pass).length}/${ar.length}`;
	const bp = `${br.filter((r) => r.pass).length}/${br.length}`;
	const at = ar.reduce((sum, r) => sum + (r.total ?? 0), 0);
	const bt = br.reduce((sum, r) => sum + (r.total ?? 0), 0);
	console.log(t.padEnd(nameW), ap.padStart(passW), String(at).padStart(12), bp.padStart(passW), String(bt).padStart(12), String(bt - at).padStart(10));
}
