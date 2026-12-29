#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { summarizeRoiLog, type NumericStatKey, type RoiSummary } from "./stats.ts";

const dir = process.argv[2] ?? join(getAgentDir(), "roi");
const files = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort();
const rows = files
	.map((f) => summarizeRoiLog(readFileSync(join(dir, f), "utf8"), f.replace(/\.jsonl$/, "")))
	.filter((row): row is RoiSummary => row !== undefined);

if (rows.length === 0) {
	console.log("no roi sessions");
	process.exit(0);
}
console.log("session".padEnd(18), "turns", "calls", "tools", "err", "waste", "saved", "in", "out", "cacheR", "hit%", "prompt");
for (const r of rows) {
	console.log(
		(r.session.slice(0, 17) + (r.open ? "*" : "")).padEnd(18),
		String(r.turns).padStart(5), String(r.llmCalls).padStart(5), String(r.toolCalls).padStart(5),
		String(r.toolErrors).padStart(3), String(r.wastedReads).padStart(5), String(r.savedTokens).padStart(6),
		String(r.input).padStart(5), String(r.output).padStart(4), String(r.cacheRead).padStart(6),
		String(r.cacheHitRate).padStart(4), String(r.promptTokens ?? "-").padStart(6),
	);
}
if (rows.some((r) => r.open)) console.log("(* = open session, no session_shutdown yet)");
const mix = (map: Record<string, number>): string => Object.entries(map)
	.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
	.map(([k, v]) => `${k}:${v}`).join(" ");
const totalMix = (key: "toolCounts" | "blkCounts"): Record<string, number> => rows.reduce<Record<string, number>>((acc, r) => {
	for (const [k, v] of Object.entries(r[key])) acc[k] = (acc[k] ?? 0) + v;
	return acc;
}, {});
for (const r of rows) {
	const tools = mix(r.toolCounts);
	const blk = mix(r.blkCounts);
	if (tools || blk) console.log(`${r.session.slice(0, 18).padEnd(18)} tools: ${tools || "-"}${blk ? ` | blk: ${blk}` : ""}`);
}
const sum = (key: NumericStatKey): number => rows.reduce((a, r) => a + r[key], 0);
console.log(
	"TOTAL".padEnd(18),
	String(sum("turns")).padStart(5), String(sum("llmCalls")).padStart(5), String(sum("toolCalls")).padStart(5),
	String(sum("toolErrors")).padStart(3), String(sum("wastedReads")).padStart(5), String(sum("savedTokens")).padStart(6),
	String(sum("input")).padStart(5), String(sum("output")).padStart(4), String(sum("cacheRead")).padStart(6),
);
const totalTools = mix(totalMix("toolCounts"));
const totalBlk = mix(totalMix("blkCounts"));
if (totalTools || totalBlk) console.log(`${"TOTAL".padEnd(18)} tools: ${totalTools || "-"}${totalBlk ? ` | blk: ${totalBlk}` : ""}`);
