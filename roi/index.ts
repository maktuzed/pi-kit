/* SPDX-License-Identifier: GPL-3.0-only */
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { roiDir } from "../lib/config.ts";
import { runReport } from "./report-core.ts";
import { RoiSession } from "./session.ts";

/**
 * roi — telemetry extension entrypoint. All state lives in RoiSession; native
 * Pi events are wired here without reading or mutating prompts or the session.
 */
export default function roi(pi: ExtensionAPI): void {
	const session = new RoiSession();
	pi.registerCommand("roi", {
		description: "Показать ROI-сводку по записанным сессиям: /roi [каталог]",
		handler: async (args, ctx) => {
			const target = typeof args === "string" && args.trim() ? args.trim() : roiDir(getAgentDir());
			ctx.ui.notify(runReport(target), "info");
		},
	});
	pi.on("session_start", (event, ctx) => session.sessionStart(event, ctx));
	pi.on("message_end", (event, ctx) => session.messageEnd(event, ctx));
	pi.on("tool_execution_start", (event) => session.toolStart(event));
	pi.on("tool_execution_end", (event, ctx) => session.toolEnd(event, ctx));
	pi.on("turn_end", (event, ctx) => session.turnEnd(event, ctx));
	pi.on("session_compact", (event, ctx) => session.compact(event, ctx));
	pi.on("session_shutdown", (event, ctx) => session.shutdown(event, ctx));
}
