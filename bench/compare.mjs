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
const keys = ["promptTokens", "calls", "tools", "errors", "input", "output", "cacheRead", "totalTokens", "ms", "cacheHitRate"];
console.log(`${a.variant} vs ${b.variant}  (${a.provider}/${a.model}, ${a.repeats}x${a.summary.tasks ?? a.summary.total} tasks)`);
console.log("metric".padEnd(15), a.variant.padStart(12), b.variant.padStart(12), "delta".padStart(12), "%".padStart(8));
for (const k of keys) {
	const x = a.summary[k], y = b.summary[k], d = y - x;
	const pct = x ? ((d / x) * 100).toFixed(1) + "%" : "-";
	console.log(k.padEnd(15), String(x).padStart(12), String(y).padStart(12), String(d).padStart(12), pct.padStart(8));
}
console.log("pass".padEnd(15), `${a.summary.passed}/${a.summary.total}`.padStart(12), `${b.summary.passed}/${b.summary.total}`.padStart(12));
