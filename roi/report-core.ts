/* SPDX-License-Identifier: GPL-3.0-only */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { summarizeRoiLog, type NumericStatKey, type RoiSummary } from "./stats.ts";

/** Load all readable ROI JSONL session logs from a directory; missing directories yield no rows. */
export function loadRoiRows(dir: string): RoiSummary[] {
	let files: string[];
	try {
		files = readdirSync(dir);
	} catch {
		return [];
	}
	return files
		.filter((file) => file.endsWith(".jsonl"))
		.sort()
		.map((file) => {
			try {
				return summarizeRoiLog(readFileSync(join(dir, file), "utf8"), file.replace(/\.jsonl$/, ""));
			} catch {
				return undefined;
			}
		})
		.filter((row): row is RoiSummary => row !== undefined);
}

/** Render the CLI/UI table for already aggregated ROI rows. */
export function formatRoiReport(rows: RoiSummary[]): string {
	if (rows.length === 0) return "no roi sessions\n";
	const lines: string[] = [];
	lines.push(["session".padEnd(18), "turns", "calls", "tools", "err", "waste", "saved", "in", "out", "cacheR", "hit%", "prompt"].join(" "));
	for (const r of rows) {
		lines.push([
			(r.session.slice(0, 17) + (r.open ? "*" : "")).padEnd(18),
			String(r.turns).padStart(5), String(r.llmCalls).padStart(5), String(r.toolCalls).padStart(5),
			String(r.toolErrors).padStart(3), String(r.wastedReads).padStart(5), String(r.savedTokens).padStart(6),
			String(r.input).padStart(5), String(r.output).padStart(4), String(r.cacheRead).padStart(6),
			String(r.cacheHitRate).padStart(4), String(r.promptTokens ?? "-").padStart(6),
		].join(" "));
	}
	if (rows.some((r) => r.open)) lines.push("(* = open session, no session_shutdown yet)");
	const mix = (map: Record<string, number>): string => Object.entries(map)
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([k, v]) => `${k}:${v}`).join(" ");
	const totalToolsMap: Record<string, number> = {};
	for (const r of rows) {
		for (const [k, v] of Object.entries(r.toolCounts)) totalToolsMap[k] = (totalToolsMap[k] ?? 0) + v;
	}
	for (const r of rows) {
		const tools = mix(r.toolCounts);
		if (tools) lines.push(`${r.session.slice(0, 18).padEnd(18)} tools: ${tools}`);
	}
	const sum = (key: NumericStatKey): number => rows.reduce((a, r) => a + r[key], 0);
	lines.push([
		"TOTAL".padEnd(18),
		String(sum("turns")).padStart(5), String(sum("llmCalls")).padStart(5), String(sum("toolCalls")).padStart(5),
		String(sum("toolErrors")).padStart(3), String(sum("wastedReads")).padStart(5), String(sum("savedTokens")).padStart(6),
		String(sum("input")).padStart(5), String(sum("output")).padStart(4), String(sum("cacheRead")).padStart(6),
	].join(" "));
	const totalTools = mix(totalToolsMap);
	if (totalTools) lines.push(`${"TOTAL".padEnd(18)} tools: ${totalTools}`);
	return `${lines.join("\n")}\n`;
}

/** Run the complete ROI report for a directory. */
export function runReport(dir: string): string {
	return formatRoiReport(loadRoiRows(dir));
}
