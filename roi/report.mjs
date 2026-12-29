#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-only */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { summarizeRoiLog } from "./index.ts";

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
	console.log("usage: roi-report [--help] [dir]\nReport ROI JSONL sessions from dir (default: PI_ROI_DIR or <agentDir>/roi).");
	process.exit(0);
}
if (args.length > 1 || args.some((arg) => arg.startsWith("-"))) {
	console.error("roi-report: usage: roi-report [--help] [dir]");
	process.exit(2);
}
const dir = args[0] ?? ((process.env.PI_ROI_DIR ?? "").trim() || join(getAgentDir(), "roi"));
let files;
let rows;
try {
	files = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort();
	rows = files
		.map((f) => summarizeRoiLog(readFileSync(join(dir, f), "utf8"), f.replace(/\.jsonl$/, "")))
		.filter(Boolean);
} catch (error) {
	console.error(`roi-report: cannot read ${dir}: ${error?.code ?? error?.message ?? error}`);
	process.exit(1);
}

if (rows.length === 0) {
	console.log("no roi sessions");
	process.exit(0);
}
console.log("session".padEnd(18), "turns", "calls", "tools", "err", "waste", "saved", "in", "out", "cacheR", "hit%", "prompt");
for (const r of rows) {
	console.log(
		(r.session.slice(0, 17) + (r.open ? "*" : "")).padEnd(18),
		String(r.turns).padStart(5), String(r.llmCalls).padStart(5), String(r.toolCalls).padStart(5),
		String(r.toolErrors).padStart(3), String(r.wastedReads).padStart(5), String(r.savedTokens ?? 0).padStart(6),
		String(r.input).padStart(5), String(r.output).padStart(4), String(r.cacheRead).padStart(6),
		String(r.cacheHitRate).padStart(4), String(r.promptTokens ?? "-").padStart(6),
	);
}
if (rows.some((r) => r.open)) console.log("(* = open session, no session_shutdown yet)");
const mix = (map) => Object.entries(map ?? {})
	.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
	.map(([k, v]) => `${k}:${v}`).join(" ");
const totalMix = (key) => rows.reduce((acc, r) => {
	for (const [k, v] of Object.entries(r[key] ?? {})) acc[k] = (acc[k] ?? 0) + v;
	return acc;
}, {});
for (const r of rows) {
	const tools = mix(r.toolCounts);
	const blk = mix(r.blkCounts);
	if (tools || blk) console.log(`${r.session.slice(0, 18).padEnd(18)} tools: ${tools || "-"}${blk ? ` | blk: ${blk}` : ""}`);
}
const sum = (k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
console.log(
	"TOTAL".padEnd(18),
	String(sum("turns")).padStart(5), String(sum("llmCalls")).padStart(5), String(sum("toolCalls")).padStart(5),
	String(sum("toolErrors")).padStart(3), String(sum("wastedReads")).padStart(5), String(sum("savedTokens")).padStart(6),
	String(sum("input")).padStart(5), String(sum("output")).padStart(4), String(sum("cacheRead")).padStart(6),
);
const totalTools = mix(totalMix("toolCounts"));
const totalBlk = mix(totalMix("blkCounts"));
if (totalTools || totalBlk) console.log(`${"TOTAL".padEnd(18)} tools: ${totalTools || "-"}${totalBlk ? ` | blk: ${totalBlk}` : ""}`);
